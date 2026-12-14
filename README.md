**English** | [한국어](README.ko.md)

# threadsift

**Built to pair with Aside Browser. Find the 3 Threads posts where real buyers are talking, then let Aside handle the browser follow-up.**

If you run a business, social media views can lie to you. A post can get 10,000 views and bring zero inquiries. Another post gets 800 views and lands you three real customer conversations.

`threadsift` pulls the numbers that actually matter—**replies, shares, and quotes**—in one second, and hands the winning post links straight to **Aside Browser** so Aside can open your logged-in Threads session, read the actual comments, check your audience geography on `threads.com/insights`, and help you follow up.

![threadsift workflow](assets/threadsift-workflow.svg)

---

## How `threadsift` + Aside Browser Work Together

The official Threads API gives you fast numbers, but it cannot see who is replying, check country/age insights, or work inside your logged-in Threads tabs. Aside Browser fills that exact gap:

```mermaid
flowchart LR
    A["threadsift (1 Second)"] -->|"Finds top 3 posts by replies & shares"| B["Aside Browser (Logged-In)"]
    B --> C["Opens those 3 threads & reads real buyer comments"]
    B --> D["Checks country & age insights on threads.com/insights"]
    B --> E["Drafts replies or turns winning hook into a blog/offer"]
```

---

## Why Business Owners Use This

### 1. Test an Idea Before You Spend Time or Money

Most business owners spend hours writing a blog post, filming a video, or building a service page—only to hear crickets. Flip the order:

```mermaid
flowchart TD
    A["Write 3 Short Ideas (3-4 lines each)"] --> B["Post Them on Threads"]
    B --> C["Wait 48 Hours & Let Aside Run threadsift"]
    C --> D{"Did real people reply or share?"}
    D -- "Yes (Winner)" --> E["Turn Into a Full Blog, Video, or Sales Offer"]
    D -- "No (Silence)" --> F["Drop It Early — Save Hours of Work"]
```

- **The rule:** Testing three short posts takes ten minutes. Only the idea that gets real replies earns your time and budget.

---

### 2. Separate "Crowd Noise" from "Customer Interest"

Views are vanity. Replies and shares are intent. A post that makes people ask *"How does this work?"* or *"Can you do this for my business?"* is worth ten times more than a viral post full of silent scrollers.

---

### 3. Spend 10 Minutes on Comments, Not All Morning

Instead of scrolling your phone through every old post, `threadsift` surfaces the **top 3 posts with the most replies** in one second, and Aside Browser opens only those three conversations for you.

---

## Copy-Paste Prompt for Aside Browser (Zero Coding)

Open **Aside Browser** and paste this directly:

> *"Use `https://github.com/anthonycho-ux/threadsift` to check my last 30 days on Threads, find the top 3 posts ranked by replies and shares, open those 3 posts in my logged-in Threads session, and tell me who is asking real questions about my business. Also check my country breakdown on threads.com/insights."*

---

## Technical Setup (For Aside Agent / Developer)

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
