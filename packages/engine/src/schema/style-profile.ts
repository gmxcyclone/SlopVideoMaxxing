import { z } from "zod";
import { CaptionStyle, VoiceTraits } from "./shotlist";

export const RendererId = z.enum(["lowpoly3d", "generative", "cinematic"]);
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
     * ElevenLabs model for this style, instead of ELEVENLABS_MODEL_ID. eleven_v3 performs audio tags but can
     * sound flat over long narration; eleven_multilingual_v2 is steadier for documentary narration.
     */
    elevenlabsModel: z.string().optional(),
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

  /** Only used when renderer === "cinematic" (fact videos: AI stills, maps, callouts). */
  cinematic: z
    .object({
      /**
       * "higgsfield" generates each still; "placeholder" draws a labelled card
       * instead (free, for testing the edit before buying image credits).
       */
      images: z.enum(["higgsfield", "placeholder"]).default("higgsfield"),
      /**
       * "ai": AI stills (or clips) as the main shots. "maps": no AI images at all: maps that fly
       * between places, with headlines, place labels and Claude-drawn icons and cards (free).
       */
      visuals: z.enum(["ai", "maps"]).default("ai"),
      /** Map look: "classic" (beige land, blue sea) or "terrain" (dark earthy land and sea, glowing red regions). */
      mapTheme: z.enum(["classic", "terrain"]).default("classic"),
      /** Higgsfield model endpoint for text-to-image. */
      imageModel: z.string().default("bytedance/seedream/v5.0/pro/text-to-image"),
      /** Appended to every image prompt so all stills share one look. */
      stylePrompt: z
        .string()
        .default(
          "stylized 3D render, realistic game-engine look like an animated history documentary, soft daylight, slightly desaturated colours, shallow depth of field, cinematic composition, vertical 9:16 frame, no text, no letters, no watermark",
        ),
      /**
       * "higgsfield" turns every still into a short AI video clip (image-to-video), so things move
       * inside the shot; "none" keeps stills with camera moves only.
       */
      video: z.enum(["none", "higgsfield"]).default("none"),
      /** Higgsfield image-to-video endpoint. */
      videoModel: z.string().default("kling-video/v2.5-turbo/standard/image-to-video"),
      /** Clip length the model is asked for (Kling: 5 or 10). Shots reusing a still play different parts of its clip. */
      clipSeconds: z.number().int().min(3).max(10).default(5),
      /** Find each callout's target in the generated image with Claude vision. */
      locateCallouts: z.boolean().default(true),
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
