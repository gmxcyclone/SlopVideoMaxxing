import type { Renderer, RendererId } from "@svm/engine";
import { LowPolyRenderer } from "./lowpoly/renderer";
import { GenerativeRenderer } from "./generative/renderer";
import { CinematicRenderer } from "./cinematic/renderer";
import { HiggsfieldClips, HiggsfieldStills } from "./cinematic/images";
import { anthropic } from "../providers/llm/anthropic";
import { capabilities, CACHE_DIR, env } from "../env";

const lowpoly = new LowPolyRenderer();
const generative = new GenerativeRenderer();
const cinematic = new CinematicRenderer({
  stills: new HiggsfieldStills(env),
  clips: new HiggsfieldClips(env),
  llm: () => (capabilities.llm.enabled ? anthropic : null),
  cacheDir: CACHE_DIR,
});

export const renderers: Record<RendererId, Renderer> = { lowpoly3d: lowpoly, generative, cinematic };

export function getRenderer(id: RendererId): Renderer {
  const r = renderers[id];
  if (!r) throw new Error(`unknown renderer ${id}`);
  return r;
}

export async function shutdownRenderers(): Promise<void> {
  await lowpoly.shutdown();
  await cinematic.shutdown();
}
