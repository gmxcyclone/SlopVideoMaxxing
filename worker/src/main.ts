import { join } from "node:path";
import { capabilities, env, OUT_DIR } from "./env";
import {
  addProjectCost,
  createJob,
  createVersion,
  getCharacter,
  getCharactersByIds,
  insertCharacter,
  listCharacters,
  updateCharacter,
  getBlobStore,
  getProfile,
  getProject,
  getQueueState,
  getSpendSettings,
  getVersion,
  JOB_TYPES,
  pauseQueue,
  PgBossQueue,
  recordCostEvents,
  recoverOrphanedJobs,
  setProjectStatus,
  spentTodayUsd,
  updateJob,
  getDb,
  renders,
  type JobEnvelope,
} from "@svm/db";
import { eq } from "drizzle-orm";
import { anthropic } from "./providers/llm/anthropic";
import { renderVideo } from "./pipeline/render-video";
import { renderers, shutdownRenderers } from "./render/index";
import type { LowPolyRenderer } from "./render/lowpoly/renderer";
import { kokoro } from "./providers/voice/index";
import { makeJobRunner, type JobDeps } from "./jobs/handlers";

/**
 * Queue worker. Consumes jobs from pg-boss and runs them with the real
 * database, storage, LLM and renderers. Render jobs run one at a time;
 * LLM jobs two at a time.
 */
async function main() {
  console.log("SlopVideoMaxxing worker");
  for (const c of Object.values(capabilities)) console.log(`  ${c.enabled ? "ON " : "OFF"} ${c.label}${c.reason ? ` — ${c.reason}` : ""}`);
  if (!env.DATABASE_URL) {
    console.error("\nDATABASE_URL is not set. The job queue needs Postgres (Supabase). Use `npm run demo -w worker` to render without a database.");
    process.exit(1);
  }

  const blob = getBlobStore();
  await blob.ensureBucket();
  const queue = new PgBossQueue();
  await queue.start();
  const recovered = await recoverOrphanedJobs();
  if (recovered.length) console.log(`requeued ${recovered.length} job(s) left running by a previous worker: ${recovered.join(", ")}`);
  const lowpoly = renderers.lowpoly3d as LowPolyRenderer;

  const deps: JobDeps = {
    llm: anthropic,
    queue,
    outDir: join(OUT_DIR, "jobs"),
    caps: getSpendSettings,
    spentTodayUsd,
    queuePaused: getQueueState,
    pauseQueue,
    updateJob,
    recordCostEvents,
    getProfile,
    getProject,
    getVersion,
    createVersion,
    setProjectStatus,
    addProjectCost,
    updateRender: async (id, patch) => {
      await getDb().update(renders).set(patch).where(eq(renders.id, id));
    },
    renderVideo,
    uploadRender: async (localPath, key) => {
      await blob.put(key, localPath, "video/mp4");
    },
    uploadContactSheet: async (localPath, key) => {
      await blob.put(key, localPath, "image/png");
    },
    getCharacter,
    getCharactersByIds,
    listCharacters,
    insertCharacter: async (row) => insertCharacter(row),
    updateCharacter,
    renderSnapshot: (character, outPath) => lowpoly.renderSnapshot(character, outPath),
    uploadSnapshot: async (localPath, key) => {
      await blob.put(key, localPath, "image/jpeg");
    },
    enqueueSnapshot: async (characterId) => {
      const job = await createJob("snapshot_character", { characterId });
      await queue.send("snapshot_character", { jobId: job.id, type: "snapshot_character", data: { characterId } });
    },
  };
  const run = makeJobRunner(deps);
  for (const type of JOB_TYPES) {
    await queue.work(type, (job: JobEnvelope) => run(job), { concurrency: type === "render_video" || type === "snapshot_character" ? 1 : 2 });
  }
  const state = await getQueueState();
  console.log(`\nlistening for jobs: ${JOB_TYPES.join(", ")}${state.paused ? `\nQUEUE IS PAUSED: ${state.reason ?? ""} (resume from Settings)` : ""}`);

  const shutdown = async () => {
    console.log("shutting down…");
    await queue.stop();
    await shutdownRenderers();
    await kokoro.shutdown();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error("worker failed to start:", e instanceof Error ? e.message : e);
  process.exit(1);
});
