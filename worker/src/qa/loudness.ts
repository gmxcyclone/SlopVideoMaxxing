import { execa } from "execa";
import { ffmpegPath } from "../env";

export interface LoudnessMetrics {
  integratedLufs: number | null;
  truePeakDbtp: number | null;
}

/** Parse the summary block ffmpeg's ebur128 filter prints at the end. */
export function parseEbur128(stderr: string): LoudnessMetrics {
  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  const i = /I:\s+(-?[\d.]+|-inf)\s+LUFS/.exec(summary);
  const tp = /True peak:\s*[\r\n]+\s*Peak:\s+(-?[\d.]+|-inf)\s+dBFS/.exec(summary);
  const num = (m: RegExpExecArray | null) => (m && m[1] !== "-inf" ? Number(m[1]) : null);
  return { integratedLufs: num(i), truePeakDbtp: num(tp) };
}

export async function measureLoudness(mp4Path: string): Promise<LoudnessMetrics> {
  const r = await execa(ffmpegPath(), ["-hide_banner", "-nostats", "-i", mp4Path, "-vn", "-filter_complex", "ebur128=peak=true", "-f", "null", "-"], { reject: false });
  return parseEbur128(r.stderr);
}
