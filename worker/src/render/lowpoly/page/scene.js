// Low-poly 3D renderer page. Driven by Playwright: window.svm.load(spec) then
// window.svm.frame(t) for each frame. Deterministic: nothing depends on wall
// clock time. All units are meters, +y up, +z toward the default camera side.
import * as THREE from "three";

const glCanvas = document.getElementById("gl");
const outCanvas = document.getElementById("out");
const ctx2d = outCanvas.getContext("2d");

const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;

let W = 1080;
let H = 1920;
let scene, camera, spec, chars, setBounds;
const _v = new THREE.Vector3();

/* ---------------- materials ---------------- */
const matCache = new Map();
function mat(hex, opts = {}) {
  const key = hex + JSON.stringify(opts);
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshLambertMaterial({ color: new THREE.Color(hex), flatShading: true, ...opts }));
  }
  return matCache.get(key);
}
function box(w, h, d, color) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
}
function sphere(r, color, seg = 7) {
  return new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)), mat(color));
}
function cyl(rt, rb, h, color, seg = 7) {
  return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
}
function cone(r, h, color, seg = 6) {
  return new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat(color));
}

/* ---------------- sets ---------------- */
const SET_PALETTES = {
  living_room: { floor: "#b98a5a", wall: "#f6e7c1", accent: "#d94f8a", accent2: "#5fb3a1" },
  bedroom: { floor: "#c9a27a", wall: "#dfe9f7", accent: "#f4a6c0", accent2: "#9bbcf2" },
  kitchen: { floor: "#e8d9b8", wall: "#fff3d6", accent: "#7bc3a3", accent2: "#f28b6b" },
  church: { floor: "#8b5a3c", wall: "#efe6d8", accent: "#7a3b2e", accent2: "#d9b36a" },
  barbershop: { floor: "#2f2f2f", wall: "#cfe8ef", accent: "#d7141a", accent2: "#ffffff" },
  yard: { floor: "#6fb64f", wall: "#9ad2f5", accent: "#8b5a2b", accent2: "#f2d16b" },
  classroom: { floor: "#d8c9a6", wall: "#e9f1d8", accent: "#3b6e4a", accent2: "#c9a46a" },
};

