#!/usr/bin/env node
// engine/backfiller.mjs — Resumable, rate-limit-safe metrics backfiller for threadsift.
// Fetches insights (views, likes, replies, reposts, quotes, shares) for the newest
// unmeasured original posts in state/threadsift.db.
//
// Usage:
//   node engine/backfiller.mjs --limit 1000 [--delay-ms 120]
//
// Never prints the access token.

import fs from 'node:fs';
import path from 'node:path';
import { openDb, resolveDbPath } from '../db.mjs';

const BASE = 'https://graph.threads.net/v1.0';
const METRICS = 'views,likes,replies,reposts,quotes,shares';

function redact(msg) {
  return String(msg || '')
    .replace(/access_token=[^&\s"']+/gi, 'access_token=[REDACTED]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]');
}

function loadThreadsToken() {
  if (process.env.THREADS_ACCESS_TOKEN) return process.env.THREADS_ACCESS_TOKEN.trim();
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '../.env'),
    `${process.env.HOME}/.hermes/.env`,
  ];
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^THREADS_ACCESS_TOKEN=(.+)$/);
      if (m) return m[1].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return '';
}

export class MetricsBackfiller {
  #db;
  #token;
  #delayMs;
  #maxRetries;
  #updateStmt;

  constructor({ db, token, delayMs = 120, maxRetries = 3 }) {
    this.#db = db;
    this.#token = token;
    this.#delayMs = delayMs;
    this.#maxRetries = maxRetries;
    this.#updateStmt = db.prepare(`
      UPDATE posts SET
        views = ?, likes = ?, replies = ?, reposts = ?, quotes = ?, shares = ?,
        metrics_updated_at = ?
      WHERE id = ?
    `);
  }

  #sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  getPendingPosts(limit) {
    return this.#db.prepare(`
      SELECT id, timestamp, media_type
      FROM posts
      WHERE is_reply = 0
        AND COALESCE(media_type, '') != 'REPOST_FACADE'
        AND metrics_updated_at IS NULL
      ORDER BY ts_unix DESC
      LIMIT ?
    `).all(limit);
  }

  async #fetchMetrics(postId) {
    const url = `${BASE}/${encodeURIComponent(postId)}/insights?metric=${METRICS}`;
    let lastStatus = 0;
    for (let attempt = 1; attempt <= this.#maxRetries; attempt++) {
      let r;
      let j = {};
      try {
        r = await fetch(url, {
          headers: { Authorization: `Bearer ${this.#token}` },
          signal: AbortSignal.timeout(15000),
        });
        j = await r.json().catch(() => ({}));
        lastStatus = r.status;
      } catch (err) {
        const backoff = 1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 400);
        if (attempt < this.#maxRetries) {
          await this.#sleep(backoff);
          continue;
        }
        return { ok: false, status: 0, error: redact(err?.message || 'network_error').slice(0, 120) };
      }

      if (r.ok && Array.isArray(j.data)) {
        const out = { views: 0, likes: 0, replies: 0, reposts: 0, quotes: 0, shares: 0 };
        for (const m of j.data) {
          if (m.name in out) out[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? 0;
        }
        return { ok: true, metrics: out };
      }

      const code = j.error?.code;
      const status = r.status;
      const retryable = status === 429 || status >= 500 || code === 1 || code === 2 || code === 4 || code === 17 || code === 32 || code === 613;
      if (retryable && attempt < this.#maxRetries) {
        const retryAfterSec = Number(r.headers.get('retry-after'));
        const baseWait = Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000
          : 1500 * Math.pow(2, attempt);
        const backoff = baseWait + Math.floor(Math.random() * 500);
        console.error(`[retry] post=${postId} attempt=${attempt} status=${status} sleeping ${backoff}ms`);
        await this.#sleep(backoff);
        continue;
      }
      return { ok: false, status, error: redact(j.error?.message || j).slice(0, 120) };
    }
    return { ok: false, status: lastStatus || 429, error: 'max_retries_exceeded' };
  }

  async run(limit = 100) {
    const rows = this.getPendingPosts(limit);
    const t0 = Date.now();
    let updated = 0;
    let skipped = 0;
    let rateLimited = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const res = await this.#fetchMetrics(row.id);
      if (res.ok) {
        const m = res.metrics;
        const nowUnix = Math.floor(Date.now() / 1000);
        this.#updateStmt.run(m.views, m.likes, m.replies, m.reposts, m.quotes, m.shares, nowUnix, row.id);
        updated++;
      } else {
        skipped++;
        if (res.status === 429) rateLimited++;
        if (errors.length < 5) errors.push({ id: row.id, status: res.status, error: res.error });
        // Abort early if we hit sustained rate limiting to protect the token
        if (rateLimited >= 5) {
          console.error('[abort] too many rate-limit errors; stopping cleanly so you can resume later');
          break;
        }
      }

      if ((i + 1) % 50 === 0 || i + 1 === rows.length) {
        console.log(JSON.stringify({
          progress: `${i + 1}/${rows.length}`,
          updated,
          skipped,
          rate_limited: rateLimited,
          elapsed_s: Number(((Date.now() - t0) / 1000).toFixed(1)),
        }));
      }
      if (this.#delayMs > 0) await this.#sleep(this.#delayMs);
    }

    const totalMeasured = this.#db.prepare('SELECT COUNT(*) AS c FROM posts WHERE metrics_updated_at IS NOT NULL').get().c;
    const dateSpan = this.#db.prepare(`
      SELECT MIN(substr(timestamp,1,10)) AS min_date, MAX(substr(timestamp,1,10)) AS max_date
      FROM posts WHERE metrics_updated_at IS NOT NULL
    `).get();

    return {
      requested: limit,
      candidates_found: rows.length,
      updated,
      skipped,
      rate_limited: rateLimited,
      db_total_measured: totalMeasured,
      measured_date_span: dateSpan,
      elapsed_s: Number(((Date.now() - t0) / 1000).toFixed(1)),
      sample_errors: errors,
    };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    if (idx === -1) return fallback;
    const val = Number(args[idx + 1]);
    if (!Number.isFinite(val)) {
      console.error(`invalid numeric value for ${flag}`);
      process.exit(1);
    }
    return val;
  };
  const limit = Math.max(1, getArg('--limit', 100));
  const delayMs = Math.max(0, getArg('--delay-ms', 120));

  const token = loadThreadsToken();
  if (!token) {
    console.error('no THREADS_ACCESS_TOKEN found');
    process.exit(1);
  }
  const dbPath = resolveDbPath();
  const db = openDb(dbPath);
  try {
    const bf = new MetricsBackfiller({ db, token, delayMs });
    const summary = await bf.run(limit);
    console.log(JSON.stringify({ done: true, db_path: dbPath, ...summary }, null, 2));
  } finally {
    db.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(redact(e.message));
    process.exit(1);
  });
}
