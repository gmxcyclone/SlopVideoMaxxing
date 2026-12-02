import { describe, expect, it } from "vitest";
import { parseShotList, sceneFingerprint, ShotList } from "./shotlist.js";
import { demoShotList } from "../fixtures/demo-shotlist.js";

describe("ShotList schema", () => {
  it("accepts the demo fixture and applies defaults", () => {
    const sl = parseShotList(demoShotList);
    expect(sl.fps).toBe(30);
    expect(sl.width).toBe(1080);
    expect(sl.height).toBe(1920);
    expect(sl.scenes).toHaveLength(5);
    expect(sl.captionStyle.highlightMode).toBe("current_word");
    expect(sl.characters[0].voice.provider).toBe("auto");
  });

  it("rejects a line spoken by a character not placed in the scene", () => {
    const bad = structuredClone(demoShotList);
    bad.scenes[1].lines![0].characterId = "grandma";
    const r = ShotList.safeParse(bad);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("not placed in scene");
  });

  it("rejects unknown characters in placements", () => {
    const bad = structuredClone(demoShotList);
    bad.scenes[0].placements.push({ characterId: "ghost", position: [0, 0, 0] });
    expect(ShotList.safeParse(bad).success).toBe(false);
  });

  it("rejects scene indexes that do not match position", () => {
    const bad = structuredClone(demoShotList);
    bad.scenes[2].index = 7;
    expect(ShotList.safeParse(bad).success).toBe(false);
  });

  it("rejects a camera target that is not in the scene", () => {
    const bad = structuredClone(demoShotList);
    bad.scenes[1].camera = { target: "grandma" };
    expect(ShotList.safeParse(bad).success).toBe(false);
  });

  it("rejects non-1080x1920 or non-30fps output", () => {
    const bad = { ...structuredClone(demoShotList), width: 720 as unknown as 1080 };
    expect(ShotList.safeParse(bad).success).toBe(false);
  });

  it("rejects bad hex colors", () => {
    const bad = structuredClone(demoShotList);
    bad.characters[0].look.skin = "brown";
    expect(ShotList.safeParse(bad).success).toBe(false);
  });

  it("fingerprint changes only when the scene or its characters change", () => {
    const a = parseShotList(demoShotList);
    const b = parseShotList(demoShotList);
    expect(sceneFingerprint(a, 1)).toBe(sceneFingerprint(b, 1));
    b.scenes[1].lines[0].text = "different";
    expect(sceneFingerprint(a, 1)).not.toBe(sceneFingerprint(b, 1));
    expect(sceneFingerprint(a, 0)).toBe(sceneFingerprint(b, 0));
    b.characters[0].look.skin = "#000000";
    expect(sceneFingerprint(a, 0)).not.toBe(sceneFingerprint(b, 0));
  });
});
