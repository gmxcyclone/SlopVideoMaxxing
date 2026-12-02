import { config } from "dotenv";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { computeCapabilities } from "@svm/engine";

const here = dirname(fileURLToPath(import.meta.url));
export const WORKER_ROOT = resolve(here, "..");
export const REPO_ROOT = resolve(WORKER_ROOT, "..");

// .env.local wins over .env (dotenv never overrides a variable already set).
config({ path: resolve(REPO_ROOT, ".env.local"), quiet: true });
config({ path: resolve(REPO_ROOT, ".env"), quiet: true });

export const env = process.env;
export const capabilities = computeCapabilities(env);

export const CACHE_DIR = resolve(WORKER_ROOT, env.WORKER_CACHE_DIR || ".cache");
export const OUT_DIR = resolve(WORKER_ROOT, "out");
export const ASSETS_DIR = resolve(WORKER_ROOT, "assets");

/** ffmpeg: FFMPEG_PATH, then PATH, then the winget install location on Windows. */
export function ffmpegPath(): string {
  if (env.FFMPEG_PATH && existsSync(env.FFMPEG_PATH)) return env.FFMPEG_PATH;
  if (process.platform === "win32") {
    const local = env.LOCALAPPDATA;
    if (local) {
      const candidates = [
        resolve(local, "Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.1-full_build/bin/ffmpeg.exe"),
        resolve(local, "Microsoft/WinGet/Links/ffmpeg.exe"),
      ];
      for (const c of candidates) if (existsSync(c)) return c;
    }
  }
  return "ffmpeg";
}

export function ffprobePath(): string {
  const f = ffmpegPath();
  return f.endsWith("ffmpeg.exe") ? f.replace(/ffmpeg\.exe$/, "ffprobe.exe") : f === "ffmpeg" ? "ffprobe" : f.replace(/ffmpeg$/, "ffprobe");
}

export function spendCapsFromEnv(spentTodayUsd = 0) {
  return {
    perVideoUsd: Number(env.SPEND_CAP_PER_VIDEO_USD ?? 5),
    perDayUsd: Number(env.SPEND_CAP_PER_DAY_USD ?? 25),
    spentTodayUsd,
  };
}
