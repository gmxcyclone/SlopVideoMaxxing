import { join } from "node:path";
import { CostTracker, SpendCapError, parseShotList, type CostEvent, type LLMProvider, type ShotList, type StyleProfile } from "@svm/engine";
import type { JobEnvelope, JobQueue, JobType, Script } from "@svm/db";
import { generateIdeas, generateScript, generateShotList, type Idea } from "../story/generate";
import { designCharacter, editCharacter } from "../story/characters";
import { generateFactsIdeas, generateFactsScript, generateFactsShotList } from "../story/facts";
import type { VideoFormat } from "../story/formats";
import type { RenderReport } from "../pipeline/render-video";

/**
 * Job handlers with all side effects behind `JobDeps`, so the orchestration
 * (status transitions, cost recording, spend-cap pausing) is unit-testable
 * with fakes. `main.ts` wires the real database, queue, LLM and renderer.
 */

export interface JobDeps {
  llm: LLMProvider;
  queue: JobQueue;
  outDir: string;
  caps(): Promise<{ perVideoUsd: number; perDayUsd: number }>;
  spentTodayUsd(): Promise<number>;
  queuePaused(): Promise<{ paused: boolean; reason?: string }>;
  pauseQueue(reason: string): Promise<void>;
  updateJob(id: string, patch: { status?: string; progress?: number; message?: string | null; error?: string | null; result?: Record<string, unknown> | null; costUsd?: string; startedAt?: Date; finishedAt?: Date; attempts?: number }): Promise<void>;
  recordCostEvents(events: CostEvent[], ids: { projectId?: string | null; jobId?: string | null }): Promise<void>;
  getProfile(id: string): Promise<{ id: string; profile: StyleProfile } | undefined>;
  getProject(id: string): Promise<{ id: string; profileId: string; topic: string; currentVersionId: string | null } | undefined>;
  getVersion(id: string): Promise<{ id: string; projectId: string; script: Script | null; shotlist: ShotList | null } | undefined>;
  createVersion(projectId: string, patch: { script?: Script | null; shotlist?: ShotList | null; note?: string }, parentVersionId?: string | null): Promise<{ id: string; n: number }>;
  setProjectStatus(id: string, status: string): Promise<void>;
  addProjectCost(id: string, usd: number): Promise<void>;
  updateRender(id: string, patch: { status?: string; mp4Key?: string | null; durationS?: number | null; costUsd?: string; report?: Record<string, unknown> | null; error?: string | null; voiceProvider?: string | null; finishedAt?: Date }): Promise<void>;
  renderVideo(opts: { shotList: ShotList; profile: StyleProfile; voice?: "auto" | "elevenlabs" | "kokoro"; outDir: string; caps: { perVideoUsd: number; perDayUsd: number; spentTodayUsd: number }; onProgress: (f: number, m?: string) => void }): Promise<{ report: RenderReport }>;
  uploadRender(localPath: string, key: string): Promise<void>;
  /** Optional: upload the quality-gate contact sheet PNG. */
  uploadContactSheet?(localPath: string, key: string): Promise<void>;
  // characters
  getCharacter(id: string): Promise<{ id: string; name: string; character: CharacterT } | undefined>;
  getCharactersByIds(ids: string[]): Promise<Array<{ id: string; name: string; character: CharacterT }>>;
  listCharacters(): Promise<Array<{ id: string; name: string; character: CharacterT }>>;
  insertCharacter(row: { name: string; description?: string | null; character: CharacterT; source: string; sourceProjectId?: string | null; snapshotStatus?: string }): Promise<{ id: string }>;
  updateCharacter(id: string, patch: { name?: string; character?: CharacterT; snapshotKey?: string | null; snapshotStatus?: string; snapshotError?: string | null; description?: string | null }): Promise<void>;
  renderSnapshot(character: CharacterT, outPath: string): Promise<string>;
  uploadSnapshot(localPath: string, key: string): Promise<void>;
  enqueueSnapshot(characterId: string): Promise<void>;
}

