import { describe, expect, it } from "vitest";
import { buildSceneTiming, buildTimedShotList, sceneOffsetS } from "./timing.js";
import { parseShotList } from "./schema/shotlist.js";
import { demoShotList } from "./fixtures/demo-shotlist.js";

const sl = parseShotList(demoShotList);
const fake = (durationS: number) => ({
  audioPath: "x.wav",
  durationS,
  words: [{ text: "hi", startS: 0, endS: durationS }],
  visemes: [],
  voiceId: "v",
  voiceProvider: "fake",
});

describe("timing", () => {
  it("lays lines back to back with pauses and pad", () => {
    const t = buildSceneTiming(sl, 0, [fake(2), fake(1)]);
    expect(t.lines[0].startS).toBeCloseTo(0.15);
    expect(t.lines[1].startS).toBeCloseTo(0.15 + 2 + sl.scenes[0].lines[0].pauseAfterS);
    const expectedEnd = 0.15 + 2 + sl.scenes[0].lines[0].pauseAfterS + 1 + sl.scenes[0].lines[1].pauseAfterS + sl.scenes[0].padS;
    expect(t.durationS).toBeGreaterThanOrEqual(expectedEnd - 1e-6);
    expect(t.durationS - expectedEnd).toBeLessThan(1 / 30);
    expect(Math.round(t.durationS * 30)).toBeCloseTo(t.durationS * 30, 6);
  });

  it("throws on line count mismatch", () => {
    expect(() => buildSceneTiming(sl, 0, [fake(1)])).toThrow(/expected 2/);
  });

  it("computes scene offsets and total", () => {
    const scenes = sl.scenes.map((s, i) => buildSceneTiming(sl, i, s.lines.map(() => fake(1.5))));
    const timed = buildTimedShotList(sl, scenes);
    expect(sceneOffsetS(timed, 0)).toBe(0);
    expect(sceneOffsetS(timed, 2)).toBeCloseTo(scenes[0].durationS + scenes[1].durationS, 3);
    expect(timed.totalDurationS).toBeCloseTo(scenes.reduce((a, s) => a + s.durationS, 0), 3);
  });
});
