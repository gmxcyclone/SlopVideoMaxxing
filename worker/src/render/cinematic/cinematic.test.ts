import { existsSync, readdirSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildSceneTiming, CostTracker, parseShotList, parseStyleProfile, type ShotListInput } from "@svm/engine";
import { factsStyleProfile, mapFactsStyleProfile } from "@svm/engine/fixtures";
import { rendererContract } from "@svm/engine/testing";
import type { Script } from "@svm/db";
import { CinematicRenderer, clipOffsetS, sceneWords, shotTimes } from "./renderer";
import { mapLayers, resolveCountries } from "./geo";
import type { ClipSource, StillSource } from "./images";
import { ffmpeg } from "../../ffmpeg";
import { buildFactsShotList, spokenWords } from "../../story/facts";
import { cleanSvg } from "../../story/art";
import { OUT_DIR } from "../../env";

/** A still source that must never be called: these tests use placeholder images. */
const noStills: StillSource = {
  id: "none",
  unavailable: () => "no image provider in tests",
  estimateUsd: () => 0.04,
  generate: async () => {
    throw new Error("tests must not generate images");
  },
};

const noClips: ClipSource = {
  id: "none",
  unavailable: () => "no clip provider in tests",
  estimateUsd: () => 0.16,
  generate: async () => {
    throw new Error("tests must not generate clips");
  },
};

/** Local stand-ins for Higgsfield: an ffmpeg test pattern as the still, and a 2 s moving pattern as its clip. */
const fakeDir = join(OUT_DIR, "test-cinematic-fakes");
const fakeStills: StillSource = {
  id: "fake",
  unavailable: () => null,
  estimateUsd: () => 0,
  generate: async () => {
    await mkdir(fakeDir, { recursive: true });
    const path = join(fakeDir, "still.jpg");
    if (!existsSync(path)) await ffmpeg(["-y", "-f", "lavfi", "-i", "testsrc2=size=540x960", "-frames:v", "1", path]);
    return { path, cached: true };
  },
};
const fakeClips: ClipSource = {
  id: "fake",
  unavailable: () => null,
  estimateUsd: () => 0,
  generate: async () => {
    await mkdir(fakeDir, { recursive: true });
    const path = join(fakeDir, "clip.mp4");
    if (!existsSync(path)) await ffmpeg(["-y", "-f", "lavfi", "-i", "testsrc2=size=540x960:rate=24:duration=2", "-pix_fmt", "yuv420p", path]);
    return { path, cached: true };
  },
};

const r = new CinematicRenderer({ stills: noStills, clips: noClips, llm: () => null, cacheDir: join(OUT_DIR, "test-cinematic-cache") });
const rClips = new CinematicRenderer({ stills: fakeStills, clips: fakeClips, llm: () => null, cacheDir: join(OUT_DIR, "test-cinematic-cache") });
afterAll(async () => {
  await r.shutdown();
  await rClips.shutdown();
});

// The demo fixture has no shots, so only the status and estimate parts of the contract apply.
rendererContract("CinematicRenderer", () => r, { skipRender: true });

const profile = parseStyleProfile({ ...factsStyleProfile, cinematic: { images: "placeholder" } });

const line = "Did you know the British Empire once covered about a quarter of all the land on Earth?";
const shotList: ShotListInput = {
  id: "t",
  title: "Empire",
  characters: [{ id: "narrator", name: "Narrator", look: { age: "adult", skin: "#c58c62", hair: { style: "short", color: "#222222" }, outfit: { top: "shirt", topColor: "#334455" }, build: {} } }],
  images: [{ id: "img1", prompt: "a Victorian steamship in a harbour" }],
  scenes: [
    {
      index: 0,
      set: "living_room",
      placements: [{ characterId: "narrator", position: [0, 0, 0] }],
      lines: [{ characterId: "narrator", text: line, pauseAfterS: 0 }],
      padS: 0.05,
      shots: [
        { fromWord: 0, kind: "image", imageId: "img1", motion: "push_in", callouts: [{ text: "STEAMSHIP", target: "the ship", x: 0.5, y: 0.4, atWord: 2 }] },
        { fromWord: 5, kind: "map", map: { highlight: ["United Kingdom", "India", "Canada", "Australia"], center: [40, 15], zoom: 1.3 }, callouts: [{ text: "INDIA", lonLat: [79, 22], atWord: 7 }] },
        { fromWord: 10, kind: "map", map: { projection: "globe", highlight: ["Australia"], center: [134, -25], zoom: 1.2 }, callouts: [{ text: "AUSTRALIA", lonLat: [134, -25], atWord: 10 }] },
        { fromWord: 13, kind: "title", title: "1 / 4" },
      ],
    },
  ],
};

