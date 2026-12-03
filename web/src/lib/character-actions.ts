"use server";

import { redirect } from "next/navigation";
import { Character } from "@svm/engine";
import { createJob, deleteCharacter, getBlobStore, getCharacter, getJob, getProject, getVersion, insertCharacter, listCharacters, PgBossQueue, updateCharacter, type CharacterRow } from "@svm/db";
import { assertAuthed, capabilities, env } from "./server";

env();

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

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

async function enqueue(type: "design_character" | "edit_character" | "snapshot_character", input: Record<string, unknown>) {
  const job = await createJob(type, input);
  await (await getQueue()).send(type, { jobId: job.id, type, data: input });
  return job;
}

export type CharacterCard = CharacterRow & { snapshotUrl: string | null };

export async function withSnapshotUrls(rows: CharacterRow[]): Promise<CharacterCard[]> {
  const blob = getBlobStore();
  return Promise.all(rows.map(async (r) => ({ ...r, snapshotUrl: r.snapshotKey && r.snapshotStatus === "done" ? await blob.url(r.snapshotKey).catch(() => null) : null })));
}

export async function catalogue(): Promise<CharacterCard[]> {
  await assertAuthed();
  return withSnapshotUrls(await listCharacters());
}

export async function characterView(id: string): Promise<ActionResult<{ character: CharacterCard; jobs: Awaited<ReturnType<typeof getJob>>[] }>> {
  try {
    await assertAuthed();
    const row = await getCharacter(id);
    if (!row) return { ok: false, error: "Character not found." };
    const [card] = await withSnapshotUrls([row]);
    return { ok: true, data: { character: card, jobs: [] } };
  } catch (e) {
    return fail(e);
  }
}

/** New character from a text description (one Claude call), then a snapshot. */
export async function designCharacterAction(name: string, description: string, profileId: string | null): Promise<ActionResult<{ jobId: string }>> {
  try {
    await assertAuthed();
    const caps = capabilities();
    if (!caps.llm.enabled) return { ok: false, error: caps.llm.reason! };
    if (!name.trim() || !description.trim()) return { ok: false, error: "Give the character a name and a description." };
    const job = await enqueue("design_character", { name: name.trim(), description: description.trim(), profileId });
    return { ok: true, data: { jobId: job.id } };
  } catch (e) {
    return fail(e);
  }
}

/** Manual create from Character JSON (no LLM). */
export async function createCharacterFromJson(json: string, description: string): Promise<ActionResult<{ id: string }>> {
  try {
    await assertAuthed();
    const parsed = Character.safeParse(JSON.parse(json));
    if (!parsed.success) return { ok: false, error: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") };
    const row = await insertCharacter({ name: parsed.data.name, description: description || null, character: parsed.data, source: "manual", snapshotStatus: "queued" });
    await enqueue("snapshot_character", { characterId: row.id });
    return { ok: true, data: { id: row.id } };
  } catch (e) {
    return fail(e);
  }
}

/** Import every character from a project's current script into the catalogue. */
export async function importFromProject(projectId: string): Promise<ActionResult<{ added: number }>> {
  try {
    await assertAuthed();
    const project = await getProject(projectId);
    if (!project?.currentVersionId) return { ok: false, error: "Project has no script yet." };
    const version = await getVersion(project.currentVersionId);
    const script = version?.script;
    if (!script) return { ok: false, error: "Project has no script yet." };
    const existing = await listCharacters();
    let added = 0;
    for (const c of script.characters) {
      if (existing.some((e) => e.character.id === c.id && e.name === c.name)) continue;
      const row = await insertCharacter({ name: c.name, description: `From project "${project.title}"`, character: c, source: "imported", sourceProjectId: project.id, snapshotStatus: "queued" });
      await enqueue("snapshot_character", { characterId: row.id });
      added++;
    }
    return { ok: true, data: { added } };
  } catch (e) {
    return fail(e);
  }
}

/** Free-text "change this" for a character: Claude edits the JSON, then a new snapshot. */
export async function editCharacterChat(characterId: string, instruction: string): Promise<ActionResult<{ jobId: string }>> {
  try {
    await assertAuthed();
    const caps = capabilities();
    if (!caps.llm.enabled) return { ok: false, error: caps.llm.reason! };
    if (!instruction.trim()) return { ok: false, error: "Say what to change." };
    const job = await enqueue("edit_character", { characterId, instruction: instruction.trim() });
    return { ok: true, data: { jobId: job.id } };
  } catch (e) {
    return fail(e);
  }
}

export async function saveCharacterJson(characterId: string, json: string): Promise<ActionResult> {
  try {
    await assertAuthed();
    const parsed = Character.safeParse(JSON.parse(json));
    if (!parsed.success) return { ok: false, error: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n") };
    await updateCharacter(characterId, { character: parsed.data, name: parsed.data.name, snapshotStatus: "queued", snapshotError: null });
    await enqueue("snapshot_character", { characterId });
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function requestSnapshot(characterId: string): Promise<ActionResult> {
  try {
    await assertAuthed();
    await updateCharacter(characterId, { snapshotStatus: "queued", snapshotError: null });
    await enqueue("snapshot_character", { characterId });
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCharacterAction(characterId: string): Promise<void> {
  await assertAuthed();
  await deleteCharacter(characterId);
  redirect("/characters");
}

export async function pollJobStatus(jobId: string): Promise<ActionResult<{ status: string; message: string | null; error: string | null; result: Record<string, unknown> | null }>> {
  try {
    await assertAuthed();
    const job = await getJob(jobId);
    if (!job) return { ok: false, error: "Job not found." };
    return { ok: true, data: { status: job.status, message: job.message, error: job.error, result: job.result } };
  } catch (e) {
    return fail(e);
  }
}
