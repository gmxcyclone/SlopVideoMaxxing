import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { probeDurationS } from "../ffmpeg";
import { measureCuts, type CutMetrics } from "./cuts";
import { decodeMono, frameDb, soundFromFrames, type SoundMetrics } from "./sound";
import { measureLoudness, type LoudnessMetrics } from "./loudness";
import { allLines, countMetrics, speechMetrics, type CountMetrics, type LooseShotList, type SpeechMetrics } from "./script";
import { transcriptCheck, type LineWindow, type TranscriptCheck } from "./transcript";
import { checkLayout, type LayoutCheck, type LayoutSample } from "./layout";
import { makeContactSheet, shotMidpoints } from "./contact-sheet";
import { gate, type GateResult } from "./gate";
import { BENCHMARKS, MEASURE, type VideoFormat } from "./targets";

export { BENCHMARKS, TARGETS, LENGTH_TARGET_S, MEASURE } from "./targets";
export type { VideoFormat } from "./targets";

export const QA_VERSION = 1;

export interface QaReport {
  version: number;
  measuredAt: string;
  mp4Path: string;
  durationS: number;
  format?: VideoFormat;
  gate: GateResult;
  cuts: CutMetrics;
  sound: SoundMetrics;
  speech: SpeechMetrics & { source: "timed-shotlist" | "shotlist" };
  counts: CountMetrics;
  loudness: LoudnessMetrics;
  transcript: TranscriptCheck;
  layout: LayoutCheck;
  /** Local path of the contact-sheet PNG. */
  contactSheet: string;
  /** Storage key of the contact sheet once uploaded, set by the caller. */
  contactSheetKey?: string;
  elapsedS: number;
}

export interface RunQaOptions {
  mp4Path: string;
  /** qa.json, contact.png and (when the renderer writes it) layout.json live here. */
  outDir: string;
  /** The shot list as rendered. Read loosely, so lists from other code versions still measure. */
  shotList: LooseShotList;
  /** Timed shot list from the render, when available (preferred source for spoken lines). */
  timed?: { scenes: Array<{ durationS?: number; lines: Array<{ text: string; characterId?: string; startS?: number; durationS?: number }> }> } | null;
  format?: VideoFormat;
  onProgress?: (f: number, msg: string) => void;
}

export async function runQa(o: RunQaOptions): Promise<QaReport> {
  const started = Date.now();
  const p = (f: number, m: string) => o.onProgress?.(f, m);
  await mkdir(o.outDir, { recursive: true });

  const durationS = +(await probeDurationS(o.mp4Path)).toFixed(2);
  p(0.05, "qa: cuts");
  const cuts = await measureCuts(o.mp4Path, durationS);
  p(0.25, "qa: sound");
  const samples = await decodeMono(o.mp4Path);
  const sound = soundFromFrames(frameDb(samples, MEASURE.audioSampleRate));
  const loudness = await measureLoudness(o.mp4Path);

  const timedLines = o.timed?.scenes.flatMap((s) => s.lines);
  const lines = timedLines?.length ? timedLines : allLines(o.shotList);
  const speech = { ...speechMetrics(lines, durationS), source: (timedLines?.length ? "timed-shotlist" : "shotlist") as "timed-shotlist" | "shotlist" };
  const counts = countMetrics(o.shotList);

  p(0.4, "qa: transcript");
  const transcript = await transcriptCheck(samples, MEASURE.audioSampleRate, lines, lineWindows(o.timed));

  const layoutPath = join(o.outDir, "layout.json");
  const layoutSamples = existsSync(layoutPath) ? (JSON.parse(await readFile(layoutPath, "utf8")) as LayoutSample[]) : null;
  const layout = checkLayout(layoutSamples);

  p(0.85, "qa: contact sheet");
  const contactSheet = await makeContactSheet(o.mp4Path, shotMidpoints(cuts.cutsS, durationS), join(o.outDir, "contact.png"));

  const report: QaReport = {
    version: QA_VERSION,
    measuredAt: new Date().toISOString(),
    mp4Path: o.mp4Path,
    durationS,
    format: o.format,
    gate: gate({ durationS, format: o.format, ...cuts, ...sound, ...speech, transcript, layout }),
    cuts,
    sound,
    speech,
    counts,
    loudness,
    transcript,
    layout,
    contactSheet,
    elapsedS: Math.round((Date.now() - started) / 1000),
  };
  await writeFile(join(o.outDir, "qa.json"), JSON.stringify(report, null, 2));
  p(1, `qa: ${report.gate.status}`);
  return report;
}

/** The metrics table in the brief's format, with the benchmark columns beside ours. */
export function qaTable(r: QaReport, label = "This render"): string {
  const rows: Array<[string, (x: Record<string, number>) => string, string]> = [
    ["Length", (x) => `${x.lengthS}s`, "skit 40–60s, storytime 120–165s, explainer 50–75s"],
    ["Shots", (x) => `${x.shots}`, "n/a"],
    ["Median shot", (x) => `${x.medianShotS}s`, "≤ 1.5s"],
    ["Longest shot", (x) => `${x.longestShotS}s`, "≤ 3.0s"],
    ["First cut", (x) => `${x.firstCutS}s`, "≤ 2.5s"],
    ["Time with voice or sound", (x) => `${x.soundCoveragePct}%`, "≥ 93%"],
    ["Pauses longer than 0.4s", (x) => `${x.pausesOver04}`, "≤ 3 per video"],
    ["Words per second", (x) => `${x.wordsPerSecond}`, "2.0–2.6"],
    ["Sentences per minute", (x) => `${x.sentencesPerMinute}`, "≥ 26"],
  ];
  const ours: Record<string, number> = {
    lengthS: r.durationS,
    shots: r.cuts.shots,
    medianShotS: r.cuts.medianShotS,
    longestShotS: r.cuts.longestShotS,
    firstCutS: r.cuts.firstCutS,
    soundCoveragePct: r.sound.soundCoveragePct,
    pausesOver04: r.sound.pausesOver04,
    wordsPerSecond: r.speech.wordsPerSecond,
    sentencesPerMinute: r.speech.sentencesPerMinute,
  };
  const cols = [label, ...BENCHMARKS.map((b) => b.name), "Target"];
  const out = [`| Metric | ${cols.join(" | ")} |`, `|---|${cols.map(() => "---").join("|")}|`];
  for (const [name, f, target] of rows) out.push(`| ${name} | ${[f(ours), ...BENCHMARKS.map((b) => f(b as unknown as Record<string, number>)), target].join(" | ")} |`);
  return out.join("\n");
}

/** Each spoken line's place in the final video, from the timed shot list (scenes play back to back). */
export function lineWindows(timed: RunQaOptions["timed"]): LineWindow[] | undefined {
  if (!timed?.scenes.every((sc) => sc.durationS != null && sc.lines.every((l) => l.startS != null && l.durationS != null))) return undefined;
  const out: LineWindow[] = [];
  let offset = 0;
  for (const sc of timed.scenes) {
    for (const l of sc.lines) out.push({ startS: offset + l.startS!, endS: offset + l.startS! + l.durationS!, text: l.text });
    offset += sc.durationS!;
  }
  return out;
}
