import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { CostEvent } from "@svm/engine";
import { getDb } from "./client";
import { characters, costEvents, jobs, projects, projectVersions, renders, settings, styleProfiles, type JobRow, type QueueState, type Script, type SpendSettings } from "./schema";
import type { JobType } from "./queue";
import type { ShotList } from "@svm/engine";

/** Small data-access layer shared by the web app and the worker. */

const DEFAULT_SPEND: SpendSettings = { perVideoUsd: 5, perDayUsd: 25 };

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await getDb().query.settings.findFirst({ where: eq(settings.key, key) });
  return (row?.value as T) ?? fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await getDb()
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

export async function getSpendSettings(): Promise<SpendSettings> {
  const env = process.env;
  const fromEnv: SpendSettings = {
    perVideoUsd: Number(env.SPEND_CAP_PER_VIDEO_USD ?? DEFAULT_SPEND.perVideoUsd),
    perDayUsd: Number(env.SPEND_CAP_PER_DAY_USD ?? DEFAULT_SPEND.perDayUsd),
  };
  return getSetting<SpendSettings>("spend", fromEnv);
}

export async function getQueueState(): Promise<QueueState> {
  return getSetting<QueueState>("queue", { paused: false });
}

export async function pauseQueue(reason: string): Promise<void> {
  await setSetting("queue", { paused: true, reason, pausedAt: new Date().toISOString() } satisfies QueueState);
}

export async function resumeQueue(): Promise<void> {
  await setSetting("queue", { paused: false } satisfies QueueState);
}

/** USD spent since local midnight (UTC day for simplicity). */
export async function spentTodayUsd(): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const [r] = await getDb()
    .select({ total: sql<string>`coalesce(sum(${costEvents.usd}), 0)` })
    .from(costEvents)
    .where(gte(costEvents.createdAt, start));
  return Number(r?.total ?? 0);
}

export async function recordCostEvents(events: CostEvent[], ids: { projectId?: string | null; jobId?: string | null }): Promise<void> {
  if (!events.length) return;
  await getDb()
    .insert(costEvents)
    .values(events.map((e) => ({ projectId: ids.projectId ?? null, jobId: ids.jobId ?? null, provider: e.provider, kind: e.kind, units: e.units, unitLabel: e.unitLabel, usd: e.usd.toFixed(5), note: e.note ?? null })));
}

/* ---------- jobs ---------- */

/**
 * Called once when a worker starts. Any job still marked `running` was being
 * worked by a process that is now gone (crash, restart), so put it back on the
 * queue: our row goes to `queued` and the matching pg-boss job returns to
 * `created` so the new worker picks it up. Returns the recovered job ids.
 */
