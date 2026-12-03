import { execa } from "execa";
import { ffmpegPath } from "../env";
import { MEASURE } from "./targets";

export interface Pause {
  startS: number;
  durationS: number;
}

export interface SoundMetrics {
  soundCoveragePct: number;
  thresholdDb: number;
  pauses: Pause[];
  pausesOver04: number;
}

/** Decode the soundtrack to mono float samples. */
export async function decodeMono(mp4Path: string, sampleRate: number = MEASURE.audioSampleRate): Promise<Float32Array> {
  const r = await execa(
    ffmpegPath(),
    ["-hide_banner", "-loglevel", "error", "-i", mp4Path, "-vn", "-ac", "1", "-ar", String(sampleRate), "-f", "f32le", "-"],
    { encoding: "buffer", maxBuffer: 1024 * 1024 * 512 },
  );
  const b = r.stdout as Uint8Array;
  // Copy into an aligned buffer: the pipe buffer's offset need not be a multiple of 4.
  const aligned = new ArrayBuffer(b.byteLength - (b.byteLength % 4));
  new Uint8Array(aligned).set(b.subarray(0, aligned.byteLength));
  return new Float32Array(aligned);
}

/** RMS level of each frame in dBFS (−120 for digital silence). */
export function frameDb(samples: Float32Array, sampleRate: number, frameS: number = MEASURE.rmsFrameS): number[] {
  const n = Math.round(sampleRate * frameS);
  const out: number[] = [];
  for (let off = 0; off + n <= samples.length; off += n) {
    let s = 0;
    for (let i = off; i < off + n; i++) s += samples[i] * samples[i];
    const rms = Math.sqrt(s / n);
    out.push(rms > 1e-6 ? 20 * Math.log10(rms) : -120);
  }
  return out;
}

export function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))];
}

/** Coverage and pauses from per-frame levels. */
export function soundFromFrames(db: number[], frameS: number = MEASURE.rmsFrameS): SoundMetrics {
  const thresholdDb = percentile(db, 99) - MEASURE.silenceBelowP99Db;
  let loud = 0;
  const pauses: Pause[] = [];
  let runStart = -1;
  const close = (end: number) => {
    const d = (end - runStart) * frameS;
    if (d >= MEASURE.pauseMinS - 1e-9) pauses.push({ startS: +(runStart * frameS).toFixed(2), durationS: +d.toFixed(2) });
    runStart = -1;
  };
  db.forEach((v, i) => {
    if (v >= thresholdDb) {
      loud++;
      if (runStart >= 0) close(i);
    } else if (runStart < 0) runStart = i;
  });
  if (runStart >= 0) close(db.length);
  return {
    soundCoveragePct: db.length ? +((100 * loud) / db.length).toFixed(1) : 0,
    thresholdDb: +thresholdDb.toFixed(1),
    pauses,
    pausesOver04: pauses.filter((p) => p.durationS > MEASURE.longPauseS).length,
  };
}
