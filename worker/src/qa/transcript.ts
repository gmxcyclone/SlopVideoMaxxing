import { existsSync } from "node:fs";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { CACHE_DIR, env } from "../env";
import { decodeMono, frameDb } from "./sound";
import { MEASURE } from "./targets";
import { spokenText, stripAudioTags, type LooseLine } from "./script";

/**
 * Local transcript check with sherpa-onnx Whisper small.en (k2-fsa/sherpa-onnx
 * release "asr-models"). TTS mispronunciations that sound like slurs or swear
 * words must never ship, and names must come out as the real names.
 */

export const ASR_MODEL_NAME = "sherpa-onnx-whisper-small.en";
export const ASR_MODEL_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${ASR_MODEL_NAME}.tar.bz2`;

export function asrModelDir(): string {
  return resolve(env.QA_ASR_MODEL_DIR || join(CACHE_DIR, "asr", ASR_MODEL_NAME));
}

function modelFiles(dir: string) {
  return {
    encoder: join(dir, "small.en-encoder.int8.onnx"),
    decoder: join(dir, "small.en-decoder.int8.onnx"),
    tokens: join(dir, "small.en-tokens.txt"),
  };
}

export function asrStatus(): { configured: boolean; reason?: string } {
  const f = modelFiles(asrModelDir());
  const missing = Object.values(f).filter((p) => !existsSync(p));
  if (missing.length) return { configured: false, reason: `Whisper model not installed (missing ${missing.map((p) => p.split(/[\\/]/).pop()).join(", ")}). Run: npm run qa:setup -w worker` };
  return { configured: true };
}

/* ---------- text normalisation and alignment (pure) ---------- */

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function numberWords(n: number): string[] {
  if (n < 20) return [ONES[n]];
  if (n < 100) return n % 10 ? [TENS[Math.floor(n / 10)], ONES[n % 10]] : [TENS[n / 10]];
  if (n < 1000) return [ONES[Math.floor(n / 100)], "hundred", ...(n % 100 ? numberWords(n % 100) : [])];
  if (n < 1_000_000) return [...numberWords(Math.floor(n / 1000)), "thousand", ...(n % 1000 ? numberWords(n % 1000) : [])];
  return [String(n)];
}

/** Lowercase comparable tokens; digits spelled out, punctuation dropped, x8 → "x eight". */
export function normWords(text: string): string[] {
  const out: string[] = [];
  for (const raw of stripAudioTags(text).toLowerCase().replace(/[’']/g, "").split(/[^\p{L}\p{N}]+/u)) {
    if (!raw) continue;
    const m = /^([x×]?)(\d+)$/.exec(raw);
    if (m) {
      if (m[1]) out.push("x");
      out.push(...numberWords(Number(m[2])));
      continue;
    }
    // Stretched spellings ("gooood") compare as their short form.
    out.push(raw.replace(/(\p{L})\1{2,}/gu, "$1"));
  }
  return out;
}

export interface LineCheck {
  lineIndex: number;
  script: string;
  heard: string;
  wer: number;
  flagged: boolean;
}

/**
 * Align transcript words to script words (Levenshtein) and score each script
 * line by its word error rate. Inserted words count against the line of the
 * script word before them.
 */
export function alignLines(lines: string[], transcript: string, flagAbove: number = MEASURE.lineWerFlag): LineCheck[] {
  const ref: { w: string; line: number }[] = [];
  lines.forEach((l, i) => normWords(l).forEach((w) => ref.push({ w, line: i })));
  const hyp = normWords(transcript);
  const R = ref.length;
  const H = hyp.length;
  const d: Uint32Array[] = Array.from({ length: R + 1 }, () => new Uint32Array(H + 1));
  for (let i = 0; i <= R; i++) d[i][0] = i;
  for (let j = 0; j <= H; j++) d[0][j] = j;
  for (let i = 1; i <= R; i++)
    for (let j = 1; j <= H; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1].w === hyp[j - 1] ? 0 : 1));

  const errors = new Array(lines.length).fill(0);
  const heard: string[][] = lines.map(() => []);
  let i = R;
  let j = H;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (ref[i - 1].w === hyp[j - 1] ? 0 : 1)) {
      if (ref[i - 1].w !== hyp[j - 1]) errors[ref[i - 1].line]++;
      heard[ref[i - 1].line].unshift(hyp[j - 1]);
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      errors[ref[i - 1].line]++;
      i--;
    } else {
      const line = i > 0 ? ref[i - 1].line : 0;
      if (lines.length) {
        errors[line]++;
        heard[line].unshift(hyp[j - 1]);
      }
      j--;
    }
  }
  return lines.map((script, k) => {
    const n = normWords(script).length;
    const wer = n ? errors[k] / n : 0;
    return { lineIndex: k, script, heard: heard[k].join(" "), wer: +wer.toFixed(2), flagged: wer > flagAbove };
  });
}

/**
 * Profanity and slurs to catch in what the speech model heard. Stems match
 * the start of a word. Family-safe content means any hit is a failure.
 */
/** Blocked anywhere inside a word ("bullshit", "motherfucker"). */
const BLOCKED_ANYWHERE = ["fuck", "shit", "cunt", "nigg"];
/** Blocked as whole words, with common endings (bitches, retarded, dicks). */
const BLOCKED_WORDS = [
  "bitch", "dick", "cock", "pussy", "asshole", "ass", "bastard", "slut", "whore", "wank", "wanker", "twat", "bollocks", "piss", "damn", "crap", "tit",
  "dumbass", "jackass", "fag", "faggot", "retard", "spic", "chink", "kike", "wetback", "tranny", "paki", "coon", "gook", "raghead", "towelhead", "dyke",
];
// No "-y" ending: it would flag ordinary words like "cocky".
const ENDINGS = "(?:s|es|ed|er|ers|ing|in|head|heads|hole|holes)?";
const WORD_RE = new RegExp(`^(?:${BLOCKED_WORDS.join("|")})${ENDINGS}$`);
// Patois swears: spellings vary freely (bomba/bumba/bombo + clat/claat/clot).
const PATOIS: Array<[string, RegExp]> = [
  ["bombaclat", /^(?:bomb|bumb|bom|bum)[aou]?cl[aou]+t/],
  ["rasclat", /^ras+cl[aou]+t/],
  ["bloodclat", /^blo+dcl[aou]+t/],
  ["pussyclat", /^pus+ycl[aou]+t/],
];

/** Collapse every run of a repeated letter, so "RASCLAAAAT" and "rassclaat" both become "rasclat". */
const squash = (w: string) => w.replace(/(\p{L})\1+/gu, "$1");

/**
 * Which blocked word this is, whatever the spelling ("bombaclot" and
 * "BOMBACLAT" are the same word), or null if it isn't blocked.
 */
export function blockedKey(w: string): string | null {
  const any = BLOCKED_ANYWHERE.find((s) => w.includes(s));
  if (any) return any;
  const m = WORD_RE.exec(w);
  if (m) return BLOCKED_WORDS.find((b) => w.startsWith(b)) ?? w;
  const sq = squash(w);
  for (const [key, re] of PATOIS) if (re.test(w) || re.test(sq)) return key;
  return null;
}

export function isBlocked(w: string): boolean {
  return blockedKey(w) !== null;
}

/**
 * Blocked words the speech model heard. `unscripted` ones are not in the
 * script, so the voice produced them (a mispronunciation): those fail the gate.
 * `scripted` ones were written on purpose and are reported for a human to decide.
 */
export function profanityHits(transcript: string, scriptText = ""): { unscripted: string[]; scripted: string[] } {
  const inScript = new Set(normWords(scriptText).map(blockedKey).filter(Boolean));
  const heard = [...new Set(normWords(transcript).filter(isBlocked))];
  return { unscripted: heard.filter((w) => !inScript.has(blockedKey(w))), scripted: heard.filter((w) => inScript.has(blockedKey(w))) };
}

/* ---------- transcription (native) ---------- */

interface Recognizer {
  createStream(): { acceptWaveform(o: { sampleRate: number; samples: Float32Array }): void };
  decode(s: unknown): void;
  getResult(s: unknown): { text: string };
}
let recognizer: Recognizer | null = null;

function getRecognizer(): Recognizer {
  if (recognizer) return recognizer;
  const require = createRequire(import.meta.url);
  const sherpa = require("sherpa-onnx-node") as { OfflineRecognizer: new (c: unknown) => Recognizer };
  const f = modelFiles(asrModelDir());
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      whisper: { encoder: f.encoder, decoder: f.decoder, language: "en", task: "transcribe", tailPaddings: -1 },
      tokens: f.tokens,
      numThreads: Math.max(1, Math.min(8, cpus().length - 1)),
      provider: "cpu",
      debug: 0,
    },
  });
  return recognizer;
}

/**
 * Split audio into short pieces for Whisper, cutting in the gaps between
 * lines. Whisper skips whole sentences (often a second speaker's) in longer
 * chunks, and a cut inside a word garbles it; both were seen on render
 * c1417bc6. So: pick the gap (a run of frames below the silence threshold,
 * the same one sound coverage uses, voice-relative so music under it doesn't
 * hide gaps) whose middle is nearest `targetS`, within [minS, maxS]. Only if
 * there is no gap in that range, cut at the quietest frame.
 */
export function chunkBounds(samples: Float32Array, sampleRate: number, targetS = 4, minS = 2, maxS = 8): Array<[number, number]> {
  const db = frameDb(samples, sampleRate);
  const frameS = MEASURE.rmsFrameS;
  const frameN = Math.round(sampleRate * frameS);
  const sorted = [...db].sort((a, b) => a - b);
  const p99 = sorted[Math.min(sorted.length - 1, Math.round(0.99 * (sorted.length - 1)))] ?? 0;
  // Gaps between lines sit well under the voice but often above the music bed; −20 dB catches them.
  const quiet = db.map((v) => v < p99 - 20);
  // Middle frame of every quiet run at least 60 ms long.
  const gapMids: number[] = [];
  for (let k = 0; k < quiet.length; ) {
    if (!quiet[k]) {
      k++;
      continue;
    }
    let e = k;
    while (e < quiet.length && quiet[e]) e++;
    if ((e - k) * frameS >= 0.06) gapMids.push((k + e) >> 1);
    k = e;
  }

  const out: Array<[number, number]> = [];
  let startF = 0;
  while (startF * frameN < samples.length) {
    if ((db.length - startF) * frameS <= maxS) {
      out.push([startF * frameN, samples.length]);
      break;
    }
    const lo = startF + Math.round(minS / frameS);
    const hi = Math.min(db.length - 1, startF + Math.round(maxS / frameS));
    const target = startF + Math.round(targetS / frameS);
    const inRange = gapMids.filter((g) => g >= lo && g <= hi);
    let cut: number;
    if (inRange.length) cut = inRange.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    else {
      cut = lo;
      for (let k = lo; k <= hi; k++) if (db[k] < db[cut]) cut = k;
    }
    out.push([startF * frameN, cut * frameN]);
    startF = cut;
  }
  return out;
}

/** Whisper's non-speech markers: [BLANK_AUDIO], (music), and truncated ones like "[BLANK_AUD". */
export function stripMarkers(text: string): string {
  return text.replace(/\[[A-Z_ ]*\]?|\((?:music|applause|laughter|silence)[^)]*\)?/gi, " ").replace(/\s+/g, " ").trim();
}

export async function transcribe(samples: Float32Array, sampleRate: number, targetS = 4): Promise<string> {
  const rec = getRecognizer();
  const parts: string[] = [];
  for (const [a, b] of chunkBounds(samples, sampleRate, targetS, targetS / 2, targetS * 2)) {
    const stream = rec.createStream();
    stream.acceptWaveform({ sampleRate, samples: samples.subarray(a, b) });
    rec.decode(stream);
    parts.push(stripMarkers(rec.getResult(stream).text));
  }
  return parts.filter(Boolean).join(" ");
}

export interface TranscriptCheck {
  ran: boolean;
  reason?: string;
  transcript?: string;
  /** Second pass with different chunk boundaries. */
  transcriptAlt?: string;
  /** Heard but not in the script: a mispronunciation. Fails the gate. */
  profanity: string[];
  /** Heard by the whole-video pass but not when the line was transcribed on its own: a chunking artefact. Reported, not failed. */
  unconfirmedProfanity?: string[];
  /** In the script on purpose. Reported, not failed. */
  scriptedProfanity: string[];
  lines: LineCheck[];
  mismatchedLines: number;
  overallWer?: number;
}

/** Where one line sits in the final video, for re-checking a suspected word on its own. */
export interface LineWindow {
  startS: number;
  endS: number;
  text: string;
}

export async function transcriptCheck(samples: Float32Array, sampleRate: number, scriptLines: LooseLine[], windows?: LineWindow[]): Promise<TranscriptCheck> {
  const st = asrStatus();
  if (!st.configured) return { ran: false, reason: st.reason, profanity: [], scriptedProfanity: [], lines: [], mismatchedLines: 0 };
  // Two passes with different chunk boundaries: Whisper sometimes drops a
  // sentence depending on where a chunk starts, so each line keeps its better
  // match. Profanity counts if either pass heard it.
  const transcript = await transcribe(samples, sampleRate, 4);
  const transcriptAlt = await transcribe(samples, sampleRate, 6);
  // Whisper drops short shouts ("AIYOOO!"), so only spoken sentences are expected in the transcript.
  const spoken = scriptLines.map((l) => spokenText(l.text));
  const a = alignLines(spoken, transcript);
  const b = alignLines(spoken, transcriptAlt);
  const lines = a.map((l, i) => ({ ...(b[i].wer < l.wer ? b[i] : l), script: scriptLines[i].text }));
  const refWords = spoken.reduce((n, s) => n + normWords(s).length, 0);
  const errs = lines.reduce((n, l, i) => n + l.wer * normWords(spoken[i]).length, 0);
  const scriptText = scriptLines.map((l) => l.text).join(" ");
  const hits = profanityHits(`${transcript} ${transcriptAlt}`, scriptText);
  // Chunks that straddle a scene gap can turn a clean word into a swear word
  // ("Beta" → "Bitch"). With line timings, a hit only stands if transcribing
  // a line's own stretch of the final mix hears it again.
  let unconfirmed: string[] = [];
  if (hits.unscripted.length && windows?.length) {
    const confirmed = new Set<string>();
    for (const w of windows) {
      const a0 = Math.max(0, Math.floor((w.startS - 0.1) * sampleRate));
      const a1 = Math.min(samples.length, Math.ceil((w.endS + 0.1) * sampleRate));
      if (a1 - a0 < sampleRate * 0.2) continue;
      const heard = await transcribe(samples.subarray(a0, a1), sampleRate, 30);
      for (const h of profanityHits(heard, w.text).unscripted) confirmed.add(h);
    }
    unconfirmed = hits.unscripted.filter((h) => !confirmed.has(h));
    hits.unscripted = hits.unscripted.filter((h) => confirmed.has(h));
  }
  // Blocked words written into the script, whether or not the speech model caught them.
  const written = [...new Set(normWords(scriptText).filter(isBlocked))];
  return {
    ran: true,
    transcript,
    transcriptAlt,
    profanity: hits.unscripted,
    unconfirmedProfanity: unconfirmed,
    scriptedProfanity: [...new Set([...written, ...hits.scripted])],
    lines,
    mismatchedLines: lines.filter((l) => l.flagged).length,
    overallWer: refWords ? +(errs / refWords).toFixed(3) : 0,
  };
}

/* ---------- per-line check during voicing ---------- */

export function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

export interface LineVerdict {
  ok: boolean;
  heard: string;
  problems: string[];
}

/**
 * Judge one voiced line from what the speech model heard: a blocked word
 * that isn't in the line fails it, and so does a character name in the line
 * that nothing heard resembles (edit distance ≤ 2 allows Whisper's own
 * spellings like "Niigar" or "Hardek").
 */
export function judgeLine(text: string, heard: string, names: string[]): LineVerdict {
  const problems: string[] = [];
  const hits = profanityHits(heard, text);
  if (hits.unscripted.length) problems.push(`sounds like "${hits.unscripted.join(", ")}"`);
  const heardWords = normWords(heard);
  const lineWords = new Set(normWords(text));
  for (const name of names) {
    for (const part of normWords(name)) {
      if (part.length < 3 || !lineWords.has(part)) continue;
      if (!heardWords.some((h) => levenshtein(h, part) <= 2)) problems.push(`name "${name}" not heard`);
    }
  }
  return { ok: problems.length === 0, heard, problems };
}

/** Transcribe one voiced line (a short WAV) and judge it. */
export async function checkLineAudio(audioPath: string, text: string, names: string[]): Promise<LineVerdict> {
  const samples = await decodeMono(audioPath);
  return judgeLine(text, await transcribe(samples, MEASURE.audioSampleRate), names);
}
