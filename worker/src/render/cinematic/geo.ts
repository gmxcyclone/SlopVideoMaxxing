import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { geoDistance, geoGraticule10, geoNaturalEarth1, geoOrthographic, geoPath, type GeoProjection } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { MapSpec } from "@svm/engine";

/**
 * World maps for fact videos, from Natural Earth borders (world-atlas, 1:50m).
 * Borders are today's: a historical empire is shown as the modern countries
 * its territory covered, which is how these videos usually draw it.
 */

const require = createRequire(import.meta.url);

interface World {
  countries: Feature<Geometry, { name: string }>[];
  land: Feature<Geometry> | FeatureCollection<Geometry>;
  borders: Geometry;
  byName: Map<string, Feature<Geometry, { name: string }>>;
}

let world: World | null = null;

function loadWorld(): World {
  if (world) return world;
  const topo = JSON.parse(readFileSync(require.resolve("world-atlas/countries-50m.json"), "utf8")) as Topology<{ countries: GeometryCollection<{ name: string }>; land: GeometryCollection }>;
  const countries = (feature(topo, topo.objects.countries) as FeatureCollection<Geometry, { name: string }>).features;
  const land = feature(topo, topo.objects.land) as FeatureCollection<Geometry>;
  const borders = mesh(topo, topo.objects.countries, (a, b) => a !== b);
  const byName = new Map<string, Feature<Geometry, { name: string }>>();
  for (const c of countries) byName.set(norm(c.properties.name), c);
  world = { countries, land, borders, byName };
  return world;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/** Common spellings → world-atlas names. */
const ALIASES: Record<string, string> = {
  usa: "United States of America",
  us: "United States of America",
  unitedstates: "United States of America",
  america: "United States of America",
  uk: "United Kingdom",
  britain: "United Kingdom",
  greatbritain: "United Kingdom",
  england: "United Kingdom",
  scotland: "United Kingdom",
  wales: "United Kingdom",
  russia: "Russia",
  drc: "Dem. Rep. Congo",
  democraticrepublicofthecongo: "Dem. Rep. Congo",
  congokinshasa: "Dem. Rep. Congo",
  republicofthecongo: "Congo",
  congobrazzaville: "Congo",
  southsudan: "S. Sudan",
  centralafricanrepublic: "Central African Rep.",
  ivorycoast: "Côte d'Ivoire",
  cotedivoire: "Côte d'Ivoire",
  dominicanrepublic: "Dominican Rep.",
  bosnia: "Bosnia and Herz.",
  bosniaandherzegovina: "Bosnia and Herz.",
  czechrepublic: "Czechia",
  equatorialguinea: "Eq. Guinea",
  westernsahara: "W. Sahara",
  falklandislands: "Falkland Is.",
  solomonislands: "Solomon Is.",
  eswatini: "eSwatini",
  swaziland: "eSwatini",
  burma: "Myanmar",
  northkorea: "North Korea",
  southkorea: "South Korea",
  holland: "Netherlands",
  macedonia: "North Macedonia",
  uae: "United Arab Emirates",
  easttimor: "Timor-Leste",
  persia: "Iran",
};

export function countryNames(): string[] {
  return loadWorld().countries.map((c) => c.properties.name).sort();
}

/** Resolves names to world-atlas features; unknown names are returned so callers can report them. */
export function resolveCountries(names: string[]): { found: Feature<Geometry, { name: string }>[]; unknown: string[] } {
  const w = loadWorld();
  const found: Feature<Geometry, { name: string }>[] = [];
  const unknown: string[] = [];
  for (const n of names) {
    const key = norm(n);
    const f = w.byName.get(key) ?? (ALIASES[key] ? w.byName.get(norm(ALIASES[key])) : undefined);
    if (f) {
      if (!found.includes(f)) found.push(f);
    } else unknown.push(n);
  }
  return { found, unknown };
}

export interface MapLayers {
  projection: "flat" | "globe";
  /** Globe radius in pixels (0 for flat maps). */
  radius: number;
  /** SVG path strings in frame pixels, drawn by the page with Path2D. */
  sphere: string;
  graticule: string;
  land: string;
  borders: string;
  highlights: Array<{ name: string; path: string }>;
  /** [lon, lat] → frame pixels. */
  project(lonLat: [number, number]): [number, number] | null;
}

/** Projects a map shot into a width × height frame, centred on spec.center at spec.zoom. */
export function mapLayers(spec: MapSpec, width: number, height: number): MapLayers {
  const w = loadWorld();
  const [lon, lat] = spec.center;
  let proj: GeoProjection;
  if (spec.projection === "globe") {
    // Tilted toward the centre point; at zoom 1 the globe spans 92% of the frame width.
    proj = geoOrthographic().rotate([-lon, -lat]).scale(width * 0.46 * spec.zoom).translate([width / 2, height / 2]).clipAngle(90).precision(0.3);
  } else {
    proj = geoNaturalEarth1().rotate([-lon, 0]).precision(0.3);
    proj.fitWidth(width * spec.zoom, { type: "Sphere" });
    const p = proj([lon, lat])!;
    const t = proj.translate();
    proj.translate([t[0] + width / 2 - p[0], t[1] + height / 2 - p[1]]);
  }
  const path = geoPath(proj);
  const { found } = resolveCountries(spec.highlight);
  const globe = spec.projection === "globe";
  return {
    projection: spec.projection,
    radius: globe ? proj.scale() : 0,
    sphere: path({ type: "Sphere" }) ?? "",
    graticule: path(geoGraticule10()) ?? "",
    land: path(w.land) ?? "",
    borders: path(w.borders) ?? "",
    highlights: found.map((f) => ({ name: f.properties.name, path: path(f) ?? "" })).filter((h) => h.path),
    // On a globe, points on the far side are hidden.
    project: (ll) => (globe && geoDistance(ll, [lon, lat]) > Math.PI / 2 - 0.05 ? null : (proj(ll) as [number, number] | null)),
  };
}