export async function recoverOrphanedJobs(): Promise<string[]> {
  const db = getDb();
  const running = await db.query.jobs.findMany({ where: eq(jobs.status, "running") });
  if (!running.length) return [];
  const ids = running.map((j) => j.id);
  await db.execute(sql`update pgboss.job set state = 'created', started_on = null, retry_count = 0
    where state = 'active' and (data->>'jobId') in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
  await db
    .update(jobs)
    .set({ status: "queued", progress: 0, message: "requeued after a worker restart", updatedAt: new Date() })
    .where(inArray(jobs.id, ids));
  return ids;
}

export async function createJob(type: JobType, input: Record<string, unknown>, ids: { projectId?: string | null; versionId?: string | null; renderId?: string | null } = {}): Promise<JobRow> {
  const [row] = await getDb()
    .insert(jobs)
    .values({ type, input, projectId: ids.projectId ?? null, versionId: ids.versionId ?? null, renderId: ids.renderId ?? null })
    .returning();
  return row;
}

export async function updateJob(id: string, patch: Partial<typeof jobs.$inferInsert>): Promise<void> {
  await getDb().update(jobs).set({ ...patch, updatedAt: new Date() }).where(eq(jobs.id, id));
}

export async function getJob(id: string): Promise<JobRow | undefined> {
  return getDb().query.jobs.findFirst({ where: eq(jobs.id, id) });
}

export async function listJobs(limit = 50): Promise<JobRow[]> {
  return getDb().query.jobs.findMany({ orderBy: desc(jobs.createdAt), limit });
}

export async function jobsForProject(projectId: string, limit = 20): Promise<JobRow[]> {
  return getDb().query.jobs.findMany({ where: eq(jobs.projectId, projectId), orderBy: desc(jobs.createdAt), limit });
}

/* ---------- profiles / projects / versions / renders ---------- */

export async function listProfiles() {
  return getDb().query.styleProfiles.findMany({ orderBy: desc(styleProfiles.createdAt) });
}

export async function getProfile(id: string) {
  return getDb().query.styleProfiles.findFirst({ where: eq(styleProfiles.id, id) });
}

export async function getProject(id: string) {
  return getDb().query.projects.findFirst({ where: eq(projects.id, id) });
}

export async function listProjects(limit = 50) {
  return getDb().query.projects.findMany({ orderBy: desc(projects.createdAt), limit });
}

export async function getVersion(id: string) {
  return getDb().query.projectVersions.findFirst({ where: eq(projectVersions.id, id) });
}

export async function versionsForProject(projectId: string) {
  return getDb().query.projectVersions.findMany({ where: eq(projectVersions.projectId, projectId), orderBy: desc(projectVersions.n) });
}

/** Creates version n+1 copying the current one, applying the patch, and points the project at it. */
export async function createVersion(projectId: string, patch: { script?: Script | null; shotlist?: ShotList | null; note?: string }, parentVersionId?: string | null) {
  const db = getDb();
  const project = await getProject(projectId);
  if (!project) throw new Error(`project ${projectId} not found`);
  const parent = parentVersionId ? await getVersion(parentVersionId) : project.currentVersionId ? await getVersion(project.currentVersionId) : undefined;
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${projectVersions.n}), 0)` }).from(projectVersions).where(eq(projectVersions.projectId, projectId));
  const [row] = await db
    .insert(projectVersions)
    .values({
      projectId,
      n: Number(max) + 1,
      script: patch.script === undefined ? (parent?.script ?? null) : patch.script,
      shotlist: patch.shotlist === undefined ? (parent?.shotlist ?? null) : patch.shotlist,
      note: patch.note ?? null,
      parentVersionId: parent?.id ?? null,
    })
    .returning();
  await db.update(projects).set({ currentVersionId: row.id, updatedAt: new Date() }).where(eq(projects.id, projectId));
  return row;
}

export async function setProjectStatus(id: string, status: string): Promise<void> {
  await getDb().update(projects).set({ status, updatedAt: new Date() }).where(eq(projects.id, id));
}

export async function addProjectCost(id: string, usd: number): Promise<void> {
  await getDb()
    .update(projects)
    .set({ costUsd: sql`${projects.costUsd} + ${usd.toFixed(4)}`, updatedAt: new Date() })
    .where(eq(projects.id, id));
}

/* ---------- characters ---------- */

export async function listCharacters(limit = 200) {
  return getDb().query.characters.findMany({ orderBy: desc(characters.createdAt), limit });
}

export async function getCharacter(id: string) {
  return getDb().query.characters.findFirst({ where: eq(characters.id, id) });
}

export async function getCharactersByIds(ids: string[]) {
  if (!ids.length) return [];
  return getDb().query.characters.findMany({ where: inArray(characters.id, ids) });
}

export async function insertCharacter(row: typeof characters.$inferInsert) {
  const [r] = await getDb().insert(characters).values(row).returning();
  return r;
}

export async function updateCharacter(id: string, patch: Partial<typeof characters.$inferInsert>) {
  await getDb().update(characters).set({ ...patch, updatedAt: new Date() }).where(eq(characters.id, id));
}

export async function deleteCharacter(id: string) {
  await getDb().delete(characters).where(eq(characters.id, id));
}

export async function rendersForProject(projectId: string) {
  return getDb().query.renders.findMany({ where: eq(renders.projectId, projectId), orderBy: desc(renders.createdAt) });
}

export async function rendersForVersion(versionId: string) {
  return getDb().query.renders.findMany({ where: and(eq(renders.versionId, versionId), eq(renders.status, "done")), orderBy: desc(renders.createdAt) });
}
