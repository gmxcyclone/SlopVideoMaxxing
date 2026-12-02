import { PgBoss, type Job } from "pg-boss";
import { requireEnv } from "./env";

/**
 * Job queue abstraction. `PgBossQueue` is the real one (Postgres-backed,
 * at-least-once, retries). `MemoryQueue` is for tests and runs handlers inline.
 */

export const JOB_TYPES = ["generate_ideas", "generate_script", "generate_shotlist", "render_video", "design_character", "edit_character", "snapshot_character"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export interface JobEnvelope<T = Record<string, unknown>> {
  /** Our jobs.id row (not the pg-boss id). */
  jobId: string;
  type: JobType;
  data: T;
}

export type JobHandler = (job: JobEnvelope) => Promise<void>;

export interface JobQueue {
  start(): Promise<void>;
  stop(): Promise<void>;
  send(type: JobType, envelope: JobEnvelope, opts?: { retryLimit?: number; expireInSeconds?: number }): Promise<string | null>;
  work(type: JobType, handler: JobHandler, opts?: { concurrency?: number }): Promise<void>;
}

export class PgBossQueue implements JobQueue {
  private boss: PgBoss | null = null;

  private get instance(): PgBoss {
    if (!this.boss) throw new Error("queue not started");
    return this.boss;
  }

  async start(): Promise<void> {
    if (this.boss) return;
    const boss = new PgBoss({ connectionString: requireEnv("DATABASE_URL"), ssl: { rejectUnauthorized: false }, schema: "pgboss", max: 2 });
    boss.on("error", (e: unknown) => console.error("[queue]", e));
    await boss.start();
    for (const t of JOB_TYPES) await boss.createQueue(t);
    this.boss = boss;
  }

  async stop(): Promise<void> {
    await this.boss?.stop({ graceful: true, timeout: 10_000 });
    this.boss = null;
  }

  async send(type: JobType, envelope: JobEnvelope, opts: { retryLimit?: number; expireInSeconds?: number } = {}): Promise<string | null> {
    return this.instance.send(type, envelope as unknown as object, {
      retryLimit: opts.retryLimit ?? 0,
      expireInSeconds: opts.expireInSeconds ?? 60 * 60,
      singletonKey: envelope.jobId,
    });
  }

  async work(type: JobType, handler: JobHandler, opts: { concurrency?: number } = {}): Promise<void> {
    await this.instance.work<JobEnvelope>(type, { batchSize: 1, localConcurrency: opts.concurrency ?? 1 }, async (jobs: Job<JobEnvelope>[]) => {
      for (const j of jobs) await handler(j.data);
    });
  }
}

/** In-memory queue: `send` runs the registered handler immediately (awaited by `drain`). */
export class MemoryQueue implements JobQueue {
  private handlers = new Map<JobType, JobHandler>();
  private pending: Promise<void>[] = [];
  readonly sent: JobEnvelope[] = [];

  async start(): Promise<void> {}
  async stop(): Promise<void> {}

  async send(type: JobType, envelope: JobEnvelope): Promise<string | null> {
    this.sent.push(envelope);
    const h = this.handlers.get(type);
    if (h) this.pending.push(h(envelope));
    return envelope.jobId;
  }

  async work(type: JobType, handler: JobHandler): Promise<void> {
    this.handlers.set(type, handler);
  }

  async drain(): Promise<void> {
    while (this.pending.length) {
      const p = this.pending.splice(0);
      await Promise.allSettled(p);
    }
  }
}
