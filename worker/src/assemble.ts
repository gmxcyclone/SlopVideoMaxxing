import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SceneClip, TimedShotList } from "@svm/engine";
import { sceneOffsetS } from "@svm/engine";
import { ASSETS_DIR } from "./env.js";
import { ffmpeg, probeDurationS } from "./ffmpeg.js";

export interface AssembleResult {
  mp4Path: string;
  durationS: number;
  audioEvents: number;
  warnings: string[];
}

/**
 * Concatenate scene clips, lay voice lines and SFX at their absolute times,
 * add the music loop ducked under the voice, and mux to H.264/AAC MP4.
 */
export async function assembleVideo(timed: TimedShotList, clips: SceneClip[], workDir: string, outPath: string): Promise<AssembleResult> {
  const warnings: string[] = [];
  const sorted = [...clips].sort((a, b) => a.sceneIndex - b.sceneIndex);
  if (sorted.length !== timed.scenes.length) throw new Error(`expected ${timed.scenes.length} clips, got ${sorted.length}`);

  // 1. Video concat (same encoder settings, stream copy).
  const listPath = join(workDir, "concat.txt");
  await writeFile(listPath, sorted.map((c) => `file '${c.path.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
  const videoPath = join(workDir, "video.mp4");
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", videoPath]);
  const total = timed.totalDurationS;

  // 2. Audio graph.
  const inputs: string[] = [];
  const filters: string[] = [];
  const voiceLabels: string[] = [];
  const sfxLabels: string[] = [];
  let n = 1; // input 0 is the concatenated video
  const addInput = (path: string, extra: string[] = []) => {
    inputs.push(...extra, "-i", path);
    return n++;
  };

  for (const sc of timed.scenes) {
    const off = sceneOffsetS(timed, sc.sceneIndex);
    for (const line of sc.lines) {
      const idx = addInput(line.audioPath);
      const ms = Math.round((off + line.startS) * 1000);
      filters.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${ms}:all=1[v${idx}]`);
      voiceLabels.push(`[v${idx}]`);
    }
    const scene = timed.shotList.scenes[sc.sceneIndex];
    for (const cue of scene.sfx) {
      const file = join(ASSETS_DIR, "sfx", `${cue.id}.wav`);
      if (!existsSync(file)) {
        warnings.push(`missing sfx asset ${cue.id}; run \`npm run sfx -w worker\``);
        continue;
      }
      const idx = addInput(file);
      const ms = Math.round((off + cue.atS) * 1000);
      filters.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=mono,volume=${cue.gainDb}dB,adelay=${ms}:all=1[s${idx}]`);
      sfxLabels.push(`[s${idx}]`);
    }
  }

  let musicLabel: string | null = null;
  if (timed.shotList.music) {
    const file = join(ASSETS_DIR, "music", `${timed.shotList.music.trackId}.wav`);
    if (!existsSync(file)) warnings.push(`missing music asset ${timed.shotList.music.trackId}; run \`npm run sfx -w worker\``);
    else {
      const idx = addInput(file, ["-stream_loop", "-1"]);
      filters.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=mono,atrim=0:${total},volume=${timed.shotList.music.gainDb}dB[m]`);
      musicLabel = "[m]";
    }
  }

  const mixParts: string[] = [];
  if (voiceLabels.length) {
    filters.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:normalize=0:duration=longest[voice]`);
    mixParts.push("[voice]");
  }
  if (sfxLabels.length) {
    filters.push(`${sfxLabels.join("")}amix=inputs=${sfxLabels.length}:normalize=0:duration=longest[sfx]`);
    mixParts.push("[sfx]");
  }
  if (musicLabel) {
    if (voiceLabels.length) {
      // Duck music under the voice bus.
      filters.push(`[voice]asplit=2[voice2][voicesc]`);
      filters.push(`${musicLabel}[voicesc]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=400:makeup=1[mduck]`);
      mixParts[mixParts.indexOf("[voice]")] = "[voice2]";
      mixParts.push("[mduck]");
    } else mixParts.push(musicLabel);
  }
  if (!mixParts.length) {
    warnings.push("no audio events; output is silent");
    filters.push(`anullsrc=r=48000:cl=mono,atrim=0:${total}[out]`);
  } else if (mixParts.length === 1) {
    filters.push(`${mixParts[0]}apad,atrim=0:${total},alimiter=limit=0.95[out]`);
  } else {
    filters.push(`${mixParts.join("")}amix=inputs=${mixParts.length}:normalize=0:duration=longest,apad,atrim=0:${total},alimiter=limit=0.95[out]`);
  }

  const args = [
    "-i", videoPath,
    ...inputs,
    "-filter_complex", filters.join(";"),
    "-map", "0:v:0", "-map", "[out]",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    "-movflags", "+faststart",
    "-shortest",
    outPath,
  ];
  await ffmpeg(args);
  const durationS = await probeDurationS(outPath);
  return { mp4Path: outPath, durationS, audioEvents: voiceLabels.length + sfxLabels.length + (musicLabel ? 1 : 0), warnings };
}
