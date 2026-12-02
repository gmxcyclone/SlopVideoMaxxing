import type { Renderer, RendererId } from "@svm/engine";
import { LowPolyRenderer } from "./lowpoly/renderer.js";
import { GenerativeRenderer } from "./generative/renderer.js";

const lowpoly = new LowPolyRenderer();
const generative = new GenerativeRenderer();

export const renderers: Record<RendererId, Renderer> = { lowpoly3d: lowpoly, generative };

export function getRenderer(id: RendererId): Renderer {
  const r = renderers[id];
  if (!r) throw new Error(`unknown renderer ${id}`);
  return r;
}

export async function shutdownRenderers(): Promise<void> {
  await lowpoly.shutdown();
}
