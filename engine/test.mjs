// engine/test.mjs — Automated tests for the threadsift engine modules.
// Uses node:test + node:assert against an in-memory SQLite DB.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DraftGate } from './gate.mjs';
import { ReceiptMatcher } from './matcher.mjs';
import { ExperimentScorer } from './scorer.mjs';
import { EngineRunner } from './runner.mjs';
import { RewardEngine, ThompsonBandit } from './reward.mjs';

// ── Helpers ──────────────────────────────────────────────────────────

function createTestDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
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
  `);
  return db;
}

function insertPost(db, row) {
  db.prepare(`
    INSERT INTO posts (id, timestamp, ts_unix, media_type, is_reply, text, permalink,
      views, likes, replies, reposts, quotes, shares, metrics_updated_at, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.timestamp,
    row.ts_unix,
    row.media_type || 'TEXT_POST',
    row.is_reply || 0,
    row.text || '',
    row.permalink || null,
    row.views || 0,
    row.likes || 0,
    row.replies || 0,
    row.reposts || 0,
    row.quotes || 0,
    row.shares || 0,
    row.metrics_updated_at || null,
    row.synced_at || 0
  );
}

// ── DraftGate Tests ──────────────────────────────────────────────────

test('DraftGate: valid Korean draft passes', () => {
  const gate = new DraftGate();
  const draft = '오늘 아침에 커피를 마시면서 Threads에 글을 올렸다. 반응이 좋다.';
  const result = gate.check(draft);
  assert.equal(result.ok, true);
  assert.equal(result.chars, draft.length);
  assert.equal(result.violations.length, 0);
});

test('DraftGate: rejects em dash', () => {
  const gate = new DraftGate();
  const result = gate.check('This has an em dash — here');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'em_dash'));
});

test('DraftGate: rejects en dash', () => {
  const gate = new DraftGate();
  const result = gate.check('This has an en dash – here');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'en_dash'));
});

test('DraftGate: rejects straight double quote', () => {
  const gate = new DraftGate();
  const result = gate.check('He said "hello" to me');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'double_quote'));
});

test('DraftGate: rejects curly double quote', () => {
  const gate = new DraftGate();
  const result = gate.check('He said “hello” to me');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'curly_double_quote'));
});

test('DraftGate: rejects straight single quote', () => {
  const gate = new DraftGate();
  const result = gate.check("It's a test");
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'single_quote'));
});

test('DraftGate: rejects curly single quote', () => {
  const gate = new DraftGate();
  const result = gate.check('It’s a test');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'curly_single_quote'));
});

test('DraftGate: rejects ellipsis', () => {
  const gate = new DraftGate();
  const result = gate.check('Wait for it...');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'ellipsis'));
});

test('DraftGate: rejects unicode ellipsis', () => {
  const gate = new DraftGate();
  const result = gate.check('Wait for it…');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'ellipsis'));
});

test('DraftGate: rejects exclamation mark', () => {
  const gate = new DraftGate();
  const result = gate.check('This is great!');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'exclamation'));
});

test('DraftGate: rejects >500 chars', () => {
  const gate = new DraftGate();
  const longText = 'a'.repeat(501);
  const result = gate.check(longText);
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'too_long'));
});

test('DraftGate: rejects AI slop', () => {
  const gate = new DraftGate();
  const result = gate.check('This is a game-changer that will delve into the tapestry of success');
  assert.equal(result.ok, false);
  assert.ok(result.violations.some(v => v.rule === 'ai_slop'));
});

test('DraftGate: assertValid throws on invalid', () => {
  const gate = new DraftGate();
  assert.throws(() => gate.assertValid('Bad — draft'), /DraftGate validation failed/);
});

test('DraftGate: assertValid returns result on valid', () => {
  const gate = new DraftGate();
  const result = gate.assertValid('Valid draft without any issues');
  assert.equal(result.ok, true);
});

// ── ReceiptMatcher Tests ──────────────────────────────────────────────

