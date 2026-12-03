import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { ffmpeg } from "../ffmpeg";

/** Midpoint of every shot, for the contact sheet. */
export function shotMidpoints(cutsS: number[], durationS: number): number[] {
  const bounds = [0, ...cutsS, durationS];
  return bounds.slice(1).map((b, i) => (bounds[i] + b) / 2);
}

/**
 * One frame per shot, tiled left to right, top to bottom, into a PNG.
 * Tiles are 216×384 (a fifth of 1080×1920), six per row.
 */
export async function makeContactSheet(mp4Path: string, midpointsS: number[], outPng: string, cols = 6): Promise<string> {
  const dir = `${outPng}.frames`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < midpointsS.length; i++) {
    await ffmpeg(["-ss", midpointsS[i].toFixed(3), "-i", mp4Path, "-frames:v", "1", "-vf", "scale=216:384", join(dir, `f${String(i).padStart(4, "0")}.png`)]);
  }
  const n = (await readdir(dir)).length;
  const rows = Math.max(1, Math.ceil(n / cols));
  await ffmpeg(["-framerate", "1", "-i", join(dir, "f%04d.png"), "-vf", `tile=${Math.min(cols, n)}x${rows}:padding=6:margin=6:color=0x111111`, "-frames:v", "1", outPng]);
  await rm(dir, { recursive: true, force: true });
  return outPng;
}
