import type { VisemeId, VisemeTiming, WordTiming } from "@svm/engine";

/** Remove ElevenLabs v3 audio tags ("[shouts]", "[softly laughs]") for voices that would read them aloud. */
export function stripAudioTags(text: string): string {
  return text.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * ElevenLabs returns per-character timings. Group them into words by
 * whitespace, keeping punctuation attached to the preceding word. Audio tags
 * ("[shouts]") are performance directions, not words: they are treated as
 * spaces so they never reach the captions.
 */
export function charsToWords(chars: string[], starts: number[], ends: number[]): WordTiming[] {
  const words: WordTiming[] = [];
  let cur = "";
  let start = 0;
  let end = 0;
  let inTag = false;
  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i];
    if (ch === "[") inTag = true;
    if (inTag) {
      if (ch === "]") inTag = false;
      ch = " ";
    }
    if (/\s/.test(ch)) {
      if (cur) words.push({ text: cur, startS: start, endS: end });
      cur = "";
      continue;
    }
    if (!cur) start = starts[i];
    cur += ch;
    end = ends[i];
  }
  if (cur) words.push({ text: cur, startS: start, endS: end });
  return words;
}

/**
 * Crude viseme track from words alone, used when the voice provider gives no
 * phonemes. Vowels open the mouth, consonant clusters close it. Good enough
 * for stylized low-poly mouths; Kokoro supplies real visemes instead.
 */
export function wordsToVisemes(words: WordTiming[]): VisemeTiming[] {
  const out: VisemeTiming[] = [];
  for (const w of words) {
    const letters = w.text.toLowerCase().replace(/[^a-z']/g, "");
    if (!letters) continue;
    const dur = Math.max(0.02, w.endS - w.startS);
    const per = dur / letters.length;
    let t = w.startS;
    let i = 0;
    while (i < letters.length) {
      const ch = letters[i];
      let id: VisemeId;
      let span = 1;
      if ("aeiouy".includes(ch)) {
        // merge adjacent vowels
        while (i + span < letters.length && "aeiouy".includes(letters[i + span])) span++;
        id = ch === "o" || ch === "u" ? "O" : ch === "i" || ch === "y" ? "I" : ch === "e" ? "E" : "aa";
      } else {
        while (i + span < letters.length && !"aeiouy".includes(letters[i + span])) span++;
        id = "mbp".includes(ch) ? "PP" : "fv".includes(ch) ? "FF" : "sz".includes(ch) ? "SS" : "DD";
      }
      const s = t;
      const e = t + per * span;
      out.push({ id, startS: s, endS: e });
      t = e;
      i += span;
    }
  }
  return out;
}

/** HeadTTS word/viseme arrays (ms) → engine timings (s). */
export function headttsToTimings(msg: {
  words?: string[];
  wtimes?: number[];
  wdurations?: number[];
  visemes?: string[];
  vtimes?: number[];
  vdurations?: number[];
}): { words: WordTiming[]; visemes: VisemeTiming[] } {
  const words: WordTiming[] = (msg.words ?? [])
    .map((text, i) => ({
      text: text.trim(),
      startS: (msg.wtimes?.[i] ?? 0) / 1000,
      endS: ((msg.wtimes?.[i] ?? 0) + (msg.wdurations?.[i] ?? 0)) / 1000,
    }))
    .filter((w) => w.text.length > 0);
  const visemes: VisemeTiming[] = (msg.visemes ?? []).map((id, i) => ({
    id: (VALID_VISEMES.has(id) ? id : "sil") as VisemeId,
    startS: (msg.vtimes?.[i] ?? 0) / 1000,
    endS: ((msg.vtimes?.[i] ?? 0) + (msg.vdurations?.[i] ?? 0)) / 1000,
  }));
  return { words, visemes };
}

const VALID_VISEMES = new Set(["sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U"]);

/** Shift timings by an offset in seconds (used when concatenating chunks). */
export function shiftTimings<T extends { startS: number; endS: number }>(items: T[], offsetS: number): T[] {
  return items.map((i) => ({ ...i, startS: i.startS + offsetS, endS: i.endS + offsetS }));
}
