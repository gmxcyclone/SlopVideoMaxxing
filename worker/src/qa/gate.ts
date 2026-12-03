import { LENGTH_TARGET_S, TARGETS, type VideoFormat } from "./targets";
import type { LayoutCheck } from "./layout";
import type { TranscriptCheck } from "./transcript";

export interface GateInput {
  durationS: number;
  format?: VideoFormat;
  medianShotS: number;
  longestShotS: number;
  firstCutS: number;
  soundCoveragePct: number;
  pausesOver04: number;
  wordsPerSecond: number;
  sentencesPerMinute: number;
  transcript: TranscriptCheck;
  layout: LayoutCheck;
}

export interface GateResult {
  status: "pass" | "needs_work";
  /** Every reason the render missed, in plain language for the UI. */
  reasons: string[];
  /** Notes that don't fail the gate but someone should look at. */
  warnings: string[];
}

const s = (n: number) => `${n.toFixed(1)}s`;

/**
 * A render passes only if it hits every target in the table and passes the
 * transcript and layout checks. A check that could not run is a failure:
 * an unmeasured render has not shown it is good.
 */
export function gate(m: GateInput): GateResult {
  const reasons: string[] = [];
  const warnings: string[] = [];

  const ranges = m.format ? [[m.format, LENGTH_TARGET_S[m.format]] as const] : (Object.entries(LENGTH_TARGET_S) as [VideoFormat, [number, number]][]);
  if (!ranges.some(([, [lo, hi]]) => m.durationS >= lo && m.durationS <= hi)) {
    reasons.push(`Length ${s(m.durationS)} is outside ${ranges.map(([f, [lo, hi]]) => `${f} ${lo}–${hi}s`).join(" or ")}.`);
  }
  if (m.medianShotS > TARGETS.medianShotS.max) reasons.push(`Median shot ${s(m.medianShotS)} (target ≤ ${TARGETS.medianShotS.max}s): cut more often.`);
  if (m.longestShotS > TARGETS.longestShotS.max) reasons.push(`Longest shot ${s(m.longestShotS)} (target ≤ ${TARGETS.longestShotS.max}s).`);
  if (m.firstCutS > TARGETS.firstCutS.max) reasons.push(`First cut at ${s(m.firstCutS)} (target ≤ ${TARGETS.firstCutS.max}s).`);
  if (m.soundCoveragePct < TARGETS.soundCoveragePct.min) reasons.push(`Voice or sound covers ${m.soundCoveragePct.toFixed(0)}% of the runtime (target ≥ ${TARGETS.soundCoveragePct.min}%).`);
  if (m.pausesOver04 > TARGETS.pausesOver04.max) reasons.push(`${m.pausesOver04} pauses longer than 0.4s (target ≤ ${TARGETS.pausesOver04.max}).`);
  if (m.wordsPerSecond < TARGETS.wordsPerSecond.min || m.wordsPerSecond > TARGETS.wordsPerSecond.max) {
    reasons.push(`${m.wordsPerSecond.toFixed(2)} words per second (target ${TARGETS.wordsPerSecond.min}–${TARGETS.wordsPerSecond.max}).`);
  }
  if (m.sentencesPerMinute < TARGETS.sentencesPerMinute.min) reasons.push(`${m.sentencesPerMinute.toFixed(0)} sentences per minute (target ≥ ${TARGETS.sentencesPerMinute.min}).`);

  const t = m.transcript;
  if (!t.ran) reasons.push(`Transcript check did not run: ${t.reason}`);
  else {
    if (t.profanity.length) reasons.push(`The voice says something that sounds like profanity or a slur that isn't in the script: ${t.profanity.join(", ")}.`);
    if (t.mismatchedLines) {
      const worst = t.lines.filter((l) => l.flagged).slice(0, 3).map((l) => `"${l.script.slice(0, 60)}" was heard as "${l.heard.slice(0, 60)}"`);
      reasons.push(`${t.mismatchedLines} line(s) don't sound like the script (check names and pronunciation): ${worst.join("; ")}.`);
    }
    if (t.unconfirmedProfanity?.length) warnings.push(`The whole-video transcript heard "${t.unconfirmedProfanity.join(", ")}", but not when each line was transcribed on its own (likely a chunking artefact). Worth one listen.`);
    if (t.scriptedProfanity.length) warnings.push(`The script itself contains: ${t.scriptedProfanity.join(", ")}. That breaks the family-safe rule unless it's intended.`);
  }

  const l = m.layout;
  if (!l.ran) reasons.push(`Layout check did not run: ${l.reason}.`);
  else {
    if (l.summary.caption_hud_overlap) reasons.push(`Captions overlap the HUD in ${l.summary.caption_hud_overlap} sampled frame(s).`);
    if (l.summary.text_over_head) reasons.push(`Text covers a character's head in ${l.summary.text_over_head} sampled frame(s).`);
    if (l.summary.outside_safe_zone) reasons.push(`Text leaves the safe zone (bottom 20% / right 12%) in ${l.summary.outside_safe_zone} sampled frame(s).`);
  }

  return { status: reasons.length ? "needs_work" : "pass", reasons, warnings };
}
