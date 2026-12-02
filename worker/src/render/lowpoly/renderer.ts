import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright";
import { parseShotList, type CostTracker, type ProviderStatus, type Renderer, type RenderSceneInput, type SceneClip, type ShotList, type StyleProfile, type TimedShotList } from "@svm/engine";
import { ffmpeg, ffmpegFramePipe } from "../../ffmpeg";

/**
 * Renderer A: Three.js scene in headless Chromium, one JPEG per frame piped
 * into ffmpeg. Deterministic: the page is driven frame by frame with an
 * explicit time, never by requestAnimationFrame.
 */
const here = dirname(fileURLToPath(import.meta.url));
const PAGE_DIR = resolve(here, "page");
const require = createRequire(import.meta.url);
const THREE_BUILD = dirname(require.resolve("three"));
const ORIGIN = "http://svm.local";

const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json" };

export class LowPolyRenderer implements Renderer {
  readonly id = "lowpoly3d" as const;
  private browser: Browser | null = null;

  async status(): Promise<ProviderStatus> {
    return { id: this.id, label: "Low-poly 3D (Three.js, local)", configured: true };
  }

  estimateCostUsd(_timed: TimedShotList, _profile: StyleProfile): number {
    return 0; // local CPU time only
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser) return this.browser;
    this.browser = await chromium.launch({
      headless: true,
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-dev-shm-usage"],
    });
    return this.browser;
  }

  async renderScene(input: RenderSceneInput, cost: CostTracker): Promise<SceneClip> {
    const { shotList, scene, timing, workDir, onProgress } = input;
    await mkdir(workDir, { recursive: true });
    const outPath = join(workDir, `scene-${String(scene.index).padStart(2, "0")}.mp4`);
    const fps = shotList.fps;
    const frames = Math.round(timing.durationS * fps);

    const browser = await this.getBrowser();
    const context = await browser.newContext({ viewport: { width: shotList.width, height: shotList.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    page.on("console", (m) => {
      if (m.type() === "error") pageErrors.push(m.text());
    });

    await page.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url());
      let file: string;
      if (url.pathname.startsWith("/vendor/")) file = join(THREE_BUILD, url.pathname.slice("/vendor/".length));
      else file = join(PAGE_DIR, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
      if (!existsSync(file)) return route.fulfill({ status: 404, body: `not found: ${url.pathname}` });
      const body = await readFile(file);
      return route.fulfill({ status: 200, body, contentType: MIME[extname(file)] ?? "application/octet-stream" });
    });

    const started = Date.now();
    try {
      await page.goto(`${ORIGIN}/index.html`);
      await page.waitForFunction(() => Boolean((window as unknown as { svm?: unknown }).svm), null, { timeout: 30_000 });
      const spec = { shotList, scene, timing, width: shotList.width, height: shotList.height };
      const loaded = await page.evaluate((s) => (window as unknown as { svm: { load: (x: unknown) => unknown } }).svm.load(s), spec);
      if (!loaded || typeof loaded !== "object") throw new Error("renderer page failed to load scene");
      if (pageErrors.length) throw new Error(`renderer page errors: ${pageErrors.join("\n")}`);

      const ff = ffmpegFramePipe(outPath, fps, "mjpeg");
      let ffErr = "";
      ff.stderr?.on("data", (d) => (ffErr += d.toString()));
      const stdin = ff.stdin!;
      for (let i = 0; i < frames; i++) {
        const t = i / fps;
        const dataUrl = await page.evaluate((tt) => (window as unknown as { svm: { frame: (t: number) => string } }).svm.frame(tt), t);
        if (pageErrors.length) throw new Error(`renderer page errors at frame ${i}: ${pageErrors.join("\n")}`);
        const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
        if (!stdin.write(buf)) await new Promise<void>((r) => stdin.once("drain", () => r()));
        if (onProgress && (i % 15 === 0 || i === frames - 1)) onProgress((i + 1) / frames, `scene ${scene.index}: frame ${i + 1}/${frames}`);
      }
      stdin.end();
      const result = await ff;
      if (result.exitCode !== 0) throw new Error(`ffmpeg failed: ${ffErr}`);
    } finally {
      await context.close();
    }

    const renderMinutes = (Date.now() - started) / 60_000;
    cost.record({ provider: "local", kind: "render", units: renderMinutes, unitLabel: "minutes", usd: 0, note: `scene ${scene.index}, ${frames} frames` });
    return {
      sceneIndex: scene.index,
      path: outPath,
      durationS: frames / fps,
      costUsd: 0,
      producedBy: { renderer: this.id, details: { frames, fps, renderSeconds: Math.round(renderMinutes * 60) } },
    };
  }

  /**
   * One JPEG portrait of a single character on a neutral set, used for the
   * character catalogue. Local only, no cost. Returns the file path.
   */
  async renderSnapshot(character: ShotList["characters"][number], outPath: string, opts: { set?: ShotList["scenes"][number]["set"]; width?: number; height?: number } = {}): Promise<string> {
    const width = opts.width ?? 540;
    const height = opts.height ?? 960;
    const shotList = parseShotList({
      id: `snapshot-${character.id}`,
      title: character.name,
      characters: [character],
      scenes: [
        {
          index: 0,
          set: opts.set ?? "living_room",
          camera: { type: "static", target: character.id, distance: 2.3, height: 0.95, angleDeg: 8 },
          placements: [{ characterId: character.id, position: [0, 0, 0], facingDeg: 0 }],
          actions: [{ characterId: character.id, anim: "wave", atS: 0, durationS: 2 }],
          lines: [],
          sfx: [],
        },
      ],
    });
    const scene = shotList.scenes[0];
    const timing = { sceneIndex: 0, durationS: 2, lines: [] };
    const browser = await this.getBrowser();
    const context = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    await page.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url());
      const file = url.pathname.startsWith("/vendor/") ? join(THREE_BUILD, url.pathname.slice("/vendor/".length)) : join(PAGE_DIR, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
      if (!existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
      return route.fulfill({ status: 200, body: await readFile(file), contentType: MIME[extname(file)] ?? "application/octet-stream" });
    });
    try {
      await page.goto(`${ORIGIN}/index.html`);
      await page.waitForFunction(() => Boolean((window as unknown as { svm?: unknown }).svm), null, { timeout: 30_000 });
      await page.evaluate((s) => (window as unknown as { svm: { load: (x: unknown) => unknown } }).svm.load(s), { shotList, scene, timing, width: 1080, height: 1920 });
      // t = 0.9 s: mid-wave, eyes open, mouth closed.
      const dataUrl = await page.evaluate(() => (window as unknown as { svm: { frame: (t: number) => string } }).svm.frame(0.9));
      if (pageErrors.length) throw new Error(`renderer page errors: ${pageErrors.join("\n")}`);
      const full = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
      await mkdir(dirname(outPath), { recursive: true });
      const tmp = outPath + ".full.jpg";
      await writeFile(tmp, full);
      await ffmpeg(["-i", tmp, "-vf", `scale=${width}:${height}`, "-q:v", "3", outPath]);
      return outPath;
    } finally {
      await context.close();
    }
  }

  async shutdown(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
  }
}
