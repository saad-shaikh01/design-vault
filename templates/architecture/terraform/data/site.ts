import { asset, url } from "../../../../lib/model";
export const id = "ARC-001";
export const link = (path = "") => url(id, "/" + path);
export const img = (name: string) => asset(id, name);
export const walkFrames = Array.from({ length: 36 }, (_, i) =>
  img("walk/f" + String(i + 1).padStart(3, "0") + ".webp"),
);

export const projects = [
  {
    slug: "casa-aloe",
    name: "Casa Aloe",
    type: "Villa",
    place: "Dry Mediterranean hillside",
    image: "villa-hero.webp",
    alt: "Low limestone villa with a timber-screened upper room above a long pool in evening sun",
    line: "A glass living floor between a pool and a hill, with one quiet room above.",
  },
  {
    slug: "marlow-house",
    name: "Marlow House",
    type: "Residence",
    place: "Cool upland gravel plain",
    image: "res-hero.webp",
    alt: "Board-marked concrete house at dusk with warm light behind its glazing",
    line: "Board-marked concrete outside, oak inside, planned around the hour after sunset.",
  },
  {
    slug: "sarai",
    name: "Sarai",
    type: "Hospitality",
    place: "Warm desert edge",
    image: "sarai-hero.webp",
    alt: "Rammed-earth guest house with an arched colonnade beside a pool",
    line: "An arrival court for a small guest house, shaded by arches of rammed earth.",
  },
] as const;

export const materials = [
  { key: "travertine", name: "Banded travertine", role: "Terraces, floors, pool edge", feel: "Cool underfoot, veined, left unfilled outdoors", care: "Reseal wet areas every one to two years." },
  { key: "rammed", name: "Rammed earth", role: "Thick walls in hot, dry ground", feel: "Layered, slow to warm, slow to cool", care: "Needs deep eaves or a capping to keep rain off." },
  { key: "oak", name: "Oiled oak", role: "Joinery, ceilings, screens", feel: "Warm, quiet, marks with use", care: "Spot-oil where hands and chairs touch it." },
  { key: "concrete", name: "Board-marked concrete", role: "Structure left visible", feel: "Grain of the formwork printed into stone", care: "Sample pours are approved before the real one." },
  { key: "bronze", name: "Aged bronze", role: "Window frames, handles, rails", feel: "Darkens and softens where touched", care: "Waxed or left to age. Decide at the start." },
  { key: "char", name: "Charred timber", role: "Sun-facing screens and cladding", feel: "Matte, deep, textured like bark", care: "Surface renews with a light oil, not paint." },
] as const;

export type View = "arrival" | "pool" | "living" | "dining" | "hearth";
export const views: Record<View, { name: string; image: string; note: string; x: number; y: number; dir: number }> = {
  arrival: { name: "Arrival", image: "walk/f001.webp", note: "The house is first seen low against the hill, never from above.", x: -12, y: -18, dir: 58 },
  pool: { name: "Pool terrace", image: "villa-pool.webp", note: "Thirteen metres of water on the south side cools the air before it enters.", x: 7.8, y: -7.6, dir: 163 },
  living: { name: "Long room", image: "villa-living.webp", note: "One open floor. Furniture divides it, walls do not.", x: 7.4, y: 4, dir: 202 },
  dining: { name: "Table", image: "villa-dining.webp", note: "The table sits where the low sun reaches furthest in.", x: -7.6, y: 3.8, dir: -19 },
  hearth: { name: "Threshold", image: "walk/f036.webp", note: "From the back wall the pool reads as part of the room.", x: -1.4, y: 3.8, dir: -48 },
};

// Same keyframes as animations/studio.py so the plan marker matches the rendered camera.
export const path: [number, number][] = [[-18, -26], [-12, -19], [-4.5, -13], [-1.2, -8.6], [-1.1, -4.4], [-1.5, 0.2], [-1.4, 3.8]];
export function pose(t: number): [number, number] {
  const n = path.length - 1;
  const f = Math.min(t * n, n - 1e-6);
  const i = Math.floor(f);
  let u = f - i;
  u = u * u * (3 - 2 * u);
  return [path[i][0] + (path[i + 1][0] - path[i][0]) * u, path[i][1] + (path[i + 1][1] - path[i][1]) * u];
}
