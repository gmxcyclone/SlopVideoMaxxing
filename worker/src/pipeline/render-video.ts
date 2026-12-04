import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  buildSceneTiming,
  buildTimedShotList,
  CostTracker,
  parseShotList,
  parseStyleProfile,
  type ProgressFn,
  type SceneClip,
  type SceneTiming,
  type ShotList,
  type ShotListInput,
  type SpendCaps,
  type StyleProfile,
  type StyleProfileInput,
  type TimedShotList,
} from "@svm/engine";
import { resolveVoiceProvider } from "../providers/voice/index";
import { getRenderer } from "../render/index";
import { assembleVideo } from "../assemble";
import { runQa, type QaReport } from "../qa/index";
import { asrStatus, checkLineAudio, type LineVerdict } from "../qa/transcript";
import { trimLineSilence } from "./trim-silence";
import { cutLine, cutTake, groupTakes, type LineRef } from "./voice-takes";

export interface RenderVideoOptions {
  shotList: ShotListInput;
  profile: StyleProfileInput;
  /** Overrides every character's voice.provider when set. */
  voice?: "auto" | "elevenlabs" | "kokoro";
  outDir: string;
  caps?: SpendCaps;
  onProgress?: ProgressFn;
  /** Re-use clips from a previous run for unchanged scenes. */
  existingClips?: SceneClip[];
  /**
   * Check each voiced line by transcribing it; a line that sounds like a swear
   * word it doesn't contain, or drops a character's name, is voiced again.
   * Default: on when the local speech model is installed. Tests inject a fake.
   */
  verifyLine?: ((audioPath: string, text: string, names: string[]) => Promise<LineVerdict>) | false;
  /** Cut leading/trailing silence off each voiced line so speech runs continuously. Default true. */
  trimSilence?: boolean;
  /** Extra attempts per line when verification fails (voices that vary between takes only). Default 2. */
  maxVoiceRetries?: number;
}

export interface RenderReport {
  mp4Path: string;
  durationS: number;
  renderer: string;
  voiceProviders: string[];
  voiceNote?: string;
  costUsd: number;
  costByProvider: Record<string, number>;
  costEvents: CostTracker["events"];
  warnings: string[];
  scenes: Array<{ index: number; durationS: number; lines: number; clip: string; producedBy: SceneClip["producedBy"] }>;
  /** Quality gate (worker/src/qa), run on the final MP4. `error` if the check itself crashed. */
  qa?: QaReport | { error: string };
  elapsedS: number;
}

/** A renderer's status for this profile (the cinematic renderer depends on the profile's image source). */
async function rendererStatus(profile: StyleProfile) {
  const r = getRenderer(profile.renderer) as ReturnType<typeof getRenderer> & { statusFor?: (p: StyleProfile) => Awaited<ReturnType<ReturnType<typeof getRenderer>["status"]>> };
  return r.statusFor ? r.statusFor(profile) : r.status();
}

/** First matching profile cast rule → pinned voice id for this provider, else undefined. */
export function castVoiceFor(profile: StyleProfile, character: ShotList["characters"][number], providerId: string): string | undefined {
  for (const rule of profile.audio.voiceRules) {
    const m = rule.match;
    if (m.age && !m.age.includes(character.look.age)) continue;
    if (m.gender && !m.gender.includes(character.voice.traits.gender)) continue;
    if (m.idContains && !character.id.toLowerCase().includes(m.idContains.toLowerCase())) continue;
    const id = rule.voiceId[providerId];
    if (id) return id;
  }
  return undefined;
}

/**
 * The whole pipeline for one video: voice → timing → scene clips → assembly.
 * Pure orchestration; every external call lives behind a provider.
 */
