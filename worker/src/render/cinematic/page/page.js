/*
 * Cinematic renderer page: 2D canvas, driven frame by frame by the worker
 * (window.svm.load(spec), then window.svm.frame(t) → JPEG data URL).
 *
 * Every shot is "content" (an image, a map, or a title card) seen through a
 * moving camera (zoom + focus point). Callout points live in content space,
 * so a label stays pinned to its object while the camera moves.
 */
(function () {
  const canvas = document.getElementById("c");
  const ctx = canvas.getContext("2d");
  let S = null; // loaded spec
  const imgs = new Map();
  const paths = new Map();

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  const smooth = (u) => u * u * (3 - 2 * u);
  const easeOutBack = (u) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
  };
  const path2d = (d) => {
    if (!paths.has(d)) paths.set(d, new Path2D(d));
    return paths.get(d);
  };

  function hashHue(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    // Golden-angle spread so ids that differ by one character get clearly different colours.
    return Math.round(((h >>> 0) % 997) * 137.508) % 360;
  }

  /* ---------- terrain texture: fractal value noise in earthy colours, made once ---------- */

  let terrain = null;

  function makeTerrainTexture() {
    const N = 512;
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d");
    const img = g.createImageData(N, N);
    let seed = 1234567;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const octave = (cells) => {
      const grid = [];
      for (let i = 0; i <= cells; i++) { grid.push([]); for (let j = 0; j <= cells; j++) grid[i].push(rand()); }
      // Wrap so the texture tiles without seams.
      for (let i = 0; i <= cells; i++) { grid[i][cells] = grid[i][0]; grid[cells][i] = grid[0][i]; }
      return (x, y) => {
        const fx = (x / N) * cells, fy = (y / N) * cells;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = smooth(fx - ix), ty = smooth(fy - iy);
        const a = lerp(grid[iy][ix], grid[iy][ix + 1], tx), b = lerp(grid[iy + 1][ix], grid[iy + 1][ix + 1], tx);
        return lerp(a, b, ty);
      };
    };
    const os = [octave(4), octave(8), octave(16), octave(48)];
    const ws = [0.45, 0.28, 0.17, 0.1];
    const dark = [52, 64, 38], mid = [92, 98, 60], dry = [128, 108, 74];
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let v = 0;
        for (let k = 0; k < 4; k++) v += os[k](x, y) * ws[k];
        const col = v < 0.5 ? dark.map((d, i) => lerp(d, mid[i], v / 0.5)) : mid.map((m, i) => lerp(m, dry[i], (v - 0.5) / 0.5));
        const o = (y * N + x) * 4;
        img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  async function load(spec) {
    S = spec;
    canvas.width = spec.width;
    canvas.height = spec.height;
    paths.clear();
    const jobs = [];
    for (const shot of spec.shots) {
      if (shot.imageUrl && !imgs.has(shot.imageUrl)) {
        const im = new Image();
        im.src = shot.imageUrl;
        imgs.set(shot.imageUrl, im);
        jobs.push(im.decode());
      }
    }
    for (const shot of spec.shots) {
      for (const url of [...(shot.icons || []).map((i) => i.art), shot.card && shot.card.art].filter(Boolean)) {
        if (imgs.has(url)) continue;
        const im = new Image();
        im.src = url;
        imgs.set(url, im);
        // A broken SVG is skipped rather than failing the render.
        jobs.push(im.decode().catch(() => imgs.delete(url)));
      }
    }
    await Promise.all(jobs);
    if (spec.mapTheme === "terrain" && !terrain) terrain = makeTerrainTexture();
    await document.fonts.ready;
    return { shots: spec.shots.length };
  }

  /* ---------- camera ---------- */

  /* ---------- AI clips: one JPEG per frame, loaded as the frame is drawn ---------- */

  const clipCache = new Map();
  let clipImage = null;

  /** Clip time for shot time t: starts at the shot's offset, then plays back and forth if it runs out. */
  function clipFrameIndex(shot, t) {
    const c = shot.clip;
    const len = c.frames / c.fps;
    const period = 2 * len;
    let x = (c.offsetS + Math.max(0, t - shot.startS)) % period;
    if (x > len) x = period - x;
    return clamp(Math.floor(x * c.fps), 0, c.frames - 1) + 1;
  }

  async function loadClipFrame(shot, t) {
    const url = shot.clip.base + clipFrameIndex(shot, t) + ".jpg";
    let im = clipCache.get(url);
    if (!im) {
      im = new Image();
      im.src = url;
      await im.decode();
      clipCache.set(url, im);
      if (clipCache.size > 12) clipCache.delete(clipCache.keys().next().value);
    }
    clipImage = im;
  }

  function shotImage(shot) {
    if (shot.clip && clipImage) return clipImage;
    return shot.imageUrl ? imgs.get(shot.imageUrl) : null;
  }

  function contentSize(shot) {
    const im = shot.kind === "image" || shot.kind === "art" ? shotImage(shot) : null;
    if (im) return [im.naturalWidth, im.naturalHeight];
    return [S.width, S.height];
  }

  /** Camera at time t: returns a function content(px) → screen(px), and the scale. */
  function camera(shot, t) {
    const W = S.width, H = S.height;
    const [cw, ch] = contentSize(shot);
    const dur = Math.max(0.01, shot.endS - shot.startS);
    const lin = clamp((t - shot.startS) / dur, 0, 1);
    const u = 0.5 * lin + 0.5 * smooth(lin);
    let z0 = shot.zoom, z1 = shot.zoomEnd;
    let [fx, fy] = shot.focus;
    let fx0 = fx, fy0 = fy, fx1 = fx, fy1 = fy;
    // AI clips already move, so the camera only drifts a little on top of them.
    const PAN = shot.clip ? 0.035 : 0.09;
    const PUSH = shot.clip ? 0.06 : 0.16;
    switch (shot.motion) {
      case "push_in": if (z1 == null) z1 = z0 + PUSH; break;
      case "pull_out": if (z1 == null) { z1 = z0; z0 = z0 + PUSH; } break;
      case "pan_left": z0 = Math.max(z0, 1.22); z1 = z1 ?? z0; fx0 = fx + PAN; fx1 = fx - PAN; break;
      case "pan_right": z0 = Math.max(z0, 1.22); z1 = z1 ?? z0; fx0 = fx - PAN; fx1 = fx + PAN; break;
      case "pan_up": z0 = Math.max(z0, 1.22); z1 = z1 ?? z0; fy0 = fy + PAN; fy1 = fy - PAN; break;
      case "pan_down": z0 = Math.max(z0, 1.22); z1 = z1 ?? z0; fy0 = fy - PAN; fy1 = fy + PAN; break;
    }
    let z = lerp(z0, z1 ?? z0, u);
    // Punch on every cut except the very first shot: a quick 7% zoom that settles in 0.18 s.
    if (!shot.first) {
      const p = clamp((t - shot.startS) / 0.18, 0, 1);
      z *= 1 + 0.07 * (1 - smooth(p));
    }
    const s = Math.max(W / cw, H / ch) * z;
    const halfW = W / (2 * s), halfH = H / (2 * s);
    const cx = clamp(lerp(fx0, fx1, u) * cw, Math.min(halfW, cw / 2), Math.max(cw - halfW, cw / 2));
    const cy = clamp(lerp(fy0, fy1, u) * ch, Math.min(halfH, ch / 2), Math.max(ch - halfH, ch / 2));
    return { s, cw, ch, toScreen: (px, py) => [W / 2 + (px - cx) * s, H / 2 + (py - cy) * s], apply: () => ctx.setTransform(s, 0, 0, s, W / 2 - cx * s, H / 2 - cy * s) };
  }

  /* ---------- content ---------- */

  function drawImage(shot, cam) {
    cam.apply();
    const im = shotImage(shot);
    if (im) {
      ctx.drawImage(im, 0, 0);
    } else {
      drawPlaceholder(shot, cam.cw, cam.ch);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawPlaceholder(shot, w, h) {
    const hue = hashHue(shot.imageId || shot.prompt || "x");
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, `hsl(${hue},35%,32%)`);
    g.addColorStop(1, `hsl(${(hue + 50) % 360},35%,14%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Grid so camera motion is visible.
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 90) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 90) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PLACEHOLDER IMAGE", w / 2, h * 0.2);
    ctx.font = "38px Arial, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    wrap(shot.prompt || "", w * 0.8).slice(0, 12).forEach((ln, i) => ctx.fillText(ln, w / 2, h * 0.27 + i * 50));
  }

  function wrap(text, maxW) {
    const out = [];
    let cur = "";
    for (const word of text.split(/\s+/)) {
      const next = cur ? cur + " " + word : word;
      if (ctx.measureText(next).width > maxW && cur) { out.push(cur); cur = word; } else cur = next;
    }
    if (cur) out.push(cur);
    return out;
  }

  /** A journey line that draws itself across the first ~60% of the shot, with an arrowhead at its tip. */
  function drawRoute(pts, shot, t, lw) {
    const dur = Math.max(0.01, shot.endS - shot.startS);
    const p = smooth(clamp((t - shot.startS - 0.15) / Math.max(0.6, dur * 0.6), 0, 1));
    if (p <= 0) return;
    // Smooth the polyline into a gentle curve: bow each leg sideways a little.
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const mx = (x0 + x1) / 2 - (y1 - y0) * 0.18, my = (y0 + y1) / 2 + (x1 - x0) * 0.18;
      for (let k = 0; k <= 24; k++) {
        const u = k / 24;
        segs.push([(1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * mx + u * u * x1, (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * my + u * u * y1]);
      }
    }
    let total = 0;
    const len = [0];
    for (let i = 1; i < segs.length; i++) len.push((total += Math.hypot(segs[i][0] - segs[i - 1][0], segs[i][1] - segs[i - 1][1])));
    const upTo = total * p;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const trace = (width, color, dash) => {
      ctx.beginPath();
      ctx.setLineDash(dash.map((d) => d * lw));
      ctx.lineWidth = width * lw;
      ctx.strokeStyle = color;
      ctx.moveTo(segs[0][0], segs[0][1]);
      for (let i = 1; i < segs.length && len[i - 1] < upTo; i++) {
        const over = len[i] - upTo;
        if (over > 0) {
          const f = 1 - over / Math.max(1e-6, len[i] - len[i - 1]);
          ctx.lineTo(segs[i - 1][0] + (segs[i][0] - segs[i - 1][0]) * f, segs[i - 1][1] + (segs[i][1] - segs[i - 1][1]) * f);
        } else ctx.lineTo(segs[i][0], segs[i][1]);
      }
      ctx.stroke();
    };
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 10 * lw;
    trace(14, "rgba(0,0,0,0.35)", []);
    ctx.shadowColor = "transparent";
    trace(8, "#ffd23f", [26, 16]);
    // Arrowhead at the tip, pointing along the line.
    let i = 1;
    while (i < segs.length - 1 && len[i] < upTo) i++;
    const a = segs[i - 1], b = segs[i];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const f = clamp((upTo - len[i - 1]) / Math.max(1e-6, len[i] - len[i - 1]), 0, 1);
    const tx = a[0] + (b[0] - a[0]) * f, ty = a[1] + (b[1] - a[1]) * f;
    ctx.setLineDash([]);
    ctx.translate(tx, ty);
    ctx.rotate(ang);
    ctx.scale(lw, lw);
    ctx.beginPath();
    ctx.moveTo(26, 0); ctx.lineTo(-16, -20); ctx.lineTo(-8, 0); ctx.lineTo(-16, 20); ctx.closePath();
    ctx.fillStyle = "#ffd23f";
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 3;
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function drawMap(shot, cam, t) {
    const m = shot.map;
    const W = S.width, H = S.height;
    const globe = m.projection === "globe";
    const terrainTheme = S.mapTheme === "terrain";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (terrainTheme && !globe) {
      const sea = ctx.createLinearGradient(0, 0, 0, H);
      sea.addColorStop(0, "#0b3440");
      sea.addColorStop(0.5, "#11505c");
      sea.addColorStop(1, "#0a2f3a");
      ctx.fillStyle = sea;
      ctx.fillRect(0, 0, W, H);
    } else if (globe) {
      // Space behind the globe, with a soft atmosphere glow.
      const bg = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H / 2, H * 0.75);
      bg.addColorStop(0, "#14233a");
      bg.addColorStop(1, "#03060c");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
    } else {
      // Flat maps fill the whole frame with ocean, so a vertical frame has no empty bands.
      const sea = ctx.createLinearGradient(0, 0, 0, H);
      sea.addColorStop(0, "#123552");
      sea.addColorStop(0.5, "#1d4b6e");
      sea.addColorStop(1, "#123552");
      ctx.fillStyle = sea;
      ctx.fillRect(0, 0, W, H);
    }
    cam.apply();
    const lw = 1 / cam.s;
    if (globe) {
      const cx = W / 2, cy = H / 2, r = m.radius;
      const glow = ctx.createRadialGradient(cx, cy, r * 0.95, cx, cy, r * 1.12);
      glow.addColorStop(0, "rgba(110,180,255,0.45)");
      glow.addColorStop(1, "rgba(110,180,255,0)");
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(cx, cy, r * 1.12, 0, Math.PI * 2); ctx.fill();
      const sea = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
      sea.addColorStop(0, "#2a6a96");
      sea.addColorStop(1, "#0f2d47");
      ctx.fillStyle = sea;
      ctx.fill(path2d(m.sphere));
    }
    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1.5 * lw;
    ctx.stroke(path2d(m.graticule));
    if (terrainTheme && terrain) {
      // Earthy land: the noise texture moves with the map, plus a faint bright shoreline.
      const pat = ctx.createPattern(terrain, "repeat");
      pat.setTransform(new DOMMatrix().scale(1.6));
      ctx.fillStyle = pat;
      ctx.fill(path2d(m.land));
      ctx.strokeStyle = "rgba(220,235,220,0.18)";
      ctx.lineWidth = 2.5 * lw;
      ctx.stroke(path2d(m.land));
    } else {
      ctx.fillStyle = "#d9ccb0";
      ctx.fill(path2d(m.land));
    }
    // Highlights fill in one after another over the first 70% of the shot.
    const n = m.highlights.length;
    const dur = Math.max(0.01, shot.endS - shot.startS);
    m.highlights.forEach((h, i) => {
      const at = shot.startS + (m.reveal && n > 1 ? (i / n) * dur * 0.7 : 0) + 0.1;
      const a = clamp((t - at) / 0.25, 0, 1);
      if (a <= 0) return;
      const flash = 1 - clamp((t - at) / 0.4, 0, 1);
      ctx.globalAlpha = a * (terrainTheme ? 0.62 : 1);
      ctx.fillStyle = m.color;
      ctx.fill(path2d(h.path));
      if (terrainTheme) {
        // Glowing outline around each region.
        ctx.globalAlpha = a;
        ctx.save();
        ctx.shadowColor = "rgba(255,80,60,0.9)";
        ctx.shadowBlur = 22;
        ctx.strokeStyle = "#ff6b5b";
        ctx.lineWidth = 3 * lw;
        ctx.stroke(path2d(h.path));
        ctx.restore();
      }
      if (flash > 0) {
        ctx.globalAlpha = flash * 0.5;
        ctx.fillStyle = "#ffe9a8";
        ctx.fill(path2d(h.path));
      }
      ctx.globalAlpha = 1;
    });
    ctx.strokeStyle = terrainTheme ? "rgba(0,0,0,0.35)" : "rgba(60,45,30,0.55)";
    ctx.lineWidth = 1.2 * lw;
    ctx.stroke(path2d(m.borders));
    if (m.route && m.route.length > 1) drawRoute(m.route, shot, t, lw);
    if (globe) {
      // Shade the night side so the globe reads as a sphere.
      const cx = W / 2, cy = H / 2, r = m.radius;
      const shade = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.45, r * 0.2, cx, cy, r * 1.02);
      shade.addColorStop(0, "rgba(255,255,255,0.08)");
      shade.addColorStop(0.6, "rgba(0,0,0,0)");
      shade.addColorStop(1, "rgba(0,0,0,0.45)");
      ctx.fillStyle = shade;
      ctx.fill(path2d(m.sphere));
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawTitle(shot, t) {
    const W = S.width, H = S.height;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#141a24");
    g.addColorStop(1, "#05070a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const p = clamp((t - shot.startS) / 0.3, 0, 1);
    const sc = 0.6 + 0.4 * easeOutBack(p) + 0.04 * clamp((t - shot.startS) / Math.max(0.01, shot.endS - shot.startS), 0, 1);
    ctx.save();
    ctx.translate(W / 2, H * 0.45);
    ctx.scale(sc, sc);
    let size = 190;
    ctx.font = `900 ${size}px ${S.font}`;
    while (ctx.measureText(shot.title).width > W * 0.86 && size > 60) {
      size -= 8;
      ctx.font = `900 ${size}px ${S.font}`;
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.14;
    ctx.strokeStyle = "#000";
    ctx.strokeText(shot.title, 0, 0);
    ctx.fillStyle = "#ffd21f";
    ctx.fillText(shot.title, 0, 0);
    ctx.restore();
  }

  /* ---------- overlays ---------- */

  function drawCallouts(shot, cam, t) {
    const W = S.width, H = S.height;
    for (const c of shot.callouts) {
      const age = t - c.startS;
      if (age < 0) continue;
      const [px, py] = cam.toScreen(c.x * cam.cw, c.y * cam.ch);
      if (px < -50 || px > W + 50 || py < -50 || py > H + 50) continue;
      if (c.style === "place") {
        // A place name under the headline block would be covered: skip it.
        if (py < hudBottom(shot) + 70) continue;
        // An icon standing on the same spot covers the space above it: put the name under its base.
        const below = (shot.icons || []).some((ic) => {
          if (t < ic.startS) return false;
          const [ix, iy] = cam.toScreen(ic.x * cam.cw, ic.y * cam.ch);
          return Math.abs(ix - px) < ic.size * W * 0.6 && iy - py > -40 && iy - py < ic.size * W;
        });
        drawPlaceLabel(c, px, below ? py + 110 : py, age);
        continue;
      }
      const above = py > H * 0.3;
      const lineLen = 230;
      const fontPx = 74;
      // Below the headline block when there is one, so labels never sit on top of it.
      const top = hudBottom(shot) + 30 + fontPx;
      const ly = clamp(above ? py - lineLen : py + lineLen, top, H * 0.66);
      ctx.font = `900 ${fontPx}px ${S.font}`;
      const tw = ctx.measureText(c.text).width;
      // Keep labels out of the platform UI: bottom 20% and right 12% of the frame.
      const lx = clamp(px, tw / 2 + 36, W * 0.88 - tw / 2);
      const pLine = clamp(age / 0.22, 0, 1);
      const pText = clamp((age - 0.08) / 0.25, 0, 1);
      // dot
      const r = 13 * easeOutBack(clamp(age / 0.18, 0, 1));
      ctx.beginPath();
      ctx.arc(px, py, Math.max(0, r), 0, Math.PI * 2);
      ctx.fillStyle = c.color;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      // leader line, drawn from the dot toward the label
      const ex = lerp(px, lx, pLine), ey = lerp(py, above ? ly + fontPx * 0.15 : ly - 12, pLine);
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
      if (pText <= 0) continue;
      const sc = easeOutBack(pText);
      ctx.save();
      ctx.translate(lx, above ? ly : ly);
      ctx.scale(sc, sc);
      ctx.textAlign = "center";
      ctx.textBaseline = above ? "alphabetic" : "hanging";
      ctx.lineJoin = "round";
      ctx.lineWidth = 16;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText(c.text, 0, 0);
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#1a1a1a";
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      ctx.restore();
    }
  }

  const OVERLAY_FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
  const HEAVY_FONT = "'Arial Black', 'Segoe UI Black', Impact, sans-serif";

  /** "B U R S A": spaced capitals sitting on the place, with a thin rule under them. */
  function drawPlaceLabel(c, px, py, age) {
    const W = S.width;
    const p = clamp(age / 0.35, 0, 1);
    const text = c.text.toUpperCase();
    ctx.save();
    ctx.globalAlpha = smooth(p);
    ctx.font = `700 60px ${OVERLAY_FONT}`;
    ctx.letterSpacing = "10px";
    const tw = ctx.measureText(text).width;
    const x = clamp(px, tw / 2 + 40, W * 0.88 - tw / 2);
    const y = py - 18 + (1 - smooth(p)) * 16;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.shadowColor = "rgba(0,0,0,0.75)";
    ctx.shadowBlur = 16;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, x + 5, y);
    ctx.fillRect(x - tw * 0.42 * smooth(p), y + 16, tw * 0.84 * smooth(p), 4);
    ctx.restore();
  }

  /** Big headline near the top ("4 SWAPS"), optional rule and dark badge under it ("THE KEBAB SKEWER"). */
  function drawHeadline(shot, t) {
    const h = shot.headline;
    if (!h) return;
    const W = S.width, H = S.height;
    const p = clamp((t - shot.startS) / 0.3, 0, 1);
    const text = h.text.toUpperCase();
    let size = 150;
    ctx.save();
    ctx.font = `900 ${size}px ${HEAVY_FONT}`;
    while (ctx.measureText(text).width > W * 0.84 && size > 60) {
      size -= 6;
      ctx.font = `900 ${size}px ${HEAVY_FONT}`;
    }
    const y = H * 0.15;
    ctx.translate(W / 2, y);
    const sc = 0.7 + 0.3 * easeOutBack(p);
    ctx.scale(sc, sc);
    ctx.globalAlpha = clamp(p * 3, 0, 1);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.lineWidth = size * 0.08;
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.strokeText(text, 0, 0);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, 0, 0);
    if (h.sub) {
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.fillRect(-tw * 0.45, size * 0.62, tw * 0.9, 4);
      const sub = h.sub.toUpperCase();
      ctx.font = `800 36px ${OVERLAY_FONT}`;
      ctx.letterSpacing = "3px";
      const sw = ctx.measureText(sub).width + 56;
      const by = size * 0.62 + 26;
      ctx.beginPath();
      ctx.roundRect(-sw / 2, by, sw, 58, 12);
      ctx.fillStyle = "#151515";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#d8b25a";
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(sub, 0, by + 31);
    }
    ctx.restore();
  }

  /** Numbered yellow tiles, the current one large ("1 2 3"). */
  /** Bottom edge of the headline block (headline, badge, step tiles): nothing else is drawn above it. */
  function hudBottom(shot) {
    const H = S.height;
    if (shot.steps) return (shot.headline ? H * 0.15 + (shot.headline.sub ? 300 : 150) : H * 0.14) + 75;
    if (shot.headline) return H * 0.15 + (shot.headline.sub ? 230 : 90);
    return H * 0.05;
  }

  function drawSteps(shot, t) {
    const st = shot.steps;
    if (!st) return;
    const W = S.width, H = S.height;
    const size = 92, gap = 22;
    const total = st.total;
    const y = shot.headline ? H * 0.15 + (shot.headline.sub ? 300 : 150) : H * 0.14;
    const widths = Array.from({ length: total }, (_, i) => (i + 1 === st.current ? size * 1.35 : size));
    const full = widths.reduce((a, b) => a + b, 0) + gap * (total - 1);
    let x = W / 2 - full / 2;
    for (let i = 0; i < total; i++) {
      const w = widths[i];
      const p = clamp((t - shot.startS - i * 0.06) / 0.25, 0, 1);
      if (p <= 0) { x += w + gap; continue; }
      const active = i + 1 === st.current;
      ctx.save();
      ctx.translate(x + w / 2, y);
      ctx.scale(easeOutBack(p), easeOutBack(p));
      ctx.globalAlpha = i + 1 > st.current ? 0.45 : 1;
      const g = ctx.createLinearGradient(0, -w / 2, 0, w / 2);
      g.addColorStop(0, "#ffd84a");
      g.addColorStop(1, "#e6a800");
      ctx.shadowColor = "rgba(0,0,0,0.5)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 5;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -w / 2, w, w, w * 0.16);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "#2a1d00";
      ctx.font = `900 ${Math.round(w * 0.62)}px ${HEAVY_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), 0, w * 0.04);
      if (active) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
      ctx.restore();
      x += w + gap;
    }
  }

  /** Drawn icons standing on a point, bobbing gently over a ring shadow. */
  function drawIcons(shot, cam, t) {
    const W = S.width;
    for (const ic of shot.icons || []) {
      const im = imgs.get(ic.art);
      if (!im) continue;
      const age = t - ic.startS;
      if (age < 0) continue;
      const [px, py] = cam ? cam.toScreen(ic.x * cam.cw, ic.y * cam.ch) : [ic.x * S.width, ic.y * S.height];
      const w = ic.size * W;
      const h = w * (im.naturalHeight / Math.max(1, im.naturalWidth));
      // An icon reaching up into the headline block would collide with it.
      if (py - h * 0.8 < hudBottom(shot)) continue;
      const p = easeOutBack(clamp(age / 0.3, 0, 1));
      const bob = Math.sin(t * 2.4) * 7;
      ctx.save();
      // ring shadow on the ground
      ctx.beginPath();
      ctx.ellipse(px, py, w * 0.34 * p, w * 0.09 * p, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.stroke();
      ctx.translate(px, py - 10 + bob);
      ctx.scale(p, p);
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 10;
      ctx.drawImage(im, -w / 2, -h, w, h);
      ctx.restore();
    }
  }

  /** A drawn picture in a white frame, tilted, sliding in near the top. */
  function drawCard(shot, t) {
    const c = shot.card;
    if (!c) return;
    const im = imgs.get(c.art);
    if (!im) return;
    const age = t - c.startS;
    if (age < 0) return;
    const W = S.width, H = S.height;
    const p = smooth(clamp(age / 0.35, 0, 1));
    const w = W * 0.56;
    const h = w * (im.naturalHeight / Math.max(1, im.naturalWidth));
    const top = hudBottom(shot) + 40;
    const pad = 16;
    ctx.save();
    ctx.globalAlpha = p;
    ctx.translate(W / 2, top + h / 2 + pad - (1 - p) * 60);
    ctx.rotate((-3 * Math.PI) / 180);
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = "#f4f1ea";
    ctx.fillRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2);
    ctx.shadowColor = "transparent";
    ctx.drawImage(im, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  function drawCaption(t) {
    const cs = S.captionStyle;
    const words = S.words;
    if (!words.length) return;
    // Current group: words are grouped wordsPerScreen at a time; a group holds until the next starts.
    const per = Math.max(1, cs.wordsPerScreen);
    let gi = -1;
    for (let i = 0; i < words.length; i += per) if (words[i].startS <= t) gi = i;
    if (gi < 0) return;
    const group = words.slice(gi, gi + per);
    const last = group[group.length - 1];
    const nextStart = words[gi + per] ? words[gi + per].startS : Infinity;
    if (t > Math.min(nextStart, last.endS + 0.5)) return;
    let text = group.map((w) => w.text).join(" ");
    if (cs.uppercase) text = text.toUpperCase();
    const W = S.width, H = S.height;
    const y = cs.position === "upper" ? H * 0.2 : cs.position === "center" ? H * 0.5 : H * 0.74;
    let size = cs.sizePx;
    const weight = cs.weight || 900;
    ctx.font = `${weight} ${size}px ${S.font}`;
    while (ctx.measureText(text).width > W * 0.88 && size > 40) {
      size -= 4;
      ctx.font = `${weight} ${size}px ${S.font}`;
    }
    const pop = clamp((t - group[0].startS) / 0.09, 0, 1);
    const sc = 1.12 - 0.12 * smooth(pop);
    ctx.save();
    ctx.translate(W / 2, y);
    ctx.scale(sc, sc);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.lineWidth = cs.strokePx * 2;
    ctx.strokeStyle = cs.strokeColor;
    ctx.strokeText(text, 0, 0);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = cs.color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  function drawVignette() {
    const W = S.width, H = S.height;
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.38)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  async function frame(t) {
    const W = S.width, H = S.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    let shot = S.shots[0];
    for (const s of S.shots) if (s.startS <= t + 1e-6) shot = s;
    if (shot.clip) await loadClipFrame(shot, t);
    if (shot.kind === "title") {
      drawTitle(shot, t);
      drawIcons(shot, null, t);
    } else {
      const cam = camera(shot, t);
      if (shot.kind === "map") drawMap(shot, cam, t);
      else drawImage(shot, cam);
      drawVignette();
      // Icons first so place names stay readable on top of them.
      drawIcons(shot, cam, t);
      drawCallouts(shot, cam, t);
    }
    drawCard(shot, t);
    drawHeadline(shot, t);
    drawSteps(shot, t);
    drawCaption(t);
    return canvas.toDataURL("image/jpeg", 0.9);
  }

  window.svm = { load, frame };
})();
