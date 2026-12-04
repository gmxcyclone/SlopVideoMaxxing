import { z } from "zod";

/**
 * The shot list is the contract between the story step and every renderer.
 * Anything a renderer needs to draw a scene must be here, and nothing here
 * may depend on a particular renderer.
 */

export const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "hex color like #ffcc00");

export const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export type Vec3 = z.infer<typeof Vec3>;

export const AgeGroup = z.enum(["baby", "child", "adult", "elder"]);
export const HairStyle = z.enum(["bald", "short", "fade", "spiky", "afro", "curly", "twists", "cornrows", "bun", "ponytail", "braids", "locs", "mohawk", "high_top", "puffs", "bantu_knots", "long_braids"]);
export const TopStyle = z.enum(["onesie", "vest", "tshirt", "shirt", "dress", "hoodie"]);
export const HatStyle = z.enum(["none", "beanie", "cap", "headwrap", "bonnet"]);

export const CharacterLook = z.object({
  age: AgeGroup,
  skin: Hex,
  hair: z.object({
    style: HairStyle,
    color: Hex,
    /** Size multiplier for the style: 1 = normal, 2 = big, 3 = cartoonishly huge. */
    volume: z.number().min(0.5).max(3).default(1),
  }),
  outfit: z.object({
    top: TopStyle,
    topColor: Hex,
    /** Secondary pattern/stripe color for the top. */
    accentColor: Hex.optional(),
    bottomColor: Hex.optional(),
    hat: HatStyle.default("none"),
    /** Up to 3 colors for striped hats (e.g. Jamaican green/yellow/red). */
    hatColors: z.array(Hex).max(3).default([]),
    glasses: z.boolean().default(false),
    shoesColor: Hex.optional(),
  }),
  /** Proportions. 1 = adult default. Babies have big heads and short legs. */
  build: z.object({
    scale: z.number().min(0.3).max(2).default(1),
    headScale: z.number().min(0.5).max(2.5).default(1),
    bodyWidth: z.number().min(0.5).max(2).default(1),
    legLength: z.number().min(0.3).max(1.5).default(1),
  }),
});
export type CharacterLook = z.infer<typeof CharacterLook>;

export const VoiceTraits = z.object({
  gender: z.enum(["male", "female", "neutral"]).default("neutral"),
  pitch: z.enum(["low", "medium", "high"]).default("medium"),
  pace: z.enum(["slow", "medium", "fast"]).default("medium"),
  energy: z.enum(["calm", "medium", "high"]).default("medium"),
  accent: z.string().default("neutral"),
});
export type VoiceTraits = z.infer<typeof VoiceTraits>;

export const VoiceSpec = z.object({
  /** "auto" picks the best configured provider at render time. */
  provider: z.enum(["auto", "elevenlabs", "kokoro"]).default("auto"),
  /** Provider-specific voice id. Each provider resolves a missing id from traits. */
  voiceId: z.record(z.string(), z.string()).prefault({}),
  traits: VoiceTraits.prefault({}),
});
export type VoiceSpec = z.infer<typeof VoiceSpec>;

export const Character = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  look: CharacterLook,
  voice: VoiceSpec.prefault({}),
});
export type Character = z.infer<typeof Character>;

export const SetId = z.enum(["kitchen", "bedroom", "living_room", "church", "barbershop", "yard", "classroom"]);
export type SetId = z.infer<typeof SetId>;

export const AnimId = z.enum([
  "idle",
  "talk",
  "walk",
  "point",
  "shrug",
  "facepalm",
  "cry",
  "laugh",
  "shocked",
  "nod",
  "head_shake",
  "wave",
  "arms_crossed",
  "sit",
]);
export type AnimId = z.infer<typeof AnimId>;

export const Emotion = z.enum(["neutral", "happy", "sad", "angry", "scared", "surprised", "smug", "confused"]);
export type Emotion = z.infer<typeof Emotion>;

