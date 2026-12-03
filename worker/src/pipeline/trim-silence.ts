import { rename } from "node:fs/promises";
import type { SynthesizeResult } from "@svm/engine";
import { ffmpeg, probeDurationS } from "../ffmpeg";
import { decodeMono, frameDb, percentile } from "../qa/sound";
import { MEASURE } from "../qa/targets";

/** Keep this much air either side of the speech so consonants aren't clipped. */
const MARGIN_S = 0.04;
/** Anything quieter than the line's loud part minus this is silence. */
const QUIET_DB = 35;
const FRAME_S = 0.02;
/** A pause inside a line longer than this is shortened to KEEP_GAP_S. */
const MAX_GAP_S = 0.25;
const KEEP_GAP_S = 0.12;

export interface Segment {
  startS: number;
  endS: number;
}

/**
 * The parts of a clip to keep, from 20 ms RMS frames: from the first to the
 * last frame within QUIET_DB of the clip's p99 level (plus a margin), with
 * any quiet run longer than MAX_GAP_S inside cut down to KEEP_GAP_S. Pure, for tests.
 */
export function keepSegments(db: Float32Array | number[], frameS = FRAME_S): Segment[] | null {
  const arr = Array.from(db);
  if (!arr.length) return null;
  const floor = percentile(arr, 99) - QUIET_DB;
  const loud = arr.map((d) => d > floor);
  const first = loud.indexOf(true);
  const last = loud.lastIndexOf(true);
  if (first < 0) return null;
  const total = arr.length * frameS;
  const segs: Segment[] = [];
  let segStart = Math.max(0, first * frameS - MARGIN_S);
  let i = first;
  while (i <= last) {
    if (loud[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j <= last && !loud[j]) j++;
    const gapS = (j - i) * frameS;
    if (gapS > MAX_GAP_S) {
      // Keep half the allowed gap on each side of the cut.
      segs.push({ startS: segStart, endS: i * frameS + KEEP_GAP_S / 2 });
      segStart = j * frameS - KEEP_GAP_S / 2;
    }
    i = j;
  }
  segs.push({ startS: segStart, endS: Math.min(total, (last + 1) * frameS + MARGIN_S) });
  return segs;
}

/** Map a time in the original clip to the trimmed clip. Times inside a removed stretch land on its cut. */
export function mapTime(t: number, segs: Segment[]): number {
  let out = 0;
  for (const s of segs) {
    if (t < s.startS) return out;
    if (t <= s.endS) return out + (t - s.startS);
    out += s.endS - s.startS;
  }
  return out;
}

/**
 * Cut leading and trailing silence off a voiced line, shorten long pauses
 * inside it (ElevenLabs v3 adds up to a second of lead-in and pauses between
 * sentences), and shift its word and viseme timings to match. Speech should
 * be continuous (brief §4). Rewrites the WAV in place.
 */
export async function trimLineSilence<T extends Pick<SynthesizeResult, "audioPath" | "durationS" | "words" | "visemes">>(r: T): Promise<T> {
  const samples = await decodeMono(r.audioPath);
  const segs = keepSegments(frameDb(samples, MEASURE.audioSampleRate));
  if (!segs) return r;
  const kept = segs.reduce((n, s) => n + s.endS - s.startS, 0);
  if (r.durationS - kept < 0.05) return r;
  const tmp = r.audioPath.replace(/\.wav$/i, "") + ".trim.wav";
  const parts = segs.map((s, i) => `[0:a]atrim=start=${s.startS.toFixed(3)}:end=${s.endS.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
  const filter = `${parts.join(";")};${segs.map((_, i) => `[a${i}]`).join("")}concat=n=${segs.length}:v=0:a=1[out]`;
  await ffmpeg(["-y", "-i", r.audioPath, "-filter_complex", filter, "-map", "[out]", "-c:a", "pcm_s16le", tmp]);
  await rename(tmp, r.audioPath);
  const durationS = await probeDurationS(r.audioPath);
  const m = (t: number) => Math.min(durationS, mapTime(t, segs));
  return {
    ...r,
    durationS,
    words: r.words.map((w) => ({ ...w, startS: m(w.startS), endS: Math.max(m(w.startS), m(w.endS)) })),
    visemes: r.visemes.map((v) => ({ ...v, startS: m(v.startS), endS: Math.max(m(v.startS), m(v.endS)) })),
  };
}
