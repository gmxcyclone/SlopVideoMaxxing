import { z } from "zod";
import { CaptionStyle, VoiceTraits } from "./shotlist";

export const RendererId = z.enum(["lowpoly3d", "generative"]);
export type RendererId = z.infer<typeof RendererId>;

/**
 * A style profile is what gets extracted from references and what drives
 * script generation, voice choice, captions and the renderer. Every field
 * is editable by hand in the UI.
 */
export const StyleProfile = z.object({
  id: z.string(),
  name: z.string().min(1),
  renderer: RendererId,

  structure: z.object({
    hook: z.string().default("First-person narrator states the situation in one punchy line."),
    beats: z.array(z.string()).default(["setup", "escalation", "twist", "punchline"]),
    lengthS: z.object({ min: z.number().min(5).default(25), max: z.number().max(180).default(45) }).prefault({}),
    secondsPerScene: z.object({ min: z.number().default(4), max: z.number().default(10) }).prefault({}),
    pov: z.string().default("first person narrator"),
    language: z.string().default("English"),
    tone: z.string().default("comedic"),
    endingDevice: z.string().default("twist that invites comments"),
  }).prefault({}),

  visual: z.object({
    renderType: z.enum(["lowpoly3d", "realistic", "2d", "voxel", "claymation", "anime", "other"]).default("lowpoly3d"),
    palette: z.array(z.string()).default([]),
    characterBuild: z.string().default("chunky big-head low-poly characters, stubby limbs, flat shading"),
    setDesign: z.string().default("simple pastel interiors"),
    framing: z.string().default("9:16 medium close-up, slow push-in"),
    cameraMovement: z.string().default("slow push-in, cut between speakers"),
    lighting: z.string().default("warm, soft"),
  }).prefault({}),

  captions: CaptionStyle.prefault({}),

  audio: z.object({
    narratorTraits: VoiceTraits.prefault({}),
    /**
     * Cast rules: the first rule whose `match` fits a character wins and pins
     * that provider voice id, so recurring roles keep the same voice across
     * videos. Characters that match no rule fall back to trait-based picking.
     */
    voiceRules: z
      .array(
        z.object({
          label: z.string().default(""),
          match: z.object({
            age: z.array(z.enum(["baby", "child", "adult", "elder"])).optional(),
            gender: z.array(z.enum(["male", "female", "neutral"])).optional(),
            /** Matches character ids containing this text (case-insensitive). */
            idContains: z.string().optional(),
          }),
          voiceId: z.record(z.string(), z.string()),
        }),
      )
      .default([]),
    music: z.string().default("none or quiet loop"),
    sfx: z.array(z.string()).default(["whoosh", "pop", "record_scratch"]),
  }).prefault({}),

  animation: z.object({
    movement: z.string().default("subtle idle bob, head turns toward speaker, big gesture on punchline"),
    gestures: z.array(z.string()).default(["point", "shrug", "facepalm", "shocked"]),
    cutTiming: z.string().default("cut on speaker change, hold 0.4s after last word"),
  }).prefault({}),

  /** Only used when renderer === "generative". */
  generative: z
    .object({
      model: z.string().default("kling-v2.5"),
      resolution: z.enum(["480p", "720p", "1080p"]).default("720p"),
      promptStyle: z.string().default(""),
    })
    .prefault({}),

  /** Ids of reference rows this profile was built from. */
  referenceIds: z.array(z.string()).default([]),
});
export type StyleProfile = z.infer<typeof StyleProfile>;
export type StyleProfileInput = z.input<typeof StyleProfile>;

export function parseStyleProfile(input: unknown): StyleProfile {
  return StyleProfile.parse(input);
}
