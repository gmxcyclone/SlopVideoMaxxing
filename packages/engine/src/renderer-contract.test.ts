import { describe, expect, it } from "vitest";
import type { Renderer, RenderSceneInput, SceneClip } from "./interfaces";
import { CostTracker, SpendCapError } from "./cost";
import { parseShotList } from "./schema/shotlist";
import { parseStyleProfile } from "./schema/style-profile";
import { demoShotList } from "./fixtures/demo-shotlist";
import { demoStyleProfile } from "./fixtures/demo-style-profile";
import { buildSceneTiming } from "./timing";
import { rendererContract } from "./testing/renderer-contract";

/** A fake renderer used to validate the contract itself. */
class FakeRenderer implements Renderer {
  readonly id = "fake" as const;
  async status() {
    return { id: "fake", label: "Fake", configured: true };
  }
  estimateCostUsd() {
    return 0.5;
  }
  async renderScene(input: RenderSceneInput, cost: CostTracker): Promise<SceneClip> {
    cost.assertCanSpend(0.1);
    cost.record({ provider: "fake", kind: "render", units: 1, unitLabel: "scene", usd: 0.1 });
    return { sceneIndex: input.scene.index, path: `${input.workDir}/fake.mp4`, durationS: input.timing.durationS, costUsd: cost.totalUsd, producedBy: { renderer: this.id } };
  }
}

rendererContract("FakeRenderer", () => new FakeRenderer());

describe("spend caps", () => {
  it("stops a render before exceeding the per-video cap", async () => {
    const r = new FakeRenderer();
    const sl = parseShotList(demoShotList);
    const profile = parseStyleProfile(demoStyleProfile);
    const timing = buildSceneTiming(sl, 0, sl.scenes[0].lines.map(() => ({ audioPath: "", durationS: 1, words: [], visemes: [], voiceId: "v", voiceProvider: "f" })));
    const cost = new CostTracker({ perVideoUsd: 0.05, perDayUsd: 100, spentTodayUsd: 0 });
    await expect(r.renderScene({ shotList: sl, scene: sl.scenes[0], timing, profile, workDir: "/tmp" }, cost)).rejects.toBeInstanceOf(SpendCapError);
  });

  it("stops when the daily cap would be crossed", () => {
    const cost = new CostTracker({ perVideoUsd: 10, perDayUsd: 1, spentTodayUsd: 0.95 });
    expect(() => cost.assertCanSpend(0.1)).toThrow(SpendCapError);
    expect(() => cost.assertCanSpend(0.04)).not.toThrow();
  });
});