test('ReceiptMatcher: finds oldest receipt and highest-intent post', () => {
  const db = createTestDb();
  
  // Insert test posts
  insertPost(db, {
    id: 'old1',
    timestamp: '2024-01-01T00:00:00+0000',
    ts_unix: 1704067200,
    media_type: 'TEXT_POST',
    text: 'Old post about machine learning',
    views: 100,
    likes: 5,
    replies: 2,
    reposts: 1,
    quotes: 0,
    shares: 1,
  });
  insertPost(db, {
    id: 'new1',
    timestamp: '2024-06-01T00:00:00+0000',
    ts_unix: 1717200000,
    media_type: 'CAROUSEL_ALBUM',
    text: 'New post about machine learning with high engagement',
    views: 500,
    likes: 50,
    replies: 10,
    reposts: 5,
    quotes: 3,
    shares: 8,
  });
  insertPost(db, {
    id: 'mid1',
    timestamp: '2024-03-01T00:00:00+0000',
    ts_unix: 1709251200,
    media_type: 'TEXT_POST',
    text: 'Middle post about machine learning',
    views: 200,
    likes: 20,
    replies: 5,
    reposts: 2,
    quotes: 1,
    shares: 3,
  });
  // Non-matching post
  insertPost(db, {
    id: 'other',
    timestamp: '2024-02-01T00:00:00+0000',
    ts_unix: 1706745600,
    media_type: 'TEXT_POST',
    text: 'Post about cooking recipes',
    views: 300,
    likes: 30,
    replies: 3,
    reposts: 1,
    quotes: 0,
    shares: 2,
  });
  // Reply (should be excluded)
  insertPost(db, {
    id: 'reply1',
    timestamp: '2024-01-15T00:00:00+0000',
    ts_unix: 1705276800,
    media_type: 'TEXT_POST',
    is_reply: 1,
    text: 'Reply about machine learning',
    views: 50,
    likes: 5,
    replies: 1,
    reposts: 0,
    quotes: 0,
    shares: 0,
  });
  // Repost (should be excluded)
  insertPost(db, {
    id: 'repost1',
    timestamp: '2024-01-20T00:00:00+0000',
    ts_unix: 1705708800,
    media_type: 'REPOST_FACADE',
    text: 'Repost about machine learning',
    views: 1000,
    likes: 100,
    replies: 10,
    reposts: 5,
    quotes: 2,
    shares: 5,
  });

  const matcher = new ReceiptMatcher({ db });
  const result = matcher.matchTrend('machine learning', { limit: 3 });

  assert.ok(result.oldest_receipt, 'should have oldest_receipt');
  assert.equal(result.oldest_receipt.id, 'old1');

  assert.ok(result.highest_intent, 'should have highest_intent');
  assert.equal(result.highest_intent.id, 'new1');

  assert.equal(result.top_matches.length, 3);
  assert.equal(result.top_matches[0].id, 'new1'); // highest score

  db.close();
});

test('ReceiptMatcher: returns null for no matches', () => {
  const db = createTestDb();
  insertPost(db, {
    id: '1',
    timestamp: '2024-01-01T00:00:00+0000',
    ts_unix: 1704067200,
    media_type: 'TEXT_POST',
    text: 'Cooking recipes',
  });
  const matcher = new ReceiptMatcher({ db });
  const result = matcher.matchTrend('machine learning');
  assert.equal(result.oldest_receipt, null);
  assert.equal(result.highest_intent, null);
  assert.equal(result.top_matches.length, 0);
  db.close();
});

// ── ExperimentScorer Tests ────────────────────────────────────────────

test('ExperimentScorer: computes format stats and Welch t-test', () => {
  const db = createTestDb();
  const now = Math.floor(Date.now() / 1000);
  
  // Insert posts with varying metrics
  for (let i = 0; i < 10; i++) {
    insertPost(db, {
      id: `carousel_${i}`,
      timestamp: new Date((now - 86400 * 10) * 1000).toISOString(),
      ts_unix: now - 86400 * 10,
      media_type: 'CAROUSEL_ALBUM',
      text: `Carousel post ${i}`,
      views: 1000 + i * 100,
      likes: 50 + i * 5,
      replies: 10 + i,
      reposts: 5 + i,
      quotes: 3 + i,
      shares: 8 + i,
      metrics_updated_at: now,
    });
    insertPost(db, {
      id: `text_${i}`,
      timestamp: new Date((now - 86400 * 10) * 1000).toISOString(),
      ts_unix: now - 86400 * 10,
      media_type: 'TEXT_POST',
      text: `Text post ${i}`,
      views: 500 + i * 50,
      likes: 20 + i * 2,
      replies: 5 + i,
      reposts: 2 + i,
      quotes: 1 + i,
      shares: 3 + i,
      metrics_updated_at: now,
    });
  }

  const scorer = new ExperimentScorer({ db });
  const result = scorer.scoreAll({ minAgeHours: 0 });

  assert.ok(result.format_stats, 'should have format_stats');
  assert.ok(result.format_stats.CAROUSEL_ALBUM, 'should have CAROUSEL_ALBUM stats');
  assert.ok(result.format_stats.TEXT_POST, 'should have TEXT_POST stats');
  assert.equal(result.format_stats.CAROUSEL_ALBUM.n, 10);
  assert.equal(result.format_stats.TEXT_POST.n, 10);

  assert.ok(result.welch_carousel_vs_text, 'should have welch result');
  assert.ok(result.top_posts_by_reward, 'should have top posts');
  assert.ok(result.bandit_summary, 'should have bandit summary');
  assert.ok(result.next_recommended_arm, 'should have next arm');

  db.close();
});