export const CameraSpec = z.object({
  type: z.enum(["static", "push_in", "pull_out", "pan_left", "pan_right", "orbit"]).default("static"),
  /** Character id to frame, or "set" for a wide shot. */
  target: z.string().default("set"),
  /** Meters from the target. */
  distance: z.number().min(0.5).max(20).default(3),
  /** Meters above the floor. */
  height: z.number().min(0).max(10).default(1.2),
  /** Degrees around the target, 0 = in front. */
  angleDeg: z.number().default(0),
  /** For push_in / pull_out: distance at the end of the scene. */
  distanceEnd: z.number().min(0.5).max(20).optional(),
});
export type CameraSpec = z.infer<typeof CameraSpec>;

export const Placement = z.object({
  characterId: z.string(),
  position: Vec3,
  /** Degrees; 0 faces the camera's default side (+z). */
  facingDeg: z.number().default(0),
});

export const Action = z.object({
  characterId: z.string(),
  anim: AnimId,
  /** Seconds from scene start. */
  atS: z.number().min(0),
  durationS: z.number().positive().optional(),
});
export type Action = z.infer<typeof Action>;

export const Line = z.object({
  characterId: z.string(),
  text: z.string().min(1).max(600),
  emotion: Emotion.default("neutral"),
  /** Silence after the line, seconds. */
  pauseAfterS: z.number().min(0).max(5).default(0.25),
});
export type Line = z.infer<typeof Line>;

export const SfxId = z.enum(["whoosh", "pop", "record_scratch", "gasp", "laugh_track", "bell", "thud", "boing", "drumroll"]);
export type SfxId = z.infer<typeof SfxId>;

export const SfxCue = z.object({
  id: SfxId,
  atS: z.number().min(0),
  gainDb: z.number().default(0),
});

export const CaptionStyle = z.object({
  font: z.string().default("Impact, 'Arial Black', sans-serif"),
  sizePx: z.number().min(20).max(200).default(84),
  position: z.enum(["upper", "center", "lower"]).default("lower"),
  /** Burn the scene-0 hook text as a white banner at the top. Off by default: it reads as a second caption. */
  showHookOverlay: z.boolean().default(false),
  color: Hex.default("#ffffff"),
  highlightColor: Hex.default("#ffe600"),
  strokeColor: Hex.default("#000000"),
  strokePx: z.number().min(0).max(20).default(8),
  wordsPerScreen: z.number().int().min(1).max(8).default(3),
  uppercase: z.boolean().default(true),
  highlightMode: z.enum(["current_word", "none"]).default("current_word"),
  /** Font weight (the cinematic renderer; small subtitles read better lighter). */
  weight: z.number().int().min(100).max(900).default(900),
});
export type CaptionStyle = z.infer<typeof CaptionStyle>;

/* ---------- Cinematic shots (fact videos, renderer "cinematic") ---------- */

/** A label pinned to a point in the frame by a leader line ("NO GLASS" style). */
export const Callout = z.object({
  text: z.string().min(1).max(40),
  /** What the line points at, used to find it in the generated image ("the open side door"). */
  target: z.string().max(120).default(""),
  /** Point the line ends at, 0..1 of the frame (x right, y down). A guess until it is located in the image. */
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.5),
  /** On map shots: place the point at this longitude/latitude instead of x/y. */
  lonLat: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).optional(),
  /** Scene word index (0 = the scene's first spoken word) at which the callout pops in. */
  atWord: z.number().int().min(0).default(0),
  color: Hex.default("#ff5a1f"),
  /** "pointer": label on a line to a dot ("NO GLASS"). "place": a spaced-out place name sitting on the point ("B U R S A"). */
  style: z.enum(["pointer", "place"]).default("pointer"),
});
export type Callout = z.infer<typeof Callout>;