function buildSet(id) {
  const p = SET_PALETTES[id] || SET_PALETTES.living_room;
  const g = new THREE.Group();
  const floor = box(12, 0.1, 12, p.floor);
  floor.position.y = -0.05;
  g.add(floor);
  if (id !== "yard") {
    const back = box(12, 5, 0.2, p.wall);
    back.position.set(0, 2.5, -3);
    g.add(back);
    const left = box(0.2, 5, 12, p.wall);
    left.position.set(-5, 2.5, 0);
    g.add(left);
    const right = box(0.2, 5, 12, p.wall);
    right.position.set(5, 2.5, 0);
    g.add(right);
    // baseboard stripe
    const strip = box(12, 0.18, 0.22, p.accent2);
    strip.position.set(0, 0.09, -2.99);
    g.add(strip);
  }
  const add = (m, x, y, z, ry = 0) => {
    m.position.set(x, y, z);
    m.rotation.y = ry;
    g.add(m);
  };
  switch (id) {
    case "living_room": {
      add(box(2.4, 0.55, 0.9, p.accent), -2.2, 0.28, -2.2); // sofa seat
      add(box(2.4, 0.7, 0.25, p.accent), -2.2, 0.9, -2.55); // sofa back
      add(box(1.4, 0.9, 0.12, "#222222"), 2.4, 1.4, -2.9); // TV
      add(box(1.6, 0.5, 0.5, "#8a5a3c"), 2.4, 0.25, -2.6); // TV stand
      add(cyl(0.05, 0.08, 1.4, "#444444"), 3.8, 0.7, -2.2); // lamp pole
      add(cone(0.35, 0.4, "#ffe6a8"), 3.8, 1.55, -2.2); // lamp shade
      add(box(2.5, 0.02, 1.6, "#e9b7c6"), 0.2, 0.01, -0.3); // rug
      const win = box(1.3, 1.0, 0.05, "#bfe3ff");
      add(win, -0.3, 2.2, -2.88);
      break;
    }
    case "bedroom": {
      add(box(1.6, 0.45, 2.2, "#f7f1e1"), -2.2, 0.35, -1.6); // mattress
      add(box(1.7, 0.25, 2.3, "#8a5a3c"), -2.2, 0.12, -1.6); // bed frame
      add(box(1.7, 0.9, 0.12, "#8a5a3c"), -2.2, 0.75, -2.7); // headboard
      add(box(1.2, 0.5, 1.2, p.accent), -2.2, 0.6, -1.0); // blanket
      add(box(0.6, 0.15, 0.4, "#ffffff"), -2.2, 0.65, -2.3); // pillow
      add(box(0.6, 0.6, 0.6, "#c9a27a"), -1.0, 0.3, -2.6); // nightstand
      const win = box(1.4, 1.1, 0.05, "#bfe3ff");
      add(win, 1.6, 2.1, -2.88);
      add(box(0.8, 1.6, 0.5, p.accent2), 3.6, 0.8, -2.6); // dresser
      break;
    }
    case "kitchen": {
      add(box(4.5, 0.9, 0.7, p.accent), 0.5, 0.45, -2.6); // counter
      add(box(4.5, 0.06, 0.8, "#f2f2f2"), 0.5, 0.93, -2.6); // countertop
      add(box(0.9, 1.8, 0.8, "#f8f8f8"), -3.2, 0.9, -2.5); // fridge
      add(box(4.5, 0.9, 0.4, p.accent), 0.5, 2.2, -2.8); // upper cabinets
      add(box(0.5, 0.35, 0.5, "#666666"), 1.5, 1.13, -2.6); // pot
      add(cyl(0.4, 0.4, 0.05, "#8a5a3c", 8), 2.8, 0.72, -0.6); // table
      add(cyl(0.06, 0.06, 0.7, "#8a5a3c"), 2.8, 0.35, -0.6);
      break;
    }
    case "church": {
      for (let i = 0; i < 3; i++) {
        add(box(3.4, 0.45, 0.5, p.accent), -1.5, 0.22, -2.2 + i * 0.9);
        add(box(3.4, 0.6, 0.12, p.accent), -1.5, 0.75, -2.45 + i * 0.9);
        add(box(3.4, 0.45, 0.5, p.accent), 2.6, 0.22, -2.2 + i * 0.9);
        add(box(3.4, 0.6, 0.12, p.accent), 2.6, 0.75, -2.45 + i * 0.9);
      }
      add(box(0.25, 1.9, 0.25, p.accent2), 0.5, 2.6, -2.85);
      add(box(1.2, 0.25, 0.25, p.accent2), 0.5, 3.0, -2.85); // cross
      const win = box(1.0, 2.0, 0.05, "#c7a3e8");
      add(win, -2.5, 2.3, -2.88);
      break;
    }
    case "barbershop": {
      add(box(0.9, 0.1, 0.9, "#222222"), -1.8, 0.05, -1.6);
      add(box(0.7, 0.5, 0.7, p.accent), -1.8, 0.5, -1.6); // chair seat
      add(box(0.7, 0.8, 0.15, p.accent), -1.8, 1.1, -1.95); // chair back
      add(box(3.0, 1.4, 0.05, "#dff5ff"), 0.8, 1.6, -2.88); // mirror
      add(box(3.0, 0.08, 0.5, "#8a5a3c"), 0.8, 0.9, -2.7); // shelf
      add(cyl(0.1, 0.1, 1.2, "#ffffff", 8), 4.0, 0.9, -2.0); // pole
      add(cyl(0.11, 0.11, 0.3, p.accent, 8), 4.0, 1.1, -2.0);
      add(cyl(0.11, 0.11, 0.3, "#2b4c9b", 8), 4.0, 0.7, -2.0);
      break;
    }
    case "yard": {
      const sky = box(30, 14, 0.1, p.wall);
      add(sky, 0, 6, -9);
      const sun = sphere(0.9, "#ffe36b", 8);
      add(sun, 4.5, 6.5, -8.5);
      for (let i = -5; i <= 5; i++) add(box(0.25, 1.1, 0.08, p.accent), i * 0.9, 0.55, -3.0);
      add(box(10, 0.12, 0.1, p.accent), 0, 1.0, -3.0);
      add(cyl(0.15, 0.2, 1.6, "#6b4226"), -3.5, 0.8, -2.0); // palm trunk
      for (let i = 0; i < 5; i++) {
        const leaf = box(1.4, 0.08, 0.3, "#3f8f3f");
        add(leaf, -3.5 + Math.cos((i / 5) * Math.PI * 2) * 0.6, 1.65, -2.0 + Math.sin((i / 5) * Math.PI * 2) * 0.6, (i / 5) * Math.PI * 2);
      }
      add(box(1.2, 0.5, 0.8, p.accent2), 2.5, 0.25, -1.5); // bench
      break;
    }
    case "classroom": {
      add(box(3.2, 1.3, 0.06, "#2f5d3a"), 0.5, 1.7, -2.9); // board
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        add(box(0.9, 0.08, 0.6, p.accent2), -2.2 + i * 1.6, 0.72, -1.8 + j * 1.3);
        add(box(0.08, 0.7, 0.08, "#555555"), -2.6 + i * 1.6, 0.35, -2.0 + j * 1.3);
        add(box(0.08, 0.7, 0.08, "#555555"), -1.8 + i * 1.6, 0.35, -2.0 + j * 1.3);
      }
      add(box(1.4, 0.75, 0.7, p.accent), 3.0, 0.37, -2.2); // teacher desk
      break;
    }
  }
  return g;
}

