import type { ShotListInput } from "../schema/shotlist.js";

/**
 * Milestone 1 fixture: an original ~35 s first-person baby story skit in
 * Jamaican patois. Characters, script and names are new; nothing is copied
 * from a reference video.
 */
export const demoShotList: ShotListInput = {
  id: "demo-slipper",
  title: "Mi hide Grandma slipper",
  characters: [
    {
      id: "baby",
      name: "Lil Dre",
      look: {
        age: "baby",
        skin: "#6b4226",
        hair: { style: "spiky", color: "#111111" },
        outfit: { top: "vest", topColor: "#f4f4f4", hat: "beanie", hatColors: ["#009b3a", "#fed100", "#d7141a"], bottomColor: "#2b4c9b" },
        build: { scale: 0.62, headScale: 1.6, bodyWidth: 1.1, legLength: 0.55 },
      },
      voice: { provider: "auto", traits: { gender: "male", pitch: "high", pace: "fast", energy: "high", accent: "jamaican" } },
    },
    {
      id: "grandma",
      name: "Grandma Cleo",
      look: {
        age: "elder",
        skin: "#5a3a22",
        hair: { style: "bun", color: "#bdbdbd" },
        outfit: { top: "dress", topColor: "#d94f8a", accentColor: "#fff1a8", hat: "headwrap", hatColors: ["#f2b705"], glasses: true, shoesColor: "#e8a0bf" },
        build: { scale: 0.95, headScale: 1.25, bodyWidth: 1.3, legLength: 0.9 },
      },
      voice: { provider: "auto", traits: { gender: "female", pitch: "low", pace: "medium", energy: "medium", accent: "jamaican" } },
    },
  ],
  captionStyle: {
    sizePx: 88,
    position: "center",
    color: "#ffffff",
    highlightColor: "#ffe600",
    strokePx: 10,
    wordsPerScreen: 3,
    uppercase: true,
  },
  music: { trackId: "loop_calypso_01", gainDb: -20 },
  scenes: [
    {
      index: 0,
      set: "living_room",
      overlayText: "POV: mi hide Grandma slipper",
      camera: { type: "push_in", target: "baby", distance: 2.6, distanceEnd: 1.9, height: 0.9, angleDeg: 10 },
      placements: [
        { characterId: "baby", position: [0, 0, 0], facingDeg: 0 },
        { characterId: "grandma", position: [-1.4, 0, -0.8], facingDeg: 25 },
      ],
      actions: [
        { characterId: "baby", anim: "talk", atS: 0 },
        { characterId: "grandma", anim: "idle", atS: 0 },
        { characterId: "baby", anim: "point", atS: 2.2, durationS: 1.2 },
      ],
      lines: [
        { characterId: "baby", text: "Grandma seh if mi touch di remote one more time, slipper a go fly.", emotion: "smug" },
        { characterId: "baby", text: "So mi mek a plan.", emotion: "smug", pauseAfterS: 0.4 },
      ],
      sfx: [{ id: "whoosh", atS: 0.1 }],
    },
    {
      index: 1,
      set: "bedroom",
      camera: { type: "static", target: "baby", distance: 2.2, height: 0.8, angleDeg: -15 },
      placements: [{ characterId: "baby", position: [0, 0, 0], facingDeg: -10 }],
      actions: [
        { characterId: "baby", anim: "walk", atS: 0, durationS: 1.5 },
        { characterId: "baby", anim: "talk", atS: 1.5 },
        { characterId: "baby", anim: "laugh", atS: 4.0, durationS: 1.2 },
      ],
      lines: [
        { characterId: "baby", text: "Mi crawl inna her room, grab di pink slipper, and push it under di bed.", emotion: "happy" },
        { characterId: "baby", text: "Mission complete.", emotion: "smug", pauseAfterS: 0.5 },
      ],
      sfx: [{ id: "pop", atS: 2.6 }, { id: "bell", atS: 4.2 }],
    },
    {
      index: 2,
      set: "living_room",
      camera: { type: "push_in", target: "grandma", distance: 2.8, distanceEnd: 2.0, height: 1.3, angleDeg: 5 },
      placements: [
        { characterId: "grandma", position: [0, 0, 0], facingDeg: 0 },
        { characterId: "baby", position: [1.3, 0, 0.6], facingDeg: -30 },
      ],
      actions: [
        { characterId: "grandma", anim: "talk", atS: 0 },
        { characterId: "grandma", anim: "arms_crossed", atS: 2.5, durationS: 2 },
        { characterId: "baby", anim: "shrug", atS: 1.0, durationS: 1.5 },
      ],
      lines: [
        { characterId: "grandma", text: "Dre. Weh mi slipper deh?", emotion: "angry" },
        { characterId: "baby", text: "Mi nuh know, Grandma. Maybe it walk off.", emotion: "smug", pauseAfterS: 0.4 },
      ],
      sfx: [{ id: "record_scratch", atS: 0.05 }],
    },
    {
      index: 3,
      set: "living_room",
      camera: { type: "static", target: "grandma", distance: 2.4, height: 1.2, angleDeg: -10 },
      placements: [
        { characterId: "grandma", position: [0, 0, 0], facingDeg: 0 },
        { characterId: "baby", position: [1.3, 0, 0.6], facingDeg: -30 },
      ],
      actions: [
        { characterId: "grandma", anim: "talk", atS: 0 },
        { characterId: "grandma", anim: "nod", atS: 1.2, durationS: 1 },
        { characterId: "baby", anim: "shocked", atS: 2.4, durationS: 2 },
      ],
      lines: [
        { characterId: "grandma", text: "Alright. Then mi will use di other one.", emotion: "smug", pauseAfterS: 0.6 },
      ],
      sfx: [{ id: "gasp", atS: 2.3 }, { id: "drumroll", atS: 0.2, gainDb: -6 }],
    },
    {
      index: 4,
      set: "living_room",
      camera: { type: "push_in", target: "baby", distance: 2.0, distanceEnd: 1.5, height: 0.8, angleDeg: 0 },
      placements: [
        { characterId: "baby", position: [0, 0, 0], facingDeg: 0 },
        { characterId: "grandma", position: [-1.5, 0, -0.9], facingDeg: 20 },
      ],
      actions: [
        { characterId: "baby", anim: "facepalm", atS: 0, durationS: 1.5 },
        { characterId: "baby", anim: "talk", atS: 1.5 },
        { characterId: "grandma", anim: "laugh", atS: 2.5, durationS: 2 },
      ],
      lines: [
        { characterId: "baby", text: "Mi forget seh slipper come in pairs.", emotion: "sad" },
        { characterId: "baby", text: "Tell mi inna di comments if mi shoulda hide both.", emotion: "neutral", pauseAfterS: 0.8 },
      ],
      sfx: [{ id: "thud", atS: 0.3 }, { id: "laugh_track", atS: 2.4, gainDb: -4 }],
    },
  ],
};
