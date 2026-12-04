import type { StyleProfileInput } from "../schema/style-profile";

/**
 * "Did you know" fact videos: one narrator over stylized 3D stills (or real
 * maps), a cut every ~2 s, callouts on a leader line ("NO GLASS") and big
 * one-word captions. Rendered by the cinematic renderer.
 */
export const factsStyleProfile: StyleProfileInput = {
  id: "facts-cinematic",
  name: "Did you know facts (cinematic 3D)",
  renderer: "cinematic",
  structure: {
    hook: "\"Did you know…\" plus the most surprising fact, in one line",
    beats: ["hook fact", "the question", "fact ladder", "everyday comparison", "answer", "last surprise"],
    lengthS: { min: 50, max: 65 },
    secondsPerScene: { min: 2, max: 6 },
    pov: "one narrator talking to \"you\"",
    language: "English",
    tone: "curious, confident, a little playful, documentary narrator",
    endingDevice: "answer the question, then one last surprising fact",
  },
  visual: {
    renderType: "realistic",
    palette: [],
    characterBuild: "realistic game-engine 3D people and objects",
    setDesign: "whatever the fact needs: cutaways, cross-sections, maps, landscapes",
    framing: "9:16, subject large in frame, camera always moving",
    cameraMovement: "slow push-ins and pans, a cut every 1.5–2.5 s",
    lighting: "soft daylight, documentary",
  },
  captions: { font: "'Arial Black', 'Segoe UI Black', Impact, sans-serif", sizePx: 104, position: "lower", wordsPerScreen: 1, uppercase: false, highlightMode: "none", strokePx: 12, color: "#ffffff", showHookOverlay: false },
  audio: {
    narratorTraits: { gender: "male", pitch: "medium", pace: "fast", energy: "medium", accent: "british" },
    // Eddie Stirling: British library voice, clear and steady for long narration (library voices need a paid ElevenLabs plan).
    voiceRules: [{ label: "narrator → Eddie Stirling (British)", match: { idContains: "narrator" }, voiceId: { elevenlabs: "VsQmyFHffusQDewmHB5v" } }],
    elevenlabsModel: "eleven_multilingual_v2",
    music: "none",
    sfx: ["whoosh", "pop"],
  },
  animation: {
    movement: "Ken Burns push-ins and pans on every still",
    gestures: [],
    cutTiming: "new shot every 1.5–2.5 s, cut on sentence boundaries and key words",
  },
  // Stills from Higgsfield, each turned into a 5 s Kling clip so things move inside the shot.
  cinematic: { images: "higgsfield", video: "higgsfield" },
};
