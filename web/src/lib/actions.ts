"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { parseShotList, parseStyleProfile, ShotList, StyleProfile, type ShotListInput } from "@svm/engine";
import { demoStyleProfile, factsStyleProfile, mapFactsStyleProfile } from "@svm/engine/fixtures";
import {
  createJob,
  createVersion,
  getBlobStore,
  getDb,
  getJob,
  getProfile,
  getProject,
  getQueueState,
  getSpendSettings,
  getVersion,
  jobsForProject,
  listCharacters,
  PgBossQueue,
  projects,
  renders,
  rendersForProject,
  resumeQueue,
  setSetting,
  spentTodayUsd,
  styleProfiles,
  versionsForProject,
  type JobRow,
  type ProjectRow,
  type ProjectVersionRow,
  type RenderRow,
  type Script,
  type StyleProfileRow,
} from "@svm/db";
import { assertAuthed, capabilities, env } from "./server";

env();

/* ---------- queue (web side only sends) ---------- */

// Kept on globalThis so dev hot-reloads don't open a new pg-boss pool each time.
const g = globalThis as unknown as { __svmQueue?: Promise<PgBossQueue> };
async function getQueue(): Promise<PgBossQueue> {
  if (!g.__svmQueue) {
    g.__svmQueue = (async () => {
      const q = new PgBossQueue();
      await q.start();
      return q;
    })().catch((e) => {
      g.__svmQueue = undefined;
      throw e;
    });
  }
  return g.__svmQueue;
}

async function enqueue(type: "generate_ideas" | "generate_script" | "generate_shotlist" | "render_video", input: Record<string, unknown>, ids: { projectId?: string; versionId?: string; renderId?: string } = {}) {
  const job = await createJob(type, input, ids);
  const q = await getQueue();
  await q.send(type, { jobId: job.id, type, data: input });
  return job;
}

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

function fail(e: unknown): { ok: false; error: string } {
  return { ok: false, error: e instanceof Error ? e.message : String(e) };
}

/* ---------- profiles ---------- */

export async function createDemoProfile(): Promise<void> {
  await assertAuthed();
  const p = parseStyleProfile(demoStyleProfile);
  const [row] = await getDb().insert(styleProfiles).values({ name: p.name, renderer: p.renderer, profile: p }).returning();
  redirect(`/profiles/${row.id}`);
}

/** "Did you know" fact videos: cinematic renderer, placeholder images until Higgsfield has credits. */
export async function createFactsProfile(): Promise<void> {
  await assertAuthed();
  const p = parseStyleProfile(factsStyleProfile);
  const [row] = await getDb().insert(styleProfiles).values({ name: p.name, renderer: p.renderer, profile: p }).returning();
  redirect(`/profiles/${row.id}`);
}

/** Map-story fact videos: maps, place labels and Claude-drawn icons. No paid images. */
export async function createMapFactsProfile(): Promise<void> {
  await assertAuthed();
  const p = parseStyleProfile(mapFactsStyleProfile);
  const [row] = await getDb().insert(styleProfiles).values({ name: p.name, renderer: p.renderer, profile: p }).returning();
  redirect(`/profiles/${row.id}`);
}