/* ---------------- characters ---------------- */
function buildCharacter(c) {
  const look = c.look;
  const b = look.build;
  const s = b.scale;
  const root = new THREE.Group();
  root.userData.id = c.id;

  const legH = 0.42 * b.legLength * s;
  const bodyH = 0.55 * s;
  const bodyW = 0.42 * b.bodyWidth * s;
  const headR = 0.22 * b.headScale * s;

  const hips = new THREE.Group();
  hips.position.y = legH;
  root.add(hips);

  // legs
  const legColor = look.outfit.bottomColor || (look.outfit.top === "onesie" ? look.outfit.topColor : "#333333");
  const mkLeg = (x) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const m = cyl(0.08 * s * b.bodyWidth, 0.09 * s * b.bodyWidth, legH, legColor);
    m.position.y = -legH / 2;
    pivot.add(m);
    const foot = box(0.16 * s, 0.08 * s, 0.22 * s, look.outfit.shoesColor || legColor);
    foot.position.set(0, -legH + 0.04 * s, 0.04 * s);
    pivot.add(foot);
    hips.add(pivot);
    return pivot;
  };
  const legL = mkLeg(-bodyW * 0.28);
  const legR = mkLeg(bodyW * 0.28);

  // torso
  const torso = new THREE.Group();
  hips.add(torso);
  let bodyMesh;
  if (look.outfit.top === "dress") {
    bodyMesh = cone(bodyW * 0.75, bodyH * 1.25, look.outfit.topColor, 8);
    bodyMesh.position.y = bodyH * 0.5;
  } else {
    bodyMesh = box(bodyW, bodyH, bodyW * 0.6, look.outfit.topColor);
    bodyMesh.position.y = bodyH / 2;
  }
  torso.add(bodyMesh);
  if (look.outfit.accentColor) {
    if (look.outfit.top === "dress") {
      // Belt: a thin band following the cone at waist height.
      const y = bodyH * 0.72;
      const r = bodyW * 0.75 * (1 - (y - bodyH * 0.5 + bodyH * 0.625) / (bodyH * 1.25)) + 0.01;
      const belt = cyl(r + 0.012, r + 0.03, bodyH * 0.1, look.outfit.accentColor, 8);
      belt.position.y = y;
      torso.add(belt);
    } else {
      const stripe = box(bodyW * 1.02, bodyH * 0.16, bodyW * 0.62, look.outfit.accentColor);
      stripe.position.y = bodyH * 0.55;
      torso.add(stripe);
    }
  }
  if (look.outfit.top === "vest" || look.outfit.top === "tshirt") {
    // skin showing at neck/arms handled by arm color below
  }

  // arms
  const armLen = bodyH * 0.8;
  const armColor = look.outfit.top === "vest" ? look.skin : look.outfit.topColor;
  const mkArm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * (bodyW / 2 + 0.06 * s), bodyH * 0.9, 0);
    const upper = cyl(0.06 * s, 0.055 * s, armLen, armColor);
    upper.position.y = -armLen / 2;
    pivot.add(upper);
    const hand = sphere(0.07 * s, look.skin, 6);
    hand.position.y = -armLen;
    pivot.add(hand);
    torso.add(pivot);
    return pivot;
  };
  const armL = mkArm(-1);
  const armR = mkArm(1);

  // neck + head
  const neck = new THREE.Group();
  neck.position.y = bodyH;
  torso.add(neck);
  const head = new THREE.Group();
  head.position.y = headR * 0.95;
  neck.add(head);
  const skull = sphere(headR, look.skin, 9);
  head.add(skull);

  // face: eyes, brows, mouth
  const eyeZ = headR * 0.86;
  const mkEye = (x) => {
    const g = new THREE.Group();
    const white = sphere(headR * 0.16, "#ffffff", 6);
    const pupil = sphere(headR * 0.08, "#111111", 6);
    pupil.position.z = headR * 0.1;
    g.add(white, pupil);
    g.position.set(x, headR * 0.12, eyeZ);
    head.add(g);
    return g;
  };
  const eyeL = mkEye(-headR * 0.32);
  const eyeR = mkEye(headR * 0.32);
  const browL = box(headR * 0.3, headR * 0.06, headR * 0.06, look.hair.color);
  browL.position.set(-headR * 0.32, headR * 0.36, eyeZ + headR * 0.02);
  const browR = browL.clone();
  browR.position.x = headR * 0.32;
  head.add(browL, browR);
  const mouth = new THREE.Group();
  mouth.position.set(0, -headR * 0.36, headR * 0.88);
  const lips = box(headR * 0.5, headR * 0.09, headR * 0.08, "#5a2a22");
  const inner = box(headR * 0.44, headR * 0.42, headR * 0.1, "#3a0f0f");
  inner.position.y = -headR * 0.16;
  inner.scale.y = 0.05;
  const tongue = box(headR * 0.26, headR * 0.1, headR * 0.06, "#c04a5a");
  tongue.position.set(0, -headR * 0.3, headR * 0.02);
  inner.add(tongue);
  tongue.scale.y = 1;
  mouth.add(lips, inner);
  head.add(mouth);

  // hair: every style starts from a skull cap so the scalp never shows through.
  const hc = look.hair.color;
  const hair = new THREE.Group();
  // Hairline sits above the brows: caps are centred high on the crown and flattened.
  const capOf = (r, sy, y, z = -headR * 0.1) => {
    const c = sphere(headR * r, hc, 9);
    c.position.set(0, headR * (y + 0.3), z);
    c.scale.set(1, sy * 0.8, 1);
    return c;
  };
  // Cap sits on the crown; its front edge is the hairline just above the brows.
  const ring = (n, fn) => { for (let i = 0; i < n; i++) fn((i / n) * Math.PI * 2, i); };
  switch (look.hair.style) {
    case "short":
      hair.add(capOf(1.04, 0.72, 0.22));
      break;
    case "fade": // tight low cut, slightly flatter top
      hair.add(capOf(1.03, 0.62, 0.3));
      break;
    case "spiky":
      hair.add(capOf(1.04, 0.72, 0.22));
      ring(8, (a) => {
        const sp = cone(headR * 0.15, headR * 0.45, hc, 5);
        sp.position.set(Math.cos(a) * headR * 0.52, headR * 1.08, Math.sin(a) * headR * 0.52 - headR * 0.14);
        sp.rotation.set(Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55);
        hair.add(sp);
      });
      hair.add((() => { const m = cone(headR * 0.2, headR * 0.55, hc, 5); m.position.set(0, headR * 1.36, -headR * 0.1); return m; })());
      break;
    case "afro": {
      const m = sphere(headR * 1.18, hc, 9);
      m.position.set(0, headR * 0.62, -headR * 0.12);
      hair.add(m);
      break;
    }
    case "curly":
      hair.add(capOf(1.04, 0.72, 0.22));
      ring(10, (a, i) => {
        const m = sphere(headR * 0.3, hc, 5);
        m.position.set(Math.cos(a) * headR * 0.74, headR * 0.82 + (i % 2) * headR * 0.22, Math.sin(a) * headR * 0.74 - headR * 0.12);
        hair.add(m);
      });
      hair.add((() => { const m = sphere(headR * 0.34, hc, 5); m.position.set(0, headR * 1.22, -headR * 0.1); return m; })());
      break;
    case "twists": // short two-strand twists: cap plus stubby knobs
      hair.add(capOf(1.04, 0.72, 0.22));
      ring(12, (a, i) => {
        const m = cyl(headR * 0.09, headR * 0.11, headR * 0.3, hc, 5);
        m.position.set(Math.cos(a) * headR * 0.7, headR * 0.98 + (i % 3) * headR * 0.1, Math.sin(a) * headR * 0.7 - headR * 0.12);
        m.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
        hair.add(m);
      });
      break;
    case "cornrows": {
      hair.add(capOf(1.03, 0.68, 0.24));
      // Beaded ridges running front to back over the crown.
      for (let row = -2; row <= 2; row++) {
        const x = row * headR * 0.3;
        const rad = headR * 1.08 * Math.sqrt(Math.max(0.2, 1 - (x / (headR * 1.08)) ** 2));
        for (let k = 0; k <= 9; k++) {
          const phi = -1.15 + (k / 9) * 2.5; // front (-) to back (+)
          const bead = sphere(headR * 0.075, hc, 5);
          bead.position.set(x, headR * 0.54 + rad * 0.8 * Math.cos(phi) * 0.75, -headR * 0.1 + rad * Math.sin(-phi) * 0.95);
          hair.add(bead);
        }
      }
      break;
    }
    case "bun": {
      hair.add(capOf(1.03, 0.76, 0.18));
      const bun = sphere(headR * 0.42, hc, 6);
      bun.position.set(0, headR * 1.08, -headR * 0.35);
      hair.add(bun);
      break;
    }
    case "ponytail": {
      hair.add(capOf(1.03, 0.76, 0.18));
      const tail = cyl(headR * 0.16, headR * 0.1, headR * 1.0, hc, 6);
      tail.position.set(0, headR * 0.1, -headR * 0.95);
      tail.rotation.x = 0.35;
      hair.add(tail);
      break;
    }
    case "braids":
      hair.add(capOf(1.03, 0.74, 0.2));
      ring(8, (a) => {
        const br = cyl(headR * 0.08, headR * 0.08, headR * 1.1, hc, 5);
        br.position.set(Math.cos(a) * headR * 0.82, -headR * 0.05, Math.sin(a) * headR * 0.82 - headR * 0.25);
        hair.add(br);
      });
      break;
    case "locs": // shoulder-length locs all around
      hair.add(capOf(1.04, 0.74, 0.2));
      ring(14, (a, i) => {
        const l = cyl(headR * 0.07, headR * 0.06, headR * (1.2 + (i % 3) * 0.15), hc, 5);
        l.position.set(Math.cos(a) * headR * 0.86, -headR * 0.1, Math.sin(a) * headR * 0.86 - headR * 0.3);
        l.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
        hair.add(l);
      });
      break;
    case "mohawk":
      hair.add(capOf(1.02, 0.6, 0.3));
      for (let i = 0; i < 6; i++) {
        const sp = cone(headR * 0.16, headR * 0.6, hc, 5);
        sp.position.set(0, headR * 1.0, headR * (0.55 - i * 0.25));
        sp.rotation.x = (i - 2.5) * 0.18;
        hair.add(sp);
      }
      break;
    case "high_top": { // tall flat-top box
      hair.add(capOf(1.03, 0.6, 0.3));
      const top = new THREE.Mesh(new THREE.CylinderGeometry(headR * 0.95, headR * 1.02, headR * 1.3, 8), mat(hc));
      top.position.set(0, headR * 1.2, -headR * 0.1);
      hair.add(top);
      break;
    }
    case "puffs": { // two big afro puffs
      hair.add(capOf(1.03, 0.7, 0.22));
      for (const sx of [-1, 1]) {
        const puff = sphere(headR * 0.75, hc, 8);
        puff.position.set(sx * headR * 0.85, headR * 1.05, -headR * 0.15);
        hair.add(puff);
      }
      break;
    }
    case "bantu_knots": {
      hair.add(capOf(1.03, 0.7, 0.22));
      ring(7, (a, i) => {
        const k = sphere(headR * 0.26, hc, 6);
        const rr = i % 2 ? 0.45 : 0.78;
        k.position.set(Math.cos(a) * headR * rr, headR * (1.05 + (i % 2) * 0.15), Math.sin(a) * headR * rr - headR * 0.12);
        hair.add(k);
      });
      break;
    }
    case "long_braids": { // chest-length braids with bead ends
      hair.add(capOf(1.03, 0.74, 0.2));
      ring(10, (a) => {
        const br = cyl(headR * 0.085, headR * 0.075, headR * 2.0, hc, 5);
        br.position.set(Math.cos(a) * headR * 0.85, -headR * 0.5, Math.sin(a) * headR * 0.85 - headR * 0.25);
        hair.add(br);
        const bead = sphere(headR * 0.1, "#f2b705", 5);
        bead.position.set(Math.cos(a) * headR * 0.85, -headR * 1.5, Math.sin(a) * headR * 0.85 - headR * 0.25);
        hair.add(bead);
      });
      break;
    }
    case "bald":
    default:
      break;
  }
  // Volume: scale the whole hairdo about the crown so big styles grow outward and upward.
  const vol = look.hair.volume ?? 1;
  const hairScaled = new THREE.Group();
  // Big volumes also lift slightly so the hairdo grows up and out rather than over the eyes.
  hairScaled.position.y = headR * (0.3 + 0.14 * Math.max(0, vol - 1));
  hair.position.y = -headR * 0.3;
  hairScaled.scale.set(0.75 + vol * 0.25, 0.55 + vol * 0.45, 0.75 + vol * 0.25);
  hairScaled.add(hair);
  head.add(hairScaled);

  // hats
  const hat = new THREE.Group();
  const cols = look.outfit.hatColors.length ? look.outfit.hatColors : ["#333333"];
  switch (look.outfit.hat) {
    case "beanie": {
      // Snug striped beanie: a flattened dome plus thin bands hugging the skull.
      const n = cols.length;
      const domeY = 0.45;
      const domeR = 1.05;
      const domeSy = 0.72;
      const dome = sphere(headR * domeR, cols[n - 1], 9);
      dome.position.y = headR * domeY;
      dome.scale.set(1, domeSy, 1);
      hat.add(dome);
      // Bands wrap the lower part of the dome, bottom color first.
      for (let i = 0; i < n; i++) {
        const y = domeY - 0.08 + i * 0.2;
        const h = (y - domeY) / (domeR * domeSy);
        const r = headR * domeR * Math.sqrt(Math.max(0.05, 1 - h * h)) + headR * 0.025;
        const ring = cyl(r, r, headR * 0.2, cols[i], 10);
        ring.position.y = headR * y;
        hat.add(ring);
      }
      hair.visible = look.hair.style === "braids";
      break;
    }
    case "cap": {
      const dome = sphere(headR * 1.05, cols[0], 8);
      dome.position.y = headR * 0.2;
      dome.scale.set(1, 0.65, 1);
      const brim = box(headR * 1.2, headR * 0.08, headR * 0.7, cols[0]);
      brim.position.set(0, headR * 0.45, headR * 0.9);
      hat.add(dome, brim);
      hair.visible = false;
      break;
    }
    case "headwrap": {
      // Sits on the crown, above the brow line; knot at the front-side.
      const wrap = sphere(headR * 1.05, cols[0], 8);
      wrap.position.y = headR * 0.45;
      wrap.scale.set(1, 0.62, 1);
      const band = cyl(headR * 1.02, headR * 1.05, headR * 0.22, cols[0], 10);
      band.position.y = headR * 0.5;
      const knot = sphere(headR * 0.22, cols[0], 5);
      knot.position.set(headR * 0.55, headR * 0.72, headR * 0.65);
      const knot2 = knot.clone();
      knot2.position.set(headR * 0.8, headR * 0.6, headR * 0.5);
      hat.add(wrap, band, knot, knot2);
      hair.visible = false;
      break;
    }
    case "bonnet": {
      const wrap = sphere(headR * 1.1, cols[0], 8);
      wrap.position.set(0, headR * 0.2, -headR * 0.1);
      hat.add(wrap);
      hair.visible = false;
      break;
    }
  }
  head.add(hat);

  if (look.outfit.glasses) {
    const rim = (x) => {
      const t = new THREE.Mesh(new THREE.TorusGeometry(headR * 0.2, headR * 0.03, 5, 10), mat("#222222"));
      t.position.set(x, headR * 0.12, headR * 0.98);
      return t;
    };
    const bridge = box(headR * 0.26, headR * 0.03, headR * 0.03, "#222222");
    bridge.position.set(0, headR * 0.12, headR * 0.98);
    head.add(rim(-headR * 0.32), rim(headR * 0.32), bridge);
  }

  const rig = { root, hips, torso, neck, head, armL, armR, legL, legR, mouthInner: inner, lips, eyeL, eyeR, browL, browR, dims: { legH, bodyH, headR, s } };
  rig.reset = () => {
    hips.position.set(0, legH, 0);
    hips.rotation.set(0, 0, 0);
    torso.rotation.set(0, 0, 0);
    torso.position.set(0, 0, 0);
    neck.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    armL.rotation.set(0, 0, 0.12);
    armR.rotation.set(0, 0, -0.12);
    legL.rotation.set(0, 0, 0);
    legR.rotation.set(0, 0, 0);
    browL.rotation.set(0, 0, 0);
    browR.rotation.set(0, 0, 0);
    browL.position.y = browR.position.y = headR * 0.36;
    eyeL.scale.setScalar(1);
    eyeR.scale.setScalar(1);
    inner.scale.y = 0.05;
    lips.scale.x = 1;
    mouth.rotation.z = 0;
  };
  rig.mouth = mouth;
  rig.reset();
  return rig;
}

