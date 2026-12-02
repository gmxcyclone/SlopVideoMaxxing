import type { SceneTiming, ShotList, TimedLine, TimedShotList } from "./schema/shotlist.js";
import type { SynthesizeResult } from "./interfaces.js";

/**
 * Build scene timings from synthesized lines. Lines play back to back with
 * their pauseAfterS; the scene lasts until the last line ends plus padS.
 * Pure function so it can be unit tested without audio.
 */
export function buildSceneTiming(
  shotList: ShotList,
  sceneIndex: number,
  synthesized: Array<Pick<SynthesizeResult, "audioPath" | "durationS" | "words" | "visemes" | "voiceId"> & { voiceProvider: string }>,
): SceneTiming {
  const scene = shotList.scenes[sceneIndex];
  if (synthesized.length !== scene.lines.length) {
    throw new Error(`scene ${sceneIndex}: expected ${scene.lines.length} synthesized lines, got ${synthesized.length}`);
  }
  let cursor = scene.lines.length ? 0.15 : 0;
  const lines: TimedLine[] = scene.lines.map((line, i) => {
    const s = synthesized[i];
    const t: TimedLine = {
      lineIndex: i,
      characterId: line.characterId,
      text: line.text,
      emotion: line.emotion,
      startS: cursor,
      durationS: s.durationS,
      audioPath: s.audioPath,
      words: s.words,
      visemes: s.visemes,
      voiceProvider: s.voiceProvider,
      voiceId: s.voiceId,
    };
    cursor += s.durationS + line.pauseAfterS;
    return t;
  });
  const minScene = 1.5;
  // Snap to the frame grid so clip length and audio offsets agree exactly.
  const raw = Math.max(minScene, cursor + scene.padS);
  const durationS = Math.ceil(raw * shotList.fps - 1e-6) / shotList.fps;
  return { sceneIndex, durationS: round3(durationS), lines };
}

export function buildTimedShotList(shotList: ShotList, scenes: SceneTiming[]): TimedShotList {
  const totalDurationS = round3(scenes.reduce((s, sc) => s + sc.durationS, 0));
  return { shotList, scenes, totalDurationS };
}

/** Absolute start time of a scene within the final video. */
export function sceneOffsetS(timed: TimedShotList, sceneIndex: number): number {
  let t = 0;
  for (let i = 0; i < sceneIndex; i++) t += timed.scenes[i].durationS;
  return round3(t);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
