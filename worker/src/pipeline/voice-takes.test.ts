import { describe, expect, it } from "vitest";
import { cutTake, groupTakes, lineWordCount, type LineRef } from "./voice-takes";

const ref = (scene: number, characterId: string, text: string): LineRef => ({ scene, line: 0, characterId, text });

describe("voice takes", () => {
  it("voices a narrator's whole script as one take, and splits on speaker changes", () => {
    const narr = groupTakes([ref(0, "n", "One two."), ref(1, "n", "Three."), ref(2, "n", "Four five.")]);
    expect(narr).toHaveLength(1);
    expect(narr[0].text).toBe("One two. Three. Four five.");
    const dialogue = groupTakes([ref(0, "a", "Hi."), ref(0, "a", "Again."), ref(1, "b", "Hello."), ref(2, "a", "Bye.")]);
    expect(dialogue.map((t) => [t.characterId, t.lines.length])).toEqual([["a", 2], ["b", 1], ["a", 1]]);
  });

  it("starts a new take when the text would get too long", () => {
    const takes = groupTakes([ref(0, "n", "a".repeat(30)), ref(1, "n", "b".repeat(30))], 50);
    expect(takes).toHaveLength(2);
  });

  it("counts words the way the voice providers do (audio tags dropped)", () => {
    expect(lineWordCount("[shouts] Oh my   God!")).toBe(3);
  });

  it("cuts halfway through the gap between lines", () => {
    const w = (text: string, s: number, e: number) => ({ text, startS: s, endS: e });
    const words = [w("One", 0.1, 0.3), w("two.", 0.35, 0.6), w("Three.", 1.0, 1.4), w("Four", 1.8, 2.0), w("five.", 2.05, 2.4)];
    const cuts = cutTake(words, ["One two.", "Three.", "Four five."], 2.6)!;
    expect(cuts.map((c) => [c.startS, c.endS, c.from, c.to])).toEqual([
      [0, 0.8, 0, 2],
      [0.8, 1.6, 2, 3],
      [1.6, 2.6, 3, 5],
    ]);
  });

  it("refuses to cut when the words don't line up with the lines", () => {
    const words = [{ text: "One", startS: 0, endS: 0.2 }];
    expect(cutTake(words, ["One two."], 1)).toBeNull();
  });
});