export async function saveProfile(id: string, profileJson: string, referenceVideoUrl: string): Promise<ActionResult> {
  try {
    await assertAuthed();
    const parsed = StyleProfile.safeParse(JSON.parse(profileJson));
    if (!parsed.success) return { ok: false, error: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") };
    await getDb()
      .update(styleProfiles)
      .set({ name: parsed.data.name, renderer: parsed.data.renderer, profile: parsed.data, referenceVideoUrl: referenceVideoUrl.trim() || null, updatedAt: new Date() })
      .where(eq(styleProfiles.id, id));
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- create flow ---------- */

/** "auto" lets the worker pick from the style profile's length (worker/src/story/formats.ts). */
type FormatChoice = "auto" | "skit" | "storytime" | "explainer";
const formatOrNull = (f?: FormatChoice) => (f === "skit" || f === "storytime" || f === "explainer" ? f : null);

export async function requestIdeas(profileId: string, topic: string, format?: FormatChoice): Promise<ActionResult<{ jobId: string }>> {
  try {
    await assertAuthed();
    if (!capabilities().llm.enabled) return { ok: false, error: capabilities().llm.reason! };
    if (!topic.trim()) return { ok: false, error: "Enter a topic first." };
    const job = await enqueue("generate_ideas", { profileId, topic: topic.trim(), n: 5, format: formatOrNull(format) });
    return { ok: true, data: { jobId: job.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function createProject(profileId: string, topic: string, idea: { title: string; logline: string; hook: string; twist: string } | null, castIds: string[] = [], format?: FormatChoice): Promise<ActionResult<{ projectId: string }>> {
  try {
    await assertAuthed();
    if (!capabilities().llm.enabled) return { ok: false, error: capabilities().llm.reason! };
    const profile = await getProfile(profileId);
    if (!profile) return { ok: false, error: "Profile not found." };
    const title = idea?.title?.trim() || topic.trim().slice(0, 60) || "Untitled";
    const [project] = await getDb().insert(projects).values({ profileId, title, topic: topic.trim(), status: "draft" }).returning();
    await enqueue("generate_script", { projectId: project.id, idea, castIds, format: formatOrNull(format) }, { projectId: project.id });
    return { ok: true, data: { projectId: project.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function pollJob(jobId: string): Promise<ActionResult<JobRow>> {
  try {
    await assertAuthed();
    const job = await getJob(jobId);
    if (!job) return { ok: false, error: "Job not found." };
    return { ok: true, data: job };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- project workspace ---------- */

export interface ProjectView {
  project: ProjectRow;
  profile: StyleProfileRow;
  version: ProjectVersionRow | null;
  versions: ProjectVersionRow[];
  jobs: JobRow[];
  renders: Array<RenderRow & { url: string | null }>;
  /** Catalogue entries matching the script's characters, with snapshots. */
  cast: Array<{ id: string; characterId: string; name: string; snapshotUrl: string | null; snapshotStatus: string }>;
  queue: { paused: boolean; reason?: string };
  capabilities: ReturnType<typeof capabilities>;
}

export async function getProjectView(projectId: string): Promise<ActionResult<ProjectView>> {
  try {
    await assertAuthed();
    const project = await getProject(projectId);
    if (!project) return { ok: false, error: "Project not found." };
    const profile = await getProfile(project.profileId);
    if (!profile) return { ok: false, error: "Profile not found." };
    const version = project.currentVersionId ? ((await getVersion(project.currentVersionId)) ?? null) : null;
    const [versions, jobs, renderRows, queue] = await Promise.all([versionsForProject(projectId), jobsForProject(projectId), rendersForProject(projectId), getQueueState()]);
    const blob = getBlobStore();
    const withUrls = await Promise.all(
      renderRows.map(async (r) => ({ ...r, url: r.mp4Key && r.status === "done" ? await blob.url(r.mp4Key).catch(() => null) : null })),
    );
    const scriptChars = version?.script?.characters ?? [];
    const all = scriptChars.length ? await listCharacters() : [];
    const cast = await Promise.all(
      scriptChars.map(async (c) => {
        const row = all.find((k) => k.character.id === c.id && k.name === c.name) ?? all.find((k) => k.character.id === c.id);
        return {
          id: row?.id ?? "",
          characterId: c.id,
          name: c.name,
          snapshotStatus: row?.snapshotStatus ?? "none",
          snapshotUrl: row?.snapshotKey && row.snapshotStatus === "done" ? await blob.url(row.snapshotKey).catch(() => null) : null,
        };
      }),
    );
    return { ok: true, data: { project, profile, version, versions, jobs, renders: withUrls, cast, queue, capabilities: capabilities() } };
  } catch (e) {
    return fail(e);
  }
}

export async function saveScript(projectId: string, scriptJson: string): Promise<ActionResult<{ versionId: string }>> {
  try {
    await assertAuthed();
    const script = JSON.parse(scriptJson) as Script;
    const chars = ShotList.shape.characters.safeParse(script.characters);
    if (!chars.success) return { ok: false, error: `characters: ${chars.error.issues[0]?.message}` };
    if (!Array.isArray(script.lines) || !script.lines.length) return { ok: false, error: "script.lines must be a non-empty array" };
    const v = await createVersion(projectId, { script: { ...script, characters: chars.data }, note: "script edited" });
    return { ok: true, data: { versionId: v.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function saveShotlist(projectId: string, shotlistJson: string): Promise<ActionResult<{ versionId: string }>> {
  try {
    await assertAuthed();
    const parsed = ShotList.safeParse(JSON.parse(shotlistJson) as ShotListInput);
    if (!parsed.success) return { ok: false, error: parsed.error.issues.slice(0, 6).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") };
    const v = await createVersion(projectId, { shotlist: parsed.data, note: "shot list edited" });
    return { ok: true, data: { versionId: v.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function requestShotlist(projectId: string): Promise<ActionResult<{ jobId: string }>> {
  try {
    await assertAuthed();
    if (!capabilities().llm.enabled) return { ok: false, error: capabilities().llm.reason! };
    const project = await getProject(projectId);
    if (!project?.currentVersionId) return { ok: false, error: "No script yet." };
    const job = await enqueue("generate_shotlist", { projectId, versionId: project.currentVersionId }, { projectId, versionId: project.currentVersionId });
    return { ok: true, data: { jobId: job.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function requestRender(projectId: string, voice: "auto" | "elevenlabs" | "kokoro"): Promise<ActionResult<{ jobId: string; renderId: string }>> {
  try {
    await assertAuthed();
    const project = await getProject(projectId);
    if (!project?.currentVersionId) return { ok: false, error: "No version to render." };
    const version = await getVersion(project.currentVersionId);
    if (!version?.shotlist) return { ok: false, error: "This version has no shot list. Generate or paste one first." };
    parseShotList(version.shotlist);
    const profile = await getProfile(project.profileId);
    if (!profile) return { ok: false, error: "Profile not found." };
    const caps = capabilities();
    if (profile.renderer === "generative" && !caps.rendererGenerative.enabled) return { ok: false, error: `Generative renderer unavailable: ${caps.rendererGenerative.reason}` };
    if (voice === "elevenlabs" && !caps.voiceElevenLabs.enabled) return { ok: false, error: caps.voiceElevenLabs.reason! };
    const queueState = await getQueueState();
    if (queueState.paused) return { ok: false, error: `Queue is paused (${queueState.reason ?? "spend cap"}). Resume it in Settings.` };
    const [render] = await getDb().insert(renders).values({ projectId, versionId: version.id, status: "queued", renderer: profile.renderer }).returning();
    const job = await enqueue("render_video", { projectId, versionId: version.id, renderId: render.id, voice }, { projectId, versionId: version.id, renderId: render.id });
    return { ok: true, data: { jobId: job.id, renderId: render.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function restoreVersion(projectId: string, versionId: string): Promise<ActionResult<{ versionId: string }>> {
  try {
    await assertAuthed();
    const v = await getVersion(versionId);
    if (!v || v.projectId !== projectId) return { ok: false, error: "Version not found." };
    const next = await createVersion(projectId, { script: v.script, shotlist: v.shotlist, note: `restored from v${v.n}` }, v.id);
    return { ok: true, data: { versionId: next.id } };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- settings ---------- */

export async function saveSpendSettings(perVideoUsd: number, perDayUsd: number): Promise<ActionResult> {
  try {
    await assertAuthed();
    if (!(perVideoUsd > 0 && perDayUsd > 0)) return { ok: false, error: "Caps must be positive numbers." };
    await setSetting("spend", { perVideoUsd, perDayUsd });
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function resumeQueueAction(): Promise<ActionResult> {
  try {
    await assertAuthed();
    await resumeQueue();
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function settingsView() {
  await assertAuthed();
  const [spend, queueState, spent] = await Promise.all([getSpendSettings(), getQueueState(), spentTodayUsd()]);
  return { spend, queueState, spentTodayUsd: spent, capabilities: capabilities() };
}
