import http from 'node:http';
import { openDb, getStats, resolveDbPath, enqueueDraft, listQueue, updateQueueStatus } from './db.mjs';
import { DraftGate } from './engine/gate.mjs';
import { ReceiptMatcher } from './engine/matcher.mjs';
import { ExperimentScorer } from './engine/scorer.mjs';
import { RewardEngine, ThompsonBandit } from './engine/reward.mjs';

const PORT = Number(process.env.THREADSIFT_PORT || 4310);
const HOST = process.env.THREADSIFT_HOST || '127.0.0.1';

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>threadsift — Posts, Lab & Queue</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 24px;
    background: #ffffff;
    color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 14px;
    line-height: 1.5;
  }
  .wrap { max-width: 1120px; margin: 0 auto; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px 0; }
  h2 { font-size: 15px; font-weight: 600; margin: 18px 0 8px 0; }
  .sub { color: #6b7280; margin: 0 0 18px 0; font-size: 13px; }
  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    padding: 12px 14px;
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    margin-bottom: 14px;
    background: #fafafa;
  }
  .stat strong { font-size: 15px; margin-right: 4px; }
  .tabs { display: flex; gap: 6px; margin-bottom: 16px; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px; }
  .tabs button.active { background: #111827; color: #ffffff; border-color: #111827; }
  .panel.hidden { display: none; }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 14px;
    align-items: center;
  }
  input, select, button, textarea {
    font: inherit;
    padding: 7px 10px;
    border: 1px solid #d1d5db;
    border-radius: 5px;
    background: #fff;
    color: #111827;
  }
  input[type="search"], input[type="text"] { flex: 1; min-width: 220px; }
  textarea { width: 100%; min-height: 110px; resize: vertical; }
  button { cursor: pointer; }
  button:hover { background: #f3f4f6; }
  .tabs button.active:hover { background: #1f2937; }
  button:disabled { opacity: 0.45; cursor: default; }
  .card {
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    padding: 12px 14px;
    background: #fafafa;
    margin-bottom: 12px;
  }
  .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
  table {
    width: 100%;
    border-collapse: collapse;
    border: 1px solid #e5e7eb;
    margin-bottom: 12px;
  }
  th, td {
    text-align: left;
    padding: 9px 10px;
    border-bottom: 1px solid #e5e7eb;
    vertical-align: top;
  }
  th {
    background: #fafafa;
    font-weight: 600;
    font-size: 12px;
    color: #374151;
  }
  td.date { white-space: nowrap; color: #4b5563; width: 100px; font-variant-numeric: tabular-nums; }
  td.type { white-space: nowrap; width: 120px; color: #4b5563; font-size: 12px; }
  td.text { white-space: pre-wrap; word-break: break-word; }
  td.num { white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; color: #4b5563; width: 76px; }
  td.link { white-space: nowrap; width: 60px; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; border: 1px solid #d1d5db; background: #fff; }
  .ok { color: #065f46; border-color: #6ee7b7; background: #ecfdf5; }
  .bad { color: #991b1b; border-color: #fca5a5; background: #fef2f2; }
  a { color: #2563eb; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .pager {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 12px;
    color: #4b5563;
    font-size: 13px;
  }
  pre.brief {
    background: #f9fafb;
    border: 1px solid #e5e7eb;
    border-radius: 5px;
    padding: 10px;
    font-size: 12px;
    white-space: pre-wrap;
    margin: 8px 0 0 0;
  }
</style>
</head>
<body>
<div class="wrap">
  <h1>threadsift</h1>
  <p class="sub" id="dbPath">Loading...</p>

  <div class="stats" id="statsBar"></div>

  <div class="tabs">
    <button type="button" data-tab="posts" class="active">Posts</button>
    <button type="button" data-tab="lab">Lab (Scorecard &amp; Matcher)</button>
    <button type="button" data-tab="queue">Queue (Aside Gate)</button>
  </div>

  <!-- TAB 1: POSTS -->
  <section id="panel-posts" class="panel">
    <div class="controls">
      <input id="q" type="search" placeholder="Search posts (e.g. Calgary, AI, Aside, Sovin, 법인)..." />
      <select id="typeFilter">
        <option value="all">All types</option>
        <option value="originals">Originals only</option>
        <option value="TEXT_POST">Text posts</option>
        <option value="VIDEO">Video</option>
        <option value="CAROUSEL_ALBUM">Carousel</option>
        <option value="IMAGE">Image</option>
        <option value="REPOST_FACADE">Reposts</option>
      </select>
      <select id="monthFilter">
        <option value="">All months</option>
      </select>
      <button id="resetBtn" type="button">Reset</button>
    </div>

    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Type</th>
          <th>Content</th>
          <th style="text-align:right">Views</th>
          <th style="text-align:right">Replies</th>
          <th style="text-align:right">Shares</th>
          <th>Link</th>
        </tr>
      </thead>
      <tbody id="rows"></tbody>
    </table>

    <div class="pager">
      <span id="countInfo"></span>
      <div>
        <button id="prevBtn" type="button">Prev</button>
        <span id="pageInfo" style="margin: 0 8px;"></span>
        <button id="nextBtn" type="button">Next</button>
      </div>
    </div>
  </section>

  <!-- TAB 2: LAB -->
  <section id="panel-lab" class="panel hidden">
    <div class="controls">
      <span id="labSummary" style="color:#4b5563;font-size:13px;">Click Refresh Scorecard to load reward &amp; bandit stats.</span>
      <button id="refreshScorecardBtn" type="button">Refresh Scorecard</button>
    </div>
    <div class="grid2">
      <div class="card" id="banditCard"><strong>Thompson Bandit Next Arm</strong><p style="margin:6px 0 0 0;color:#6b7280;">Loading...</p></div>
      <div class="card" id="welchCard"><strong>CAROUSEL vs TEXT (Welch t-test)</strong><p style="margin:6px 0 0 0;color:#6b7280;">Loading...</p></div>
    </div>
    <h2>Format Reward Stats (95% CI)</h2>
    <table>
      <thead><tr><th>Format</th><th style="text-align:right">n</th><th style="text-align:right">Mean Reward</th><th style="text-align:right">CI 95% Lo</th><th style="text-align:right">CI 95% Hi</th></tr></thead>
      <tbody id="formatRows"></tbody>
    </table>
    <h2>Top Posts by Composite Reward</h2>
    <table>
      <thead><tr><th>Date</th><th>Format</th><th>Post</th><th style="text-align:right">Views</th><th style="text-align:right">Replies</th><th style="text-align:right">Shares</th><th style="text-align:right">Reward</th></tr></thead>
      <tbody id="topRewardRows"></tbody>
    </table>

    <h2>2-Year Receipt Matcher</h2>
    <div class="controls">
      <input id="matchQuery" type="text" placeholder="Trend topic (e.g. AI 보안 에이전트, polymarket, automation)..." />
      <button id="matchBtn" type="button">Find Receipts</button>
    </div>
    <div id="matchResults"></div>
  </section>

  <!-- TAB 3: QUEUE -->
  <section id="panel-queue" class="panel hidden">
    <div class="card">
      <p style="margin:0 0 8px 0;font-size:13px;color:#4b5563;">Drafts are checked against <code>aside-social-gate</code> rules (&le;500 chars, no dashes, quotes, ellipses, exclamation marks, or AI-slop words). Nothing auto-publishes; approving generates an Aside (Sol) handoff brief.</p>
      <div class="controls">
        <input id="queueArm" type="text" placeholder="Arm (e.g. CAROUSEL_ALBUM | security)" />
        <input id="queueTrend" type="text" placeholder="Trend / receipt query (optional)" />
      </div>
      <textarea id="queueText" placeholder="Write or paste Threads draft text (max 500 chars)..."></textarea>
      <div class="controls" style="margin-top:8px;margin-bottom:0;">
        <button id="checkGateBtn" type="button">Check Gate</button>
        <button id="enqueueBtn" type="button">Enqueue Draft</button>
        <span id="gateStatus" style="font-size:13px;"></span>
      </div>
    </div>

    <h2>Draft Queue</h2>
    <table>
      <thead><tr><th>ID</th><th>Arm</th><th>Draft</th><th>Gate</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody id="queueRows"></tbody>
    </table>
    <div id="asideBriefBox"></div>
  </section>
</div>

<script>
const state = { page: 1, limit: 50, total: 0, labLoaded: false };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// Tabs
document.querySelectorAll('.tabs button').forEach(btn => {
  btn.addEventListener('click', () => {
    const t = btn.dataset.tab;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('hidden', p.id !== 'panel-' + t));
    if (t === 'lab' && !state.labLoaded) loadScorecard();
    if (t === 'queue') loadQueue();
  });
});

async function loadStats() {
  const r = await fetch('/api/stats');
  const s = await r.json();
  document.getElementById('dbPath').textContent = s.db_path + ' (' + (s.oldest || '').slice(0,10) + ' to ' + (s.newest || '').slice(0,10) + ')';
  document.getElementById('statsBar').innerHTML =
    '<div class="stat"><strong>' + Number(s.total_posts || 0).toLocaleString() + '</strong> Total</div>' +
    '<div class="stat"><strong>' + Number(s.originals || 0).toLocaleString() + '</strong> Originals</div>' +
    '<div class="stat"><strong>' + Number(s.reposts || 0).toLocaleString() + '</strong> Reposts</div>';

  const mf = document.getElementById('monthFilter');
  for (const m of s.recent_months || []) {
    const opt = document.createElement('option');
    opt.value = m.month;
    opt.textContent = m.month + ' (' + m.total + ')';
    mf.appendChild(opt);
  }
}

async function loadPosts() {
  const q = document.getElementById('q').value.trim();
  const type = document.getElementById('typeFilter').value;
  const month = document.getElementById('monthFilter').value;
  const params = new URLSearchParams({ page: state.page, limit: state.limit, q, type, month });
  const r = await fetch('/api/posts?' + params.toString());
  const data = await r.json();
  state.total = data.total;

  const tbody = document.getElementById('rows');
  if (!data.rows.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="color:#6b7280;text-align:center;padding:24px;">No matching posts.</td></tr>';
  } else {
    tbody.innerHTML = data.rows.map(row => {
      const t = row.media_type === 'REPOST_FACADE' ? 'REPOST' : (row.media_type || '');
      const link = row.permalink ? '<a href="' + esc(row.permalink) + '" target="_blank" rel="noopener">Open</a>' : '';
      return '<tr>' +
        '<td class="date">' + esc((row.timestamp || '').slice(0, 10)) + '</td>' +
        '<td class="type">' + esc(t) + '</td>' +
        '<td class="text">' + esc(row.text || '(repost / no text)') + '</td>' +
        '<td class="num">' + (row.views ?? '-') + '</td>' +
        '<td class="num">' + (row.replies ?? '-') + '</td>' +
        '<td class="num">' + (row.shares ?? '-') + '</td>' +
        '<td class="link">' + link + '</td>' +
      '</tr>';
    }).join('');
  }

  const maxPage = Math.max(1, Math.ceil(state.total / state.limit));
  document.getElementById('countInfo').textContent = state.total.toLocaleString() + ' matching posts';
  document.getElementById('pageInfo').textContent = 'Page ' + state.page + ' / ' + maxPage;
  document.getElementById('prevBtn').disabled = state.page <= 1;
  document.getElementById('nextBtn').disabled = state.page >= maxPage;
}

async function loadScorecard() {
  state.labLoaded = true;
  const r = await fetch('/api/scorecard');
  const s = await r.json();
  document.getElementById('labSummary').textContent = 'Scored ' + s.total_scored.toLocaleString() + ' measured posts (hollow-reach penalized: ' + (s.hollow_reach_penalized || []).length + ').';
  const rec = s.next_recommended_arm || {};
  document.getElementById('banditCard').innerHTML =
    '<strong>Thompson Bandit Next Arm</strong>' +
    '<div style="font-size:18px;font-weight:600;margin-top:6px;">' + esc(rec.arm || 'n/a') + '</div>' +
    '<div style="font-size:12px;color:#4b5563;margin-top:4px;">Sample: ' + (rec.sample ?? '-') + ' | Mean: ' + (rec.mean ?? '-') + ' | SE: ' + (rec.std_err ?? '-') + '</div>';
  const w = s.welch_carousel_vs_text || {};
  document.getElementById('welchCard').innerHTML =
    '<strong>CAROUSEL vs TEXT (Welch t-test)</strong>' +
    '<div style="font-size:18px;font-weight:600;margin-top:6px;">t = ' + (w.t ?? '-') + ' <span class="badge ' + (w.significant ? 'ok' : '') + '">' + (w.significant ? 'significant' : 'not sig') + '</span></div>' +
    '<div style="font-size:12px;color:#4b5563;margin-top:4px;">df = ' + (w.df ?? '-') + '</div>';

  const fmtRows = Object.entries(s.format_stats || {}).map(([fmt, st]) =>
    '<tr><td class="type">' + esc(fmt) + '</td><td class="num">' + st.n + '</td><td class="num">' + st.mean + '</td><td class="num">' + st.ci95_lo + '</td><td class="num">' + st.ci95_hi + '</td></tr>'
  ).join('');
  document.getElementById('formatRows').innerHTML = fmtRows;

  document.getElementById('topRewardRows').innerHTML = (s.top_posts_by_reward || []).map(p =>
    '<tr>' +
      '<td class="date">' + esc(p.date) + '</td>' +
      '<td class="type">' + esc(p.media_type) + '</td>' +
      '<td class="text">' + (p.permalink ? '<a href="' + esc(p.permalink) + '" target="_blank" rel="noopener">' + esc(p.snippet) + '</a>' : esc(p.snippet)) + '</td>' +
      '<td class="num">' + Number(p.views || 0).toLocaleString() + '</td>' +
      '<td class="num">' + (p.replies ?? 0) + '</td>' +
      '<td class="num">' + (p.shares ?? 0) + '</td>' +
      '<td class="num"><strong>' + p.reward + '</strong></td>' +
    '</tr>'
  ).join('');
}

async function runMatch() {
  const q = document.getElementById('matchQuery').value.trim();
  if (!q) return;
  const r = await fetch('/api/match?q=' + encodeURIComponent(q) + '&limit=3');
  const m = await r.json();
  const box = (title, p) => p
    ? '<div class="card"><strong>' + title + ' (' + esc((p.timestamp || '').slice(0,10)) + ' · ' + esc(p.media_type) + ')</strong>' +
      '<div style="margin-top:4px;white-space:pre-wrap;">' + esc((p.text || '').slice(0, 260)) + '</div>' +
      '<div style="margin-top:6px;font-size:12px;color:#4b5563;">Hits: ' + (p.keyword_hits ?? 0) + ' | Intent: ' + (p.intent ?? 0) + (p.permalink ? ' | <a href="' + esc(p.permalink) + '" target="_blank" rel="noopener">Open post</a>' : '') + '</div></div>'
    : '';
  document.getElementById('matchResults').innerHTML =
    '<div class="grid2">' +
      box('Oldest Receipt', m.oldest_receipt) +
      box('Highest Intent Match', m.highest_intent) +
    '</div>' +
    (m.top_matches || []).map((p, i) => box('Match #' + (i + 1), p)).join('');
}

async function checkGate() {
  const text = document.getElementById('queueText').value;
  const r = await fetch('/api/gate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  const res = await r.json();
  const el = document.getElementById('gateStatus');
  if (res.ok) {
    el.innerHTML = '<span class="badge ok">PASS</span> ' + res.chars + ' / 500 chars';
  } else {
    el.innerHTML = '<span class="badge bad">FAIL</span> ' + res.chars + ' chars — ' + esc((res.violations || []).join(', '));
  }
  return res;
}

async function enqueue() {
  const text = document.getElementById('queueText').value;
  const arm = document.getElementById('queueArm').value.trim();
  const trend_query = document.getElementById('queueTrend').value.trim();
  const r = await fetch('/api/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'enqueue', arm, trend_query, text })
  });
  const res = await r.json();
  if (res.error) {
    document.getElementById('gateStatus').innerHTML = '<span class="badge bad">ERROR</span> ' + esc(res.error);
    return;
  }
  document.getElementById('queueText').value = '';
  document.getElementById('gateStatus').innerHTML = '<span class="badge ok">QUEUED</span> #' + res.item.id;
  loadQueue();
}

async function setQueueStatus(id, status) {
  const r = await fetch('/api/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'status', id, status })
  });
  const res = await r.json();
  if (res.aside_brief) {
    document.getElementById('asideBriefBox').innerHTML =
      '<div class="card"><strong>Aside (Sol) Handoff Brief — Confirm manually inside Aside before publishing</strong>' +
      '<pre class="brief">' + esc(res.aside_brief) + '</pre></div>';
  }
  loadQueue();
}

async function loadQueue() {
  const r = await fetch('/api/queue');
  const data = await r.json();
  const tbody = document.getElementById('queueRows');
  if (!data.items.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="color:#6b7280;text-align:center;padding:18px;">Queue is empty.</td></tr>';
    return;
  }
  tbody.innerHTML = data.items.map(it =>
    '<tr>' +
      '<td class="num" style="width:44px;">#' + it.id + '</td>' +
      '<td class="type">' + esc(it.arm || '-') + '</td>' +
      '<td class="text">' + esc(it.text) + '</td>' +
      '<td class="type"><span class="badge ' + (it.gate_ok ? 'ok' : 'bad') + '">' + (it.gate_ok ? 'PASS' : 'FAIL') + '</span></td>' +
      '<td class="type">' + esc(it.status) + '</td>' +
      '<td class="type" style="white-space:nowrap;">' +
        '<button type="button" data-act="approve" data-id="' + it.id + '">Approve for Aside</button> ' +
        '<button type="button" data-act="reject" data-id="' + it.id + '">Reject</button>' +
      '</td>' +
    '</tr>'
  ).join('');
  tbody.querySelectorAll('button[data-act]').forEach(b => {
    b.addEventListener('click', () => setQueueStatus(b.dataset.id, b.dataset.act === 'approve' ? 'approved_for_aside' : 'rejected'));
  });
}

let timer = null;
document.getElementById('q').addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => { state.page = 1; loadPosts(); }, 180);
});
document.getElementById('typeFilter').addEventListener('change', () => { state.page = 1; loadPosts(); });
document.getElementById('monthFilter').addEventListener('change', () => { state.page = 1; loadPosts(); });
document.getElementById('resetBtn').addEventListener('click', () => {
  document.getElementById('q').value = '';
  document.getElementById('typeFilter').value = 'all';
  document.getElementById('monthFilter').value = '';
  state.page = 1;
  loadPosts();
});
document.getElementById('prevBtn').addEventListener('click', () => { if (state.page > 1) { state.page--; loadPosts(); } });
document.getElementById('nextBtn').addEventListener('click', () => { state.page++; loadPosts(); });
document.getElementById('refreshScorecardBtn').addEventListener('click', loadScorecard);
document.getElementById('matchBtn').addEventListener('click', runMatch);
document.getElementById('checkGateBtn').addEventListener('click', checkGate);
document.getElementById('enqueueBtn').addEventListener('click', enqueue);

loadStats();
loadPosts();
</script>
</body>
</html>`;

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) {
        reject(new Error('payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

export function startUiServer(port = PORT, host = HOST) {
  const db = openDb();
  const gate = new DraftGate();
  const matcher = new ReceiptMatcher({ db });

  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, `http://127.0.0.1:${port}`);

      if (u.pathname === '/' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(HTML);
        return;
      }

      if (u.pathname === '/api/stats' && req.method === 'GET') {
        const out = getStats(db);
        out.db_path = resolveDbPath();
        sendJson(res, 200, out);
        return;
      }

      if (u.pathname === '/api/posts' && req.method === 'GET') {
        const page = Math.max(1, Number(u.searchParams.get('page') || 1));
        const limit = Math.min(200, Math.max(1, Number(u.searchParams.get('limit') || 50)));
        const q = (u.searchParams.get('q') || '').trim();
        const type = u.searchParams.get('type') || 'all';
        const month = (u.searchParams.get('month') || '').trim();

        const where = [];
        const args = [];
        if (q) {
          where.push('text LIKE ?');
          args.push(`%${q}%`);
        }
        if (type === 'originals') {
          where.push("is_reply = 0 AND COALESCE(media_type, '') != 'REPOST_FACADE'");
        } else if (type !== 'all') {
          where.push('media_type = ?');
          args.push(type);
        }
        if (month) {
          where.push('substr(timestamp, 1, 7) = ?');
          args.push(month);
        }

        const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
        const total = db.prepare(`SELECT COUNT(*) AS c FROM posts ${clause}`).get(...args).c;
        const rows = db.prepare(`
          SELECT id, timestamp, media_type, text, permalink, views, replies, shares, quotes, likes
          FROM posts ${clause}
          ORDER BY ts_unix DESC
          LIMIT ? OFFSET ?
        `).all(...args, limit, (page - 1) * limit);

        sendJson(res, 200, { total, page, limit, rows });
        return;
      }

      if (u.pathname === '/api/scorecard' && req.method === 'GET') {
        const minAgeHours = Math.max(0, Number(u.searchParams.get('minAgeHours') || 0));
        const scorer = new ExperimentScorer({
          db,
          rewardEngine: new RewardEngine(),
          bandit: new ThompsonBandit(),
        });
        sendJson(res, 200, scorer.scoreAll({ minAgeHours }));
        return;
      }

      if (u.pathname === '/api/match' && req.method === 'GET') {
        const q = (u.searchParams.get('q') || '').trim();
        const limit = Math.min(10, Math.max(1, Number(u.searchParams.get('limit') || 3)));
        if (!q) {
          sendJson(res, 400, { error: 'query parameter q is required' });
          return;
        }
        sendJson(res, 200, matcher.matchTrend(q, { limit }));
        return;
      }

      if (u.pathname === '/api/gate' && req.method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(res, 200, gate.check(String(body.text || '')));
        return;
      }

      if (u.pathname === '/api/queue' && req.method === 'GET') {
        sendJson(res, 200, { items: listQueue(db) });
        return;
      }

      if (u.pathname === '/api/queue' && req.method === 'POST') {
        const body = await readJsonBody(req);
        if (body.action === 'status') {
          const item = updateQueueStatus(db, body.id, body.status);
          const out = { item };
          if (item && item.status === 'approved_for_aside') {
            out.aside_brief =
              `Threads draft #${item.id} (${item.arm || 'general'})\n` +
              `Publish gate: aside-social-gate (WAIT FOR ANTHONY CONFIRMATION IN ASIDE BEFORE PUBLISHING)\n\n` +
              item.text;
          }
          sendJson(res, 200, out);
          return;
        }
        const text = String(body.text || '');
        const check = gate.check(text);
        if (!text.trim()) {
          sendJson(res, 400, { error: 'draft text is required' });
          return;
        }
        const item = enqueueDraft(db, {
          arm: body.arm || null,
          trend_query: body.trend_query || null,
          text,
          gate_ok: check.ok,
        });
        sendJson(res, 201, { item, gate: check });
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });

  server.listen(port, host, () => {
    console.log(`threadsift UI running at http://${host}:${port}`);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startUiServer();
}
