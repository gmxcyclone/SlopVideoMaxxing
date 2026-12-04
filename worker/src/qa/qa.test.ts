import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ffmpeg } from "../ffmpeg";
import { detectCuts, measureCuts } from "./cuts";
import { decodeMono, frameDb, soundFromFrames } from "./sound";
import { parseEbur128 } from "./loudness";
import { countMetrics, speechMetrics } from "./script";
import { alignLines, normWords, profanityHits } from "./transcript";
import { checkLayout } from "./layout";
import { gate, type GateInput } from "./gate";

const flat = (v: number) => new Uint8Array(36 * 64).fill(v);

describe("cuts", () => {
  it("finds hard cuts and ignores ones closer than 0.25s", () => {
    // 10 fps: cut at 1.0s, a flicker 0.1s later (ignored), cut at 2.0s.
    const frames = [
      ...Array.from({ length: 10 }, () => flat(0)), // 0.0–0.9
      flat(200), // 1.0: cut
      ...Array.from({ length: 9 }, () => flat(0)), // 1.1: flicker back, only 0.1 s later: not a cut
      ...Array.from({ length: 10 }, () => flat(120)), // 2.0: cut
    ];
    const m = detectCuts(frames, 10, 3);
    expect(m.cutsS).toEqual([1, 2]);
    expect(m.shots).toBe(3);
    expect(m.firstCutS).toBe(1);
    expect(m.longestShotS).toBe(1);
  });

  it("treats a video with no cuts as one shot", () => {
    const m = detectCuts(Array(30).fill(flat(50)), 10, 3);
    expect(m).toMatchObject({ shots: 1, firstCutS: 3, medianShotS: 3, longestShotS: 3 });
  });
});

describe("sound coverage", () => {
  it("measures coverage and pauses against p99 − 30 dB", () => {
    // 50 frames of 20 ms: 1 s. Loud, then 0.5 s of silence, then loud.
    const db = [...Array(15).fill(-10), ...Array(25).fill(-80), ...Array(10).fill(-12)];
    const m = soundFromFrames(db);
    expect(m.soundCoveragePct).toBe(50);
    expect(m.pauses).toEqual([{ startS: 0.3, durationS: 0.5 }]);
    expect(m.pausesOver04).toBe(1);
  });

  it("ignores gaps shorter than 0.15 s", () => {
    const m = soundFromFrames([...Array(10).fill(-10), ...Array(5).fill(-90), ...Array(10).fill(-10)]);
    expect(m.pauses).toEqual([]);
  });
});

describe("loudness parsing", () => {
  it("reads integrated loudness and true peak from the ebur128 summary", () => {
    const stderr = `[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         -14.2 LUFS\n    Threshold: -24.6 LUFS\n\n  True peak:\n    Peak:       -1.1 dBFS\n`;
    expect(parseEbur128(stderr)).toEqual({ integratedLufs: -14.2, truePeakDbtp: -1.1 });
  });
});

describe("speech rate", () => {
  it("leaves one- and two-word shouts and audio tags out of the counts", () => {
    const lines = [{ text: "[shouts] This is Nigar. He wants to win." }, { text: "AIYOOOO!" }, { text: "HARDIK! YOU ARE DELETED!" }, { text: "Easy." }];
    const m = speechMetrics(lines, 10);
    expect(m.words).toBe(11); // This is Nigar He wants to win + YOU ARE DELETED + Easy
    expect(m.sentences).toBe(4);
    expect(m.shouts).toBe(2);
    expect(m.wordsPerSecond).toBe(1.1);
    expect(m.sentencesPerMinute).toBe(24);
  });
});

describe("counts", () => {
  it("counts SFX, distinct locations and escalation steps", () => {
    const m = countMetrics({
      scenes: [
        { set: "classroom", sfx: [1, 2], labelText: "STUDY MODE", lines: [{ text: "Fart number one." }] },
        { set: "classroom", sfx: [1], labelText: "x2" },
        { set: "bedroom", labelText: "x4", lines: [{ text: "Now it is x4!" }] },
        { set: "yard", labelText: "×8" },
      ],
    });
    expect(m).toMatchObject({ sfx: 3, locations: 3, escalationSteps: 2, escalationValues: [2, 4, 8] });
  });
});

