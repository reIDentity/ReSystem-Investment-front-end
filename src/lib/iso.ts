// Draws block shapes as flat polygons, with the light worked out in advance.
// Each visible face gets one tone between 0 (shade) and 1 (lit): sky light, less what neighbours
// block, plus sunlight where nothing stands in the way. The stylesheet turns tones into colours.
import type { Cell } from "./blocks";

type Point = [x: number, y: number];
type Vector = readonly [number, number, number];
type Axis = "x" | "y" | "z";
export type Drawing = {
  /** Back to front, each with its visible faces. `i` is the block's place in the shape's list. */
  blocks: { i: number; faces: { k: Axis; d: string; tone: number }[] }[];
  shadow: string[];
  view: string;
  see: (cell: Vector) => Point;
};
export type DrawOptions = {
  yaw?: number;
  pitch?: number;
  /** How far each block is moved from its cell, in whole blocks. */
  apart?: (i: number, cell: Cell) => Cell | null | undefined;
  /** Draw the sides between neighbours too, so blocks can move on their own. */
  loose?: boolean;
  /** Frame the picture as if the blocks filled this box, so drawings of different sizes share one scale and one ground. */
  room?: Cell;
};

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vector): Vector => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
const at = (x: number, y: number, z: number) => ((x + 64) << 14) | ((y + 64) << 7) | (z + 64);

const SUN = unit([-0.62, 0.86, 0.5]);
const FACES: [Axis, Vector][] = [["y", [0, 1, 0]], ["z", [0, 0, 1]], ["x", [1, 0, 0]]];
const CORNERS: Record<Axis, Vector[]> = {
  x: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
  y: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]],
  z: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
};

// Evenly spread directions. They are fixed, so the server and the browser draw the same picture.
const RAYS = Array.from({ length: 96 }, (_, i): Vector => {
  const y = 1 - (2 * i + 1) / 96;
  const r = Math.sqrt(1 - y * y);
  const a = i * 2.399963;
  return [r * Math.cos(a), y, r * Math.sin(a)];
});

function hits(solid: ReadonlySet<number>, p: Vector, d: Vector, far: number): "ground" | "block" | null {
  for (let s = 0.12; s < far; s += 0.2) {
    const y = p[1] + d[1] * s;
    if (y < 0) return "ground";
    if (solid.has(at(Math.floor(p[0] + d[0] * s), Math.floor(y), Math.floor(p[2] + d[2] * s)))) return "block";
  }
  return null;
}

/** How much open sky a face sees, from 0 to 1. */
export function openness(solid: ReadonlySet<number>, c: Vector, n: Vector) {
  const p: Vector = [c[0] + 0.5 + n[0] * 0.52, c[1] + 0.5 + n[1] * 0.52, c[2] + 0.5 + n[2] * 0.52];
  let sum = 0;
  let all = 0;
  for (const d of RAYS) {
    const w = dot(d, n);
    if (w <= 0) continue;
    all += w;
    const hit = hits(solid, p, d, 5);
    sum += hit === "block" ? 0 : hit === "ground" ? w * 0.55 : w;
  }
  return sum / all;
}
export const solidOf = (cells: readonly Cell[]): ReadonlySet<number> => new Set(cells.map(c => at(...c)));

function sunlight(solid: ReadonlySet<number>, c: Vector, n: Vector) {
  const facing = dot(n, SUN);
  if (facing <= 0) return 0;
  let open = 0;
  const flat = n[0] ? 0 : n[1] ? 1 : 2;
  for (const u of [0.17, 0.5, 0.83]) for (const v of [0.17, 0.5, 0.83]) {
    const p: [number, number, number] = [0, 0, 0];
    let k = 0;
    for (let i = 0; i < 3; i++) p[i] = i === flat ? c[i] + 1.01 : c[i] + [u, v][k++];
    if (hits(solid, p, SUN, 14) !== "block") open++;
  }
  return (facing * open) / 9;
}

export function camera(yaw: number, pitch: number) {
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  return ([x, y, z]: Vector): Point => [x * cy - z * sy, -(-x * sy * sp + y * cp - z * cy * sp)];
}

function hull(points: Point[]) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const h: Point[] = [];
    for (const q of list) {
      while (h.length > 1) {
        const [a, b] = [h[h.length - 2], h[h.length - 1]];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...half(p), ...half([...p].reverse())];
}

const f = (n: number) => (Math.round(n * 1000) / 1000 || 0).toString().replace(/^(-?)0\./, "$1.");
/** The first corner, then the steps to the others. Faces of one kind are then written alike, so a page full of them stays small. */
const path = (points: Point[]) => points.map(([x, y], i) => (i ? `l${f(x - points[i - 1][0])} ${f(y - points[i - 1][1])}` : `M${f(x)} ${f(y)}`)).join("") + "z";

// Drawings repeat on every render. The limit keeps artwork made from changing data from piling up on the server.
const cache = new Map<string, Drawing>();
const CACHE_LIMIT = 160;

/** `id` names the cells and how they are moved, so the same picture is only worked out once. */
export function draw(id: string, cells: readonly Cell[], { yaw = 34, pitch = 27, apart, loose, room }: DrawOptions = {}): Drawing {
  const name = `${id}|${yaw}|${pitch}|${room ?? ""}`;
  const known = cache.get(name);
  if (known) return known;
  const placed = cells.map((c, i): Cell => { const by = apart?.(i, c); return by ? [c[0] + by[0], c[1] + by[1], c[2] + by[2]] : c; });
  const solid = solidOf(placed);
  const see = camera((yaw * Math.PI) / 180, (pitch * Math.PI) / 180);

  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const reach = (points: Point[]) => { for (const [x, y] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } };
  const grow = room ? () => {} : reach;
  if (room) reach([0, room[0]].flatMap(x => [0, room[1]].flatMap(y => [0, room[2]].map(z => see([x, y, z])))));
  const blocks = placed.map((c, i) => {
    const faces: Drawing["blocks"][number]["faces"] = [];
    for (const [k, n] of FACES) {
      const points = CORNERS[k].map(q => see([c[0] + q[0], c[1] + q[1], c[2] + q[2]]));
      grow(points);
      if (!loose && solid.has(at(c[0] + n[0], c[1] + n[1], c[2] + n[2]))) continue;
      const sky = openness(solid, c, n) * (k === "y" ? 0.46 : 0.34);
      faces.push({ k, d: path(points), tone: Math.round(Math.min(1, sky + sunlight(solid, c, n) * 0.72) * 100) / 100 });
    }
    return { i, cell: c, faces };
  });
  // Back to front.
  blocks.sort((a, b) => a.cell[0] - b.cell[0] || a.cell[2] - b.cell[2] || a.cell[1] - b.cell[1]);

  const fall = (p: Vector): Vector => [p[0] - (SUN[0] / SUN[1]) * p[1], 0, p[2] - (SUN[2] / SUN[1]) * p[1]];
  const shadow = placed.map(c => {
    const points: Point[] = [];
    for (const a of [0, 1]) for (const b of [0, 1]) for (const e of [0, 1]) points.push(see(fall([c[0] + a, c[1] + b, c[2] + e])));
    const h = hull(points);
    grow(h);
    return path(h);
  });

  const result: Drawing = { blocks: blocks.filter(b => b.faces.length).map(({ i, faces }) => ({ i, faces })), shadow, view: [x0 - 0.3, y0 - 0.3, x1 - x0 + 0.6, y1 - y0 + 0.6].map(f).join(" "), see };
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(name, result);
  return result;
}
