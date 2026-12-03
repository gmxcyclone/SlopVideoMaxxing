/**
 * Script-side metrics: speech rate and counts. Shot lists are read loosely
 * (not through the Zod schema) so lists made by another copy of the code,
 * with fields or enum values this checkout doesn't know, can still be measured.
 */

export interface LooseLine {
  characterId?: string;
  text: string;
}

export interface LooseScene {
  set?: string;
  lines?: LooseLine[];
  sfx?: unknown[];
  overlayText?: string;
  labelText?: string;
  [k: string]: unknown;
}

export interface LooseShotList {
  scenes: LooseScene[];
  [k: string]: unknown;
}

/** ElevenLabs v3 audio tags like [shouts] are performance notes, not words. */
export function stripAudioTags(text: string): string {
  return text.replace(/\[[^\]]*\]/g, " ");
}

export function words(text: string): string[] {
  return stripAudioTags(text)
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
}

/** Sentence fragments of a line: runs ending in . ! ? … (or the end), with their end mark. */
export function sentenceFragments(text: string): Array<{ text: string; exclaim: boolean }> {
  const out: Array<{ text: string; exclaim: boolean }> = [];
  for (const m of stripAudioTags(text).matchAll(/([^.!?…]+)([.!?…]+|$)/g)) {
    if (/[\p{L}\p{N}]/u.test(m[1])) out.push({ text: m[1], exclaim: m[2].includes("!") });
  }
  return out;
}

/**
 * A one- or two-word shout ("AIYOOOO!", "HARDIK!"). The reference reels were
 * measured from Whisper transcripts, and Whisper drops these, so they are left
 * out of the speech-rate counts to measure our renders the same way. They
 * still count toward sound coverage.
 */
export function isShout(f: { text: string; exclaim: boolean }): boolean {
  return f.exclaim && words(f.text).length <= 2;
}

/** Spoken sentences in one line, shouts excluded. */
export function sentences(text: string): number {
  return sentenceFragments(text).filter((f) => !isShout(f)).length;
}

/** Spoken words in one line, shouts excluded. */
export function spokenWords(text: string): string[] {
  return sentenceFragments(text).filter((f) => !isShout(f)).flatMap((f) => words(f.text));
}

/** The line with shouts removed: what a speech model is expected to transcribe. */
export function spokenText(text: string): string {
  return sentenceFragments(text)
    .filter((f) => !isShout(f))
    .map((f) => f.text.trim())
    .join(". ");
}

export function allLines(shotList: LooseShotList): LooseLine[] {
  return shotList.scenes.flatMap((s) => s.lines ?? []);
}

export interface SpeechMetrics {
  words: number;
  sentences: number;
  /** One- and two-word shouts, not counted in words or sentences. */
  shouts: number;
  wordsPerSecond: number;
  sentencesPerMinute: number;
}

export function speechMetrics(lines: LooseLine[], durationS: number): SpeechMetrics {
  const w = lines.reduce((n, l) => n + spokenWords(l.text).length, 0);
  const s = lines.reduce((n, l) => n + sentences(l.text), 0);
  return {
    words: w,
    sentences: s,
    shouts: lines.reduce((n, l) => n + sentenceFragments(l.text).filter(isShout).length, 0),
    wordsPerSecond: durationS > 0 ? +(w / durationS).toFixed(2) : 0,
    sentencesPerMinute: durationS > 0 ? +((s * 60) / durationS).toFixed(1) : 0,
  };
}

export interface CountMetrics {
  sfx: number;
  locations: number;
  locationIds: string[];
  /** Times the on-screen or spoken escalation value goes up (x2 → x4 → x8 …). */
  escalationSteps: number;
  escalationValues: number[];
}

/** Multiplier values in order of appearance: "x8", "X 16", "×32". */
export function escalationValues(shotList: LooseShotList): number[] {
  const out: number[] = [];
  const re = /(?:^|[^\p{L}\p{N}])[x×]\s?(\d{1,6})(?![\p{L}\p{N}])/giu;
  for (const s of shotList.scenes) {
    const texts = [s.labelText, s.overlayText, ...(s.lines ?? []).map((l) => l.text)];
    for (const t of texts) {
      if (typeof t !== "string") continue;
      for (const m of t.matchAll(re)) out.push(Number(m[1]));
    }
  }
  return out;
}

export function countMetrics(shotList: LooseShotList): CountMetrics {
  const locationIds = [...new Set(shotList.scenes.map((s) => s.set).filter((x): x is string => typeof x === "string"))];
  const values = escalationValues(shotList);
  let steps = 0;
  let best = -Infinity;
  const kept: number[] = [];
  for (const v of values) {
    if (v > best) {
      if (best !== -Infinity) steps++;
      best = v;
      kept.push(v);
    }
  }
  return {
    sfx: shotList.scenes.reduce((n, s) => n + (Array.isArray(s.sfx) ? s.sfx.length : 0), 0),
    locations: locationIds.length,
    locationIds,
    escalationSteps: steps,
    escalationValues: kept,
  };
}