export async function renderVideo(opts: RenderVideoOptions): Promise<{ report: RenderReport; timed: TimedShotList }> {
  const started = Date.now();
  const shotList = parseShotList(opts.shotList);
  const profile = parseStyleProfile(opts.profile);
  const cost = new CostTracker(opts.caps);
  const warnings: string[] = [];
  const progress: ProgressFn = (f, m) => opts.onProgress?.(f, m);
  await mkdir(opts.outDir, { recursive: true });

  // Fail before paying for voices when the renderer can't run for this profile.
  const early = await rendererStatus(profile);
  if (!early.configured) throw new Error(`Renderer "${profile.renderer}" is unavailable: ${early.reason}`);

  // 1. Voices
  const verify = opts.verifyLine === false ? null : (opts.verifyLine ?? (asrStatus().configured ? checkLineAudio : null));
  if (!verify && opts.verifyLine !== false) warnings.push("voiced lines were not checked for mispronunciations: the speech model is not installed (npm run qa:setup -w worker)");
  const names = shotList.characters.map((c) => c.name);
  const providersUsed = new Set<string>();
  let voiceNote: string | undefined;
  const sceneTimings: SceneTiming[] = [];
  const totalLines = shotList.scenes.reduce((s, sc) => s + sc.lines.length, 0);
  let doneLines = 0;

  /** Voices one text for one character, re-voicing when the check hears a problem. */
  const voiceText = async (characterId: string, text: string, outPath: string, label: string) => {
    const character = shotList.characters.find((c) => c.id === characterId)!;
    const requested = opts.voice ?? character.voice.provider;
    const { provider, note } = resolveVoiceProvider(requested);
    if (note) voiceNote = note;
    providersUsed.add(provider.id);
    const storedId = character.voice.voiceId[provider.id] ?? castVoiceFor(profile, character, provider.id);
    const voiceId = storedId ?? (await provider.pickVoice(character.voice.traits));
    const file = outPath.replace(/\.wav$/, `-${provider.id}.wav`);
    let r = await provider.synthesize({ text, voiceId, traits: character.voice.traits, model: provider.id === "elevenlabs" ? profile.audio.elevenlabsModel : undefined, outPath: file }, cost);
    if (verify) {
      // Kokoro gives the same take every time, so only voices that vary are retried.
      const retries = provider.id === "kokoro" ? 0 : (opts.maxVoiceRetries ?? 2);
      let verdict = await verify(r.audioPath, text, names);
      for (let attempt = 1; !verdict.ok && attempt <= retries; attempt++) {
        progress((doneLines / totalLines) * 0.25, `re-voicing ${label} (${verdict.problems.join("; ")})`);
        r = await provider.synthesize({ text, voiceId, traits: character.voice.traits, model: provider.id === "elevenlabs" ? profile.audio.elevenlabsModel : undefined, outPath: file }, cost);
        verdict = await verify(r.audioPath, text, names);
        if (verdict.ok) warnings.push(`${label}: re-voiced ${attempt}× (${text.slice(0, 50)})`);
      }
      if (!verdict.ok) warnings.push(`${label} still ${verdict.problems.join("; ")} after ${retries} retries: heard "${verdict.heard}"`);
    }
    return { r, providerId: provider.id };
  };

  // Consecutive lines by one speaker are voiced as one take, so the voice stays the same across them.
  const refs: LineRef[] = shotList.scenes.flatMap((sc) => sc.lines.map((l, li) => ({ scene: sc.index, line: li, characterId: l.characterId, text: l.text })));
  const voiced = new Map<string, Awaited<ReturnType<typeof voiceText>>["r"] & { voiceProvider: string }>();
  const takes = groupTakes(refs);
  for (const [ti, take] of takes.entries()) {
    const label = take.lines.length > 1 ? `take ${ti + 1} (scenes ${take.lines[0].scene}–${take.lines[take.lines.length - 1].scene})` : `scene ${take.lines[0].scene} line ${take.lines[0].line}`;
    const { r, providerId } = await voiceText(take.characterId, take.text, join(opts.outDir, "voice", `take-${String(ti).padStart(2, "0")}.wav`), label);
    const cuts = take.lines.length > 1 ? cutTake(r.words, take.lines.map((l) => l.text), r.durationS) : [{ startS: 0, endS: r.durationS, from: 0, to: r.words.length }];
    if (!cuts) {
      // The take's words don't line up with its lines: voice them one by one instead (the old way).
      warnings.push(`${label}: word timings didn't match the lines, so its ${take.lines.length} lines were voiced separately (the voice may vary between them)`);
      for (const l of take.lines) {
        const one = await voiceText(l.characterId, l.text, join(opts.outDir, "voice", `s${l.scene}-l${l.line}.wav`), `scene ${l.scene} line ${l.line}`);
        voiced.set(`${l.scene}:${l.line}`, { ...(opts.trimSilence !== false ? await trimLineSilence(one.r) : one.r), voiceProvider: one.providerId });
        doneLines++;
      }
      continue;
    }
    for (const [ci, cut] of cuts.entries()) {
      const l = take.lines[ci];
      let piece = take.lines.length > 1 ? await cutLine(r, cut, join(opts.outDir, "voice", `s${l.scene}-l${l.line}-${providerId}.wav`)) : r;
      if (opts.trimSilence !== false) piece = await trimLineSilence(piece);
      voiced.set(`${l.scene}:${l.line}`, { ...piece, voiceProvider: providerId });
      doneLines++;
    }
    progress((doneLines / totalLines) * 0.25, `voice ${doneLines}/${totalLines} lines (${takes.length} take${takes.length === 1 ? "" : "s"})`);
  }
  for (const scene of shotList.scenes) {
    const synthesized = scene.lines.map((_, li) => voiced.get(`${scene.index}:${li}`)!);
    sceneTimings.push(buildSceneTiming(shotList, scene.index, synthesized));
  }

  const timed = buildTimedShotList(shotList, sceneTimings);

  // 2. Scenes
  const renderer = getRenderer(profile.renderer);
  const status = await rendererStatus(profile);
  if (!status.configured) throw new Error(`Renderer "${profile.renderer}" is unavailable: ${status.reason}`);
  cost.assertCanSpend(renderer.estimateCostUsd(timed, profile));
  const clips: SceneClip[] = [];
  for (const scene of shotList.scenes) {
    const existing = opts.existingClips?.find((c) => c.sceneIndex === scene.index);
    if (existing) {
      clips.push(existing);
      continue;
    }
    const clip = await renderer.renderScene(
      { shotList, scene, timing: timed.scenes[scene.index], profile, workDir: join(opts.outDir, "clips"), onProgress: (f, m) => progress(0.25 + ((scene.index + f) / shotList.scenes.length) * 0.65, m) },
      cost,
    );
    clips.push(clip);
  }

  // 3. Assembly
  progress(0.92, "assembling audio and video");
  const mp4Path = join(opts.outDir, "final.mp4");
  const asm = await assembleVideo(timed, clips, opts.outDir, mp4Path);
  warnings.push(...asm.warnings);

  // 4. Quality gate. A crash here doesn't lose the render, but it is recorded, never hidden.
  progress(0.94, "quality check");
  let qa: RenderReport["qa"];
  try {
    qa = await runQa({ mp4Path, outDir: opts.outDir, shotList, timed, onProgress: (f, m) => progress(0.94 + f * 0.05, m) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    qa = { error: msg };
    warnings.push(`quality check failed: ${msg}`);
  }

  const report: RenderReport = {
    mp4Path,
    durationS: asm.durationS,
    renderer: renderer.id,
    voiceProviders: [...providersUsed],
    voiceNote,
    costUsd: cost.totalUsd,
    costByProvider: cost.byProvider(),
    costEvents: cost.events,
    warnings,
    scenes: clips.map((c) => ({ index: c.sceneIndex, durationS: c.durationS, lines: timed.scenes[c.sceneIndex].lines.length, clip: c.path, producedBy: c.producedBy })),
    qa,
    elapsedS: Math.round((Date.now() - started) / 1000),
  };
  await writeFile(join(opts.outDir, "report.json"), JSON.stringify(report, null, 2));
  await writeFile(join(opts.outDir, "timed-shotlist.json"), JSON.stringify(timed, null, 2));
  progress(1, "done");
  return { report, timed };
}
