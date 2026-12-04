import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { HiggsfieldClient } from "@higgsfield/client";
import { createHiggsfieldClient } from "@higgsfield/client/v2";
import { higgsfieldCredentials, PRICES, type CostTracker, type LLMProvider } from "@svm/engine";

/**
 * Stills for the cinematic renderer. Generated images are cached on disk by
 * model + prompt, so re-rendering a video never pays for the same image twice.
 */

export interface StillRequest {
  prompt: string;
  model: string;
}

export interface StillSource {
  readonly id: string;
  /** Why it can't run, or null when it can. */
  unavailable(): string | null;
  estimateUsd(model: string): number;
  /** Returns a local image path. */
  generate(req: StillRequest, cacheDir: string, cost: CostTracker): Promise<{ path: string; cached: boolean }>;
}

export function imagePriceUsd(model: string): number {
  return PRICES.higgsfield.perImage[model] ?? PRICES.higgsfield.perImageFallback;
}

export function stillCacheKey(req: StillRequest): string {
  return createHash("sha256").update(`${req.model}\n${req.prompt}`).digest("hex").slice(0, 24);
}

export class HiggsfieldStills implements StillSource {
  readonly id = "higgsfield";
  constructor(private readonly env: Record<string, string | undefined>) {}

  unavailable(): string | null {
    return higgsfieldCredentials(this.env) ? null : "HF_CREDENTIALS (key-id:key-secret) is not set, so AI images can't be generated. Set the style profile's cinematic.images to \"placeholder\" to test without them.";
  }

  estimateUsd(model: string): number {
    return imagePriceUsd(model);
  }

  async generate(req: StillRequest, cacheDir: string, cost: CostTracker): Promise<{ path: string; cached: boolean }> {
    await mkdir(cacheDir, { recursive: true });
    const key = stillCacheKey(req);
    for (const ext of ["png", "jpg", "webp"]) {
      const p = join(cacheDir, `${key}.${ext}`);
      if (existsSync(p)) return { path: p, cached: true };
    }
    const credentials = higgsfieldCredentials(this.env);
    if (!credentials) throw new Error(this.unavailable()!);
    const usd = this.estimateUsd(req.model);
    cost.assertCanSpend(usd);
    const client = createHiggsfieldClient({ credentials });
    let res;
    try {
      res = await client.subscribe(req.model, { input: { prompt: req.prompt, aspect_ratio: "9:16" }, withPolling: true });
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).replace(/Key\s+[^\s:]+:[^\s]+/g, "Key [redacted]");
      throw new Error(`Higgsfield image request failed (${req.model}): ${msg}`);
    }
    const url = res.images?.[0]?.url;
    if (res.status !== "completed" || !url) {
      throw new Error(`Higgsfield image request ${res.request_id} ended "${res.status}" with no image${res.status === "nsfw" ? " (moderation; reword the prompt)" : ""}.`);
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error(`downloading Higgsfield image failed: HTTP ${r.status}`);
    const type = r.headers.get("content-type") ?? "";
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    const path = join(cacheDir, `${key}.${ext}`);
    await writeFile(path, Buffer.from(await r.arrayBuffer()));
    await writeFile(join(cacheDir, `${key}.json`), JSON.stringify({ ...req, requestId: res.request_id, url }, null, 2));
    cost.record({ provider: "higgsfield", kind: "image", units: 1, unitLabel: "images", usd, note: `${req.model} ${res.request_id} (list-price estimate)` });
    return { path, cached: false };
  }
}

/** Price of one clip from the list in @svm/engine PRICES. */
export function clipPriceUsd(model: string, seconds: number): number {
  return (PRICES.higgsfield.perSecond[model] ?? PRICES.higgsfield.perSecondFallback) * seconds;
}

export interface ClipRequest {
  /** Local still made by a StillSource; its Higgsfield URL is read from the cache file beside it. */
  imagePath: string;
  motion: string;
  model: string;
  seconds: number;
}

export interface ClipSource {
  readonly id: string;
  unavailable(): string | null;
  estimateUsd(model: string, seconds: number): number;
  /** Returns a local MP4 path. */
  generate(req: ClipRequest, cacheDir: string, cost: CostTracker): Promise<{ path: string; cached: boolean }>;
}

/** Image-to-video on Higgsfield (Kling): the still is the first frame, `motion` says what moves. */
export class HiggsfieldClips implements ClipSource {
  readonly id = "higgsfield";
  constructor(private readonly env: Record<string, string | undefined>) {}

  unavailable(): string | null {
    return higgsfieldCredentials(this.env) ? null : "HF_CREDENTIALS (key-id:key-secret) is not set, so stills can't be animated. Set the style profile's cinematic.video to \"none\" to use camera moves only.";
  }

  estimateUsd(model: string, seconds: number): number {
    return clipPriceUsd(model, seconds);
  }