function timingFor(sl: ReturnType<typeof parseShotList>) {
  const words = spokenWords(line);
  const dur = words.length * 0.3;
  return buildSceneTiming(sl, 0, [{ audioPath: "none.wav", durationS: dur, words: words.map((w, i) => ({ text: w, startS: i * 0.3, endS: i * 0.3 + 0.25 })), visemes: [], voiceId: "v", voiceProvider: "fake" }]);
}

describe("cinematic shot timing", () => {
  it("starts each shot on its word and keeps shots at least 0.5 s", () => {
    const sl = parseShotList(shotList);
    const timing = timingFor(sl);
    const words = sceneWords(timing);
    expect(words[0].text).toBe("Did");
    const times = shotTimes(sl.scenes[0].shots!, words, timing.durationS);
    expect(times.map((t) => t.startS)).toEqual([0, expect.closeTo(words[5].startS - 0.05, 3), expect.closeTo(words[10].startS - 0.05, 3), expect.closeTo(words[13].startS - 0.05, 3)]);
    expect(times[3].endS).toBe(timing.durationS);
    const squeezed = shotTimes([{ ...sl.scenes[0].shots![0] }, { ...sl.scenes[0].shots![1], fromWord: 1 }], words, timing.durationS);
    expect(squeezed[1].startS).toBeGreaterThanOrEqual(0.5);
  });

  it("drops audio tags from caption words", () => {
    const sl = parseShotList(shotList);
    const t = timingFor(sl);
    t.lines[0].words.unshift({ text: "[gasps]", startS: 0, endS: 0.1 });
    expect(sceneWords(t).some((w) => w.text.includes("gasps"))).toBe(false);
  });
});

describe("shot list validation", () => {
  it("rejects image shots without a known image and shots out of order", () => {
    const bad = structuredClone(shotList) as { scenes: Array<{ shots: Array<Record<string, unknown>> }> };
    bad.scenes[0].shots[0].imageId = "missing";
    bad.scenes[0].shots[2].fromWord = 3;
    expect(() => parseShotList(bad)).toThrow(/imageId|increasing/);
  });
});

describe("maps", () => {
  it("resolves common country spellings and reports unknown ones", () => {
    const { found, unknown } = resolveCountries(["UK", "USA", "India", "Atlantis"]);
    expect(found.map((f) => f.properties.name)).toEqual(["United Kingdom", "United States of America", "India"]);
    expect(unknown).toEqual(["Atlantis"]);
  });

  it("projects the centre to the middle of the frame", () => {
    const m = mapLayers({ highlight: ["India"], reveal: true, projection: "flat", center: [79, 22], zoom: 2, color: "#e0352b" }, 1080, 1920);
    const [x, y] = m.project([79, 22])!;
    expect(x).toBeCloseTo(540, 0);
    expect(y).toBeCloseTo(960, 0);
    expect(m.highlights).toHaveLength(1);
    expect(m.land.length).toBeGreaterThan(1000);
  });

  it("draws a globe centred on the point and hides places on the far side", () => {
    const g = mapLayers({ highlight: ["Australia"], reveal: true, projection: "globe", center: [134, -25], zoom: 1, color: "#e0352b" }, 1080, 1920);
    expect(g.radius).toBeCloseTo(1080 * 0.46, 0);
    expect(g.project([134, -25])).toEqual([expect.closeTo(540, 0), expect.closeTo(960, 0)]);
    expect(g.project([-40, 30])).toBeNull();
  });
});

