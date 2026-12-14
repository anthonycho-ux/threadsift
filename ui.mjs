import http from 'node:http';
import { openDb, getStats, resolveDbPath } from './db.mjs';

const PORT = Number(process.env.THREADSIFT_PORT || 4310);
const HOST = process.env.THREADSIFT_HOST || '127.0.0.1';

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>threadsift — Posts Viewer</title>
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
  .sub { color: #6b7280; margin: 0 0 18px 0; font-size: 13px; }
  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    padding: 12px 14px;
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    margin-bottom: 16px;
    background: #fafafa;
  }
  .stat strong { font-size: 15px; margin-right: 4px; }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 14px;
    align-items: center;
  }
  input, select, button {
    font: inherit;
    padding: 7px 10px;
    border: 1px solid #d1d5db;
    border-radius: 5px;
    background: #fff;
    color: #111827;
  }
  input[type="search"] { flex: 1; min-width: 240px; }
  button { cursor: pointer; }
  button:hover { background: #f3f4f6; }
  button:disabled { opacity: 0.45; cursor: default; }
  table {
    width: 100%;
    border-collapse: collapse;
    border: 1px solid #e5e7eb;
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
  td.type { white-space: nowrap; width: 110px; color: #4b5563; font-size: 12px; }
  td.text { white-space: pre-wrap; word-break: break-word; }
  td.num { white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; color: #4b5563; width: 70px; }
  td.link { white-space: nowrap; width: 56px; }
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
</style>
</head>
<body>
<div class="wrap">
  <h1>threadsift</h1>
  <p class="sub" id="dbPath">Loading...</p>

  <div class="stats" id="statsBar"></div>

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
</div>

<script>
const state = { page: 1, limit: 50, total: 0 };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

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

loadStats();
loadPosts();
</script>
</body>
</html>`;

export function startUiServer(port = PORT, host = HOST) {
  const db = openDb();
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    if (u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(HTML);
      return;
    }
    if (u.pathname === '/api/stats') {
      const out = getStats(db);
      out.db_path = resolveDbPath();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out));
      return;
    }
    if (u.pathname === '/api/posts') {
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

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ total, page, limit, rows }));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(port, host, () => {
    console.log(`threadsift UI running at http://${host}:${port}`);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startUiServer();
}
