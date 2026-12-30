#!/usr/bin/env node
// engine/runner.mjs — EngineRunner: orchestrates scorer -> matcher -> JSON brief -> optional draft validation.
// Respects THREADSIFT_ENGINE_PAUSED=1 kill switch. Never publishes externally.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, resolveDbPath } from '../db.mjs';
import { DraftGate } from './gate.mjs';
import { ReceiptMatcher } from './matcher.mjs';
import { ExperimentScorer } from './scorer.mjs';

export class EngineRunner {
  #db;
  #dryRun;
  #gate;
  #matcher;
  #scorer;

  constructor({ db, dryRun = true } = {}) {
    this.#db = db;
    this.#dryRun = dryRun;
    this.#gate = new DraftGate();
    this.#matcher = new ReceiptMatcher({ db });
    this.#scorer = new ExperimentScorer({ db });
  }

  isPaused() {
    return process.env.THREADSIFT_ENGINE_PAUSED === '1';
  }

  run({ trend = null, draftFile = null, minAgeHours = 0 } = {}) {
    if (this.isPaused()) {
      return {
        status: 'paused',
        message: 'THREADSIFT_ENGINE_PAUSED=1 — engine is paused',
        generated_at: new Date().toISOString(),
      };
    }

    // 1. Score experiments
    const scorerOutput = this.#scorer.scoreAll({ minAgeHours });

    // 2. Match trend if given
    let matchResult = null;
    if (trend) {
      matchResult = this.#matcher.matchTrend(trend, { limit: 3 });
    }

    // 3. Build structured JSON brief
    const brief = {
      status: 'ok',
      dry_run: this.#dryRun,
      generated_at: new Date().toISOString(),
      scorer: {
        total_scored: scorerOutput.total_scored,
        format_stats: scorerOutput.format_stats,
        welch_carousel_vs_text: scorerOutput.welch_carousel_vs_text,
        top_posts_by_reward: scorerOutput.top_posts_by_reward,
        hollow_reach_penalized: scorerOutput.hollow_reach_penalized,
        bandit_summary: scorerOutput.bandit_summary,
        next_recommended_arm: scorerOutput.next_recommended_arm,
      },
      trend_match: matchResult,
      draft_validation: null,
    };

    // 4. Validate draft if given
    if (draftFile) {
      try {
        const draftText = fs.readFileSync(path.resolve(draftFile), 'utf8').trim();
        const validation = this.#gate.check(draftText);
        brief.draft_validation = {
          file: draftFile,
          chars: validation.chars,
          ok: validation.ok,
          violations: validation.violations,
        };
      } catch (e) {
        brief.draft_validation = {
          file: draftFile,
          ok: false,
          error: e.message,
        };
      }
    }

    return brief;
  }
}

function parseArgs(argv) {
  const args = {
    trend: null,
    dryRun: true,
    db: null,
    draftFile: null,
    minAgeHours: 0,
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--trend' && argv[i + 1]) {
      args.trend = argv[++i];
    } else if (argv[i] === '--dry-run' && argv[i + 1] === 'false') {
      args.dryRun = false;
      i++;
    } else if (argv[i] === '--no-dry-run') {
      args.dryRun = false;
    } else if (argv[i] === '--db' && argv[i + 1]) {
      args.db = argv[++i];
    } else if (argv[i] === '--draft-file' && argv[i + 1]) {
      args.draftFile = argv[++i];
    } else if (argv[i] === '--min-age-hours' && argv[i + 1]) {
      args.minAgeHours = Number(argv[++i]) || 0;
    }
  }
  return args;
}

export function main() {
  const args = parseArgs(process.argv);

  // Resolve DB path
  const dbPath = args.db || resolveDbPath();

  // Open in read-only mode when querying state/threadsift.db
  const isStateDb = dbPath.includes('state/threadsift.db');
  const db = new DatabaseSync(dbPath, isStateDb ? { readOnly: true } : {});

  const runner = new EngineRunner({ db, dryRun: args.dryRun });

  if (runner.isPaused()) {
    console.log(JSON.stringify({
      status: 'paused',
      message: 'THREADSIFT_ENGINE_PAUSED=1 — engine is paused',
      generated_at: new Date().toISOString(),
    }, null, 2));
    process.exit(0);
  }

  const result = runner.run({
    trend: args.trend,
    draftFile: args.draftFile,
    minAgeHours: args.minAgeHours,
  });

  console.log(JSON.stringify(result, null, 2));

  db.close();
  process.exit(result.status === 'ok' ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
