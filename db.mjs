import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function resolveDbPath() {
  return process.env.THREADSIFT_DB || path.resolve(process.cwd(), 'state/threadsift.db');
}

export function openDb(dbPath = resolveDbPath()) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      ts_unix INTEGER NOT NULL,
      media_type TEXT,
      is_reply INTEGER NOT NULL DEFAULT 0,
      text TEXT,
      permalink TEXT,
      views INTEGER,
      likes INTEGER,
      replies INTEGER,
      reposts INTEGER,
      quotes INTEGER,
      shares INTEGER,
      metrics_updated_at INTEGER,
      synced_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_posts_ts ON posts(ts_unix DESC);
    CREATE TABLE IF NOT EXISTS draft_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      arm TEXT,
      trend_query TEXT,
      text TEXT NOT NULL,
      gate_ok INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      published_id TEXT
    );
  `);
  return db;
}

export function upsertPost(db, row) {
  const stmt = db.prepare(`
    INSERT INTO posts (
      id, timestamp, ts_unix, media_type, is_reply, text, permalink,
      views, likes, replies, reposts, quotes, shares, metrics_updated_at, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      timestamp = excluded.timestamp,
      ts_unix = excluded.ts_unix,
      media_type = excluded.media_type,
      is_reply = excluded.is_reply,
      text = COALESCE(excluded.text, posts.text),
      permalink = COALESCE(excluded.permalink, posts.permalink),
      views = COALESCE(excluded.views, posts.views),
      likes = COALESCE(excluded.likes, posts.likes),
      replies = COALESCE(excluded.replies, posts.replies),
      reposts = COALESCE(excluded.reposts, posts.reposts),
      quotes = COALESCE(excluded.quotes, posts.quotes),
      shares = COALESCE(excluded.shares, posts.shares),
      metrics_updated_at = COALESCE(excluded.metrics_updated_at, posts.metrics_updated_at),
      synced_at = excluded.synced_at
  `);
  const tsUnix = Math.floor(new Date(row.timestamp).getTime() / 1000) || 0;
  const now = Math.floor(Date.now() / 1000);
  stmt.run(
    row.id,
    row.timestamp,
    tsUnix,
    row.media_type || null,
    row.is_reply ? 1 : 0,
    row.text ?? null,
    row.permalink ?? null,
    row.views ?? null,
    row.likes ?? null,
    row.replies ?? null,
    row.reposts ?? null,
    row.quotes ?? null,
    row.shares ?? null,
    row.metrics_updated_at ?? null,
    now
  );
}

export function getLatestTs(db) {
  const row = db.prepare('SELECT MAX(ts_unix) AS max_ts FROM posts').get();
  return row?.max_ts || 0;
}

export function getStats(db) {
  const summary = db.prepare(`
    SELECT
      COUNT(*) AS total_posts,
      SUM(CASE WHEN is_reply = 0 AND COALESCE(media_type, '') != 'REPOST_FACADE' THEN 1 ELSE 0 END) AS originals,
      SUM(CASE WHEN media_type = 'REPOST_FACADE' THEN 1 ELSE 0 END) AS reposts,
      SUM(CASE WHEN is_reply = 1 THEN 1 ELSE 0 END) AS replies,
      MIN(timestamp) AS oldest,
      MAX(timestamp) AS newest
    FROM posts
  `).get();

  const monthly = db.prepare(`
    SELECT
      substr(timestamp, 1, 7) AS month,
      COUNT(*) AS total,
      SUM(CASE WHEN is_reply = 0 AND COALESCE(media_type, '') != 'REPOST_FACADE' THEN 1 ELSE 0 END) AS originals
    FROM posts
    GROUP BY month
    ORDER BY month DESC
    LIMIT 12
  `).all();

  const topSignal = db.prepare(`
    SELECT
      id, timestamp, views, replies, shares, quotes, likes, permalink,
      substr(COALESCE(text, ''), 1, 100) AS preview
    FROM posts
    WHERE metrics_updated_at IS NOT NULL
    ORDER BY (COALESCE(replies, 0) + COALESCE(shares, 0) + COALESCE(quotes, 0)) DESC
    LIMIT 5
  `).all();

  return { ...summary, recent_months: monthly, top_signal_posts: topSignal };
}

export function enqueueDraft(db, { arm = null, trend_query = null, text, gate_ok = false }) {
  const now = Math.floor(Date.now() / 1000);
  const res = db.prepare(`
    INSERT INTO draft_queue (created_at, arm, trend_query, text, gate_ok, status)
    VALUES (?, ?, ?, ?, ?, 'pending')
  `).run(now, arm, trend_query, String(text || ''), gate_ok ? 1 : 0);
  return db.prepare('SELECT * FROM draft_queue WHERE id = ?').get(res.lastInsertRowid);
}

export function listQueue(db, { limit = 50 } = {}) {
  return db.prepare('SELECT * FROM draft_queue ORDER BY id DESC LIMIT ?').all(limit);
}

const ALLOWED_QUEUE_STATUSES = new Set(['pending', 'approved_for_aside', 'rejected']);

export function updateQueueStatus(db, id, status) {
  if (!ALLOWED_QUEUE_STATUSES.has(status)) {
    throw new Error(`invalid queue status: ${status}`);
  }
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) {
    throw new Error(`invalid queue id: ${id}`);
  }
  db.prepare('UPDATE draft_queue SET status = ? WHERE id = ?').run(status, numId);
  return db.prepare('SELECT * FROM draft_queue WHERE id = ?').get(numId);
}