/** A world map with countries filled in, drawn from Natural Earth borders (world-atlas). */
export const MapSpec = z.object({
  /** Country names as world-atlas spells them (see worker/src/render/cinematic/geo.ts). */
  highlight: z.array(z.string()).default([]),
  /** Fill the highlighted countries one after another across the shot instead of all at once. */
  reveal: z.boolean().default(true),
  /** [longitude, latitude] the map is centred on. */
  center: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).default([10, 20]),
  /**
   * "flat": the world laid out (Natural Earth projection), best for things spread across the globe.
   * "globe": a 3D-looking globe centred on `center`, best for one region or country.
   */
  projection: z.enum(["flat", "globe"]).default("flat"),
  /** Flat: 1 = the whole world fits the frame width. Globe: 1 = the globe fits the frame width. 2 = twice as close. */
  zoom: z.number().min(1).max(40).default(1.6),
  color: Hex.default("#e0352b"),
  /** A journey drawn as an animated line through these [lon, lat] points, with an arrow at its tip. */
  route: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(2).max(10).optional(),
});
export type MapSpec = z.infer<typeof MapSpec>;

export const ShotMotion = z.enum(["push_in", "pull_out", "pan_left", "pan_right", "pan_up", "pan_down"]);

export const Shot = z.object({
  /** Scene word index where this shot starts; the first shot of a scene starts at 0. */
  fromWord: z.number().int().min(0).default(0),
  kind: z.enum(["image", "map", "title", "art"]).default("image"),
  /** For kind "image": id in ShotList.images. Several shots may reuse one image with different framing. */
  imageId: z.string().optional(),
  /** For kind "art": a full-frame drawn scene (ShotList.art, kind "scene") with a camera move. */
  artId: z.string().optional(),
  map: MapSpec.optional(),
  /** For kind "title": a big headline card (e.g. "1922", "500 TONNES"). */
  title: z.string().max(40).optional(),
  motion: ShotMotion.default("push_in"),
  /** Point of the image the camera frames, 0..1. */
  focus: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).default([0.5, 0.5]),
  /** Zoom at the start of the shot (1 = whole image), zoomEnd at the end. */
  zoom: z.number().min(1).max(4).default(1.05),
  zoomEnd: z.number().min(1).max(4).optional(),
  callouts: z.array(Callout).max(3).default([]),
  /** Big headline over the top of the shot ("4 SWAPS"), with an optional small badge under it ("THE KEBAB SKEWER"). */
  headline: z.object({ text: z.string().min(1).max(24), sub: z.string().max(32).optional() }).optional(),
  /** Numbered tiles for a list or sequence ("1 2 3", the current one large). */
  steps: z.object({ current: z.number().int().min(1).max(8), total: z.number().int().min(2).max(8) }).optional(),
  /** Drawn art (ShotList.art, kind "icon") pinned on the shot, bobbing gently over a shadow. */
  icons: z
    .array(
      z.object({
        artId: z.string(),
        /** On map shots: where the icon stands. Otherwise x/y in 0..1 of the frame. */
        lonLat: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).optional(),
        x: z.number().min(0).max(1).default(0.5),
        y: z.number().min(0).max(1).default(0.5),
        /** Icon width as a fraction of the frame width. */
        size: z.number().min(0.08).max(0.6).default(0.3),
        atWord: z.number().int().min(0).default(0),
      }),
    )
    .max(3)
    .default([]),
  /** Drawn picture (ShotList.art, kind "card") shown as a tilted framed card near the top. */
  card: z.object({ artId: z.string(), atWord: z.number().int().min(0).default(0) }).optional(),
});
export type Shot = z.infer<typeof Shot>;

/** Art drawn by Claude as SVG (free), for icons pinned on maps and picture cards. */
export const ArtSpec = z.object({
  id: z.string().min(1),
  /** icon: an object standing on a map; card: a small framed picture; scene: a full-frame portrait illustration. */
  kind: z.enum(["icon", "card", "scene"]),
  /** What to draw, for the artist step. */
  description: z.string().min(1).max(600),
  /** The finished SVG; empty until the art step has run. */
  svg: z.string().max(120_000).default(""),
});
export type ArtSpec = z.infer<typeof ArtSpec>;