/* ---------------- animation ---------------- */
const DEFAULT_DUR = { talk: Infinity, idle: Infinity, walk: 2, point: 1.5, shrug: 1.5, facepalm: 1.5, cry: 2, laugh: 1.5, shocked: 1.8, nod: 1, head_shake: 1, wave: 1.5, arms_crossed: 2.5, sit: Infinity };

function ease(w) {
  return w < 0 ? 0 : w > 1 ? 1 : w * w * (3 - 2 * w);
}

/** Weight 0..1 of an action at time t with 0.25 s blend in/out. */
function actionWeight(a, t, sceneDur) {
  const dur = a.durationS ?? DEFAULT_DUR[a.anim] ?? 1.5;
  const end = Math.min(sceneDur, a.atS + dur);
  if (t < a.atS || t > end) return 0;
  const blend = 0.25;
  const inW = ease((t - a.atS) / blend);
  const outW = Number.isFinite(dur) ? ease((end - t) / blend) : 1;
  return Math.min(inW, outW);
}

function applyIdle(rig, t, seed) {
  const b = Math.sin(t * 2.1 + seed) * 0.012 * rig.dims.s;
  rig.hips.position.y = rig.dims.legH + b;
  rig.torso.rotation.z = Math.sin(t * 1.3 + seed) * 0.02;
  rig.head.rotation.y = Math.sin(t * 0.7 + seed) * 0.08;
  rig.armL.rotation.z = 0.12 + Math.sin(t * 2.1 + seed) * 0.03;
  rig.armR.rotation.z = -0.12 - Math.sin(t * 2.1 + seed) * 0.03;
}

