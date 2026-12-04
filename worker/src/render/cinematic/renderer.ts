import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright";
import type { CostTracker, LLMProvider, ProviderStatus, Renderer, RenderSceneInput, SceneClip, SceneTiming, Shot, StyleProfile, TimedShotList } from "@svm/engine";
import { ffmpeg, ffmpegFramePipe } from "../../ffmpeg";
import { mapLayers } from "./geo";
import { locateTargets, type ClipSource, type StillSource } from "./images";

/**
 * Renderer "cinematic": fact videos. Each scene cuts between shots (AI
 * stills with camera motion, real world maps, or title cards), with callout
 * labels on leader lines and big one-word captions. Drawn on a 2D canvas in
 * headless Chromium, one JPEG per frame piped into ffmpeg.
 */

const here = dirname(fileURLToPath(import.meta.url));
const PAGE_DIR = resolve(here, "page");
const ORIGIN = "http://svm.local";
const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

export interface CinematicDeps {
  stills: StillSource;
  clips: ClipSource;
  /** For locating callout targets in generated images; null skips locating. */
  llm: () => LLMProvider | null;
  cacheDir: string;
}

export interface SceneWord {
  text: string;
  startS: number;
  endS: number;
}

/** The scene's spoken words with scene-relative times, audio tags removed. */
export function sceneWords(timing: SceneTiming): SceneWord[] {
  const out: SceneWord[] = [];
  for (const line of timing.lines) {
    for (const w of line.words) {
      const text = w.text.replace(/\[[^\]]*\]/g, "").trim();
      if (!text) continue;
      out.push({ text, startS: line.startS + w.startS, endS: line.startS + w.endS });
    }
  }
  return out;
}

/** Frames per second clip frames are extracted at (the video's own rate). */
const CLIP_FPS = 30;

/**
 * Where in its still's clip a shot starts. Shots that reuse one still are
 * spread across the clip, so each plays a different part of the motion.
 */
export function clipOffsetS(shotList: { scenes: Array<{ shots?: Array<{ kind: string; imageId?: string }> }> }, sceneIndex: number, shotIndex: number, clipS: number): number {
  const imageId = shotList.scenes[sceneIndex].shots![shotIndex].imageId;
  const uses: Array<[number, number]> = [];
  shotList.scenes.forEach((sc, i) => sc.shots?.forEach((sh, j) => sh.kind === "image" && sh.imageId === imageId && uses.push([i, j])));
  const k = uses.findIndex(([i, j]) => i === sceneIndex && j === shotIndex);
  return uses.length > 1 ? (k * clipS) / uses.length : 0;
}

/** Start/end seconds of each shot from its word index. Shots stay at least 0.5 s long. */
export function shotTimes(shots: Shot[], words: SceneWord[], durationS: number): Array<{ startS: number; endS: number }> {
  const MIN = 0.5;
  const starts: number[] = [];
  shots.forEach((s, i) => {
    if (i === 0) return starts.push(0);
    const w = words[Math.min(s.fromWord, words.length - 1)];
    // Without word timings, spread shots evenly.
    let t = w ? Math.max(0, w.startS - 0.05) : (durationS * i) / shots.length;
    t = Math.max(t, starts[i - 1] + MIN);
    starts.push(Math.min(t, durationS));
  });
  return starts.map((s, i) => ({ startS: s, endS: i + 1 < starts.length ? starts[i + 1] : durationS })).filter((t) => t.endS - t.startS > 1e-3 || shots.length === 1);
}

export class CinematicRenderer implements Renderer {
  readonly id = "cinematic" as const;
  private browser: Browser | null = null;

  constructor(private readonly deps: CinematicDeps) {}

  async status(): Promise<ProviderStatus> {
    return { id: this.id, label: "Cinematic stills (fact videos)", configured: true };
  }