test('ExperimentScorer: detects hollow reach', () => {
  const db = createTestDb();
  const now = Math.floor(Date.now() / 1000);
  
  // High views, low intent = hollow reach
  insertPost(db, {
    id: 'hollow1',
    timestamp: new Date((now - 86400 * 10) * 1000).toISOString(),
    ts_unix: now - 86400 * 10,
    media_type: 'TEXT_POST',
    text: 'Viral but hollow post',
    views: 10000,
    likes: 100,
    replies: 0,
    reposts: 0,
    quotes: 0,
    shares: 0,
    metrics_updated_at: now,
  });
  // Normal post
  insertPost(db, {
    id: 'normal1',
    timestamp: new Date((now - 86400 * 10) * 1000).toISOString(),
    ts_unix: now - 86400 * 10,
    media_type: 'TEXT_POST',
    text: 'Normal engagement post',
    views: 1000,
    likes: 50,
    replies: 10,
    reposts: 5,
    quotes: 3,
    shares: 8,
    metrics_updated_at: now,
  });

  const scorer = new ExperimentScorer({ db });
  const result = scorer.scoreAll({ minAgeHours: 0 });

  assert.ok(result.hollow_reach_penalized.length >= 1, 'should detect hollow reach');
  assert.equal(result.hollow_reach_penalized[0].id, 'hollow1');

  db.close();
});

// ── EngineRunner Tests ────────────────────────────────────────────────

test('EngineRunner: respects kill switch', () => {
  const db = createTestDb();
  process.env.THREADSIFT_ENGINE_PAUSED = '1';
  const runner = new EngineRunner({ db, dryRun: true });
  const result = runner.run({});
  assert.equal(result.status, 'paused');
  delete process.env.THREADSIFT_ENGINE_PAUSED;
  db.close();
});

test('EngineRunner: produces dry-run JSON output', () => {
  const db = createTestDb();
  const now = Math.floor(Date.now() / 1000);
  
  insertPost(db, {
    id: 'test1',
    timestamp: new Date((now - 86400 * 5) * 1000).toISOString(),
    ts_unix: now - 86400 * 5,
    media_type: 'TEXT_POST',
    text: 'Test post for engine runner',
    views: 1000,
    likes: 50,
    replies: 10,
    reposts: 5,
    quotes: 3,
    shares: 8,
    metrics_updated_at: now,
  });

  const runner = new EngineRunner({ db, dryRun: true });
  const result = runner.run({});

  assert.equal(result.status, 'ok');
  assert.equal(result.dry_run, true);
  assert.ok(result.scorer, 'should have scorer output');
  assert.ok(result.scorer.format_stats, 'should have format stats');
  assert.ok(result.generated_at, 'should have timestamp');

  db.close();
});

test('EngineRunner: validates draft file', () => {
  const db = createTestDb();
  const runner = new EngineRunner({ db, dryRun: true });
  
  // Create a temp draft file
  const tmpFile = path.join('/tmp', `threadsift_test_draft_${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, 'This is a valid draft without any issues');
  
  const result = runner.run({ draftFile: tmpFile });
  assert.ok(result.draft_validation, 'should have draft validation');
  assert.equal(result.draft_validation.ok, true);
  
  fs.unlinkSync(tmpFile);
  db.close();
});

test('EngineRunner: rejects invalid draft file', () => {
  const db = createTestDb();
  const runner = new EngineRunner({ db, dryRun: true });
  
  const tmpFile = path.join('/tmp', `threadsift_test_draft_bad_${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, 'This has an em dash — and exclamation!');
  
  const result = runner.run({ draftFile: tmpFile });
  assert.ok(result.draft_validation, 'should have draft validation');
  assert.equal(result.draft_validation.ok, false);
  assert.ok(result.draft_validation.violations.length > 0, 'should have violations');
  
  fs.unlinkSync(tmpFile);
  db.close();
});

test('EngineRunner: matches trend', () => {
  const db = createTestDb();
  const now = Math.floor(Date.now() / 1000);
  
  insertPost(db, {
    id: 'trend1',
    timestamp: new Date((now - 86400 * 5) * 1000).toISOString(),
    ts_unix: now - 86400 * 5,
    media_type: 'TEXT_POST',
    text: 'Post about artificial intelligence trends',
    views: 1000,
    likes: 50,
    replies: 10,
    reposts: 5,
    quotes: 3,
    shares: 8,
    metrics_updated_at: now,
  });

  const runner = new EngineRunner({ db, dryRun: true });
  const result = runner.run({ trend: 'artificial intelligence' });

  assert.ok(result.trend_match, 'should have trend_match');
  assert.ok(result.trend_match.oldest_receipt, 'should have oldest receipt');
  assert.equal(result.trend_match.oldest_receipt.id, 'trend1');

  db.close();
});
