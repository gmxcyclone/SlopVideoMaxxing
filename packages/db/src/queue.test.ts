import { describe, expect, it } from "vitest";
import { MemoryQueue, type JobEnvelope } from "./queue";

describe("MemoryQueue", () => {
  it("runs the registered handler for sent jobs and drains", async () => {
    const q = new MemoryQueue();
    const seen: string[] = [];
    await q.work("render_video", async (j) => {
      seen.push(j.jobId);
    });
    await q.send("render_video", { jobId: "a", type: "render_video", data: {} });
    await q.send("render_video", { jobId: "b", type: "render_video", data: {} });
    await q.drain();
    expect(seen).toEqual(["a", "b"]);
    expect(q.sent.map((s) => s.jobId)).toEqual(["a", "b"]);
  });

  it("records jobs with no handler without throwing", async () => {
    const q = new MemoryQueue();
    const env: JobEnvelope = { jobId: "x", type: "generate_ideas", data: { topic: "t" } };
    await expect(q.send("generate_ideas", env)).resolves.toBe("x");
    await q.drain();
  });

  it("isolates handler failures", async () => {
    const q = new MemoryQueue();
    await q.work("generate_script", async () => {
      throw new Error("boom");
    });
    await q.send("generate_script", { jobId: "f", type: "generate_script", data: {} });
    await expect(q.drain()).resolves.toBeUndefined();
  });
});