/** One generated still, shared by every shot that names its id. */
export const ImageSpec = z.object({
  id: z.string().min(1),
  /** Full prompt for the image model, without the profile's style suffix. */
  prompt: z.string().min(1).max(1200),
  /** When the profile animates stills: what moves in the clip ("the tank lurches forward, mud spraying from its tracks"). */
  motion: z.string().max(400).default(""),
});
export type ImageSpec = z.infer<typeof ImageSpec>;

export const Scene = z.object({
  index: z.number().int().min(0),
  set: SetId,
  camera: CameraSpec.prefault({}),
  placements: z.array(Placement).min(1),
  actions: z.array(Action).default([]),
  lines: z.array(Line).default([]),
  sfx: z.array(SfxCue).default([]),
  /** Extra seconds held after the last line. */
  padS: z.number().min(0).max(5).default(0.4),
  /** Hook text burned into the first frames, if any. */
  overlayText: z.string().max(80).optional(),
  /** Cinematic renderer only: the shots this scene cuts between, in order. Other renderers ignore it. */
  shots: z.array(Shot).max(8).optional(),
});
export type Scene = z.infer<typeof Scene>;

export const ShotList = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    fps: z.literal(30).default(30),
    width: z.literal(1080).default(1080),
    height: z.literal(1920).default(1920),
    characters: z.array(Character).min(1),
    scenes: z.array(Scene).min(1),
    captionStyle: CaptionStyle.prefault({}),
    music: z
      .object({
        trackId: z.string(),
        gainDb: z.number().default(-18),
      })
      .optional(),
    /** Stills for the cinematic renderer's image shots. */
    images: z.array(ImageSpec).default([]),
    /** Claude-drawn SVG art for icons and cards. */
    art: z.array(ArtSpec).default([]),
  })
  .superRefine((sl, ctx) => {
    const imageIds = new Set(sl.images.map((im) => im.id));
    const artKind = new Map(sl.art.map((a) => [a.id, a.kind]));
    sl.scenes.forEach((scene, i) => {
      scene.shots?.forEach((shot, j) => {
        const path = ["scenes", i, "shots", j];
        if (j === 0 && shot.fromWord !== 0) ctx.addIssue({ code: "custom", message: "the first shot of a scene must start at word 0", path: [...path, "fromWord"] });
        if (j > 0 && shot.fromWord <= scene.shots![j - 1].fromWord) ctx.addIssue({ code: "custom", message: "shots must start at increasing word indexes", path: [...path, "fromWord"] });
        if (shot.kind === "image" && (!shot.imageId || !imageIds.has(shot.imageId))) ctx.addIssue({ code: "custom", message: `image shot needs an imageId from images (got ${shot.imageId ?? "none"})`, path: [...path, "imageId"] });
        if (shot.kind === "map" && !shot.map) ctx.addIssue({ code: "custom", message: "map shot needs map", path: [...path, "map"] });
        if (shot.kind === "art" && artKind.get(shot.artId ?? "") !== "scene") ctx.addIssue({ code: "custom", message: `art shot needs an art id of kind "scene" (got ${shot.artId ?? "none"})`, path: [...path, "artId"] });
        if (shot.kind === "title" && !shot.title) ctx.addIssue({ code: "custom", message: "title shot needs title", path: [...path, "title"] });
        shot.icons.forEach((ic, k) => {
          if (artKind.get(ic.artId) !== "icon") ctx.addIssue({ code: "custom", message: `icon needs an art id of kind "icon" (got ${ic.artId})`, path: [...path, "icons", k, "artId"] });
        });
        if (shot.card && artKind.get(shot.card.artId) !== "card") ctx.addIssue({ code: "custom", message: `card needs an art id of kind "card" (got ${shot.card.artId})`, path: [...path, "card", "artId"] });
      });
    });
    const ids = new Set(sl.characters.map((c) => c.id));
    if (ids.size !== sl.characters.length) {
      ctx.addIssue({ code: "custom", message: "duplicate character id", path: ["characters"] });
    }
    sl.scenes.forEach((scene, i) => {
      if (scene.index !== i) {
        ctx.addIssue({ code: "custom", message: `scene.index must equal its position (${i})`, path: ["scenes", i, "index"] });
      }
      const placed = new Set(scene.placements.map((p) => p.characterId));
      for (const p of scene.placements) {
        if (!ids.has(p.characterId)) ctx.addIssue({ code: "custom", message: `unknown character ${p.characterId}`, path: ["scenes", i, "placements"] });
      }
      scene.lines.forEach((l, j) => {
        if (!placed.has(l.characterId)) ctx.addIssue({ code: "custom", message: `line speaker ${l.characterId} is not placed in scene`, path: ["scenes", i, "lines", j] });
      });
      scene.actions.forEach((a, j) => {
        if (!placed.has(a.characterId)) ctx.addIssue({ code: "custom", message: `action character ${a.characterId} is not placed in scene`, path: ["scenes", i, "actions", j] });
      });
      if (scene.camera.target !== "set" && !placed.has(scene.camera.target)) {
        ctx.addIssue({ code: "custom", message: `camera target ${scene.camera.target} is not placed in scene`, path: ["scenes", i, "camera", "target"] });
      }
    });
  });
