#!/usr/bin/env node
// threads-api.mjs — direct Threads API measurement for @focusrefresh growth lab.
// Reads creds from ~/.hermes/.env. Refreshes the 60-day token when <14 days remain.
// Usage:
//   node threads-api.mjs user-insights
//   node threads-api.mjs media [--since unix] [--limit n] [--with-metrics]
//   node threads-api.mjs sync [--all] [--with-metrics]
//   node threads-api.mjs stats
//   node threads-api.mjs refresh
// Never prints the token.

import fs from 'node:fs';
import path from 'node:path';
import { openDb, upsertPost, getLatestTs, getStats, resolveDbPath } from './db.mjs';
import { startUiServer } from './ui.mjs';

const CANDIDATE_ENV_PATHS = [
  path.resolve(process.cwd(), '.env'),
  `${process.env.HOME}/.hermes/.env`,
];

let activeEnvPath = null;

function loadEnv() {
  if (process.env.THREADS_ACCESS_TOKEN) {
    return {
      THREADS_ACCESS_TOKEN: process.env.THREADS_ACCESS_TOKEN,
      THREADS_TOKEN_EXPIRES_AT: process.env.THREADS_TOKEN_EXPIRES_AT || '',
    };
  }
  for (const p of CANDIDATE_ENV_PATHS) {
    if (!fs.existsSync(p)) continue;
    const out = {};
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^(THREADS_[A-Z_]+)=(.*)$/);
      if (m) out[m[1]] = m[2];
    }
    if (out.THREADS_ACCESS_TOKEN) {
      activeEnvPath = p;
      return out;
    }
  }
  return {};
}

function writeEnv(env) {
  if (!activeEnvPath) return;
  const lines = fs.readFileSync(activeEnvPath, 'utf8').split('\n').filter(l => l && !/^THREADS_/.test(l));
  for (const [k, v] of Object.entries(env)) lines.push(`${k}=${v}`);
  fs.writeFileSync(activeEnvPath, lines.filter(Boolean).join('\n') + '\n', { mode: 0o600 });
}

