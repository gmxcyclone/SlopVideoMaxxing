/**
 * Every paid call records a cost event. Totals feed the spend caps and the
 * per-video cost shown in the UI.
 */

export interface CostEvent {
  provider: string;
  kind: string;
  units: number;
  unitLabel: string;
  usd: number;
  at: string;
  note?: string;
}

export class SpendCapError extends Error {
  constructor(
    public readonly cap: "per_video" | "per_day",
    public readonly limitUsd: number,
    public readonly wouldBeUsd: number,
  ) {
    super(`spend cap ${cap} of $${limitUsd.toFixed(2)} would be exceeded ($${wouldBeUsd.toFixed(2)})`);
    this.name = "SpendCapError";
  }
}

export interface SpendCaps {
  perVideoUsd: number;
  perDayUsd: number;
  /** Already spent today across all jobs, provided by the caller. */
  spentTodayUsd: number;
}

export class CostTracker {
  readonly events: CostEvent[] = [];
  constructor(private readonly caps?: SpendCaps) {}

  get totalUsd(): number {
    return this.events.reduce((s, e) => s + e.usd, 0);
  }

  /** Throws SpendCapError before a paid call if it would cross a cap. */
  assertCanSpend(usd: number): void {
    if (!this.caps) return;
    const video = this.totalUsd + usd;
    if (video > this.caps.perVideoUsd) throw new SpendCapError("per_video", this.caps.perVideoUsd, video);
    const day = this.caps.spentTodayUsd + video;
    if (day > this.caps.perDayUsd) throw new SpendCapError("per_day", this.caps.perDayUsd, day);
  }

  record(e: Omit<CostEvent, "at">): CostEvent {
    const ev = { ...e, at: new Date().toISOString() };
    this.events.push(ev);
    return ev;
  }

  byProvider(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of this.events) out[e.provider] = (out[e.provider] ?? 0) + e.usd;
    return out;
  }
}

/** List prices used for estimates. Checked 2026-12-01. Actual cost is recorded from responses where available. */
export const PRICES = {
  elevenlabs: {
    /** USD per character on the Creator plan ($22 / 100k chars). Starter is $5 / 30k ≈ 0.000167. */
    perCharacter: 0.00022,
  },
  anthropic: {
    /** Fallback rate per 1k tokens for a model not listed below. */
    perKTokenIn: 0.003,
    perKTokenOut: 0.015,
    /** USD per 1k tokens by model (list prices, checked 2026-12-02). Thinking tokens bill as output. */
    models: {
      "claude-fable-5-2": { in: 0.008, out: 0.04 },
      "claude-opus-5-5": { in: 0.004, out: 0.02 },
      "claude-sonnet-5-5": { in: 0.002, out: 0.01 },
      "claude-sonnet-5": { in: 0.002, out: 0.01 },
      "claude-haiku-5-5": { in: 0.0001, out: 0.0005 },
    } as Record<string, { in: number; out: number }>,
  },
  higgsfield: {
    perSecond: {
      "kling-v2.5": 0.0315,
      "kling-v3.0": 0.0714,
      "kling-o1": 0.0632,
      "seedance-2.5": 0.1177,
      "minimax-h3-lite": 0.025,
      // Image-to-video endpoints (Kling 2.5 rate above; not confirmed on the dashboard).
      "kling-video/v2.5-turbo/standard/image-to-video": 0.0315,
    } as Record<string, number>,
    /** Used when a video model is not listed above. */
    perSecondFallback: 0.1,
    perImage: {
      "soul-2": 0.0032,
      // Higgsfield model page list price at 1k–1.5k (2026-12-03). The id was confirmed by the API
      // ("Not enough credits", not 404); the v4 id returns 404.
      "bytedance/seedream/v5.0/pro/text-to-image": 0.054,
      "flux-pro/kontext/max/text-to-image": 0.08,
    } as Record<string, number>,
    /** Used when an image model is not listed above. */
    perImageFallback: 0.08,
  },
  kokoro: { perCharacter: 0 },
  /** Local render time has no cash cost; tracked as minutes for the report. */
  localRender: { perMinute: 0 },
} as const;