describe("transcript check", () => {
  it("normalises numbers and stretched spellings", () => {
    expect(normWords("Oh my Goooood! x8, 40 naans")).toEqual(["oh", "my", "god", "x", "eight", "forty", "naans"]);
  });

  it("scores each line by word error rate and flags mispronounced names", () => {
    const lines = alignLines(["This is Nigar.", "He studies every night."], "this is a cigar he studies every night");
    expect(lines[0].flagged).toBe(true);
    expect(lines[1]).toMatchObject({ wer: 0, flagged: false });
  });

  it("separates unscripted profanity (a mispronunciation) from scripted words", () => {
    expect(profanityHits("he said shiitake and then shit", "he said shiitake")).toEqual({ unscripted: ["shit"], scripted: [] });
    expect(profanityHits("rasclaaat bombaclot", "RASCLAAAAT! BOMBACLAT!").scripted.length).toBe(2);
    expect(profanityHits("pistachio cocky spicy as class assessment", "").unscripted).toEqual([]);
  });
});

describe("layout", () => {
  it("does not pass silently when the renderer gave no rectangles", () => {
    expect(checkLayout(null).ran).toBe(false);
  });

  it("flags overlaps, text over heads and text outside the safe zone", () => {
    const r = checkLayout([
      {
        tS: 1,
        captions: [{ x: 0.2, y: 0.6, w: 0.6, h: 0.05 }],
        hud: [{ x: 0.3, y: 0.02, w: 0.4, h: 0.08 }],
        heads: [{ x: 0.35, y: 0.05, w: 0.2, h: 0.15, characterId: "nigar" }],
      },
      { tS: 2, captions: [{ x: 0.2, y: 0.85, w: 0.6, h: 0.05 }], hud: [], heads: [] },
    ]);
    expect(r.summary).toEqual({ caption_hud_overlap: 0, text_over_head: 1, outside_safe_zone: 1 });
  });
});

describe("gate", () => {
  const good: GateInput = {
    durationS: 50, medianShotS: 1.4, longestShotS: 2.8, firstCutS: 1.2, soundCoveragePct: 96, pausesOver04: 1, wordsPerSecond: 2.3, sentencesPerMinute: 30,
    transcript: { ran: true, profanity: [], scriptedProfanity: [], lines: [], mismatchedLines: 0 },
    layout: { ran: true, samples: 10, issues: [], summary: { caption_hud_overlap: 0, text_over_head: 0, outside_safe_zone: 0 } },
  };

  it("passes a render that meets every target", () => {
    expect(gate(good)).toEqual({ status: "pass", reasons: [], warnings: [] });
  });

  it("lists a reason for every miss", () => {
    const g = gate({ ...good, durationS: 90, medianShotS: 7.3, pausesOver04: 16, transcript: { ...good.transcript, profanity: ["shit"] } });
    expect(g.status).toBe("needs_work");
    expect(g.reasons).toHaveLength(4);
  });

  it("honours the format's length range", () => {
    expect(gate({ ...good, durationS: 130, format: "skit" }).status).toBe("needs_work");
    expect(gate({ ...good, durationS: 130, format: "storytime" }).status).toBe("pass");
  });

  it("fails when a check could not run", () => {
    expect(gate({ ...good, transcript: { ...good.transcript, ran: false, reason: "no model" } }).reasons[0]).toMatch(/did not run/);
  });
});

describe("on a real MP4", () => {
  let dir: string;
  let mp4: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "svm-qa-"));
    mp4 = join(dir, "t.mp4");
    // 3 s: black, white, gray (cuts at 1 s and 2 s); a tone with 0.6 s of silence from 1.2 s.
    await ffmpeg([
      "-f", "lavfi", "-i", "color=black:s=216x384:d=1:r=30",
      "-f", "lavfi", "-i", "color=white:s=216x384:d=1:r=30",
      "-f", "lavfi", "-i", "color=gray:s=216x384:d=1:r=30",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=3:sample_rate=48000",
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v];[3:a]volume=enable='between(t,1.2,1.8)':volume=0[a]",
      "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", mp4,
    ]);
  });
  afterAll(async () => rm(dir, { recursive: true, force: true }));

  it("measures cuts and pauses", async () => {
    const cuts = await measureCuts(mp4, 3);
    expect(cuts.cutsS).toEqual([1, 2]);
    const sound = soundFromFrames(frameDb(await decodeMono(mp4), 16000));
    expect(sound.pausesOver04).toBe(1);
    expect(sound.soundCoveragePct).toBeGreaterThan(75);
    expect(sound.soundCoveragePct).toBeLessThan(85);
  });
});
