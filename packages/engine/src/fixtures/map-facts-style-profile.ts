import type { StyleProfileInput } from "../schema/style-profile";

/**
 * Map-led history and geography facts, free to make: the camera flies across
 * a map between the places the story visits, regions glow red, place names sit
 * on the map, big headlines and numbered steps mark the beats, and Claude draws
 * the icons and picture cards as SVG. No image or video API is used.
 */
export const mapFactsStyleProfile: StyleProfileInput = {
  id: "map-facts",
  name: "Map facts (free, Claude-drawn)",
  renderer: "cinematic",
  structure: {
    hook: "one surprising claim that links a place to something everyone knows",
    beats: ["hook", "where it starts", "how it travelled, step by step", "the twist", "where it ended up"],
    lengthS: { min: 50, max: 65 },
    secondsPerScene: { min: 2, max: 6 },
    pov: "one narrator talking to \"you\"",
    language: "British English",
    tone: "calm, confident storyteller; surprising but never shouty",
    endingDevice: "land on the place where it ended up, with one last surprising detail",
  },
  visual: {
    renderType: "2d",
    palette: ["#e0352b", "#f5c518", "#ffffff"],
    characterBuild: "none",
    setDesign: "maps that fly between places, drawn icons and picture cards",
    framing: "9:16, map fills the frame",
    cameraMovement: "slow pushes and pans across the map, zooming from continent to city",
    lighting: "dark earthy map, glowing red regions",
  },
  captions: { font: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif", sizePx: 50, weight: 600, position: "lower", wordsPerScreen: 4, uppercase: false, highlightMode: "none", strokePx: 5, color: "#ffffff", showHookOverlay: false },
  audio: {
    narratorTraits: { gender: "male", pitch: "medium", pace: "medium", energy: "medium", accent: "british" },
    // Eddie Stirling: British library voice, clear and steady for long narration (library voices need a paid ElevenLabs plan).
    voiceRules: [{ label: "narrator → Eddie Stirling (British)", match: { idContains: "narrator" }, voiceId: { elevenlabs: "VsQmyFHffusQDewmHB5v" } }],
    elevenlabsModel: "eleven_multilingual_v2",
    music: "none",
    sfx: ["whoosh", "pop"],
  },
  animation: {
    movement: "camera glides over the map; icons bob; regions fill in",
    gestures: [],
    cutTiming: "new shot every 1.5–2.5 s",
  },
  cinematic: { visuals: "maps", mapTheme: "terrain", images: "placeholder", video: "none", locateCallouts: false },
};
