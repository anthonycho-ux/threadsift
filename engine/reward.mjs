// engine/reward.mjs — Research-backed multi-objective reward function +
// delay-aware contextual Thompson Sampling bandit for threadsift.
//
// Grounded in:
//   1. Anti-Goodhart intent weighting (shares/quotes/replies/clicks > vanity views)
//   2. Delayed-feedback confidence weighting w(tau) = 1 - exp(-tau / 24h)
//   3. Schmidhuber compression progress (intrinsic curiosity reward for model improvement)
//   4. Thompson Sampling with exponential forgetting for non-stationary audience taste

import zlib from 'node:zlib';

const DEFAULT_WEIGHTS = Object.freeze({
  link_clicks: 6.0,
  shares: 4.0,
  quotes: 3.5,
  replies: 3.0,
  reposts: 2.0,
  likes: 0.4,
});

export class RewardEngine {
  #weights;
  #tauHours;
  #lambdaIntrinsic;
  #baselineStr;
  #baseBytes;
  #baseBuf;

  constructor({
    weights = DEFAULT_WEIGHTS,
    tauHours = 24,
    lambdaIntrinsic = 0.15,
    corpusBaseline = '',
  } = {}) {
    this.#weights = { ...DEFAULT_WEIGHTS, ...weights };
    const parsedTau = Number(tauHours);
    if (!Number.isFinite(parsedTau) || parsedTau <= 0) {
      throw new RangeError(`tauHours must be > 0, got ${tauHours}`);
    }
    this.#tauHours = parsedTau;
    this.#lambdaIntrinsic = Math.max(0, Number(lambdaIntrinsic) || 0);
    // Keep trailing 24 KiB so DEFLATE's 32 KiB sliding window covers the full baseline.
    this.#baselineStr = String(corpusBaseline || '').slice(-24576);
    this.#baseBuf = Buffer.from(this.#baselineStr || ' ', 'utf8');
    this.#baseBytes = zlib.gzipSync(this.#baseBuf).length;
  }

  appendBaseline(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    this.#baselineStr = (this.#baselineStr + '\n' + clean).slice(-24576);
    this.#baseBuf = Buffer.from(this.#baselineStr, 'utf8');
    this.#baseBytes = zlib.gzipSync(this.#baseBuf).length;
  }