function applyAction(rig, anim, local, w, t) {
  const d = rig.dims;
  const add = (obj, axis, v) => (obj.rotation[axis] += v * w);
  switch (anim) {
    case "talk":
      add(rig.head, "x", Math.sin(t * 9) * 0.04);
      add(rig.armR, "x", -0.25 + Math.sin(t * 5) * 0.12);
      add(rig.armL, "x", -0.1 + Math.sin(t * 4 + 1) * 0.08);
      break;
    case "walk": {
      const ph = local * 7;
      add(rig.legL, "x", Math.sin(ph) * 0.6);
      add(rig.legR, "x", -Math.sin(ph) * 0.6);
      add(rig.armL, "x", -Math.sin(ph) * 0.5);
      add(rig.armR, "x", Math.sin(ph) * 0.5);
      rig.hips.position.y += Math.abs(Math.sin(ph)) * 0.03 * d.s * w;
      break;
    }
    case "point":
      add(rig.armR, "x", -1.5);
      add(rig.armR, "z", 0.2);
      add(rig.torso, "y", -0.15);
      break;
    case "shrug":
      add(rig.armL, "z", 1.1);
      add(rig.armR, "z", -1.1);
      add(rig.armL, "x", -0.4);
      add(rig.armR, "x", -0.4);
      rig.torso.position.y += 0.03 * d.s * w;
      add(rig.head, "z", 0.15);
      break;
    case "facepalm":
      add(rig.armR, "x", -2.6);
      add(rig.armR, "z", -0.35);
      add(rig.head, "x", 0.45);
      break;
    case "cry":
      add(rig.head, "x", 0.5);
      add(rig.torso, "z", Math.sin(t * 14) * 0.04);
      add(rig.armL, "x", -1.8);
      add(rig.armR, "x", -1.8);
      add(rig.armL, "z", -0.4);
      add(rig.armR, "z", 0.4);
      break;
    case "laugh":
      add(rig.head, "x", -0.35);
      rig.hips.position.y += Math.abs(Math.sin(t * 12)) * 0.04 * d.s * w;
      add(rig.armL, "x", -0.6);
      add(rig.armR, "x", -0.6);
      break;
    case "shocked":
      add(rig.head, "x", -0.3);
      add(rig.armL, "z", 2.6);
      add(rig.armR, "z", -2.6);
      add(rig.torso, "x", -0.1);
      break;
    case "nod":
      add(rig.head, "x", Math.sin(local * 9) * 0.3);
      break;
    case "head_shake":
      add(rig.head, "y", Math.sin(local * 10) * 0.45);
      break;
    case "wave":
      add(rig.armR, "z", -2.7);
      add(rig.armR, "x", Math.sin(local * 12) * 0.4);
      break;
    case "arms_crossed":
      // Forearms fold in front of the chest: swing forward, then inward, elbows low.
      add(rig.armL, "x", -1.15);
      add(rig.armR, "x", -1.15);
      add(rig.armL, "z", 0.55);
      add(rig.armR, "z", -0.55);
      add(rig.armL, "y", 0.6);
      add(rig.armR, "y", -0.6);
      add(rig.head, "z", -0.08);
      break;
    case "sit":
      add(rig.legL, "x", -1.45);
      add(rig.legR, "x", -1.45);
      rig.hips.position.y -= d.legH * 0.9 * w;
      break;
    case "idle":
    default:
      break;
  }
}