describe("facts shot list builder", () => {
  const script: Script = { title: "T", hook: line, beats: [], characters: parseShotList(shotList).characters, lines: [{ characterId: "narrator", text: line }], format: "facts" };

  it("builds a valid shot list from the editor's JSON", () => {
    const { shotList: sl, problems } = buildFactsShotList(profile, script, { images: [{ id: "a", prompt: "p" }], scenes: [{ line: 0, shots: [{ kind: "image", imageId: "a", fromWord: 3 }, { kind: "title", title: "1/4", fromWord: 8 }] }] });
    expect(problems).toEqual([]);
    expect(sl!.scenes[0].shots![0].fromWord).toBe(0);
    expect(sl!.captionStyle.wordsPerScreen).toBe(1);
  });

  it("reports missing shots and unknown countries for the repair pass", () => {
    const { shotList: sl, problems } = buildFactsShotList(profile, script, { images: [], scenes: [{ line: 0, shots: [{ kind: "map", map: { highlight: ["Narnia"] } }] }] });
    expect(sl).toBeNull();
    expect(problems.join("\n")).toMatch(/Narnia/);
  });
});

describe("map style", () => {
  const mapsProfile = parseStyleProfile(mapFactsStyleProfile);
  const script: Script = { title: "T", hook: line, beats: [], characters: parseShotList(shotList).characters, lines: [{ characterId: "narrator", text: line }], format: "facts" };

  it("is free and needs no image provider", () => {
    expect(r.statusFor(mapsProfile).configured).toBe(true);
    expect(r.estimateCostUsd({ shotList: parseShotList(shotList), scenes: [], totalDurationS: 5 }, mapsProfile)).toBe(0);
  });

  it("rejects image shots and icons that point at missing art", () => {
    const { problems } = buildFactsShotList(mapsProfile, script, {
      art: [{ id: "ship", kind: "card", description: "a ship" }],
      scenes: [{ line: 0, shots: [{ kind: "image", imageId: "a" }, { kind: "map", fromWord: 4, map: { center: [0, 50] }, icons: [{ artId: "ship" }] }] }],
    });
    expect(problems.join("\n")).toMatch(/no image shots/);
    expect(problems.join("\n")).toMatch(/kind "icon"/);
  });

  it("cleans the artist's SVG: strips scripts and links, sizes it from the viewBox", () => {
    const svg = cleanSvg('Here you go:\n<svg viewBox="0 0 512 512" width="10"><script>x()</script><rect onclick="y()" width="5" height="5" href="http://evil"/></svg> done')!;
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 512 512" width="512" height="512">/);
    expect(svg).not.toMatch(/script|onclick|evil/);
    expect(cleanSvg("<svg><image href='x.png'/></svg>")).toBeNull();
    expect(cleanSvg("no svg here")).toBeNull();
  });

  it("renders terrain maps with a route, a drawn scene, a headline, steps, place labels, an icon and a card", async () => {
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><circle cx="256" cy="300" r="200" fill="#c33"/></svg>';
    const card = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 560" width="800" height="560"><rect width="800" height="560" fill="#7ab"/><circle cx="400" cy="280" r="150" fill="#fd5"/></svg>';
    const battle = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" width="1600" height="2844"><rect width="1080" height="1920" fill="#e86"/><circle cx="540" cy="700" r="300" fill="#432"/></svg>';
    const sl = parseShotList({
      ...shotList,
      images: [],
      art: [{ id: "crown", kind: "icon", description: "a crown", svg: icon }, { id: "scene", kind: "card", description: "a ship", svg: card }, { id: "battle", kind: "scene", description: "a battle", svg: battle }],
      scenes: [{ ...(shotList.scenes as object[])[0], shots: [
        { fromWord: 0, kind: "map", map: { center: [-2, 53], zoom: 8, highlight: ["United Kingdom"] }, headline: { text: "THE EMPIRE", sub: "AT ITS LARGEST" }, steps: { current: 1, total: 3 }, callouts: [{ text: "LONDON", lonLat: [-0.1, 51.5], style: "place", atWord: 1 }], icons: [{ artId: "crown", lonLat: [-0.1, 51.5], atWord: 2 }] },
        { fromWord: 5, kind: "art", artId: "battle", motion: "push_in", headline: { text: "1757" } },
        { fromWord: 8, kind: "map", map: { center: [40, 25], zoom: 2.2, highlight: ["India"], route: [[-0.1, 51.5], [18, -34], [72.8, 19]] }, headline: { text: "THE EMPIRE" }, steps: { current: 2, total: 3 }, card: { artId: "scene", atWord: 9 }, icons: [{ artId: "crown", lonLat: [77.2, 28.6] }] },
      ] }],
    });
    const clip = await r.renderScene({ shotList: sl, scene: sl.scenes[0], timing: timingFor(sl), profile: mapsProfile, workDir: join(OUT_DIR, "test-cinematic-maps") }, new CostTracker());
    expect(existsSync(clip.path)).toBe(true);
    expect(clip.durationS).toBeCloseTo(timingFor(sl).durationS, 2);
  }, 120_000);
});