  /**
   * Computes delay stabilization weight w(tau) in [0, 1].
   * Posts younger than ~48h receive reduced weight so incomplete observations
   * do not prematurely distort bandit posteriors.
   */
  delayWeight(ageHours) {
    const safeAge = Math.max(0, Number(ageHours) || 0);
    return 1 - Math.exp(-safeAge / this.#tauHours);
  }

  /**
   * Anti-Goodhart extrinsic intent score normalized by log-damped reach.
   * Floors the damper and applies a reach confidence factor so 0-view or laggy
   * metrics posts cannot outscore genuinely distributed high-intent posts.
   */
  extrinsicScore(post) {
    const pos = (v) => Math.max(0, Number(v) || 0);
    const views = pos(post.views);
    const weighted =
      this.#weights.link_clicks * pos(post.link_clicks) +
      this.#weights.shares * pos(post.shares) +
      this.#weights.quotes * pos(post.quotes) +
      this.#weights.replies * pos(post.replies) +
      this.#weights.reposts * pos(post.reposts) +
      this.#weights.likes * pos(post.likes);

    const reachDamper = Math.log(Math.E + Math.max(50, views));
    const reachConfidence = views / (views + 50);
    let score = (weighted / reachDamper) * reachConfidence;

    // Anti-clickbait / hollow-reach penalty (Goodhart guard)
    const intentCount = pos(post.replies) + pos(post.shares) + pos(post.quotes);
    const hollow = views >= 2000 && intentCount / Math.max(1, views) < 0.0015;
    if (hollow) score *= 0.65;

    return { score, weighted, hollow, intentCount };
  }

  /**
   * Approximates Schmidhuber compression progress using the cached trailing 24 KiB baseline.
   */
  intrinsicNovelty(text) {
    const sample = String(text || '').trim();
    if (!sample || !this.#baselineStr) return 0;
    const soloBytes = zlib.gzipSync(Buffer.from(sample, 'utf8')).length;
    const combinedBytes = zlib.gzipSync(Buffer.concat([this.#baseBuf, Buffer.from('\n' + sample, 'utf8')])).length;
    const marginalBits = Math.max(0, combinedBytes - this.#baseBytes);
    return Math.min(1, marginalBits / Math.max(1, soloBytes));
  }

  /**
   * Full composite reward for one measured post.
   */
  scorePost(post, nowUnix = Math.floor(Date.now() / 1000)) {
    const rawTs = Number(post.ts_unix);
    const tsUnix = (Number.isFinite(rawTs) && rawTs > 0)
      ? rawTs
      : (Math.floor(new Date(post.timestamp).getTime() / 1000) || nowUnix);
    const ageHours = Math.max(0, (nowUnix - tsUnix) / 3600);
    const wTau = this.delayWeight(ageHours);
    const ext = this.extrinsicScore(post);
    const novelty = (this.#baselineStr && (ext.weighted > 0 || (Number(post.views) || 0) > 0))
      ? this.intrinsicNovelty(post.text)
      : 0;
    const total = wTau * (ext.score + this.#lambdaIntrinsic * novelty);

    return {
      id: post.id,
      date: String(post.timestamp || '').slice(0, 10),
      media_type: post.media_type || 'UNKNOWN',
      views: Number(post.views) || 0,
      replies: Number(post.replies) || 0,
      shares: Number(post.shares) || 0,
      quotes: Number(post.quotes) || 0,
      likes: Number(post.likes) || 0,
      age_hours: Number(ageHours.toFixed(1)),
      delay_weight: Number(wTau.toFixed(3)),
      extrinsic: Number(ext.score.toFixed(3)),
      novelty: Number(novelty.toFixed(3)),
      hollow_penalty: ext.hollow,
      reward: Number(total.toFixed(3)),
      permalink: post.permalink || null,
      snippet: String(post.text || '').replace(/\s+/g, ' ').slice(0, 90),
    };
  }
}

/**
 * Normal-prior Thompson Sampling bandit with exponential forgetting
 * for non-stationary social media content arms (e.g. format x pillar).
 */
export class ThompsonBandit {
  #arms;
  #forget;

  constructor({ forget = 0.97 } = {}) {
    this.#arms = new Map();
    this.#forget = forget;
  }

  static #sampleStandardNormal() {
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  update(armKey, reward, weight = 1.0) {
    const r = Number(reward);
    const w = Number(weight);
    if (!Number.isFinite(r) || !Number.isFinite(w) || w <= 0) return;

    // Apply forgetting across all arms so neglected arms widen uncertainty and re-explore
    for (const [k, s] of this.#arms.entries()) {
      if (k !== armKey) {
        this.#arms.set(k, {
          ...s,
          n: s.n * this.#forget,
          sumW: s.sumW * this.#forget,
          m2: Math.max(0.25, s.m2 * this.#forget),
        });
      }
    }

    const prev = this.#arms.get(armKey) || { n: 0, rawCount: 0, mean: 0, m2: 1.0, sumW: 0 };
    const decayedN = prev.n * this.#forget;
    const decayedSumW = prev.sumW * this.#forget;
    const nextSumW = decayedSumW + w;
    const delta = r - prev.mean;
    const nextMean = prev.mean + (w / nextSumW) * delta;
    const nextM2 = prev.m2 * this.#forget + w * delta * (r - nextMean);
    this.#arms.set(armKey, {
      n: decayedN + 1,
      rawCount: (prev.rawCount || 0) + 1,
      sumW: nextSumW,
      mean: nextMean,
      m2: Math.max(0.25, nextM2),
    });
  }

  getSummary() {
    const rows = [];
    for (const [arm, s] of this.#arms.entries()) {
      const variance = s.m2 / Math.max(1, s.sumW);
      const stdErr = Math.sqrt(variance / Math.max(1, s.sumW));
      rows.push({
        arm,
        count: s.rawCount || 0,
        eff_n: Number(s.sumW.toFixed(2)),
        mean_reward: Number(s.mean.toFixed(3)),
        std_err: Number(stdErr.toFixed(3)),
      });
    }
    return rows.sort((a, b) => b.mean_reward - a.mean_reward);
  }

  /**
   * Draws one Thompson sample per arm and recommends the next experiment arm.
   * Uses the empirical mean across observed arms as the weakly-informative prior for unseen arms.
   */
  recommendNext(candidateArms = [...this.#arms.keys()]) {
    const observedMeans = [...this.#arms.values()].map((s) => s.mean);
    const priorMean = observedMeans.length
      ? observedMeans.reduce((a, b) => a + b, 0) / observedMeans.length
      : 1.0;

    let best = null;
    for (const arm of candidateArms) {
      const s = this.#arms.get(arm);
      const mean = s ? s.mean : priorMean;
      const variance = s ? s.m2 / Math.max(0.5, s.sumW) : 2.0;
      const stdErr = Math.sqrt(variance / Math.max(0.5, s ? s.sumW : 0.5));
      const sample = mean + stdErr * ThompsonBandit.#sampleStandardNormal();
      if (!best || sample > best.sample) {
        best = { arm, sample: Number(sample.toFixed(3)), mean: Number(mean.toFixed(3)), std_err: Number(stdErr.toFixed(3)) };
      }
    }
    return best;
  }
}

export function classifyPillar(text) {
  const t = String(text || '');
  if (/\b(security|hack|hacked|breach|cyber|privacy|sin|freeze|aes-256|phishing)\b|보안|해킹|유출|도난|개인정보|프라이버시/i.test(t)) {
    return 'security';
  }
  if (/\b(linux|omarchy|sqlite|github|automation|workflow|sdk|shopify|api|script)\b|자동화|데이터베이스|빌드|서버|브라우저/i.test(t)) {
    return 'builder';
  }
  if (/\b(invest|investing|stock|etf|crypto|btc|ipo|spx|gamma|liquidity)\b|투자|주식|부동산|비트코인|유동성|옵션|법인/i.test(t)) {
    return 'investing';
  }
  if (/\b(ai|llm|gpt|claude|gemini|openai|anthropic|agent|agents|dario)\b|에이전트|인공지능|클로드|제미나이|앤스로픽/i.test(t)) {
    return 'ai_take';
  }
  return 'general';
}
