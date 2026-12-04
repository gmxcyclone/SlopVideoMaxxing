import { describe, expect, it } from "vitest";
import { CostTracker, parseStyleProfile, type LLMProvider, type LLMRequest } from "@svm/engine";
import { demoStyleProfile, demoShotList } from "@svm/engine/fixtures";
import { allBeats, formatBrief, resolveFormat, targetWords } from "./formats";
import { generateScript, lengthOk, scriptWords } from "./generate";
import { charsToWords, stripAudioTags } from "../providers/voice/alignment";
import { judgeLine } from "../qa/transcript";
import { SHOTLIST_SCHEMA } from "./prompts";

const profile = parseStyleProfile(demoStyleProfile);

describe("formats", () => {
  it("picks skit for short profiles and honours an explicit choice", () => {
    expect(resolveFormat(profile)).toBe("skit");
    expect(resolveFormat(profile, "storytime")).toBe("storytime");
  });

  it("sizes scripts at 2.3 words per second of the format's length", () => {
    expect(targetWords("skit")).toBe(115); // 50 s
    expect(targetWords("storytime")).toBe(328); // 142.5 s × 2.3 = 327.75
  });

  it("puts every beat and the shared rules in the prompt", () => {
    const brief = formatBrief("storytime");
    for (const b of allBeats("storytime")) expect(brief).toContain(`[${b.id}]`);
    expect(brief).toMatch(/tag a friend/);
  });

  it("gives the explainer its own beats without the comedy-only rules", () => {
    const ids = allBeats("explainer").map((b) => b.id);
    expect(ids).toContain("accurate");
    expect(ids).toContain("length");
    expect(ids).not.toContain("everyday_premise");
    expect(ids).not.toContain("catchphrase");
    expect(allBeats("skit").map((b) => b.id)).toContain("everyday_premise");
    expect(targetWords("explainer")).toBe(144); // 62.5 s × 2.3 = 143.75
    expect(formatBrief("explainer")).not.toMatch(/Not abstract, not educational/);
  });

  it("no longer asks the shot list for 4–8 scenes or 2.6 words per second", () => {
    expect(SHOTLIST_SCHEMA).not.toMatch(/4–8 scenes/);
    expect(SHOTLIST_SCHEMA).not.toMatch(/2\.6 words per second/);
  });
});

describe("script length", () => {
  it("counts spoken words without audio tags and allows ±15%", () => {
    expect(scriptWords([{ characterId: "a", text: "[shouts] Oh my Gooood! You ordered one naan." }])).toBe(7);
    expect(lengthOk(100, 115)).toBe(true);
    expect(lengthOk(90, 115)).toBe(false);
  });
});

/** A scripted fake LLM: returns queued responses and records each request. */
function fakeLlm(responses: unknown[]): LLMProvider & { calls: LLMRequest[] } {
  const calls: LLMRequest[] = [];
  return {
    id: "fake",
    calls,
    status: async () => ({ id: "fake", label: "fake", configured: true }),
    completeText: async () => "",
    completeJson: async <T,>(opts: LLMRequest) => {
      calls.push(opts);
      return responses.shift() as T;
    },
  };
}

describe("script self-check", () => {
  const chars = demoShotList.characters;
  const draft = (n: number) => ({
    title: "T", hook: "h", beats: [], characters: chars,
    lines: Array.from({ length: n }, () => ({ characterId: chars[0].id, text: "one two three four five", emotion: "neutral" })),
  });
  const allPass = (format: "skit" | "storytime") => ({ checks: allBeats(format).filter((b) => b.id !== "length").map((b) => ({ beat: b.id, pass: true, evidence: "ok" })) });

  it("keeps a draft that passes every beat, using the writer tier", async () => {
    const llm = fakeLlm([draft(23), allPass("skit")]); // 115 words
    const s = await generateScript(llm, profile, "x", null, new CostTracker(), [], "skit");
    expect(llm.calls).toHaveLength(2);
    expect(llm.calls.every((c) => c.tier === "writer")).toBe(true);
    expect(s.selfCheck).toHaveLength(1);
    expect(s.selfCheck![0].passed).toBe(true);
    expect(s.format).toBe("skit");
  });

  it("rewrites once, telling the writer which beats failed, and logs both checks", async () => {
    const failing = allPass("skit");
    failing.checks[0] = { beat: failing.checks[0].beat, pass: false, evidence: "no named lead in line 1" };
    const llm = fakeLlm([draft(10), failing, draft(23), allPass("skit")]);
    const s = await generateScript(llm, profile, "x", null, new CostTracker(), [], "skit");
    expect(llm.calls).toHaveLength(4);
    const rewriteAsk = llm.calls[2].messages.at(-1)!.content as string;
    expect(rewriteAsk).toContain("no named lead in line 1");
    expect(rewriteAsk).toMatch(/\[length\] 50 spoken words; target 115/);
    expect(s.selfCheck!.map((c) => c.passed)).toEqual([false, true]);
  });
});

describe("audio tags", () => {
  it("never reach the captions", () => {
    const text = "[shouts] Oh my God!";
    const chars = [...text];
    const t = chars.map((_, i) => i * 0.1);
    expect(charsToWords(chars, t, t).map((w) => w.text)).toEqual(["Oh", "my", "God!"]);
    expect(stripAudioTags("[softly laughs] Hello [gasps] there")).toBe("Hello there");
  });
});

describe("per-line speech check", () => {
  it("fails a line whose name was voiced as a swear word", () => {
    const v = judgeLine("Hardik can also rewrite atoms.", "hard dick can also rewrite atoms", ["Hardik", "Nigar"]);
    expect(v.ok).toBe(false);
    expect(v.problems.join()).toMatch(/dick/);
  });

  it("accepts Whisper's own spelling of a name but flags a missing one", () => {
    expect(judgeLine("And Nigar is the smartest.", "and niigar is the smartest", ["Nigar"]).ok).toBe(true);
    expect(judgeLine("And Nigar is the smartest.", "and he is the smartest", ["Nigar"]).problems).toEqual(['name "Nigar" not heard']);
  });
});

describe("silence trimming", () => {
  it("keeps speech, trims the ends and shortens long inner pauses", async () => {
    const { keepSegments, mapTime } = await import("../pipeline/trim-silence");
    // 20 ms frames: silence, speech 0.06–0.16, 0.4 s pause, speech 0.56–0.6, silence.
    const db = [-90, -90, -90, -20, -10, -15, -12, -12, ...Array(20).fill(-90), -12, -12, -90, -90];
    const segs = keepSegments(db)!;
    expect(segs.map((s) => [+s.startS.toFixed(2), +s.endS.toFixed(2)])).toEqual([[0.02, 0.22], [0.5, 0.64]]);
    expect(+mapTime(0.06, segs).toFixed(2)).toBe(0.04);
    expect(+mapTime(0.56, segs).toFixed(2)).toBe(0.26); // after the 0.28 s cut
    expect(+mapTime(0.35, segs).toFixed(2)).toBe(0.2); // inside the cut: lands on it
  });
});