function applyEmotion(rig, emotion, w) {
  const r = rig.dims.headR;
  switch (emotion) {
    case "angry":
      rig.browL.rotation.z += -0.45 * w;
      rig.browR.rotation.z += 0.45 * w;
      rig.browL.position.y -= r * 0.08 * w;
      rig.browR.position.y -= r * 0.08 * w;
      break;
    case "sad":
      rig.browL.rotation.z += 0.35 * w;
      rig.browR.rotation.z += -0.35 * w;
      rig.mouth.rotation.z += 0;
      rig.lips.scale.x = 1 - 0.3 * w;
      break;
    case "surprised":
    case "scared":
      rig.eyeL.scale.setScalar(1 + 0.35 * w);
      rig.eyeR.scale.setScalar(1 + 0.35 * w);
      rig.browL.position.y += r * 0.12 * w;
      rig.browR.position.y += r * 0.12 * w;
      break;
    case "happy":
    case "smug":
      rig.lips.scale.x = 1 + 0.35 * w;
      if (emotion === "smug") rig.browR.position.y += r * 0.1 * w;
      break;
    case "confused":
      rig.browL.position.y += r * 0.12 * w;
      rig.head.rotation.z += 0.12 * w;
      break;
    default:
      break;
  }
}

/** Mouth openness 0..1 from visemes, or a word-envelope fallback. */
function mouthOpen(line, lt) {
  const vis = line.visemes;
  if (vis && vis.length) {
    for (const v of vis) {
      if (lt >= v.startS && lt < v.endS) {
        switch (v.id) {
          case "aa": return 1.0;
          case "O": case "U": return 0.75;
          case "E": case "I": return 0.6;
          case "sil": case "PP": case "FF": return 0.05;
          default: return 0.3;
        }
      }
    }
    return 0.05;
  }
  for (const w of line.words) if (lt >= w.startS && lt < w.endS) return 0.5 + 0.5 * Math.abs(Math.sin(lt * 22));
  return 0.05;
}

