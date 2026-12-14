**English** | [한국어](README.ko.md)

# threadsift

**Stop guessing what your customers care about. See which posts bring real buyers, not just empty views.**

If you run a business, social media views can lie to you. A post can get 10,000 views and bring zero inquiries. Another post gets 800 views and lands you three real customer conversations.

`threadsift` is a simple tool that checks your Meta Threads account and pulls out the numbers that actually matter for a business: **replies, shares, and quotes**. You do not need to be technical to use it—just hand this page to your AI assistant or developer and ask them to run it for you.

![threadsift workflow](assets/threadsift-workflow.svg)

---

## Why Business Owners Use This

### 1. Test an Idea Before You Spend Time or Money

Most business owners spend hours writing a blog post, filming a video, or building a new service page—only to hear crickets. Flip the order:

```mermaid
flowchart TD
    A["Write 3 Short Ideas (3-4 lines each)"] --> B["Post Them on Threads"]
    B --> C["Wait 48 Hours & Check with threadsift"]
    C --> D{"Did real people reply or share?"}
    D -- "Yes (Winner)" --> E["Turn Into a Full Blog, Video, or Sales Offer"]
    D -- "No (Silence)" --> F["Drop It Early — Save Hours of Work"]
```

- **The rule:** Testing three short posts takes ten minutes. Only the idea that gets real replies earns your time and budget.

---

### 2. Separate "Crowd Noise" from "Customer Interest"

Views are vanity. Replies and shares are intent. A post that makes people ask *"How does this work?"* or *"Can you do this for my business?"* is worth ten times more than a viral post full of silent scrollers.

```mermaid
flowchart LR
    V["Your Last 30 Days of Posts"] --> S["threadsift Sorts by Replies + Shares"]
    S --> R["High Views / 0 Replies -> Entertainment Only"]
    S --> C["High Replies + Shares -> Real Customer Demand"]
```

---

### 3. Spend 10 Minutes on Comments, Not All Morning

Instead of scrolling your phone through every old post to see who asked a question, `threadsift` surfaces the **top 3 posts with the most replies** in one second. You open only those three conversations and follow up with real prospects.

---

## How to Use It Without Touching Code

You do not have to type commands yourself. Copy this repository link and tell your AI assistant (or developer):

> *"Set up `threadsift` with my Threads token, then show me my top 5 posts from the last 30 days ranked by replies and shares."*

---

## Technical Setup (For Your Developer or AI Assistant)

- **Zero dependencies:** Pure Node.js (`>=18`) using native `fetch`.
- **Account summary (`user-insights`):** Daily views, replies, reposts, plus total likes, quotes, and follower count.
- **Per-post metrics (`media --with-metrics`):** Fetches `views`, `likes`, `replies`, `reposts`, `quotes`, and `shares` for each owned post (skips reposts and replies).
- **Auto token refresh (`refresh`):** Refreshes 60-day Threads long-lived tokens automatically when fewer than 14 days remain.

### 1. Add your Threads API token

Create a Meta App with the **Threads API** product enabled (`threads_basic`, `threads_manage_insights`), then save your token in `.env` (or export `THREADS_ACCESS_TOKEN`):

```env
THREADS_ACCESS_TOKEN=your_long_lived_token_here
THREADS_TOKEN_EXPIRES_AT=1799999999
```

*(Falls back to `~/.hermes/.env` if no local `.env` or environment variable is set.)*

### 2. Run commands

```bash
# Daily views and total follower count
node threads-api.mjs user-insights

# Last 30 posts with views, replies, shares, and quotes
node threads-api.mjs media --limit 30 --with-metrics

# Top 5 posts ranked by replies + shares + quotes (requires jq)
node threads-api.mjs media --limit 30 --with-metrics \
  | jq -r 'sort_by(-((.replies // 0) + (.shares // 0) + (.quotes // 0))) | .[:5] | .[] | "\(.views // 0) views | \(.replies // 0) replies | \(.shares // 0) shares | \(.permalink)"'

# Refresh the 60-day token manually
node threads-api.mjs refresh
```

## License

MIT