describe("cinematic render", () => {
  it("renders a scene with an image, a flat map, a globe and a title card to the scene's exact length", async () => {
    const sl = parseShotList(shotList);
    const timing = timingFor(sl);
    const cost = new CostTracker();
    const clip = await r.renderScene({ shotList: sl, scene: sl.scenes[0], timing, profile, workDir: join(OUT_DIR, "test-cinematic") }, cost);
    expect(existsSync(clip.path)).toBe(true);
    expect(clip.durationS).toBeCloseTo(timing.durationS, 2);
    expect(clip.producedBy.details?.images).toBe("placeholder");
    expect(cost.totalUsd).toBe(0);
  }, 120_000);

  it("plays a still's AI clip, with shots that reuse the still starting at different moments", async () => {
    const sl = parseShotList({
      ...shotList,
      scenes: [{ ...(shotList.scenes as object[])[0], shots: [
        { fromWord: 0, kind: "image", imageId: "img1", motion: "push_in" },
        { fromWord: 8, kind: "image", imageId: "img1", motion: "pan_left" },
      ] }],
    });
    expect(clipOffsetS(sl, 0, 0, 2)).toBe(0);
    expect(clipOffsetS(sl, 0, 1, 2)).toBe(1);
    const clipsProfile = parseStyleProfile({ ...factsStyleProfile, cinematic: { images: "higgsfield", video: "higgsfield", locateCallouts: false } });
    const clip = await rClips.renderScene({ shotList: sl, scene: sl.scenes[0], timing: timingFor(sl), profile: clipsProfile, workDir: join(OUT_DIR, "test-cinematic-clips") }, new CostTracker());
    expect(existsSync(clip.path)).toBe(true);
    expect(clip.producedBy.details?.clips).toBe("kling-video/v2.5-turbo/standard/image-to-video");
    const frames = readdirSync(join(fakeDir, "clip.mp4.frames-1080")).filter((f) => f.endsWith(".jpg"));
    expect(frames.length).toBe(60);
  }, 120_000);

  it("refuses AI stills when the image provider is unavailable", async () => {
    const sl = parseShotList(shotList);
    const ai = parseStyleProfile({ ...factsStyleProfile, cinematic: { images: "higgsfield" } });
    expect(r.statusFor(ai).configured).toBe(false);
    await expect(r.renderScene({ shotList: sl, scene: sl.scenes[0], timing: timingFor(sl), profile: ai, workDir: join(OUT_DIR, "test-cinematic") }, new CostTracker())).rejects.toThrow(/no image provider/);
  });
});
