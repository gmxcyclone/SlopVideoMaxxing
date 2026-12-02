import { describe, expect, it } from "vitest";
import type { Renderer, RenderSceneInput } from "../interfaces.js";
import { CostTracker } from "../cost.js";
import { parseShotList } from "../schema/shotlist.js";
import { parseStyleProfile } from "../schema/style-profile.js";
import { demoShotList } from "../fixtures/demo-shotlist.js";
import { demoStyleProfile } from "../fixtures/demo-style-profile.js";
import { buildSceneTiming, buildTimedShotList } from "../timing.js";

/**
 * Contract every Renderer must satisfy. Real renderers call this from their
 * own test file. `opts.workDir` must be writable; `opts.sceneIndex` picks a
 * scene from the demo fixture (default 1, the shortest).
 */
export function rendererContract(name: string, make: () => Renderer, opts: { workDir?: string; sceneIndex?: number; skipRender?: boolean } = {}) {
  describe(`Renderer contract: ${name}`, () => {
    const sl = parseShotList(demoShotList);
    const profile = parseStyleProfile(demoStyleProfile);
    const scenes = sl.scenes.map((s, i) =>
      buildSceneTiming(
        sl,
        i,
        s.lines.map((l) => ({
          audioPath: "none.wav",
          durationS: 1,
          words: l.text.split(" ").map((w, k, arr) => ({ text: w, startS: k / arr.length, endS: (k + 1) / arr.length })),
          visemes: [],
          voiceId: "v",
          voiceProvider: "fake",
        })),
      ),
    );
    const timed = buildTimedShotList(sl, scenes);
    const idx = opts.sceneIndex ?? 1;

    it("reports a status with an id and configured flag", async () => {
      const r = make();
      const s = await r.status();
      expect(s.id).toBe(r.id);
      expect(typeof s.configured).toBe("boolean");
      if (!s.configured) expect(s.reason).toBeTruthy();
    });

    it("estimates a non-negative cost", () => {
      const r = make();
      expect(r.estimateCostUsd(timed, profile)).toBeGreaterThanOrEqual(0);
    });

    (opts.skipRender ? it.skip : it)("renders a scene clip with the scene's exact duration and records cost", async () => {
      const r = make();
      const cost = new CostTracker();
      const input: RenderSceneInput = { shotList: sl, scene: sl.scenes[idx], timing: scenes[idx], profile, workDir: opts.workDir ?? "/tmp" };
      const clip = await r.renderScene(input, cost);
      expect(clip.sceneIndex).toBe(idx);
      expect(clip.durationS).toBeCloseTo(scenes[idx].durationS, 2);
      expect(clip.path).toBeTruthy();
      expect(clip.producedBy.renderer).toBe(r.id);
      expect(clip.costUsd).toBe(cost.totalUsd);
    });
  });
}