type CharacterT = ShotList["characters"][number];

export interface IdeasInput { profileId: string; topic: string; n?: number; format?: VideoFormat | null }
export interface ScriptInput { projectId: string; idea?: Idea | null; castIds?: string[]; format?: VideoFormat | null }
export interface DesignCharacterInput { name: string; description: string; profileId?: string | null }
export interface EditCharacterInput { characterId: string; instruction: string }
export interface SnapshotInput { characterId: string }
export interface ShotlistInput { projectId: string; versionId: string }
export interface RenderInput { projectId: string; versionId: string; renderId: string; voice?: "auto" | "elevenlabs" | "kokoro" }

type Handler = (job: JobEnvelope, deps: JobDeps) => Promise<Record<string, unknown> | void>;

const handlers: Record<JobType, Handler> = {} as Record<JobType, Handler>;

Object.assign(handlers, {
  async generate_ideas(job, deps) {
    const input = job.data as unknown as IdeasInput;
    const profile = await deps.getProfile(input.profileId);
    if (!profile) throw new Error(`profile ${input.profileId} not found`);
    const cost = await trackerFor(deps);
    await deps.updateJob(job.jobId, { progress: 0.2, message: "asking the writer for ideas" });
    // Cinematic profiles make "Did you know" fact videos (worker/src/story/facts.ts).
    const ideas =
      profile.profile.renderer === "cinematic"
        ? await generateFactsIdeas(deps.llm, profile.profile, input.topic, input.n ?? 5, cost)
        : await generateIdeas(deps.llm, profile.profile, input.topic, input.n ?? 5, cost, input.format);
    await deps.recordCostEvents(cost.events, { jobId: job.jobId });
    return { ideas, costUsd: cost.totalUsd };
  },

  async generate_script(job, deps) {
    const input = job.data as unknown as ScriptInput;
    const project = await deps.getProject(input.projectId);
    if (!project) throw new Error(`project ${input.projectId} not found`);
    const profile = await deps.getProfile(project.profileId);
    if (!profile) throw new Error(`profile ${project.profileId} not found`);
    await deps.setProjectStatus(project.id, "scripting");
    const cost = await trackerFor(deps);
    const castRows = input.castIds?.length ? await deps.getCharactersByIds(input.castIds) : [];
    const cast = (input.castIds ?? []).map((id) => castRows.find((r) => r.id === id)?.character).filter((c): c is CharacterT => Boolean(c));
    await deps.updateJob(job.jobId, { progress: 0.2, message: cast.length ? `writing the script for ${cast.map((c) => c.name).join(", ")}` : "writing the script" });
    try {
      const script =
        profile.profile.renderer === "cinematic"
          ? await generateFactsScript(deps.llm, profile.profile, project.topic, input.idea ?? null, cost)
          : await generateScript(deps.llm, profile.profile, project.topic, input.idea ?? null, cost, cast, input.format);
      const version = await deps.createVersion(project.id, { script, shotlist: null, note: "script generated" });
      await deps.recordCostEvents(cost.events, { projectId: project.id, jobId: job.jobId });
      await deps.addProjectCost(project.id, cost.totalUsd);
      // Characters are rendered first: any character the script invented joins the catalogue with a snapshot.
      const known = await deps.listCharacters();
      const added: string[] = [];
      for (const c of script.format === "facts" ? [] : script.characters) {
        if (cast.some((k) => k.id === c.id)) continue;
        if (known.some((k) => k.character.id === c.id && k.name === c.name)) continue;
        const row = await deps.insertCharacter({ name: c.name, description: `From project "${project.topic}"`, character: c, source: "imported", sourceProjectId: project.id, snapshotStatus: "queued" });
        await deps.enqueueSnapshot(row.id);
        added.push(row.id);
      }
      await deps.setProjectStatus(project.id, "draft");
      return { versionId: version.id, costUsd: cost.totalUsd, charactersAdded: added };
    } catch (e) {
      await deps.setProjectStatus(project.id, "draft");
      throw e;
    }
  },

  async generate_shotlist(job, deps) {
    const input = job.data as unknown as ShotlistInput;
    const project = await deps.getProject(input.projectId);
    const version = await deps.getVersion(input.versionId);
    if (!project || !version) throw new Error("project or version not found");
    if (!version.script) throw new Error("this version has no script yet");
    const profile = await deps.getProfile(project.profileId);
    if (!profile) throw new Error(`profile ${project.profileId} not found`);
    await deps.setProjectStatus(project.id, "shotlisting");
    const cost = await trackerFor(deps);
    await deps.updateJob(job.jobId, { progress: 0.2, message: "staging scenes" });
    try {
      const shotlist =
        profile.profile.renderer === "cinematic"
          ? await generateFactsShotList(deps.llm, profile.profile, version.script, cost)
          : await generateShotList(deps.llm, profile.profile, version.script, cost);
      const next = await deps.createVersion(project.id, { shotlist, note: "shot list generated" }, version.id);
      await deps.recordCostEvents(cost.events, { projectId: project.id, jobId: job.jobId });
      await deps.addProjectCost(project.id, cost.totalUsd);
      await deps.setProjectStatus(project.id, "ready");
      return { versionId: next.id, costUsd: cost.totalUsd };
    } catch (e) {
      await deps.setProjectStatus(project.id, "draft");
      throw e;
    }
  },

  async render_video(job, deps) {
    const input = job.data as unknown as RenderInput;
    const project = await deps.getProject(input.projectId);
    const version = await deps.getVersion(input.versionId);
    if (!project || !version) throw new Error("project or version not found");
    if (!version.shotlist) throw new Error("this version has no shot list yet");
    const profile = await deps.getProfile(project.profileId);
    if (!profile) throw new Error(`profile ${project.profileId} not found`);
    const shotList = parseShotList(version.shotlist);
    await deps.setProjectStatus(project.id, "rendering");
    await deps.updateRender(input.renderId, { status: "running" });
    const caps = { ...(await deps.caps()), spentTodayUsd: await deps.spentTodayUsd() };
    const outDir = join(deps.outDir, input.renderId);
    try {
      const { report } = await deps.renderVideo({
        shotList,
        profile: profile.profile,
        voice: input.voice ?? "auto",
        outDir,
        caps,
        onProgress: (f, m) => void deps.updateJob(job.jobId, { progress: Math.min(0.95, f * 0.95), message: m ?? null }),
      });
      await deps.updateJob(job.jobId, { progress: 0.97, message: "uploading" });
      const key = `renders/${project.id}/${input.renderId}.mp4`;
      await deps.uploadRender(report.mp4Path, key);
      if (report.qa && "contactSheet" in report.qa && deps.uploadContactSheet) {
        const sheetKey = `renders/${project.id}/${input.renderId}-contact.png`;
        await deps.uploadContactSheet(report.qa.contactSheet, sheetKey);
        report.qa.contactSheetKey = sheetKey;
      }
      await deps.recordCostEvents(report.costEvents, { projectId: project.id, jobId: job.jobId });
      await deps.addProjectCost(project.id, report.costUsd);
      await deps.updateRender(input.renderId, {
        status: "done",
        mp4Key: key,
        durationS: report.durationS,
        costUsd: report.costUsd.toFixed(4),
        voiceProvider: report.voiceProviders.join(","),
        report: { ...report, costEvents: undefined } as unknown as Record<string, unknown>,
        finishedAt: new Date(),
      });
      await deps.setProjectStatus(project.id, "rendered");
      return { renderId: input.renderId, mp4Key: key, costUsd: report.costUsd, durationS: report.durationS, voiceNote: report.voiceNote ?? null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await deps.updateRender(input.renderId, { status: "failed", error: msg, finishedAt: new Date() });
      await deps.setProjectStatus(project.id, "ready");
      throw e;
    }
  },
} satisfies Partial<Record<JobType, Handler>>);

handlers.design_character = async (job, deps) => {
  const input = job.data as unknown as DesignCharacterInput;
  const profile = input.profileId ? await deps.getProfile(input.profileId) : undefined;
  const cost = await trackerFor(deps);
  await deps.updateJob(job.jobId, { progress: 0.2, message: `designing ${input.name}` });
  const character = await designCharacter(deps.llm, profile?.profile ?? null, input.name, input.description, cost);
  const row = await deps.insertCharacter({ name: character.name, description: input.description, character, source: "designed", snapshotStatus: "queued" });
  await deps.recordCostEvents(cost.events, { jobId: job.jobId });
  await deps.enqueueSnapshot(row.id);
  return { characterId: row.id, costUsd: cost.totalUsd };
};

handlers.edit_character = async (job, deps) => {
  const input = job.data as unknown as EditCharacterInput;
  const row = await deps.getCharacter(input.characterId);
  if (!row) throw new Error(`character ${input.characterId} not found`);
  const cost = await trackerFor(deps);
  await deps.updateJob(job.jobId, { progress: 0.2, message: "applying your change" });
  const next = await editCharacter(deps.llm, row.character, input.instruction, cost);
  await deps.updateCharacter(row.id, { character: next, name: next.name, snapshotStatus: "queued", snapshotError: null });
  await deps.recordCostEvents(cost.events, { jobId: job.jobId });
  await deps.enqueueSnapshot(row.id);
  return { characterId: row.id, costUsd: cost.totalUsd };
};

handlers.snapshot_character = async (job, deps) => {
  const input = job.data as unknown as SnapshotInput;
  const row = await deps.getCharacter(input.characterId);
  if (!row) throw new Error(`character ${input.characterId} not found`);
  await deps.updateCharacter(row.id, { snapshotStatus: "rendering", snapshotError: null });
  try {
    await deps.updateJob(job.jobId, { progress: 0.3, message: `rendering ${row.name}` });
    const local = await deps.renderSnapshot(row.character, join(deps.outDir, "snapshots", `${row.id}.jpg`));
    const key = `characters/${row.id}/${Date.now()}.jpg`;
    await deps.uploadSnapshot(local, key);
    await deps.updateCharacter(row.id, { snapshotKey: key, snapshotStatus: "done" });
    return { characterId: row.id, snapshotKey: key, costUsd: 0 };
  } catch (e) {
    await deps.updateCharacter(row.id, { snapshotStatus: "failed", snapshotError: e instanceof Error ? e.message : String(e) });
    throw e;
  }
};

async function trackerFor(deps: JobDeps): Promise<CostTracker> {
  const caps = await deps.caps();
  return new CostTracker({ ...caps, spentTodayUsd: await deps.spentTodayUsd() });
}

/** Wraps a handler with job bookkeeping: running → done/failed/paused_cap, and queue pausing on a spend cap. */
export function makeJobRunner(deps: JobDeps) {
  return async function run(job: JobEnvelope): Promise<void> {
    const paused = await deps.queuePaused();
    if (paused.paused) {
      await deps.updateJob(job.jobId, { status: "paused_cap", message: `queue paused: ${paused.reason ?? "spend cap"}` });
      return;
    }
    await deps.updateJob(job.jobId, { status: "running", startedAt: new Date(), progress: 0.05, message: "started", error: null });
    try {
      const result = (await handlers[job.type](job, deps)) ?? {};
      const costUsd = typeof result.costUsd === "number" ? result.costUsd : 0;
      await deps.updateJob(job.jobId, { status: "done", progress: 1, message: "done", result, costUsd: costUsd.toFixed(4), finishedAt: new Date() });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (e instanceof SpendCapError) {
        await deps.pauseQueue(msg);
        await deps.updateJob(job.jobId, { status: "paused_cap", error: msg, message: "stopped by spend cap; resume from Settings", finishedAt: new Date() });
        return;
      }
      await deps.updateJob(job.jobId, { status: "failed", error: msg, message: "failed", finishedAt: new Date() });
      console.error(`[job ${job.type} ${job.jobId}] ${msg}`);
    }
  };
}
