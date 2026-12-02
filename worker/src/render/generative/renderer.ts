import type { CostTracker, ProviderStatus, Renderer, RenderSceneInput, SceneClip, StyleProfile, TimedShotList } from "@svm/engine";
import { PRICES } from "@svm/engine";
import { capabilities } from "../../env.js";

/**
 * Renderer B: generative video through a VideoModelProvider (Higgsfield).
 * NOT IMPLEMENTED YET — Milestone 2. The interface, status reporting and
 * cost estimate are real; renderScene throws so nothing is faked.
 */
export class GenerativeRenderer implements Renderer {
  readonly id = "generative" as const;

  async status(): Promise<ProviderStatus> {
    const cap = capabilities.rendererGenerative;
    return {
      id: this.id,
      label: "Generative video (Higgsfield)",
      configured: false,
      reason: cap.enabled ? "Not implemented yet (Milestone 2)." : `${cap.reason} Also not implemented yet (Milestone 2).`,
    };
  }

  estimateCostUsd(timed: TimedShotList, profile: StyleProfile): number {
    const model = profile.generative.model;
    const perS = PRICES.higgsfield.perSecond[model] ?? 0.1;
    const chars = timed.shotList.characters.length;
    return timed.totalDurationS * perS + chars * (PRICES.higgsfield.perImage["soul-2"] ?? 0.01);
  }

  async renderScene(_input: RenderSceneInput, _cost: CostTracker): Promise<SceneClip> {
    throw new Error("Generative renderer is not implemented yet (Milestone 2).");
  }
}
