/**
 * Run the quality gate on a render.
 *
 *   npm run qa -w worker -- --render c1417bc6          # by id or id prefix: downloads the MP4 if it isn't local
 *   npm run qa -w worker -- --render c1417bc6 --save   # also store qa in renders.report and upload the contact sheet
 *   npm run qa -w worker -- --mp4 path/to/final.mp4 --shotlist shotlist.json [--timed timed-shotlist.json]
 *
 * Options: --format skit|storytime|explainer (otherwise either length range passes).
 * Reading is safe to run while another machine's worker is running; --save writes only this render's row.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { sql, eq } from "drizzle-orm";
import { closeDb, getBlobStore, getDb, projectVersions, renders } from "@svm/db";
import { OUT_DIR } from "../env";
import { qaTable, runQa, type QaReport, type VideoFormat } from "../qa/index";
import type { LooseShotList } from "../qa/script";

const { values } = parseArgs({
  options: {
    render: { type: "string" },
    mp4: { type: "string" },
    shotlist: { type: "string" },
    timed: { type: "string" },
    format: { type: "string" },
    save: { type: "boolean", default: false },
  },
});

const format = values.format as VideoFormat | undefined;
if (format && !["skit", "storytime", "explainer"].includes(format)) throw new Error("--format must be skit, storytime or explainer");

const readJson = async <T>(p: string): Promise<T> => JSON.parse(await readFile(p, "utf8")) as T;
const progress = (_f: number, m: string) => console.error(m);

async function byRender(idOrPrefix: string): Promise<{ report: QaReport; label: string }> {
  const db = getDb();
  const rows = await db.select().from(renders).where(sql`${renders.id}::text like ${idOrPrefix + "%"}`);
  if (rows.length === 0) throw new Error(`no render whose id starts with ${idOrPrefix}`);
  if (rows.length > 1) throw new Error(`${rows.length} renders match ${idOrPrefix}; give more of the id`);
  const r = rows[0];
  if (!r.mp4Key) throw new Error(`render ${r.id} has no MP4 (status ${r.status})`);
  const [version] = await db.select().from(projectVersions).where(eq(projectVersions.id, r.versionId));
  if (!version?.shotlist) throw new Error(`version ${r.versionId} has no shot list`);

  const dir = join(OUT_DIR, "jobs", r.id);
  await mkdir(dir, { recursive: true });
  const mp4 = join(dir, "final.mp4");
  if (!existsSync(mp4)) {
    console.error(`downloading ${r.mp4Key}`);
    await getBlobStore().get(r.mp4Key, mp4);
  }
  const timedPath = join(dir, "timed-shotlist.json");
  const report = await runQa({
    mp4Path: mp4,
    outDir: dir,
    shotList: version.shotlist as unknown as LooseShotList,
    timed: existsSync(timedPath) ? await readJson(timedPath) : null,
    format,
    onProgress: progress,
  });

  if (values.save) {
    const key = r.mp4Key.replace(/\.mp4$/, "-contact.png");
    await getBlobStore().put(key, report.contactSheet, "image/png");
    report.contactSheetKey = key;
    // Merge into the existing report so nothing the render wrote is lost.
    await db.update(renders).set({ report: { ...(r.report ?? {}), qa: report } as Record<string, unknown> }).where(eq(renders.id, r.id));
    console.error(`saved qa to renders.report and ${key}`);
  }
  return { report, label: `Render ${r.id.slice(0, 8)}` };
}

async function byFile(): Promise<{ report: QaReport; label: string }> {
  const mp4 = resolve(values.mp4!);
  if (!values.shotlist) throw new Error("--mp4 needs --shotlist (the shot list JSON that was rendered)");
  const raw = await readJson<Record<string, unknown>>(resolve(values.shotlist));
  // Accept either a shot list or a timed shot list (which wraps one).
  const shotList = (raw.shotList ?? raw) as LooseShotList;
  const timed = values.timed ? await readJson<NonNullable<Parameters<typeof runQa>[0]["timed"]>>(resolve(values.timed)) : raw.shotList ? (raw as never) : null;
  const report = await runQa({ mp4Path: mp4, outDir: join(mp4, "..", "qa"), shotList, timed, format, onProgress: progress });
  return { report, label: "This render" };
}

try {
  if (!values.render && !values.mp4) throw new Error("give --render <id> or --mp4 <path> --shotlist <json>");
  const { report, label } = values.render ? await byRender(values.render) : await byFile();
  console.log(qaTable(report, label));
  console.log(`\nShots: ${report.cuts.shots}, cuts at ${report.cuts.cutsS.map((c) => c.toFixed(1)).join(", ")}`);
  console.log(`Counts: ${report.counts.sfx} SFX, ${report.counts.locations} locations (${report.counts.locationIds.join(", ")}), ${report.counts.escalationSteps} escalation steps (${report.counts.escalationValues.join(" → ")})`);
  console.log(`Loudness: ${report.loudness.integratedLufs} LUFS integrated, ${report.loudness.truePeakDbtp} dBTP true peak`);
  if (report.transcript.ran) console.log(`Transcript: overall WER ${report.transcript.overallWer}, ${report.transcript.mismatchedLines} mismatched line(s)`);
  console.log(`Contact sheet: ${report.contactSheet}`);
  console.log(`\nGate: ${report.gate.status.toUpperCase()}`);
  for (const r of report.gate.reasons) console.log(`  - ${r}`);
  for (const w of report.gate.warnings) console.log(`  ! ${w}`);
  console.log(`\n(${report.elapsedS}s)`);
} finally {
  await closeDb();
}
