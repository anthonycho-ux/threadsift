// engine/scorer.mjs — ExperimentScorer: scores posts, computes per-format stats,
// Welch t-test, hollow-reach detection, and Thompson bandit summary.
// Never mutates the DB.

import { RewardEngine, ThompsonBandit } from './reward.mjs';

export class ExperimentScorer {
  #db;
  #rewardEngine;
  #bandit;

  constructor({ db, rewardEngine, bandit } = {}) {
    this.#db = db;
    this.#rewardEngine = rewardEngine || new RewardEngine();
    this.#bandit = bandit || new ThompsonBandit();
  }

  #welchTTest(sampleA, sampleB) {
    const nA = sampleA.length;
    const nB = sampleB.length;
    if (nA < 2 || nB < 2) {
      return { t: null, df: null, significant: false, reason: 'insufficient samples' };
    }
    const meanA = sampleA.reduce((a, b) => a + b, 0) / nA;
    const meanB = sampleB.reduce((a, b) => a + b, 0) / nB;
    const varA = sampleA.reduce((a, b) => a + (b - meanA) ** 2, 0) / (nA - 1);
    const varB = sampleB.reduce((a, b) => a + (b - meanB) ** 2, 0) / (nB - 1);
    const se = Math.sqrt(varA / nA + varB / nB);
    if (se === 0) {
      return { t: 0, df: null, significant: false, reason: 'zero variance' };
    }
    const t = (meanA - meanB) / se;
    // Welch-Satterthwaite degrees of freedom
    const num = (varA / nA + varB / nB) ** 2;
    const den = ((varA / nA) ** 2) / (nA - 1) + ((varB / nB) ** 2) / (nB - 1);
    const df = num / den;
    // two-tailed p-value approximation (rough, using normal for df > 30)
    const significant = Math.abs(t) > 1.96;
    return { t: Number(t.toFixed(3)), df: Number(df.toFixed(1)), significant };
  }

  #computeFormatStats(rewards) {
    const byFormat = new Map();
    for (const r of rewards) {
      const key = r.media_type;
      if (!byFormat.has(key)) byFormat.set(key, []);
      byFormat.get(key).push(r.reward);
    }
    const stats = {};
    for (const [format, values] of byFormat.entries()) {
      const n = values.length;
      const mean = values.reduce((a, b) => a + b, 0) / n;
      const variance = n > 1 ? values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
      const sd = Math.sqrt(variance);
      const se = sd / Math.sqrt(n);
      const margin = 1.96 * se;
      stats[format] = {
        n,
        mean: Number(mean.toFixed(3)),
        sd: Number(sd.toFixed(3)),
        se: Number(se.toFixed(3)),
        ci95_lo: Number((mean - margin).toFixed(3)),
        ci95_hi: Number((mean + margin).toFixed(3)),
      };
    }
    return stats;
  }

  scoreAll({ minAgeHours = 0 } = {}) {
    const nowUnix = Math.floor(Date.now() / 1000);
    const rows = this.#db.prepare(`
      SELECT id, timestamp, ts_unix, media_type, text, permalink,
             views, likes, replies, reposts, quotes, shares, metrics_updated_at
      FROM posts
      WHERE is_reply = 0
        AND COALESCE(media_type, '') != 'REPOST_FACADE'
        AND metrics_updated_at IS NOT NULL
    `).all();

    const scored = rows.map(row => {
      const result = this.#rewardEngine.scorePost(row, nowUnix);
      return { ...row, ...result };
    });

    // Filter by minimum age
    const filtered = minAgeHours > 0
      ? scored.filter(s => s.age_hours >= minAgeHours)
      : scored;

    // Group by format and compute stats
    const formatStats = this.#computeFormatStats(filtered);

    // Welch t-test for CAROUSEL_ALBUM vs TEXT_POST
    const carousel = filtered.filter(s => s.media_type === 'CAROUSEL_ALBUM').map(s => s.reward);
    const textPost = filtered.filter(s => s.media_type === 'TEXT_POST').map(s => s.reward);
    const welchResult = this.#welchTTest(carousel, textPost);

    // Top 10 posts by reward
    const top10 = [...filtered]
      .sort((a, b) => b.reward - a.reward)
      .slice(0, 10)
      .map(s => ({
        id: s.id,
        media_type: s.media_type,
        date: s.date,
        reward: s.reward,
        views: s.views,
        replies: s.replies,
        shares: s.shares,
        quotes: s.quotes,
        likes: s.likes,
        permalink: s.permalink,
        snippet: s.snippet,
      }));

    // Hollow-reach penalized posts
    const hollowPenalized = filtered
      .filter(s => s.hollow_penalty)
      .map(s => ({
        id: s.id,
        media_type: s.media_type,
        date: s.date,
        reward: s.reward,
        views: s.views,
        intent_count: (s.replies + s.shares + s.quotes),
        permalink: s.permalink,
        snippet: s.snippet,
      }));

    // Thompson bandit: arm = media_type
    for (const s of filtered) {
      this.#bandit.update(s.media_type, s.reward, s.delay_weight);
    }
    const banditSummary = this.#bandit.getSummary();

    // Recommend next arm
    const candidateArms = [...new Set(filtered.map(s => s.media_type))];
    const nextArm = this.#bandit.recommendNext(candidateArms);

    return {
      total_scored: filtered.length,
      format_stats: formatStats,
      welch_carousel_vs_text: welchResult,
      top_posts_by_reward: top10,
      hollow_reach_penalized: hollowPenalized,
      bandit_summary: banditSummary,
      next_recommended_arm: nextArm,
      generated_at: new Date().toISOString(),
    };
  }

  nextRecommendedArm() {
    return this.#bandit.recommendNext();
  }
}
