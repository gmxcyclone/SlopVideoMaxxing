import { execa } from "execa";
import { ffmpegPath } from "../env";
import { MEASURE } from "./targets";

export interface CutMetrics {
  /** Seconds from the start at which each cut lands. */
  cutsS: number[];
  shots: number;
  shotDurationsS: number[];
  medianShotS: number;
  longestShotS: number;
  /** Time of the first cut; the whole duration if there is none. */
  firstCutS: number;
}

/** Mean absolute difference between two equal-length grayscale frames, 0–255. */
export function frameDiff(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Cuts from consecutive frame samples: a cut is a difference above the
 * threshold at least `minGapS` after the previous cut (or the start).
 */
export function detectCuts(frames: Uint8Array[], fps: number, durationS: number, threshold: number = MEASURE.cutThreshold, minGapS: number = MEASURE.cutMinGapS): CutMetrics {
  const cutsS: number[] = [];
  let last = 0;
  for (let i = 1; i < frames.length; i++) {
    const t = i / fps;
    if (frameDiff(frames[i - 1], frames[i]) > threshold && t - last >= minGapS) {
      cutsS.push(t);
      last = t;
    }
  }
  const bounds = [0, ...cutsS, durationS];
  const shotDurationsS = bounds.slice(1).map((b, i) => +(b - bounds[i]).toFixed(3));
  return {
    cutsS,
    shots: shotDurationsS.length,
    shotDurationsS,
    medianShotS: +median(shotDurationsS).toFixed(2),
    longestShotS: +Math.max(...shotDurationsS).toFixed(2),
    firstCutS: +(cutsS[0] ?? durationS).toFixed(2),
  };
}

/** Decode the video to tiny grayscale frames at the measurement rate. */
export async function sampleFrames(mp4Path: string): Promise<Uint8Array[]> {
  const { cutFps, cutWidth, cutHeight } = MEASURE;
  const r = await execa(
    ffmpegPath(),
    ["-hide_banner", "-loglevel", "error", "-i", mp4Path, "-vf", `fps=${cutFps},scale=${cutWidth}:${cutHeight}:flags=area,format=gray`, "-f", "rawvideo", "-"],
    { encoding: "buffer", maxBuffer: 1024 * 1024 * 512 },
  );
  const buf = r.stdout as Uint8Array;
  const size = cutWidth * cutHeight;
  const frames: Uint8Array[] = [];
  for (let off = 0; off + size <= buf.length; off += size) frames.push(buf.subarray(off, off + size));
  return frames;
}

export async function measureCuts(mp4Path: string, durationS: number): Promise<CutMetrics> {
  return detectCuts(await sampleFrames(mp4Path), MEASURE.cutFps, durationS);
}
