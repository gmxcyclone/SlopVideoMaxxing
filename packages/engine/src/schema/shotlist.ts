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
});
export type CaptionStyle = z.infer<typeof CaptionStyle>;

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
  })
  .superRefine((sl, ctx) => {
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
  return JSON.stringify({ scene, chars, captionStyle: sl.captionStyle, w: sl.width, h: sl.height, fps: sl.fps });
}
