import { describe, expect, it } from "vitest";
import { MemoryQueue } from "@svm/db";
import { CostTracker, parseShotList, parseStyleProfile, SpendCapError, type LLMProvider } from "@svm/engine";
import { demoShotList, demoStyleProfile } from "@svm/engine/fixtures";
import { makeJobRunner, type JobDeps } from "./handlers";

/** Fake LLM that returns canned JSON and records a small cost. */
function fakeLlm(answer: unknown): LLMProvider {
  return {
    id: "fake",
    async status() {
      return { id: "fake", label: "fake", configured: true };
    },
    async completeText() {
      return JSON.stringify(answer);
    },
    async completeJson<T>(_o: unknown, cost: CostTracker) {
      cost.assertCanSpend(0.01);
      cost.record({ provider: "fake", kind: "completion", units: 10, unitLabel: "tokens", usd: 0.01 });
      return answer as T;
    },
  };
}

function makeDeps(over: Partial<JobDeps> = {}): JobDeps & { log: string[]; jobs: Record<string, Record<string, unknown>>; queueState: { paused: boolean; reason?: string }; renders: Record<string, Record<string, unknown>> } {
  const profile = parseStyleProfile(demoStyleProfile);
  const shotlist = parseShotList(demoShotList);
  const state = {
    log: [] as string[],
    jobs: {} as Record<string, Record<string, unknown>>,
    queueState: { paused: false } as { paused: boolean; reason?: string },
    renders: {} as Record<string, Record<string, unknown>>,
  };
  const deps: JobDeps = {
    llm: fakeLlm([{ title: "t", logline: "l", hook: "h", twist: "w" }]),
    queue: new MemoryQueue(),
    outDir: "/tmp/svm-test",
    caps: async () => ({ perVideoUsd: 5, perDayUsd: 25 }),
    spentTodayUsd: async () => 0,
    queuePaused: async () => state.queueState,
    pauseQueue: async (reason) => {
      Object.assign(state.queueState, { paused: true, reason });
    },
    updateJob: async (id, patch) => {
      state.jobs[id] = { ...(state.jobs[id] ?? {}), ...patch };
    },
    recordCostEvents: async (events) => {
      state.log.push(`cost:${events.length}`);
    },
    getProfile: async (id) => ({ id, profile }),
    getProject: async (id) => ({ id, profileId: "p", topic: "topic", currentVersionId: "v1" }),
    getVersion: async (id) => ({ id, projectId: "proj", script: null, shotlist }),
    createVersion: async () => ({ id: "v2", n: 2 }),
    setProjectStatus: async (_id, status) => {
      state.log.push(`status:${status}`);
    },
    addProjectCost: async () => {},
    updateRender: async (id, patch) => {
      state.renders[id] = { ...(state.renders[id] ?? {}), ...patch };
    },
    renderVideo: async (opts) => {
      opts.onProgress(0.5, "half");
      return {
        report: { mp4Path: "/tmp/x.mp4", durationS: 30, renderer: "lowpoly3d", voiceProviders: ["kokoro"], costUsd: 0, costByProvider: {}, costEvents: [], warnings: [], scenes: [], elapsedS: 1 },
      };
    },
    uploadRender: async () => {
      state.log.push("upload");
    },
    getCharacter: async () => undefined,
    getCharactersByIds: async () => [],
    listCharacters: async () => [],
    insertCharacter: async () => ({ id: "c1" }),
    updateCharacter: async () => {},
    renderSnapshot: async (_c, out) => out,
    uploadSnapshot: async () => {
      state.log.push("snapshot-upload");
    },
    enqueueSnapshot: async (id) => {
      state.log.push(`snapshot:${id}`);
    },
    ...over,
  };
  return Object.assign(deps, state);
}

describe("job runner", () => {
  it("runs generate_ideas to done with a result and cost", async () => {
    const deps = makeDeps();
    const run = makeJobRunner(deps);
    await run({ jobId: "j1", type: "generate_ideas", data: { profileId: "p", topic: "slippers", n: 1 } });
    expect(deps.jobs.j1.status).toBe("done");
    expect((deps.jobs.j1.result as { ideas: unknown[] }).ideas).toHaveLength(1);
    expect(deps.jobs.j1.costUsd).toBe("0.0100");
    expect(deps.log).toContain("cost:1");
  });

  it("marks a job failed with the error message when the handler throws", async () => {
    const deps = makeDeps({ getProfile: async () => undefined });
    await makeJobRunner(deps)({ jobId: "j2", type: "generate_ideas", data: { profileId: "missing", topic: "x" } });
    expect(deps.jobs.j2.status).toBe("failed");
    expect(String(deps.jobs.j2.error)).toMatch(/not found/);
  });

  it("renders a video: render row done, uploaded, project status rendered", async () => {
    const deps = makeDeps();
    await makeJobRunner(deps)({ jobId: "j3", type: "render_video", data: { projectId: "proj", versionId: "v1", renderId: "r1" } });
    expect(deps.jobs.j3.status).toBe("done");
    expect(deps.renders.r1.status).toBe("done");
    expect(deps.renders.r1.mp4Key).toBe("renders/proj/r1.mp4");
    expect(deps.log).toContain("upload");
    expect(deps.log.at(-1)).toBe("status:rendered");
  });

  it("uploads the quality-gate contact sheet and keeps the gate result in the render report", async () => {
    const qa = { contactSheet: "/tmp/contact.png", gate: { status: "needs_work", reasons: ["Median shot 7.3s"], warnings: [] } };
    const deps = makeDeps({
      renderVideo: async () => ({
        report: { mp4Path: "/tmp/x.mp4", durationS: 30, renderer: "lowpoly3d", voiceProviders: ["kokoro"], costUsd: 0, costByProvider: {}, costEvents: [], warnings: [], scenes: [], elapsedS: 1, qa: qa as never },
      }),
      uploadContactSheet: async (_p, key) => {
        deps.log.push(`sheet:${key}`);
      },
    });
    await makeJobRunner(deps)({ jobId: "j5", type: "render_video", data: { projectId: "proj", versionId: "v1", renderId: "r5" } });
    expect(deps.log).toContain("sheet:renders/proj/r5-contact.png");
    const stored = deps.renders.r5.report as { qa: { contactSheetKey: string; gate: { status: string } } };
    expect(stored.qa.contactSheetKey).toBe("renders/proj/r5-contact.png");
    expect(stored.qa.gate.status).toBe("needs_work");
  });

  it("pauses the queue and marks the job paused_cap when a spend cap is hit", async () => {
    const deps = makeDeps({
      renderVideo: async () => {
        throw new SpendCapError("per_day", 25, 26);
      },
    });
    await makeJobRunner(deps)({ jobId: "j4", type: "render_video", data: { projectId: "proj", versionId: "v1", renderId: "r2" } });
    expect(deps.jobs.j4.status).toBe("paused_cap");
    expect(deps.queueState.paused).toBe(true);
    expect(deps.queueState.reason).toMatch(/per_day/);
    expect(deps.renders.r2.status).toBe("failed");
  });

  it("does not run jobs while the queue is paused", async () => {
    const deps = makeDeps({ queuePaused: async () => ({ paused: true, reason: "cap" }) });
    await makeJobRunner(deps)({ jobId: "j5", type: "generate_ideas", data: { profileId: "p", topic: "x" } });
    expect(deps.jobs.j5.status).toBe("paused_cap");
    expect(deps.log).not.toContain("cost:1");
  });
});