  /** A public URL for the still: the one Higgsfield returned when it made it, or a fresh upload. */
  private async publicUrl(imagePath: string, credentials: string): Promise<string> {
    const meta = imagePath.replace(/\.(png|jpg|webp)$/, ".json");
    const info = existsSync(meta) ? (JSON.parse(await readFile(meta, "utf8")) as { url?: string }) : {};
    if (info.url) {
      const head = await fetch(info.url, { method: "HEAD" }).catch(() => null);
      if (head?.ok) return info.url;
    }
    const [apiKey, apiSecret] = [credentials.slice(0, credentials.indexOf(":")), credentials.slice(credentials.indexOf(":") + 1)];
    const ext = imagePath.endsWith(".png") ? "png" : imagePath.endsWith(".webp") ? "webp" : "jpeg";
    const url = await new HiggsfieldClient({ apiKey, apiSecret }).uploadImage(await readFile(imagePath), ext);
    await writeFile(meta, JSON.stringify({ ...info, url }, null, 2));
    return url;
  }

  async generate(req: ClipRequest, cacheDir: string, cost: CostTracker): Promise<{ path: string; cached: boolean }> {
    await mkdir(cacheDir, { recursive: true });
    const still = createHash("sha256").update(await readFile(req.imagePath)).digest("hex").slice(0, 16);
    const key = createHash("sha256").update(`${req.model}
${req.seconds}
${req.motion}
${still}`).digest("hex").slice(0, 24);
    const path = join(cacheDir, `${key}.mp4`);
    if (existsSync(path)) return { path, cached: true };
    const credentials = higgsfieldCredentials(this.env);
    if (!credentials) throw new Error(this.unavailable()!);
    const usd = this.estimateUsd(req.model, req.seconds);
    cost.assertCanSpend(usd);
    const imageUrl = await this.publicUrl(req.imagePath, credentials);
    const client = createHiggsfieldClient({ credentials });
    let res;
    try {
      res = await client.subscribe(req.model, {
        input: { prompt: req.motion || "subtle natural motion, slow camera drift", image_url: imageUrl, duration: req.seconds, negative_prompt: "text, letters, watermark, distorted faces, morphing" },
        withPolling: true,
      });
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).replace(/Key\s+[^\s:]+:[^\s]+/g, "Key [redacted]");
      throw new Error(`Higgsfield clip request failed (${req.model}): ${msg}`);
    }
    const url = res.video?.url;
    if (res.status !== "completed" || !url) {
      throw new Error(`Higgsfield clip request ${res.request_id} ended "${res.status}" with no video${res.status === "nsfw" ? " (moderation; reword the motion prompt)" : ""}.`);
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error(`downloading Higgsfield clip failed: HTTP ${r.status}`);
    await writeFile(path, Buffer.from(await r.arrayBuffer()));
    await writeFile(join(cacheDir, `${key}.json`), JSON.stringify({ ...req, requestId: res.request_id }, null, 2));
    cost.record({ provider: "higgsfield", kind: "video", units: req.seconds, unitLabel: "seconds", usd, note: `${req.model} ${res.request_id} (list-price estimate)` });
    return { path, cached: false };
  }
}

/**
 * Finds where each callout target is in an image with Claude vision.
 * Returns one point per target (0..1, x right, y down), or null when the
 * model says the target isn't visible. Cached next to the image.
 */
export async function locateTargets(llm: LLMProvider, imagePath: string, targets: string[], cost: CostTracker): Promise<Array<[number, number] | null>> {
  if (!targets.length) return [];
  const cacheFile = `${imagePath}.locate-${createHash("sha256").update(targets.join("\n")).digest("hex").slice(0, 12)}.json`;
  if (existsSync(cacheFile)) return JSON.parse(await readFile(cacheFile, "utf8"));
  const data = await readFile(imagePath);
  const mediaType = imagePath.endsWith(".png") ? "image/png" : imagePath.endsWith(".webp") ? "image/webp" : "image/jpeg";
  const out = await llm.completeJson<Array<{ x: number; y: number; visible: boolean }>>(
    {
      system: "You locate things in images for on-screen labels. Coordinates are fractions of the image: x from 0 (left edge) to 1 (right edge), y from 0 (top edge) to 1 (bottom edge). Point at the centre of the thing.",
      messages: [
        {
          role: "user",
          content: [
            { type: "image", mediaType, dataBase64: data.toString("base64") },
            { type: "text", text: `For each target, give the point a label line should end on.\nTargets:\n${targets.map((t, i) => `${i + 1}. ${t}`).join("\n")}\nReturn JSON: [{"x","y","visible"}] in the same order; visible=false if it isn't in the image.` },
          ],
        },
      ],
      maxTokens: 400,
    },
    cost,
  );
  const points = targets.map((_, i) => {
    const p = Array.isArray(out) ? out[i] : undefined;
    if (!p || p.visible === false || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    return [Math.min(0.97, Math.max(0.03, p.x)), Math.min(0.97, Math.max(0.03, p.y))] as [number, number];
  });
  await writeFile(cacheFile, JSON.stringify(points));
  return points;
}