export type ShotList = z.infer<typeof ShotList>;
export type ShotListInput = z.input<typeof ShotList>;

export function parseShotList(input: unknown): ShotList {
  return ShotList.parse(input);
}

/* ---------- Timed shot list: what renderers actually receive ---------- */

export const WordTiming = z.object({
  text: z.string(),
  startS: z.number().min(0),
  endS: z.number().min(0),
});
export type WordTiming = z.infer<typeof WordTiming>;

/** Oculus-style viseme ids plus silence. */
export const VisemeId = z.enum(["sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U"]);
export type VisemeId = z.infer<typeof VisemeId>;

export const VisemeTiming = z.object({ id: VisemeId, startS: z.number(), endS: z.number() });
export type VisemeTiming = z.infer<typeof VisemeTiming>;

export const TimedLine = z.object({
  lineIndex: z.number().int(),
  characterId: z.string(),
  text: z.string(),
  emotion: Emotion,
  /** Seconds from scene start. */
  startS: z.number().min(0),
  durationS: z.number().min(0),
  audioPath: z.string(),
  /** Timings are relative to the line's audio start. */
  words: z.array(WordTiming),
  visemes: z.array(VisemeTiming),
  voiceProvider: z.string(),
  voiceId: z.string(),
});
export type TimedLine = z.infer<typeof TimedLine>;

export const SceneTiming = z.object({
  sceneIndex: z.number().int(),
  durationS: z.number().positive(),
  lines: z.array(TimedLine),
});
export type SceneTiming = z.infer<typeof SceneTiming>;

export const TimedShotList = z.object({
  shotList: ShotList,
  scenes: z.array(SceneTiming),
  totalDurationS: z.number().positive(),
});
export type TimedShotList = z.infer<typeof TimedShotList>;

/** Stable hash input for "re-render only what changed". */
export function sceneFingerprint(sl: ShotList, sceneIndex: number): string {
  const scene = sl.scenes[sceneIndex];
  const chars = scene.placements.map((p) => sl.characters.find((c) => c.id === p.characterId));
  const imageIds = new Set((scene.shots ?? []).map((s) => s.imageId).filter(Boolean));
  const images = sl.images.filter((im) => imageIds.has(im.id));
  const artIds = new Set((scene.shots ?? []).flatMap((s) => [s.artId, s.card?.artId, ...s.icons.map((i) => i.artId)]).filter(Boolean));
  const art = sl.art.filter((a) => artIds.has(a.id));
  return JSON.stringify({ scene, chars, images, art, captionStyle: sl.captionStyle, w: sl.width, h: sl.height, fps: sl.fps });
}
