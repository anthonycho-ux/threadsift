# threadsift

Zero-dependency Node.js CLI to sift real conversion signals (`replies`, `shares`, `quotes`) from vanity views on Meta Threads.

Most creators and founders optimize for impressions and end up with high monthly views and almost zero follower or customer conversion. `threadsift` pulls clean per-post metrics directly from the official Threads Graph API so you can test hooks fast, kill weak topics early, and double down on what actually drives replies and leads.

![threadsift workflow](assets/threadsift-workflow.svg)

---

## Practical Use Cases

### 1. The Content Kill-Gate (Validate Before You Write Long-Form)

Writing a full blog post or recording a YouTube walkthrough takes hours. Instead of guessing what your audience cares about, run a 48-hour hook test on Threads first.

```mermaid
flowchart TD
    A["3 Short Hook Ideas (3-4 lines each)"] --> B["Post on Threads"]
    B --> C["Wait 48h & Run: threadsift media --with-metrics"]
    C --> D{"High replies + shares?"}
    D -- "Yes (Winner)" --> E["Expand into Blog Post + YouTube Demo"]
    D -- "No (0% signal)" --> F["Kill Topic — Save 3 Hours"]
```

- **Why it works:** Testing 3 short posts costs almost nothing. Only topics with proven `replies` and `shares` earn long-form production time.

---

### 2. Separate "Reach Engines" from "Conversion Topics"

Raw `views` often mislead you. Broad hot takes or news commentary can pull thousands of views while generating zero replies or profile visits. Specific, practical breakdowns pull fewer views but trigger high reply and share density.

```mermaid
flowchart LR
    V["All Posts (30 Days)"] --> S["threadsift media --limit 30 --with-metrics"]
    S --> R["High Views / Low Replies -> Reach Only"]
    S --> C["Solid Views / High Replies + Shares -> Conversion Topic"]
```

Use `threadsift` with `jq` to rank your last 30 days by **replies + shares + quotes** instead of views:

```bash
threadsift media --limit 30 --with-metrics \
  | jq -r 'sort_by(-((.replies // 0) + (.shares // 0) + (.quotes // 0))) | .[:5] | .[] | "\(.views // 0) views | \(.replies // 0) replies | \(.shares // 0) shares | \(.permalink)"'
```

---

### 3. API Triage + Browser Follow-Up (B2B Lead Radar)

Reading every comment thread manually does not scale. Pair `threadsift` with your browser workflow:

1. Run `threadsift media --limit 20 --with-metrics` to surface the **top 3 posts by reply count** in under a second.
2. Open only those 3 permalinks in your browser to inspect who is asking questions, sharing pain points, or asking how to set up a workflow for their business.

---

## Features

- **Zero dependencies:** Pure Node.js (`>=18`) using native `fetch`.
- **Account-level insights (`user-insights`):** Daily `views`, `replies`, `reposts`, plus total `likes`, `quotes`, and `followers_count`.
- **Per-post signal metrics (`media --with-metrics`):** Pulls recent posts and fetches `views`, `likes`, `replies`, `reposts`, `quotes`, and `shares` for each owned post (automatically skipping `REPOST_FACADE` and reply rows).
- **Auto token refresh (`refresh`):** Automatically refreshes 60-day Threads long-lived tokens when fewer than 14 days remain and writes the updated token back to your `.env` file (never prints tokens).

---

## Setup

1. Create a Meta App with the **Threads API** product enabled (`threads_basic`, `threads_manage_insights`).
2. Put your long-lived token in `.env` in the current directory (or export `THREADS_ACCESS_TOKEN` in your environment):

```env
THREADS_ACCESS_TOKEN=your_long_lived_token_here
THREADS_TOKEN_EXPIRES_AT=1799999999
```

*(It also checks `~/.hermes/.env` as a fallback if no local `.env` or environment variable is set.)*

---

## Usage

Run directly with Node or link globally via `npm link`:

```bash
# Account-level daily views and follower count
node threads-api.mjs user-insights

# Recent posts with per-post views, replies, shares, and quotes
node threads-api.mjs media --limit 30 --with-metrics

# Filter posts since a Unix timestamp
node threads-api.mjs media --since 1733011200 --limit 50 --with-metrics

# Force-refresh the 60-day token
node threads-api.mjs refresh
```

Example `user-insights` output:

```json
{
 "views": {
  "total": null,
  "daily": [
   { "value": 2072, "end": "2026-12-13T08:00:00+0000" },
   { "value": 3443, "end": "2026-12-14T08:00:00+0000" }
  ]
 },
 "likes": { "total": 29, "daily": [] },
 "replies": { "total": 8, "daily": [] },
 "followers_count": { "total": 3590, "daily": [] }
}
```

If linked via `npm link`:

```bash
threadsift user-insights
threadsift media --limit 20 --with-metrics
```

## License

MIT
