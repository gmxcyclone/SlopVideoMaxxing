import { describe, expect, it } from "vitest";
import { charsToWords, headttsToTimings, shiftTimings, wordsToVisemes } from "./alignment.js";

describe("alignment", () => {
  it("groups characters into words keeping punctuation", () => {
    const text = "Hi, mi deh.";
    const chars = text.split("");
    const starts = chars.map((_, i) => i * 0.1);
    const ends = chars.map((_, i) => i * 0.1 + 0.1);
    const words = charsToWords(chars, starts, ends);
    expect(words.map((w) => w.text)).toEqual(["Hi,", "mi", "deh."]);
    expect(words[0].startS).toBe(0);
    expect(words[0].endS).toBeCloseTo(0.3);
    expect(words[2].startS).toBeCloseTo(0.7);
  });

  it("produces visemes covering each word's span", () => {
    const v = wordsToVisemes([{ text: "Grandma", startS: 1, endS: 1.5 }]);
    expect(v.length).toBeGreaterThan(1);
    expect(v[0].startS).toBe(1);
    expect(v[v.length - 1].endS).toBeCloseTo(1.5);
    expect(v.some((x) => x.id === "aa")).toBe(true);
  });

  it("converts HeadTTS ms arrays to seconds and maps unknown visemes to sil", () => {
    const r = headttsToTimings({ words: ["a", "b"], wtimes: [0, 500], wdurations: [400, 300], visemes: ["aa", "zz"], vtimes: [0, 100], vdurations: [50, 50] });
    expect(r.words[1]).toEqual({ text: "b", startS: 0.5, endS: 0.8 });
    expect(r.visemes[1].id).toBe("sil");
  });

  it("shifts timings", () => {
    expect(shiftTimings([{ startS: 1, endS: 2 }], 0.5)).toEqual([{ startS: 1.5, endS: 2.5 }]);
  });
});
