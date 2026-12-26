// Everything in this product is made of blocks, and a project is always 100 of them.
// One block is therefore exactly 1% of a project, whichever symbol the blocks form.
//
// A shape is a list of [x, y, z] cells. x runs right, y runs up, z runs towards the viewer.
// Each list starts with the 20 blocks that carry the accent. If the platform reports another
// number on sale, that many blocks are taken from the start of the list.

export type Cell = readonly [x: number, y: number, z: number];
export type ShapeName = "arrow" | "key" | "dollar" | "shop" | "bank" | "solid";
export type ArtName = "scan" | "fund" | "buy" | "claim";
type Artwork = { cells: Cell[]; accent: number; yaw: number; pitch: number; by?: Cell };

/** Reads rows of text, top row first, as a wall of blocks `deep` blocks thick. */
function wall(rows: readonly string[], deep: number, mark = "#"): Cell[] {
  const cells: Cell[] = [];
  rows.forEach((row, r) => [...row].forEach((c, x) => {
    if (c === mark) for (let z = 0; z < deep; z++) cells.push([x, rows.length - 1 - r, z]);
  }));
  return cells;
}

/** Fills a box, both ends included. */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Cell[] {
  const cells: Cell[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) cells.push([x, y, z]);
  return cells;
}

/** Lists the outermost blocks first, so any number of them can move out along this axis without passing through the rest. */
const outermost = (axis: 0 | 1, cells: Cell[]) => [...cells].sort((p, q) => q[axis] - p[axis] || q[1] - p[1] || q[0] - p[0] || q[2] - p[2]);
const except = (cells: Cell[], gone: Cell[]) => cells.filter(c => !gone.some(g => g.every((n, i) => n === c[i])));

// The arrow from the reSystem logo: 13 pixels, each 2 x 2 x 2 blocks. That makes 104, so the hidden back of the tail gives up 4.
const ARROW = [
  "#####ooooo",
  "#####ooooo",
  "......####",
  "......####",
  "....##..##",
  "....##..##",
  "..##....##",
  "..##....##",
  "##......##",
  "##......##",
];
const arrow = [...wall(ARROW, 2, "o"), ...except(wall(ARROW, 2), [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]])];

// Identity: one key. The accent is its bit.
const KEY = [
  ".####.........",
  "######........",
  "##..#######ooo",
  "##..#######ooo",
  "######...##.oo",
  ".####.......oo",
];
const key = outermost(0, [...wall(KEY, 2, "o"), ...wall(KEY, 2)]);

// Payments: a dollar sign.
const DOLLAR = [
  "...##...",
  ".######.",
  "########",
  "##......",
  "#######.",
  ".#######",
  "......##",
  "########",
  ".######.",
  "...##...",
];
const dollar = wall(DOLLAR, 2);

// Merchants: a shop with an awning, a window and an open door.
const shop: Cell[] = [
  ...box(2, 3, 5, 5, 3, 3), ...box(0, 5, 3, 3, 4, 4), ...box(0, 5, 4, 4, 3, 3), ...box(0, 5, 4, 4, 2, 2),
  ...box(0, 5, 0, 3, 0, 0), ...box(0, 0, 0, 3, 1, 3), ...box(5, 5, 0, 3, 1, 3),
  ...box(1, 2, 0, 0, 3, 3), ...box(1, 4, 3, 3, 3, 3), ...box(0, 5, 4, 4, 0, 1),
  ...box(1, 4, 0, 0, 1, 2),
  ...box(0, 5, 0, 0, 4, 4),
];

// Infrastructure: a bank. The accent is its roof.
const bank = outermost(1, [
  ...box(1, 5, 5, 5, 2, 3), ...box(2, 4, 6, 6, 2, 3), ...box(3, 3, 7, 7, 2, 3), [0, 5, 3], [6, 5, 3],
  ...box(0, 6, 0, 0, 0, 3), ...box(0, 6, 4, 4, 0, 3),
  ...[0, 2, 4, 6].flatMap(x => [...box(x, x, 1, 3, 0, 0), ...box(x, x, 1, 3, 3, 3)]),
]);

// The project on its own: a solid of 5 x 4 x 5, listed slice by slice from the right. The accent is one whole side.
const solid = box(0, 4, 0, 3, 0, 4).sort((p, q) => q[0] - p[0] || p[1] - q[1] || q[2] - p[2]);

export const SHAPES: Record<ShapeName, Cell[]> = { arrow, key, dollar, shop, bank, solid };

/** The symbol for a project, chosen by its category. */
export type SymbolName = "key" | "bank" | "solid";
export const symbolOf = (category: string | null | undefined): SymbolName => (category === "Identity" ? "key" : category === "Finance" ? "bank" : "solid");

/** The way the accent moves out of a symbol, in blocks. */
export const DRAWER: Record<SymbolName, Cell> = { key: [2, 0, 0], bank: [0, 1, 0], solid: [2, 0, 0] };

// Small artworks for the four steps. `accent` counts the blocks at the start of the list that carry the accent.
const CODE = [
  "#####.#####",
  "#...#.#...#",
  "#.#.#.#.#.#",
  "#...#.#...#",
  "#####.#####",
  "......#.#..",
  "#####.##.#.",
  "#...#..#.##",
  "#.#.#.#.#..",
  "#...#..##.#",
  "#####.#..##",
];
const modules = CODE.flatMap((row, z) => [...row].flatMap((c, x): Cell[] => (c === "#" ? [[x, 1, z]] : [])));
const coin = box(1, 5, 2, 6, 2, 2).filter(([x, y]) => !(((x === 1 || x === 5) && (y === 2 || y === 6)) || (x === 3 && y === 4)));
const pointer = wall(["#####", "...##", "..#.#", ".#..#", "#...#"], 1).map(([x, y]): Cell => [x + 1, y + 1, 1]);

export const ART: Record<ArtName, Artwork> = {
  scan: { cells: [...modules, ...box(0, 10, 0, 0, 0, 10)], accent: modules.length, yaw: 38, pitch: 46 },
  fund: { cells: [...coin, ...except(box(0, 6, 0, 2, 0, 4), box(1, 5, 2, 2, 2, 2))], accent: coin.length, yaw: 30, pitch: 30 },
  buy: { cells: [[3, 3, 3], ...except(box(0, 3, 0, 3, 0, 3), [[3, 3, 3]])], accent: 1, yaw: 40, pitch: 29, by: [0, 1, 0] },
  claim: { cells: [...pointer, ...box(0, 6, 0, 0, 0, 2)], accent: pointer.length, yaw: 27, pitch: 25 },
};

/** Splits one block into its shares: 100 become 5 x 4 x 5, and any other number the most even box. */
export function shareBox(n: number): Cell {
  if (n === 10) return [5, 2, 1];
  let best: Cell = [n, 1, 1];
  let least = Infinity;
  for (let a = 1; a <= Math.min(n, 40); a++) {
    if (n % a) continue;
    for (let b = 1; b <= Math.min(n / a, a); b++) {
      if ((n / a) % b) continue;
      const c = n / a / b;
      const spread = Math.max(a, b, c) / Math.min(a, b, c) + (c > a ? 0.5 : 0) + (b > c ? 0.2 : 0);
      if (spread < least) { least = spread; best = [a, b, c]; }
    }
  }
  return best;
}

/** The cells of a box, lowest layer first, so a growing amount fills it from the ground up. */
export const cellsOf = ([a, b, c]: Cell) => box(0, a - 1, 0, b - 1, 0, c - 1).sort((p, q) => p[1] - q[1] || q[2] - p[2] || p[0] - q[0]);