/* ---------------- camera ---------------- */
function targetPosition(target) {
  if (target === "set" || !chars[target]) {
    return new THREE.Vector3(0, 0.9, 0);
  }
  const rig = chars[target];
  rig.head.getWorldPosition(_v);
  return _v.clone();
}

function placeCamera(cam, t, dur) {
  const u = dur > 0 ? Math.min(1, t / dur) : 0;
  const base = targetPosition(cam.target);
  let dist = cam.distance;
  let ang = cam.angleDeg;
  if (cam.type === "push_in" || cam.type === "pull_out") {
    const end = cam.distanceEnd ?? (cam.type === "push_in" ? cam.distance * 0.7 : cam.distance * 1.4);
    dist = cam.distance + (end - cam.distance) * ease(u);
  } else if (cam.type === "pan_left") ang -= 12 * u;
  else if (cam.type === "pan_right") ang += 12 * u;
  else if (cam.type === "orbit") ang += 35 * u;
  const a = (ang * Math.PI) / 180;
  const pos = new THREE.Vector3(base.x + Math.sin(a) * dist, cam.height, base.z + Math.cos(a) * dist);
  camera.position.copy(pos);
  // Look slightly below the head so the body is in frame; raise for wide shots.
  const look = base.clone();
  look.y -= cam.target === "set" ? 0.1 : 0.12;
  camera.lookAt(look);
}

/* ---------------- captions ---------------- */
function roundRect(x, y, w, h, r) {
  ctx2d.beginPath();
  ctx2d.moveTo(x + r, y);
  ctx2d.arcTo(x + w, y, x + w, y + h, r);
  ctx2d.arcTo(x + w, y + h, x, y + h, r);
  ctx2d.arcTo(x, y + h, x, y, r);
  ctx2d.arcTo(x, y, x + w, y, r);
  ctx2d.closePath();
}

function drawCaptions(t) {
  const cs = spec.shotList.captionStyle;
  const timing = spec.timing;
  // Find the active line and the current word.
  let active = null;
  let current = -1;
  for (const line of timing.lines) {
    const lt = t - line.startS;
    if (lt < -0.05 || lt > line.durationS + 0.6) continue;
    active = line;
    for (let i = 0; i < line.words.length; i++) {
      const w = line.words[i];
      if (lt >= w.startS) current = i;
    }
    if (lt > line.durationS) current = line.words.length - 1;
    break;
  }
  if (!active || current < 0 || active.words.length === 0) return;
  const n = Math.max(1, cs.wordsPerScreen);
  const chunkStart = Math.floor(current / n) * n;
  const chunk = active.words.slice(chunkStart, chunkStart + n);
  const texts = chunk.map((w) => (cs.uppercase ? w.text.toUpperCase() : w.text));

  let size = cs.sizePx;
  ctx2d.font = `bold ${size}px ${cs.font}`;
  const gap = size * 0.28;
  const measure = () => texts.reduce((s, tx) => s + ctx2d.measureText(tx).width, 0) + gap * (texts.length - 1);
  let total = measure();
  const maxW = W * 0.9;
  while (total > maxW && size > 30) {
    size -= 4;
    ctx2d.font = `bold ${size}px ${cs.font}`;
    total = measure();
  }
  const y = cs.position === "upper" ? H * 0.28 : cs.position === "lower" ? H * 0.78 : H * 0.62;
  let x = (W - total) / 2;
  ctx2d.textBaseline = "middle";
  ctx2d.lineJoin = "round";
  ctx2d.lineWidth = cs.strokePx;
  ctx2d.strokeStyle = cs.strokeColor;
  for (let i = 0; i < texts.length; i++) {
    const tx = texts[i];
    const isCur = chunkStart + i === current && cs.highlightMode === "current_word";
    const wdt = ctx2d.measureText(tx).width;
    const scale = isCur ? 1.08 : 1;
    ctx2d.save();
    ctx2d.translate(x + wdt / 2, y);
    ctx2d.scale(scale, scale);
    if (cs.strokePx > 0) ctx2d.strokeText(tx, -wdt / 2, 0);
    ctx2d.fillStyle = isCur ? cs.highlightColor : cs.color;
    ctx2d.fillText(tx, -wdt / 2, 0);
    ctx2d.restore();
    x += wdt + gap;
  }
}