  /** Status for one profile: placeholder images always work; AI stills and clips need credentials. */
  statusFor(profile: StyleProfile): ProviderStatus {
    if (profile.cinematic.visuals === "maps") return { id: this.id, label: "Cinematic maps (free)", configured: true };
    if (profile.cinematic.images === "placeholder") return { id: this.id, label: "Cinematic (placeholder images)", configured: true };
    const why = this.deps.stills.unavailable() ?? (profile.cinematic.video === "higgsfield" ? this.deps.clips.unavailable() : null);
    const label = profile.cinematic.video === "higgsfield" ? "Cinematic AI clips" : "Cinematic stills";
    return why ? { id: this.id, label, configured: false, reason: why } : { id: this.id, label, configured: true };
  }

  estimateCostUsd(timed: TimedShotList, profile: StyleProfile): number {
    if (profile.cinematic.images === "placeholder" || profile.cinematic.visuals === "maps") return 0;
    const used = new Set(timed.shotList.scenes.flatMap((s) => (s.shots ?? []).map((sh) => sh.imageId).filter(Boolean)));
    const clips = profile.cinematic.video === "higgsfield" ? used.size * this.deps.clips.estimateUsd(profile.cinematic.videoModel, profile.cinematic.clipSeconds) : 0;
    return used.size * this.deps.stills.estimateUsd(profile.cinematic.imageModel) + used.size * 0.004 + clips;
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser) return this.browser;
    this.browser = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage", "--font-render-hinting=none"] });
    return this.browser;
  }

  /** Builds the page spec for a scene: images generated or reused, map paths projected, times resolved. */
  async prepareScene(input: RenderSceneInput, cost: CostTracker) {
    const { shotList, scene, timing, profile } = input;
    const shots = scene.shots ?? [];
    if (!shots.length) throw new Error(`scene ${scene.index} has no shots; the cinematic renderer needs scene.shots`);
    const words = sceneWords(timing);
    const times = shotTimes(shots, words, timing.durationS);
    // The maps style never calls an image API; a stray image shot shows a placeholder card.
    const placeholder = profile.cinematic.images === "placeholder" || profile.cinematic.visuals === "maps";
    const files: string[] = [];
    const clipDirs: string[] = [];
    const artUrl = (id: string) => {
      const svg = shotList.art.find((a) => a.id === id)?.svg;
      return svg ? `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` : null;
    };
    const wordStart = (i: number, fallback: number) => (words.length ? words[Math.min(i, words.length - 1)].startS : fallback);

    const out = [];
    for (let i = 0; i < times.length; i++) {
      const shot = shots[i];
      const { startS, endS } = times[i];
      const calloutStart = (atWord: number) => Math.min(Math.max(wordStart(atWord, startS), startS + 0.15), Math.max(startS, endS - 0.4));
      // Layout rules that keep the frame readable:
      // - the full headline (badge, step tiles) shows only when the beat changes; later shots of the same beat keep just the headline text;
      // - drawn scenes get no picture card and no pointer labels (their positions would be guesses).
      const prev = i > 0 ? shots[i - 1] : shotList.scenes[scene.index - 1]?.shots?.at(-1);
      const sameBeat = Boolean(shot.headline && prev?.headline?.text === shot.headline.text && prev?.steps?.current === shot.steps?.current);
      const isArt = shot.kind === "art";
      // Overlays shared by every shot kind. Icon points are resolved per kind below.
      const base = {
        kind: shot.kind,
        motion: shot.motion,
        focus: shot.focus,
        zoom: shot.zoom,
        zoomEnd: shot.zoomEnd ?? null,
        startS,
        endS,
        first: scene.index === 0 && i === 0,
        headline: shot.headline ? (sameBeat ? { text: shot.headline.text } : shot.headline) : null,
        steps: sameBeat ? null : (shot.steps ?? null),
        card: !isArt && shot.card && artUrl(shot.card.artId) ? { art: artUrl(shot.card.artId), startS: calloutStart(shot.card.atWord) } : null,
      };
      const icon = (ic: Shot["icons"][number], p: [number, number] | null) => (artUrl(ic.artId) ? { art: artUrl(ic.artId), x: p ? p[0] : ic.x, y: p ? p[1] : ic.y, size: ic.size, startS: calloutStart(ic.atWord) } : null);
      if (shot.kind === "image") {
        const spec = shotList.images.find((im) => im.id === shot.imageId)!;
        const prompt = `${spec.prompt}. ${profile.cinematic.stylePrompt}`;
        let imageUrl: string | null = null;
        let clip: { base: string; frames: number; fps: number; offsetS: number } | null = null;
        let located: Array<[number, number] | null> = shot.callouts.map(() => null);
        if (!placeholder) {
          const { path } = await this.deps.stills.generate({ prompt, model: profile.cinematic.imageModel }, join(this.deps.cacheDir, "stills"), cost);
          files.push(path);
          imageUrl = `${ORIGIN}/file/${files.length - 1}${extname(path)}`;
          const llm = profile.cinematic.locateCallouts ? this.deps.llm() : null;
          const targets = shot.callouts.map((c) => c.target || c.text);
          if (llm && targets.length) located = await locateTargets(llm, path, targets, cost);
          if (profile.cinematic.video === "higgsfield") {
            const c = await this.deps.clips.generate({ imagePath: path, motion: spec.motion, model: profile.cinematic.videoModel, seconds: profile.cinematic.clipSeconds }, join(this.deps.cacheDir, "clips"), cost);
            const dir = await extractClipFrames(c.path, shotList.width);
            const frames = (await readdir(dir)).filter((f) => f.endsWith(".jpg")).length;
            if (!frames) throw new Error(`no frames could be read from clip ${c.path}`);
            clipDirs.push(dir);
            clip = { base: `${ORIGIN}/clip/${clipDirs.length - 1}/`, frames, fps: CLIP_FPS, offsetS: clipOffsetS(shotList, scene.index, i, frames / CLIP_FPS) };
          }
        }
        out.push({
          ...base,
          imageId: shot.imageId,
          prompt: spec.prompt,
          imageUrl,
          clip,
          callouts: shot.callouts.map((c, j) => ({ text: c.text, style: c.style, x: located[j]?.[0] ?? c.x, y: located[j]?.[1] ?? c.y, color: c.color, startS: calloutStart(c.atWord) })),
          icons: shot.icons.map((ic) => icon(ic, null)).filter(Boolean),
        });
      } else if (shot.kind === "art") {
        // A drawn full-frame scene: shown like a still, with the same camera moves.
        out.push({
          ...base,
          imageId: shot.artId,
          prompt: shotList.art.find((a) => a.id === shot.artId)?.description ?? "",
          imageUrl: artUrl(shot.artId!),
          clip: null,
          callouts: [],
          icons: [],
        });
      } else if (shot.kind === "map") {
        const layers = mapLayers(shot.map!, shotList.width, shotList.height);
        out.push({
          ...base,
          map: {
            projection: layers.projection, radius: layers.radius, sphere: layers.sphere, graticule: layers.graticule, land: layers.land, borders: layers.borders, highlights: layers.highlights, color: shot.map!.color, reveal: shot.map!.reveal,
            route: (shot.map!.route ?? []).map((p) => layers.project(p)).filter((p): p is [number, number] => Boolean(p)),
          },
          callouts: shot.callouts.map((c) => {
            const p = c.lonLat ? layers.project(c.lonLat) : null;
            // A place on the far side of a globe gets no pointer.
            if (c.lonLat && !p) return null;
            return { text: c.text, style: c.style, x: p ? p[0] / shotList.width : c.x, y: p ? p[1] / shotList.height : c.y, color: c.color, startS: calloutStart(c.atWord) };
          }).filter(Boolean),
          icons: shot.icons
            .map((ic) => {
              const p = ic.lonLat ? layers.project(ic.lonLat) : null;
              if (ic.lonLat && !p) return null;
              return icon(ic, p ? [p[0] / shotList.width, p[1] / shotList.height] : null);
            })
            .filter(Boolean),
        });
      } else {
        out.push({ ...base, title: shot.title, callouts: [], icons: shot.icons.map((ic) => icon(ic, null)).filter(Boolean) });
      }
    }
    return {
      spec: { width: shotList.width, height: shotList.height, font: shotList.captionStyle.font, captionStyle: shotList.captionStyle, mapTheme: profile.cinematic.mapTheme, words, shots: out },
      files,
      clipDirs,
      placeholder,
    };
  }

  async renderScene(input: RenderSceneInput, cost: CostTracker): Promise<SceneClip> {
    const { shotList, scene, timing, workDir, onProgress, profile } = input;
    const st = this.statusFor(profile);
    if (!st.configured) throw new Error(st.reason);
    await mkdir(workDir, { recursive: true });
    const outPath = join(workDir, `scene-${String(scene.index).padStart(2, "0")}.mp4`);
    const fps = shotList.fps;
    const frames = Math.round(timing.durationS * fps);
    onProgress?.(0, `scene ${scene.index}: preparing ${scene.shots?.length ?? 0} shots`);
    const { spec, files, clipDirs, placeholder } = await this.prepareScene(input, cost);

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
      let file: string | undefined;
      const m = url.pathname.match(/^\/file\/(\d+)/);
      const cm = url.pathname.match(/^\/clip\/(\d+)\/(\d+)\.jpg$/);
      if (m) file = files[Number(m[1])];
      else if (cm) file = clipDirs[Number(cm[1])] ? join(clipDirs[Number(cm[1])], `${cm[2].padStart(4, "0")}.jpg`) : undefined;
      else file = join(PAGE_DIR, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
      if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: `not found: ${url.pathname}` });
      return route.fulfill({ status: 200, body: await readFile(file), contentType: MIME[extname(file).toLowerCase()] ?? "application/octet-stream" });
    });

    const started = Date.now();
    try {
      await page.goto(`${ORIGIN}/index.html`);
      await page.waitForFunction(() => Boolean((window as unknown as { svm?: unknown }).svm), null, { timeout: 30_000 });
      await page.evaluate((s) => (window as unknown as { svm: { load: (x: unknown) => Promise<unknown> } }).svm.load(s), spec);
      if (pageErrors.length) throw new Error(`cinematic page errors: ${pageErrors.join("\n")}`);
      const ff = ffmpegFramePipe(outPath, fps, "mjpeg");
      let ffErr = "";
      ff.stderr?.on("data", (d) => (ffErr += d.toString()));
      const stdin = ff.stdin!;
      for (let i = 0; i < frames; i++) {
        const dataUrl = await page.evaluate((tt) => (window as unknown as { svm: { frame: (t: number) => Promise<string> } }).svm.frame(tt), i / fps);
        if (pageErrors.length) throw new Error(`cinematic page errors at frame ${i}: ${pageErrors.join("\n")}`);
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
    const renderSeconds = (Date.now() - started) / 1000;
    cost.record({ provider: "local", kind: "render", units: renderSeconds / 60, unitLabel: "minutes", usd: 0, note: `scene ${scene.index}, ${frames} frames` });
    return {
      sceneIndex: scene.index,
      path: outPath,
      durationS: frames / fps,
      costUsd: 0,
      producedBy: { renderer: this.id, details: { frames, fps, shots: spec.shots.length, images: placeholder ? "placeholder" : profile.cinematic.imageModel, clips: !placeholder && profile.cinematic.video === "higgsfield" ? profile.cinematic.videoModel : "none", renderSeconds: Math.round(renderSeconds) } },
    };
  }

  async shutdown(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
  }
}


/** Extracts a clip's frames once (JPEG, frame width, CLIP_FPS), next to the clip. Returns the folder. */
async function extractClipFrames(clipPath: string, width: number): Promise<string> {
  const dir = `${clipPath}.frames-${width}`;
  const done = join(dir, ".done");
  if (existsSync(done)) return dir;
  await mkdir(dir, { recursive: true });
  // Frames are numbered from 1 by ffmpeg; the page asks for frame n + 1.
  await ffmpeg(["-y", "-i", clipPath, "-vf", `fps=${CLIP_FPS},scale=${width}:-2`, "-q:v", "3", join(dir, "%04d.jpg")]);
  await writeFile(done, "");
  return dir;
}
