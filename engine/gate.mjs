// engine/gate.mjs — DraftGate: enforces Threads post constraints
// Length <=500 chars, no em/en dashes, no quotes (straight/curly), no ellipses, no exclamation marks, no AI-slop phrases.

const AI_SLOP_PATTERNS = [
  /\bdelve\b/i,
  /\bgame[- ]changer\b/i,
  /\bunlock\b/i,
  /\btapestry\b/i,
  /\btestament\b/i,
  /\bin today'?s fast[- ]paced\b/i,
  /\bleverage\b/i,
  /\bseamless\b/i,
  /\brobust\b/i,
  /\bcutting[- ]edge\b/i,
  /\bparadigm\b/i,
  /\bempower\b/i,
  /\bstreamline\b/i,
  /\bfoster\b/i,
  /\bharness\b/i,
  /\bsynergy\b/i,
  /\bholistic\b/i,
  /\bactionable\b/i,
  /\binsights\b/i,
  /\bjourney\b/i,
  /\brealm\b/i,
  /\blandscape\b/i,
  /\belevate\b/i,
  /\bnuance\b/i,
  /\bintricate\b/i,
  /\bmeticulous\b/i,
  /\bendeavor\b/i,
  /\bplethora\b/i,
  /\bmyriad\b/i,
  /\bembark\b/i,
  /\bimmerse\b/i,
];

export class DraftGate {
  #violations = [];

  #addViolation(rule, detail) {
    this.#violations.push({ rule, detail });
  }

  check(text) {
    this.#violations = [];
    const s = String(text || '');
    const chars = s.length;

    if (chars === 0) {
      this.#addViolation('empty', 'Text is empty');
    }
    if (chars > 500) {
      this.#addViolation('too_long', `Text is ${chars} chars, exceeds 500`);
    }

    // Em dash
    if (s.includes('—')) {
      this.#addViolation('em_dash', 'Contains em dash (—)');
    }
    // En dash
    if (s.includes('–')) {
      this.#addViolation('en_dash', 'Contains en dash (–)');
    }
    // Straight single quote
    if (s.includes("'")) {
      this.#addViolation('single_quote', 'Contains straight single quote');
    }
    // Curly single quote
    if (s.includes('‘') || s.includes('’')) {
      this.#addViolation('curly_single_quote', 'Contains curly single quote');
    }
    // Straight double quote
    if (s.includes('"')) {
      this.#addViolation('double_quote', 'Contains straight double quote');
    }
    // Curly double quote
    if (s.includes('“') || s.includes('”')) {
      this.#addViolation('curly_double_quote', 'Contains curly double quote');
    }
    // Ellipsis (unicode or three dots)
    if (s.includes('…') || s.includes('...')) {
      this.#addViolation('ellipsis', 'Contains ellipsis (… or ...)');
    }
    // Exclamation marks
    if (s.includes('!')) {
      this.#addViolation('exclamation', 'Contains exclamation mark (!)');
    }

    // AI-slop phrases
    for (const pattern of AI_SLOP_PATTERNS) {
      const match = s.match(pattern);
      if (match) {
        this.#addViolation('ai_slop', `AI-slop phrase detected: "${match[0]}"`);
      }
    }

    return {
      ok: this.#violations.length === 0,
      chars,
      violations: [...this.#violations],
    };
  }

  assertValid(text) {
    const result = this.check(text);
    if (!result.ok) {
      const details = result.violations.map(v => `${v.rule}: ${v.detail}`).join('; ');
      throw new Error(`DraftGate validation failed: ${details}`);
    }
    return result;
  }
}
