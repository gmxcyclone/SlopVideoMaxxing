import type { ArtSpec, CostTracker, LLMProvider } from "@svm/engine";

/**
 * Claude draws the icons, picture cards and full-screen scenes for map videos
 * as SVG: free, fast, and consistent in style. Each piece is one request; a
 * few run at once.
 */

const STYLE = `Recognisable first: every subject must be identifiable at a glance from its silhouette and defining features, drawn clearly and in proportion (an elephant: long curled trunk, large fan ears, tusks, thick wrinkled legs, a decorated howdah; a sailing ship: curved hull, three masts, billowing sails, rigging; a soldier: uniform, hat, musket). Use layered shapes and shading on the subject so it reads as solid, not as flat blobs.
Style: vivid, polished vector illustration like a top history YouTube channel or a modern museum poster: bold readable shapes, rich saturated colours with light and shadow (linear and radial gradients for volume and sky), a darker outline on the main subject, a strong silhouette, dramatic lighting (sunset, fire glow, stormy sky, lamplight) when it fits. People have simple but expressive faces and period-accurate clothing. Accurate to the period and place described.`;

const KIND_RULES: Record<ArtSpec["kind"], string> = {
  icon: `An ICON that stands on a map: one object or figure, seen from slightly above the front, centred, filling most of the canvas, standing on the bottom edge. Transparent background (no background rectangle). viewBox="0 0 512 512".`,
  card: `A PICTURE CARD: a small illustration (like an old photograph or painting of the moment) with ONE clear focal subject, simple background filling the whole canvas, uncluttered. viewBox="0 0 800 560".`,
  scene: `A FULL-SCREEN VERTICAL SCENE for a phone video, composed like a movie poster: ONE clear main subject (a person, a group of at most 4, a ship, a building) large and centred between 30% and 70% of the height, a simple background (sky gradient, a horizon, one or two background shapes) filling the canvas edge to edge. Keep the top 28% empty sky or wall (a headline sits there) and the bottom 25% plain ground, water or floor (captions sit there). Figures never overlap each other's faces; leave breathing room around the subject. Keep the BACKGROUND simple, but draw the MAIN SUBJECT in detail. No scattered small objects, no crowds of tiny figures. viewBox="0 0 1080 1920".`,
};

/** Size budget per kind: keeps drawings inside one response. */
const BUDGET: Record<ArtSpec["kind"], { shapes: number; kb: number; tokens: number }> = {
  icon: { shapes: 55, kb: 14, tokens: 14000 },
  card: { shapes: 60, kb: 16, tokens: 14000 },
  scene: { shapes: 85, kb: 24, tokens: 24000 },
};

/** Makes an SVG safe and drawable on a canvas: no scripts or external links, explicit width/height. */
export function cleanSvg(raw: string): string | null {
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < 0) return null;
  let svg = raw.slice(start, end + 6);
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/\son\w+="[^"]*"/gi, "").replace(/(?:xlink:)?href="(?!#)[^"]*"/gi, "");
  if (/<(image|foreignObject)\b/i.test(svg)) return null;
  const vb = svg.match(/viewBox="\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*"/);
  if (!vb) return null;
  // Canvas needs an intrinsic size; take it from the viewBox. Cards and scenes get
  // at least 1600 px of width so camera pushes stay sharp.
  const vw = Number(vb[1]), vh = Number(vb[2]);
  const k = vw >= 700 ? Math.max(1, 1600 / vw) : 1;
  svg = svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const a = attrs.replace(/\s(width|height)="[^"]*"/g, "");
    return `<svg${a} width="${Math.round(vw * k)}" height="${Math.round(vh * k)}">`;
  });
  if (!/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg.length > 120_000 ? null : svg;
}

async function drawOne(llm: LLMProvider, art: ArtSpec, cost: CostTracker): Promise<string> {
  const b = BUDGET[art.kind];
  const system = `You are an illustrator who draws in hand-written SVG. ${STYLE}\nRules: return only the SVG markup, starting with <svg and ending with </svg>. No text, letters or numbers in the drawing. No <image>, <foreignObject>, scripts, fonts or external links. Keep it compact: at most about ${b.shapes} shapes, whole-number coordinates, no comments, under ${b.kb} KB. Bold shapes read better on a phone than fine detail.`;
  const user = `${KIND_RULES[art.kind]}\nDraw: ${art.description}`;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const ask = attempt === 0 ? user : `${user}\n\nYour last drawing was too long or not valid SVG (${lastError}). Draw a much simpler version: at most ${Math.round(b.shapes / 2)} shapes.`;
    try {
      const text = await llm.completeText({ system, messages: [{ role: "user", content: ask }], maxTokens: b.tokens }, cost);
      const svg = cleanSvg(text);
      if (svg) return svg;
      lastError = "no usable <svg> with a viewBox";
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (!/output tokens|cut off/i.test(lastError)) throw e;
    }
  }
  throw new Error(`the artist step returned no usable SVG for "${art.id}": ${lastError}`);
}

/** Draws every art piece that has no SVG yet. Pieces that fail twice are reported, not faked. */
export async function drawArt(llm: LLMProvider, art: ArtSpec[], cost: CostTracker, concurrency = 4): Promise<{ art: ArtSpec[]; failed: string[] }> {
  const out = art.map((a) => ({ ...a }));
  const failed: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < out.length) {
      const a = out[next++];
      if (a.svg) continue;
      try {
        a.svg = await drawOne(llm, a, cost);
      } catch (e) {
        failed.push(`${a.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, out.length) }, worker));
  return { art: out, failed };
}
