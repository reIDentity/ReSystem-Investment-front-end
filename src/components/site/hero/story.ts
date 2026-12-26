// The scroll story: eight stops, each with a stretch of scroll where it holds still.
// Kept apart from the 3D engine so the page can follow the story before the engine has loaded.

export const STEPS = ["rest", "scene-0", "scene-1", "scene-2", "scene-3", "hundred", "sale", "one"] as const;
export type Step = (typeof STEPS)[number] | "between";
const HOLD = [[0, 0.02], [0.11, 0.165], [0.235, 0.29], [0.36, 0.415], [0.485, 0.54], [0.63, 0.685], [0.775, 0.83], [0.93, 1]];

/** Scroll progress (0..1) to a position between stops, such as 2.4. */
export function stopAt(p: number) {
  for (let k = 0; k < HOLD.length; k++) {
    if (p > HOLD[k][1]) continue;
    if (p >= HOLD[k][0]) return k;
    const from = HOLD[k - 1][1];
    return k - 1 + (p - from) / (HOLD[k][0] - from);
  }
  return HOLD.length - 1;
}

/** The caption to show, or "between" while the blocks are on the move. "hundred" is white, so it leaves before the blue behind it does. */
export function stepAt(p: number): Step {
  const s = stopAt(p);
  const k = Math.round(s);
  const reach = k === 5 && s > 5 ? 0.06 : 0.3;
  return Math.abs(s - k) < reach ? STEPS[k] : "between";
}