function drawOverlay(t) {
  const text = spec.scene.overlayText;
  if (!text || t > 2.2 || !spec.shotList.captionStyle.showHookOverlay) return;
  const alpha = t > 1.8 ? 1 - (t - 1.8) / 0.4 : t < 0.2 ? t / 0.2 : 1;
  ctx2d.save();
  ctx2d.globalAlpha = Math.max(0, Math.min(1, alpha));
  let size = 64;
  ctx2d.font = `bold ${size}px ${spec.shotList.captionStyle.font}`;
  while (ctx2d.measureText(text).width > W * 0.86 && size > 28) {
    size -= 2;
    ctx2d.font = `bold ${size}px ${spec.shotList.captionStyle.font}`;
  }
  const wdt = ctx2d.measureText(text).width + 60;
  const h = size * 1.7;
  const x = (W - wdt) / 2;
  const y = H * 0.17;
  ctx2d.fillStyle = "#ffffff";
  roundRect(x, y, wdt, h, 24);
  ctx2d.fill();
  ctx2d.fillStyle = "#111111";
  ctx2d.textBaseline = "middle";
  ctx2d.fillText(text, x + 30, y + h / 2);
  ctx2d.restore();
}

/* ---------------- public API ---------------- */
function load(s) {
  spec = s;
  W = s.width;
  H = s.height;
  renderer.setSize(W, H, false);
  renderer.setPixelRatio(1);
  outCanvas.width = W;
  outCanvas.height = H;
  scene = new THREE.Scene();
  scene.background = new THREE.Color("#101010");
  camera = new THREE.PerspectiveCamera(38, W / H, 0.1, 100);

  const hemi = new THREE.HemisphereLight("#fff6e6", "#8a7a66", 1.25);
  scene.add(hemi);
  const key = new THREE.DirectionalLight("#ffe8c8", 1.7);
  key.position.set(2.5, 5, 4);
  scene.add(key);
  const fill = new THREE.DirectionalLight("#cfe4ff", 0.5);
  fill.position.set(-4, 3, 2);
  scene.add(fill);

  scene.add(buildSet(s.scene.set));
  chars = {};
  for (const p of s.scene.placements) {
    const c = s.shotList.characters.find((x) => x.id === p.characterId);
    const rig = buildCharacter(c);
    rig.root.position.set(p.position[0], p.position[1], p.position[2]);
    rig.root.rotation.y = (p.facingDeg * Math.PI) / 180;
    scene.add(rig.root);
    chars[c.id] = rig;
  }
  return { ok: true, characters: Object.keys(chars) };
}

function frame(t) {
  const sc = spec.scene;
  const dur = spec.timing.durationS;
  const ids = Object.keys(chars);
  ids.forEach((id, i) => {
    const rig = chars[id];
    rig.reset();
    applyIdle(rig, t, i * 1.7);
    // speaking line for this character
    let speaking = null;
    for (const line of spec.timing.lines) {
      if (line.characterId !== id) continue;
      const lt = t - line.startS;
      if (lt >= 0 && lt <= line.durationS) speaking = { line, lt };
    }
    // emotion: from the current/last line of this character
    let emotion = "neutral";
    for (const line of spec.timing.lines) if (line.characterId === id && t >= line.startS - 0.2) emotion = line.emotion;
    applyEmotion(rig, emotion, 1);
    if (speaking) {
      applyAction(rig, "talk", speaking.lt, 1, t);
      rig.mouthInner.scale.y = 0.05 + mouthOpen(speaking.line, speaking.lt) * 0.95;
    } else {
      // listeners look toward the speaker
      const current = spec.timing.lines.find((l) => t >= l.startS && t <= l.startS + l.durationS);
      if (current && chars[current.characterId]) {
        const other = chars[current.characterId];
        other.head.getWorldPosition(_v);
        const dx = _v.x - rig.root.position.x;
        const dz = _v.z - rig.root.position.z;
        const yaw = Math.atan2(dx, dz) - rig.root.rotation.y;
        rig.head.rotation.y += Math.max(-0.7, Math.min(0.7, yaw)) * 0.8;
      }
    }
    for (const a of sc.actions) {
      if (a.characterId !== id || a.anim === "talk") continue;
      const w = actionWeight(a, t, dur);
      if (w > 0) applyAction(rig, a.anim, t - a.atS, w, t);
    }
  });
  placeCamera(sc.camera, t, dur);
  renderer.render(scene, camera);
  ctx2d.clearRect(0, 0, W, H);
  ctx2d.drawImage(glCanvas, 0, 0, W, H);
  drawCaptions(t);
  drawOverlay(t);
  return outCanvas.toDataURL("image/jpeg", 0.93);
}

window.svm = { load, frame, version: 1 };
