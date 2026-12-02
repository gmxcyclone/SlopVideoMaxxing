import { execa, type ResultPromise } from "execa";
import { ffmpegPath, ffprobePath } from "./env.js";

export async function ffmpeg(args: string[], opts: { cwd?: string } = {}): Promise<void> {
  const r = await execa(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd: opts.cwd, reject: false });
  if (r.exitCode !== 0) throw new Error(`ffmpeg failed (${r.exitCode}): ${r.stderr || r.stdout}`);
}

/** Start ffmpeg reading image frames from stdin. Caller writes frames and ends stdin. */
export function ffmpegFramePipe(outPath: string, fps: number, codec: "mjpeg" | "png" = "mjpeg"): ResultPromise {
  return execa(
    ffmpegPath(),
    [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "image2pipe", "-c:v", codec, "-framerate", String(fps), "-i", "-",
      "-an",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-r", String(fps),
      outPath,
    ],
    { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
  );
}

export async function probeDurationS(path: string): Promise<number> {
  const r = await execa(ffprobePath(), ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path]);
  const d = Number(r.stdout.trim());
  if (!Number.isFinite(d)) throw new Error(`could not probe duration of ${path}: ${r.stdout}`);
  return d;
}

export async function toWav(inPath: string, outPath: string, sampleRate = 48000): Promise<void> {
  await ffmpeg(["-i", inPath, "-ar", String(sampleRate), "-ac", "1", "-c:a", "pcm_s16le", outPath]);
}
