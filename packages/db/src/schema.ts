import { boolean, integer, jsonb, numeric, pgTable, real, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { StyleProfile, ShotList } from "@svm/engine";

/** A script is the story step's output: characters plus ordered lines, before staging. */
export interface Script {
  title: string;
  hook: string;
  beats: string[];
  characters: ShotList["characters"];
  lines: Array<{ characterId: string; text: string; emotion?: string }>;
  /** Free-form notes from the writer step (tone, twist), shown to the user. */
  notes?: string;
  /** "skit", "storytime" or "explainer" (worker/src/story/formats.ts). */
  format?: string;
  catchphrase?: string;
  /** The writer's self-check against the format beats: the first draft's, and the rewrite's if there was one. */
  selfCheck?: Array<{ draft: number; checks: Array<{ beat: string; pass: boolean; evidence: string }>; words: number; targetWords: number; passed: boolean }>;
}

export const styleProfiles = pgTable("style_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  renderer: text("renderer").notNull(),
  profile: jsonb("profile").$type<StyleProfile>().notNull(),
  /** Optional URL of a reference video shown beside renders (Milestone 5 replaces this with reference rows). */
  referenceVideoUrl: text("reference_video_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  profileId: uuid("profile_id").references(() => styleProfiles.id).notNull(),
  title: text("title").notNull(),
  topic: text("topic").notNull(),
  /** draft | scripting | shotlisting | ready | rendering | rendered | failed */
  status: text("status").notNull().default("draft"),
  currentVersionId: uuid("current_version_id"),
  costUsd: numeric("cost_usd", { precision: 10, scale: 4 }).notNull().default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const projectVersions = pgTable("project_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").references(() => projects.id).notNull(),
  n: integer("n").notNull(),
  script: jsonb("script").$type<Script>(),
  shotlist: jsonb("shotlist").$type<ShotList>(),
  note: text("note"),
  parentVersionId: uuid("parent_version_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const renders = pgTable("renders", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").references(() => projects.id).notNull(),
  versionId: uuid("version_id").references(() => projectVersions.id).notNull(),
  /** queued | running | done | failed */
  status: text("status").notNull().default("queued"),
  renderer: text("renderer").notNull(),
  voiceProvider: text("voice_provider"),
  mp4Key: text("mp4_key"),
  durationS: real("duration_s"),
  costUsd: numeric("cost_usd", { precision: 10, scale: 4 }).notNull().default("0"),
  report: jsonb("report").$type<Record<string, unknown>>(),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** generate_ideas | generate_script | generate_shotlist | render_video */
  type: text("type").notNull(),
  projectId: uuid("project_id"),
  versionId: uuid("version_id"),
  renderId: uuid("render_id"),
  /** queued | running | done | failed | paused_cap */
  status: text("status").notNull().default("queued"),
  progress: real("progress").notNull().default(0),
  message: text("message"),
  error: text("error"),
  input: jsonb("input").$type<Record<string, unknown>>(),
  result: jsonb("result").$type<Record<string, unknown>>(),
  costUsd: numeric("cost_usd", { precision: 10, scale: 4 }).notNull().default("0"),
  attempts: integer("attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const costEvents = pgTable("cost_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id"),
  jobId: uuid("job_id"),
  provider: text("provider").notNull(),
  kind: text("kind").notNull(),
  units: real("units").notNull(),
  unitLabel: text("unit_label").notNull(),
  usd: numeric("usd", { precision: 10, scale: 5 }).notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Catalogue of reusable characters. `character` is the engine Character JSON (id, name, look, voice). */
export const characters = pgTable("characters", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Free-text description the user gave (or the script's idea of the character). */
  description: text("description"),
  character: jsonb("character").$type<ShotList["characters"][number]>().notNull(),
  snapshotKey: text("snapshot_key"),
  /** none | queued | rendering | done | failed */
  snapshotStatus: text("snapshot_status").notNull().default("none"),
  snapshotError: text("snapshot_error"),
  /** manual | designed | imported */
  source: text("source").notNull().default("manual"),
  sourceProjectId: uuid("source_project_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
export type CharacterRow = typeof characters.$inferSelect;

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export interface QueueState {
  paused: boolean;
  reason?: string;
  pausedAt?: string;
}

export interface SpendSettings {
  perVideoUsd: number;
  perDayUsd: number;
}

export type StyleProfileRow = typeof styleProfiles.$inferSelect;
export type ProjectRow = typeof projects.$inferSelect;
export type ProjectVersionRow = typeof projectVersions.$inferSelect;
export type RenderRow = typeof renders.$inferSelect;
export type JobRow = typeof jobs.$inferSelect;
export type CostEventRow = typeof costEvents.$inferSelect;

export const _unusedBooleanImport = boolean;
