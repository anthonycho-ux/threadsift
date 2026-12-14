# threadsift

Zero-dependency Node.js CLI to sift real conversion signals (`replies`, `shares`, `quotes`) from vanity views on Meta Threads.

Built to solve a common creator and founder problem: high monthly views with thin follower or customer conversion. Instead of chasing raw impressions, `threadsift` pulls per-post metrics directly from the official Threads Graph API so you can run falsifiable hook tests and kill-gates before investing hours in long-form content.

## Features

- **Zero dependencies**: Pure Node.js (`>=18`) using native `fetch`.
- **Account-level insights (`user-insights`)**: Daily views, replies, reposts, plus total likes, quotes, and follower count.
- **Per-post signal metrics (`media --with-metrics`)**: Pulls your recent posts and fetches `views`, `likes`, `replies`, `reposts`, `quotes`, and `shares` for each owned post (automatically skipping `REPOST_FACADE` and reply rows).
- **Auto token refresh (`refresh`)**: Automatically refreshes 60-day Threads long-lived tokens when fewer than 14 days remain and writes the updated token back to your `.env` file (never prints tokens).

## Setup

1. Create a Meta App with the **Threads API** product enabled (`threads_basic`, `threads_manage_insights`).
2. Put your long-lived token in `.env` in the current directory (or export `THREADS_ACCESS_TOKEN` in your environment):

```env
THREADS_ACCESS_TOKEN=your_long_lived_token_here
THREADS_TOKEN_EXPIRES_AT=1799999999
```

*(It also checks `~/.hermes/.env` as a fallback if no local `.env` or environment variable is set.)*

## Usage

Run directly with Node or install globally via `npm link`:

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

If linked via `npm link`:

```bash
threadsift user-insights
threadsift media --limit 20 --with-metrics
```

## License

MIT
