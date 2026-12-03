import { MEASURE } from "./targets";

/**
 * Layout check: caption and HUD rectangles never overlap each other or a
 * character's head, and all text stays in the platform safe zone (nothing in
 * the bottom 20% or the right 12%). Rectangles are fractions of the frame,
 * origin top-left, sampled over time by the renderer.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutSample {
  tS: number;
  captions: Rect[];
  hud: Rect[];
  /** Screen-space bounds of each visible character's head. */
  heads: Array<Rect & { characterId?: string }>;
}

export interface LayoutIssue {
  tS: number;
  kind: "caption_hud_overlap" | "text_over_head" | "outside_safe_zone";
  detail: string;
}

export interface LayoutCheck {
  ran: boolean;
  reason?: string;
  samples: number;
  issues: LayoutIssue[];
  /** First few issues of each kind, enough to find and fix them. */
  summary: Record<LayoutIssue["kind"], number>;
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function insideSafeZone(r: Rect): boolean {
  return r.x >= 0 && r.y >= 0 && r.x + r.w <= 1 - MEASURE.safeRightFrac && r.y + r.h <= 1 - MEASURE.safeBottomFrac;
}

export function checkLayout(samples: LayoutSample[] | null | undefined): LayoutCheck {
  const summary = { caption_hud_overlap: 0, text_over_head: 0, outside_safe_zone: 0 };
  if (!samples || samples.length === 0) {
    return {
      ran: false,
      reason: "the renderer does not record caption, HUD and head rectangles yet (layout.json); this needs a scene.js change",
      samples: 0,
      issues: [],
      summary,
    };
  }
  const issues: LayoutIssue[] = [];
  const add = (i: LayoutIssue) => {
    summary[i.kind]++;
    if (issues.filter((x) => x.kind === i.kind).length < 10) issues.push(i);
  };
  for (const s of samples) {
    const text = [...s.captions.map((r) => ({ r, what: "caption" })), ...s.hud.map((r) => ({ r, what: "HUD" }))];
    for (const c of s.captions) for (const h of s.hud) if (intersects(c, h)) add({ tS: s.tS, kind: "caption_hud_overlap", detail: "caption overlaps the HUD" });
    for (const { r, what } of text) {
      for (const head of s.heads) if (intersects(r, head)) add({ tS: s.tS, kind: "text_over_head", detail: `${what} covers ${head.characterId ?? "a character"}'s head` });
      if (!insideSafeZone(r)) add({ tS: s.tS, kind: "outside_safe_zone", detail: `${what} at y=${(r.y + r.h).toFixed(2)}, x=${(r.x + r.w).toFixed(2)} leaves the safe zone` });
    }
  }
  return { ran: true, samples: samples.length, issues, summary };
}