const BASE = 'https://graph.threads.net/v1.0';
async function api(path, token) {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${BASE}${path}${sep}access_token=${token}`);
  const j = await r.json();
  if (!r.ok) throw new Error(`API ${r.status}: ${JSON.stringify(j.error?.message || j).slice(0, 200)}`);
  return j;
}

async function refreshToken(env) {
  const r = await fetch(`https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${env.THREADS_ACCESS_TOKEN}`);
  const j = await r.json();
  if (!j.access_token) throw new Error('refresh failed: ' + JSON.stringify(j).slice(0, 200));
  env.THREADS_ACCESS_TOKEN = j.access_token;
  env.THREADS_TOKEN_EXPIRES_AT = String(Math.floor(Date.now() / 1000) + (j.expires_in || 5184000));
  writeEnv(env);
  return j;
}

async function main() {
  const [, , cmd, ...rest] = process.argv;
  const env = loadEnv();
  if (!env.THREADS_ACCESS_TOKEN) {
    console.error('no THREADS_ACCESS_TOKEN found in env, ./.env, or ~/.hermes/.env');
    process.exit(1);
  }

  const daysLeft = (Number(env.THREADS_TOKEN_EXPIRES_AT || 0) - Date.now() / 1000) / 86400;
  if (cmd !== 'refresh' && env.THREADS_TOKEN_EXPIRES_AT && daysLeft < 14) {
    await refreshToken(env);
    console.error(`token refreshed (was ${daysLeft.toFixed(0)}d left)`);
  }

  if (cmd === 'refresh') {
    const j = await refreshToken(env);
    console.log(JSON.stringify({ refreshed: true, expires_in_days: (j.expires_in / 86400).toFixed(1) }));
    return;
  }

  if (cmd === 'user-insights') {
    const j = await api('/me/threads_insights?metric=views,likes,replies,reposts,quotes,followers_count', env.THREADS_ACCESS_TOKEN);
    const out = {};
    for (const m of j.data || []) {
      out[m.name] = {
        total: m.total_value?.value ?? null,
        daily: (m.values || []).map(v => ({ value: v.value, end: v.end_time })),
      };
    }
    console.log(JSON.stringify(out, null, 1));
    return;
  }

  if (cmd === 'media') {
    const since = Number(rest[rest.indexOf('--since') + 1] || 0) || Math.floor(Date.now() / 1000) - 30 * 86400;
    const limit = Number(rest[rest.indexOf('--limit') + 1] || 50) || 50;
    const withMetrics = rest.includes('--with-metrics');
    const j = await api(`/me/threads?fields=id,text,media_type,timestamp,permalink,is_reply&limit=${limit}&since=${since}`, env.THREADS_ACCESS_TOKEN);
    const posts = j.data || [];
    const out = [];
    for (const p of posts) {
      const row = { id: p.id, ts: p.timestamp, type: p.media_type, text: (p.text || '').slice(0, 300), permalink: p.permalink };
      if (withMetrics && !p.is_reply && p.media_type !== 'REPOST_FACADE') {
        try {
          const mi = await api(`/${p.id}/insights?metric=views,likes,replies,reposts,quotes,shares`, env.THREADS_ACCESS_TOKEN);
          for (const m of mi.data || []) row[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? 0;
        } catch (e) { row.metrics_error = e.message.slice(0, 80); }
      }
      out.push(row);
    }
    console.log(JSON.stringify(out, null, 1));
    return;
  }

  if (cmd === 'ui') {
    const portArgIdx = rest.indexOf('--port');
    const hostArgIdx = rest.indexOf('--host');
    const port = portArgIdx !== -1 ? Number(rest[portArgIdx + 1]) : undefined;
    const host = hostArgIdx !== -1 ? rest[hostArgIdx + 1] : undefined;
    startUiServer(port, host);
    return;
  }

  if (cmd === 'stats') {
    const db = openDb();
    const out = getStats(db);
    out.db_path = resolveDbPath();
    console.log(JSON.stringify(out, null, 1));
    return;
  }

  if (cmd === 'sync') {
    const t0 = Date.now();
    const all = rest.includes('--all');
    const withMetrics = rest.includes('--with-metrics');
    const db = openDb();
    const latestTs = all ? 0 : getLatestTs(db);
    const sinceParam = all
      ? ''
      : `&since=${latestTs > 0 ? Math.max(0, latestTs - 60) : Math.floor(Date.now() / 1000) - 30 * 86400}`;

    let nextUrl = `${BASE}/me/threads?fields=id,text,media_type,timestamp,permalink,is_reply&limit=100${sinceParam}&access_token=${env.THREADS_ACCESS_TOKEN}`;
    let fetched = 0;
    let pages = 0;
    const nowUnix = Math.floor(Date.now() / 1000);

    while (nextUrl) {
      pages++;
      const r = await fetch(nextUrl);
      const j = await r.json();
      if (!r.ok) throw new Error(`API ${r.status}: ${JSON.stringify(j.error?.message || j).slice(0, 200)}`);
      const posts = j.data || [];
      for (const p of posts) {
        fetched++;
        const row = {
          id: p.id,
          timestamp: p.timestamp,
          media_type: p.media_type,
          is_reply: p.is_reply,
          text: p.text || '',
          permalink: p.permalink || '',
        };
        if (withMetrics && !p.is_reply && p.media_type !== 'REPOST_FACADE') {
          try {
            const mi = await api(`/${p.id}/insights?metric=views,likes,replies,reposts,quotes,shares`, env.THREADS_ACCESS_TOKEN);
            for (const m of mi.data || []) row[m.name] = m.values?.[0]?.value ?? m.total_value?.value ?? 0;
            row.metrics_updated_at = nowUnix;
          } catch {
            // Skip fresh/unavailable post metrics without failing sync
          }
        }
        upsertPost(db, row);
      }
      nextUrl = j.paging?.next || null;
    }

    const total = db.prepare('SELECT COUNT(*) AS c FROM posts').get().c;
    console.log(JSON.stringify({
      mode: all ? 'full_backfill' : (latestTs > 0 ? 'incremental' : 'initial_30d'),
      pages,
      fetched,
      db_total: total,
      elapsed_ms: Date.now() - t0,
    }, null, 1));
    return;
  }

  console.error('unknown command. use: user-insights | media | sync | stats | refresh');
  process.exit(1);
}

main().catch(e => { console.error(e.message); process.exit(1); });
