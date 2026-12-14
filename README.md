**English** | [한국어](README.ko.md)

# threadsift

Zero-dependency Node.js CLI to sift real conversion signals (`replies`, `shares`, `quotes`) from vanity views on Meta Threads.

Look at the numbers honestly. Views are cheap. You can pull 700,000 views a month and still walk away with empty pockets if nobody replies, shares, or sticks around. `threadsift` talks straight to the official Threads Graph API so you can stop chasing applause, test hooks with real skin in the game, and cut losing topics before they cost you an afternoon.

![threadsift workflow](assets/threadsift-workflow.svg)

---

## How You Actually Use It

### 1. The Content Kill-Gate (Never Write Long-Form on a Hunch)

Spending three hours on a blog post or recording a YouTube walkthrough before checking if anyone cares is amateur work. Put three short lines on the table first, wait 48 hours, and let the numbers call it.

```mermaid
flowchart TD
    A["3 Short Hook Ideas (3-4 lines each)"] --> B["Post on Threads"]
    B --> C["Wait 48h & Run: threadsift media --with-metrics"]
    C --> D{"High replies + shares?"}
    D -- "Yes (Winner)" --> E["Expand into Blog Post + YouTube Demo"]
    D -- "No (0% signal)" --> F["Kill Topic — Save 3 Hours"]
```

- **The rule:** Testing three short hooks costs you ten minutes. Only the one that draws `replies` and `shares` earns a full article or video. Everything else gets folded on the spot.

---

### 2. Separate "Noise" from "Money Topics"

Raw `views` lie to your face. Broad takes and news commentary bring a crowd that watches and leaves. Specific breakdowns bring fewer eyeballs, but the right people actually stop, reply, and pass them along.

```mermaid
flowchart LR
    V["All Posts (30 Days)"] --> S["threadsift media --limit 30 --with-metrics"]
    S --> R["High Views / Low Replies -> Crowd Noise"]
    S --> C["Solid Views / High Replies + Shares -> Real Leverage"]
```

Rank your last 30 days by **replies + shares + quotes** instead of empty impressions:

```bash
threadsift media --limit 30 --with-metrics \
  | jq -r 'sort_by(-((.replies // 0) + (.shares // 0) + (.quotes // 0))) | .[:5] | .[] | "\(.views // 0) views | \(.replies // 0) replies | \(.shares // 0) shares | \(.permalink)"'
```

---

### 3. API Triage + Browser Follow-Up (Lead Radar)

Scrolling every comment thread by hand is how you burn a morning for nothing. Split the work cleanly:

1. Run `threadsift media --limit 20 --with-metrics` and grab the **top 3 posts by reply count** in one second.
2. Open only those 3 links in your browser and read who is asking real questions about their business, workflow, or setup.

---

## What Is Inside

- **Zero dependencies:** Pure Node.js (`>=18`) using native `fetch`. Nothing to break.
- **Account-level pulse (`user-insights`):** Daily `views`, `replies`, `reposts`, plus total `likes`, `quotes`, and `followers_count`.
- **Per-post signal check (`media --with-metrics`):** Pulls your recent posts and fetches `views`, `likes`, `replies`, `reposts`, `quotes`, and `shares` for each owned post (automatically skips `REPOST_FACADE` and reply rows).
- **Auto token refresh (`refresh`):** Refreshes 60-day Threads long-lived tokens automatically when fewer than 14 days remain and writes the new token back to your `.env` file (never prints secrets).

---

## Setup

1. Create a Meta App with the **Threads API** product enabled (`threads_basic`, `threads_manage_insights`).
2. Put your long-lived token in `.env` in the current directory (or export `THREADS_ACCESS_TOKEN` in your shell):

```env
THREADS_ACCESS_TOKEN=your_long_lived_token_here
THREADS_TOKEN_EXPIRES_AT=1799999999
```

*(Falls back to `~/.hermes/.env` if no local `.env` or environment variable is set.)*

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
