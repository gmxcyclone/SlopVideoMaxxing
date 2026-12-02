import type { StyleProfileInput } from "../schema/style-profile";

/** Hand-written profile matching the observed "AI baby patois story" format. */
export const demoStyleProfile: StyleProfileInput = {
  id: "demo-patois-lowpoly",
  name: "Patois baby story (low-poly)",
  renderer: "lowpoly3d",
  structure: {
    hook: "POV line stating the mischief in one sentence",
    beats: ["threat", "plan", "confrontation", "twist", "comment bait"],
    lengthS: { min: 25, max: 45 },
    secondsPerScene: { min: 4, max: 9 },
    pov: "first-person baby narrator",
    language: "Jamaican patois",
    tone: "cheeky family comedy",
    endingDevice: "narrator loses, asks the comments a question",
  },
  visual: {
    renderType: "lowpoly3d",
    palette: ["#f6e7c1", "#d94f8a", "#009b3a", "#fed100", "#2b4c9b"],
    characterBuild: "big-head stubby low-poly, flat shading, no outlines",
    setDesign: "pastel Jamaican home interiors, warm lamps",
    framing: "medium close-up on the speaker, 9:16",
    cameraMovement: "slow push-in on the narrator, static on replies",
    lighting: "warm key, soft fill",
  },
  captions: { sizePx: 88, position: "lower", highlightColor: "#ffe600", strokePx: 10, wordsPerScreen: 3, uppercase: true, showHookOverlay: false },
  audio: {
    narratorTraits: { gender: "male", pitch: "high", pace: "fast", energy: "high", accent: "jamaican" },
    // Pinned cast (ElevenLabs library voices, Jamaican accent). Chosen by the user on 2026-12-02.
    voiceRules: [
      { label: "kid narrator → Denzel", match: { age: ["baby", "child"], gender: ["male"] }, voiceId: { elevenlabs: "dhwafD61uVd8h85wAZSE" } },
      { label: "grandma → Nicole", match: { age: ["elder"], gender: ["female"] }, voiceId: { elevenlabs: "mrDMz4sYNCz18XYFpmyV" } },
    ],
    music: "quiet calypso loop under voice",
    sfx: ["whoosh", "pop", "record_scratch", "gasp", "laugh_track"],
  },
  animation: {
    movement: "idle bob, point and shrug on claims, facepalm on the loss",
    gestures: ["point", "shrug", "facepalm", "shocked", "arms_crossed"],
    cutTiming: "cut on speaker change, hold 0.4 s after the last word",
  },
};
