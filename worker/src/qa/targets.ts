/**
 * Quality-gate targets and the reference measurements they come from
 * (docs: "Agent prompt - quality overhaul", section 1, studied 2026-12-02).
 * Every render is measured the same way the reference reels were.
 */

export type VideoFormat = "skit" | "storytime" | "explainer";

export const LENGTH_TARGET_S: Record<VideoFormat, [number, number]> = {
  skit: [40, 60],
  storytime: [120, 165],
  explainer: [50, 75],
};

export const TARGETS = {
  medianShotS: { max: 1.5 },
  longestShotS: { max: 3.0 },
  firstCutS: { max: 2.5 },
  soundCoveragePct: { min: 93 },
  pausesOver04: { max: 3 },
  wordsPerSecond: { min: 2.0, max: 2.6 },
  sentencesPerMinute: { min: 26 },
} as const;

/** Benchmark columns for reports, in the same units as the metrics. */
export const BENCHMARKS = [
  { name: "RaketSack (542K views)", lengthS: 51, shots: 36, medianShotS: 1.5, longestShotS: 2.6, firstCutS: 1.3, soundCoveragePct: 93, pausesOver04: 3, wordsPerSecond: 2.04, sentencesPerMinute: 31 },
  { name: "UncleGravy (7.5M)", lengthS: 159, shots: 105, medianShotS: 1.6, longestShotS: 3.1, firstCutS: 2.6, soundCoveragePct: 94, pausesOver04: 3, wordsPerSecond: 2.55, sentencesPerMinute: 29 },
  { name: "UncleGravy (2.2M)", lengthS: 160, shots: 137, medianShotS: 1.2, longestShotS: 2.5, firstCutS: 2.3, soundCoveragePct: 99, pausesOver04: 0, wordsPerSecond: 2.56, sentencesPerMinute: 26 },
] as const;

/** Measurement parameters, fixed so every render is measured identically. */
export const MEASURE = {
  cutFps: 10,
  cutWidth: 36,
  cutHeight: 64,
  /** Mean absolute difference (0–255) between consecutive samples that counts as a cut. */
  cutThreshold: 28,
  cutMinGapS: 0.25,
  rmsFrameS: 0.02,
  /** Silence threshold = 99th-percentile frame dB minus this. */
  silenceBelowP99Db: 30,
  pauseMinS: 0.15,
  longPauseS: 0.4,
  audioSampleRate: 16000,
  /** Platform safe zone: no text in the bottom 20% or the right 12%. */
  safeBottomFrac: 0.2,
  safeRightFrac: 0.12,
  /** A line whose word error rate is above this is flagged as mismatched. */
  lineWerFlag: 0.35,
} as const;
