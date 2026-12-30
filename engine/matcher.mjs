// engine/matcher.mjs — ReceiptMatcher: find posts matching a trend/query
// Read-only; no write locks. Returns oldest receipt, highest-intent post, top matches.

export class ReceiptMatcher {
  #db;

  constructor({ db }) {
    this.#db = db;
  }

  #tokenize(query) {
    // Split on non-alphanumeric/non-Korean chars, keep Korean & English words
    return String(query || '')
      .split(/[\s,.;:!?()\[\]{}"'«»“”‘’…—–\/\\|@#$%^&*+=~`<>]+/)
      .map(w => w.trim().toLowerCase())
      .filter(w => w.length >= 2);
  }

  #scorePost(post, keywords) {
    const text = String(post.text || '').toLowerCase();
    let keywordHits = 0;
    for (const kw of keywords) {
      if (text.includes(kw)) keywordHits++;
    }
    // Intent = replies + shares + quotes + reposts (higher = more intent)
    const intent =
      (Number(post.replies) || 0) +
      (Number(post.shares) || 0) +
      (Number(post.quotes) || 0) +
      (Number(post.reposts) || 0);
    return { keywordHits, intent, score: keywordHits * 10 + intent };
  }

  matchTrend(query, { limit = 3 } = {}) {
    const keywords = this.#tokenize(query);
    if (keywords.length === 0) {
      return { oldest_receipt: null, highest_intent: null, top_matches: [] };
    }

    // Fetch all original non-reply non-repost posts
    const rows = this.#db.prepare(`
      SELECT id, timestamp, ts_unix, media_type, text, permalink,
             views, likes, replies, reposts, quotes, shares
      FROM posts
      WHERE is_reply = 0
        AND COALESCE(media_type, '') != 'REPOST_FACADE'
        AND text IS NOT NULL
        AND text != ''
      ORDER BY ts_unix ASC
    `).all();

    const scored = rows.map(post => {
      const s = this.#scorePost(post, keywords);
      return { ...post, ...s };
    });

    // Filter to posts with at least 1 keyword hit
    const matched = scored.filter(p => p.keywordHits > 0);

    // Oldest receipt = earliest matching post
    const oldestReceipt = matched.length > 0 ? matched[0] : null;

    // Highest intent = matching post with highest intent score
    const highestIntent = matched.length > 0
      ? matched.reduce((best, p) => (p.intent > best.intent ? p : best), matched[0])
      : null;

    // Top matches ranked by score (keyword hits + intent)
    const topMatches = [...matched]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(p => ({
        id: p.id,
        timestamp: p.timestamp,
        media_type: p.media_type,
        text: String(p.text || '').slice(0, 200),
        permalink: p.permalink,
        views: p.views,
        likes: p.likes,
        replies: p.replies,
        reposts: p.reposts,
        quotes: p.quotes,
        shares: p.shares,
        keyword_hits: p.keywordHits,
        intent: p.intent,
        score: p.score,
      }));

    return {
      oldest_receipt: oldestReceipt ? {
        id: oldestReceipt.id,
        timestamp: oldestReceipt.timestamp,
        media_type: oldestReceipt.media_type,
        text: String(oldestReceipt.text || '').slice(0, 200),
        permalink: oldestReceipt.permalink,
        views: oldestReceipt.views,
        likes: oldestReceipt.likes,
        replies: oldestReceipt.replies,
        reposts: oldestReceipt.reposts,
        quotes: oldestReceipt.quotes,
        shares: oldestReceipt.shares,
        keyword_hits: oldestReceipt.keywordHits,
        intent: oldestReceipt.intent,
        score: oldestReceipt.score,
      } : null,
      highest_intent: highestIntent ? {
        id: highestIntent.id,
        timestamp: highestIntent.timestamp,
        media_type: highestIntent.media_type,
        text: String(highestIntent.text || '').slice(0, 200),
        permalink: highestIntent.permalink,
        views: highestIntent.views,
        likes: highestIntent.likes,
        replies: highestIntent.replies,
        reposts: highestIntent.reposts,
        quotes: highestIntent.quotes,
        shares: highestIntent.shares,
        keyword_hits: highestIntent.keywordHits,
        intent: highestIntent.intent,
        score: highestIntent.score,
      } : null,
      top_matches: topMatches,
    };
  }
}
