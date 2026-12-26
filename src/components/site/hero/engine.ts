// The hero sculpture: 100 blocks that rebuild themselves into one symbol after another as the page scrolls.
// Everything on screen is worked out from one number, the position in the story, so it runs backwards too.
import {
  Color, DirectionalLight, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  NeutralToneMapping, OrthographicCamera, PCFShadowMap, PlaneGeometry, PMREMGenerator, Quaternion, Scene, ShadowMaterial, Vector3, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { SHAPES, cellsOf, shareBox, type Cell, type ShapeName } from "@/lib/blocks";
import { openness, solidOf } from "@/lib/iso";
import { stopAt } from "./story";

type Spot = [number, number, number];
type Box = [x0: number, y0: number, x1: number, y1: number];
type Slot = { x: number; y: number; w: number; h: number };
/** Where the page wants the sculpture, in pixels of the stage. */
export type StageLayout = { w: number; h: number; rest: Slot; figure: Slot };
export type Sculpture = { resize: () => void; scroll: (p: number, jump?: boolean) => void; show: (on: boolean) => void; destroy: () => void };
type Options = { layout: () => StageLayout; ground: HTMLElement; sale: number; sharesPerBlock: number };
type Hit = { at: Spot; side: number[] };

const RAD = Math.PI / 180;
const PITCH = 25 * RAD;
const ORDER: ShapeName[] = ["arrow", "key", "dollar", "shop", "bank", "solid"];
const YAW = [27, 28, 26, 33, 33, 40, 40, 38];
const SLIDE = 1.9; // how far the blocks on sale move out
const SIDES: Cell[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const random = (i: number) => { const n = Math.sin(i * 127.1 + 11.7) * 43758.5453; return n - Math.floor(n); };
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The block nearest the viewer: highest, and furthest to the front right. */
const nearest = (cells: readonly Cell[]) => cells.reduce((best, c, i) => (c[0] + c[1] + c[2] > cells[best][0] + cells[best][1] + cells[best][2] ? i : best), 0);

/** Centres a shape over the origin, standing on the floor. */
function place(cells: readonly Cell[]): Spot[] {
  const mid = [0, 2].map((k) => (Math.min(...cells.map((c) => c[k])) + Math.max(...cells.map((c) => c[k])) + 1) / 2);
  return cells.map(([x, y, z]) => [x + 0.5 - mid[0], y + 0.5, z + 0.5 - mid[1]]);
}

/** Pairs every block with a cell of the next shape so that no block travels further than it has to. */
function pair(from: Spot[], to: Spot[]) {
  const rank = (list: Spot[]) => list.map((_, i) => i).sort((a, b) => list[a][1] - list[b][1] || list[a][0] - list[b][0] || list[a][2] - list[b][2]);
  const [a, b] = [rank(from), rank(to)];
  const goal: number[] = [];
  a.forEach((i, n) => { goal[i] = b[n]; });
  const cost = (i: number, j: number) => far(from[i], to[j]) ** 2;
  for (let round = 0, moved = true; moved && round < 8; round++) {
    moved = false;
    for (let i = 0; i < from.length; i++) for (let j = i + 1; j < from.length; j++) {
      if (cost(i, goal[j]) + cost(j, goal[i]) < cost(i, goal[i]) + cost(j, goal[j]) - 1e-6) {
        [goal[i], goal[j]] = [goal[j], goal[i]];
        moved = true;
      }
    }
  }
  return goal;
}

/** The open sky each side of each block sees, 0 to 1. */
const shade = (cells: readonly Cell[]) => {
  const solid = solidOf(cells);
  return cells.map((c) => SIDES.map((n) => 0.18 + 0.82 * openness(solid, c, n)));
};

/** Blocks in one draw call, with their sky light passed along per block. */
function instances(geometry: InstanceType<typeof RoundedBoxGeometry>, n: number) {
  const material = new MeshStandardMaterial({ roughness: 0.52, metalness: 0 });
  material.onBeforeCompile = (s: { vertexShader: string; fragmentShader: string }) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 skyA;\nattribute vec3 skyB;\nvarying float vSky;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvec3 nn = normal * normal;\nvSky = dot(nn, mix(skyB, skyA, step(0.0, normal)));");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vSky;")
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= vSky;\nreflectedLight.indirectSpecular *= vSky;");
  };
  const mesh = new InstancedMesh(geometry, material, n);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const sky = ["skyA", "skyB"].map((name) => {
    const attribute = new InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3).setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const sent = () => [mesh.instanceMatrix, mesh.instanceColor, ...sky].forEach((a) => { a.needsUpdate = true; });
  return { mesh, a: sky[0].array as Float32Array, b: sky[1].array as Float32Array, sent };
}

export function createSculpture(canvas: HTMLCanvasElement, { layout, ground, sale, sharesPerBlock }: Options): Sculpture {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.62;
  room.dispose();
  pmrem.dispose();

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 240);
  camera.position.set(0, Math.sin(PITCH) * 100, Math.cos(PITCH) * 100);
  camera.lookAt(0, 0, 0);

  const sun = new DirectionalLight(0xffffff, 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(innerWidth < 900 ? 1536 : 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const SUN = new Vector3(-0.66, 0.92, 0.5).normalize();

  const floor = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new ShadowMaterial({ color: 0x04122b, opacity: 0.26 }));
  floor.receiveShadow = true;
  scene.add(floor);

  const body = new Group();
  scene.add(body);
  const blocks = instances(new RoundedBoxGeometry(0.974, 0.974, 0.974, 3, 0.045), 100);

  // One block, cut into its shares.
  const cut = sharesPerBlock > 1 && sharesPerBlock <= 1000;
  const [sa, sb, sc] = cut ? shareBox(sharesPerBlock) : [1, 1, 1];
  const shareCells = cellsOf([sa, sb, sc]);
  const thin = 1 / Math.max(sa, sb, sc);
  const shares = instances(new RoundedBoxGeometry(1 / sa - thin * 0.05, 1 / sb - thin * 0.05, 1 / sc - thin * 0.05, 2, thin * 0.07), shareCells.length);
  const mine = nearest(shareCells);
  body.add(blocks.mesh, shares.mesh);

  // Where every block sits in every shape. The last shape sets the numbering: blocks 0 to sale - 1 are the ones on sale.
  const cells = ORDER.map((name) => SHAPES[name]);
  const spots = cells.map(place);
  for (let k = ORDER.length - 2; k >= 0; k--) {
    const goal = pair(spots[k + 1], spots[k]);
    spots[k] = goal.map((j) => spots[k][j]);
    cells[k] = goal.map((j) => cells[k][j]);
  }
  const chosen = sale ? nearest(cells[5].slice(0, sale)) : 0;
  const apart = cells[5].map((c, i): Cell => (i < sale ? [c[0] + 2, c[1], c[2]] : c));
  const slid = spots[5].map((p, i): Spot => (i < sale ? [p[0] + SLIDE, p[1], p[2]] : p));
  const sky: number[][][] = [];
  const skyOf = (k: number) => (sky[k] ??= shade(k === 6 ? apart : cells[k]));
  const shareSky = shareCells.length <= 200 ? shade(shareCells) : null;
  const start = spots[5][chosen];
  const home: Spot = [start[0] + SLIDE + 1.6, 0.5, start[2]]; // where the chosen block comes to rest

  // The outline of each stop as the camera sees it, used to frame it.
  const outline = (points: readonly (readonly number[])[], half: number, yaw: number): Box => {
    const [s, c, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(PITCH), Math.cos(PITCH)];
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of points) for (let n = 0; n < 8; n++) {
      const [x, y, z] = [p[0] + (n & 1 ? half : -half), p[1] + (n & 2 ? half : -half), p[2] + (n & 4 ? half : -half)];
      const [u, v] = [x * c - z * s, y * cp - (x * s + z * c) * sp];
      box[0] = Math.min(box[0], u); box[1] = Math.min(box[1], v); box[2] = Math.max(box[2], u); box[3] = Math.max(box[3], v);
    }
    return box;
  };
  const frames = [...spots, slid, [home, [home[0], home[1] + 0.34, home[2]]]].map((points, k) => {
    const [x0, y0, x1, y1] = outline(points, k === 7 ? 0.56 : 0.5, YAW[k] * RAD);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  });

  const WHITE = new Color("#f3f3f0");
  const LOCKED = new Color("#d3d5d6"); // reserved blocks, once the page behind them is light
  const BLUE = new Color("#0088f5");
  const PALE = new Color("#b9d6fb");
  const color = new Color();
  const matrix = new Matrix4();
  const at = new Vector3();
  const size = new Vector3();
  const turn = new Quaternion();
  const axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];

  let box = layout();
  let goal = 0; // the stop the page has scrolled to
  let now = 0; // the stop on screen, which follows smoothly
  let intro = 0;
  let yaw = 0; // turned by hand
  let spin = 0;
  let lean = 0; // follows the mouse
  let leanTo = 0;
  let drag: { x: number; y: number; yaw: number } | null = null;
  let touched: Hit | null = null; // the block under the mouse
  let waves: (Hit & { force: number; start: number })[] = [];
  let view: { cx: number; cy: number; px: number; py: number; scale: number; angle: number } | null = null;
  let visible = false;
  let frame = 0;
  let last = 0;
  const push = new Float32Array(300);

  function draw(dt: number) {
    const s = now;
    const k = Math.min(6, Math.floor(s));
    const t = clamp(s - k);
    const e = inOut(t);
    const still = 1 - step(0.12, 0.3, Math.abs(s - Math.round(s))); // hands off while the blocks are moving
    const alone = k === 6 ? t : 0;
    let moving = false;

    // Framing
    const [A, B] = [frames[k], frames[k + 1]];
    const from = k === 0 ? box.rest : box.figure;
    const to = box.figure;
    const fit = (f: { w: number; h: number }, slot: Slot) => Math.min(slot.w / f.w, slot.h / f.h);
    const scale = Math.exp(mix(Math.log(fit(A, from)), Math.log(fit(B, to)), e));
    let [cx, cy] = [mix(A.x, B.x, e), mix(A.y, B.y, e)];
    if (alone) { // stay with the chosen block on its way out
      const go = inOut(step(0.02, 0.5, alone));
      const [x0, y0, x1, y1] = outline([[0, 1, 2].map((j) => mix(slid[chosen][j], home[j], go))], 0.5, mix(YAW[6], YAW[7], e) * RAD);
      const [hold, settle] = [step(0, 0.4, alone), step(0.45, 1, alone)];
      cx = mix(A.x, mix((x0 + x1) / 2, B.x, settle), hold);
      cy = mix(A.y, mix((y0 + y1) / 2, B.y, settle), hold);
    }
    const px = mix(from.x + from.w / 2, to.x + to.w / 2, e);
    const py = mix(from.y + from.h / 2, to.y + to.h / 2, e);
    camera.left = cx - px / scale;
    camera.right = cx + (box.w - px) / scale;
    camera.top = cy + py / scale;
    camera.bottom = cy - (box.h - py) / scale;
    camera.updateProjectionMatrix();

    const swing = k < 5 ? Math.sin(Math.PI * t) * (k % 2 ? 22 : -22) : 0;
    const angle = (mix(YAW[k], YAW[k + 1], e) + swing) * RAD + yaw + lean;
    body.rotation.y = -angle;
    view = { cx, cy, px, py, scale, angle };

    // The light follows the subject, so shadows stay sharp up close.
    const near = step(0.25, 0.9, alone);
    at.set(home[0], 0.5, home[2]).applyAxisAngle(axes[1], -angle).multiplyScalar(near);
    sun.target.position.copy(at);
    sun.position.copy(at).addScaledVector(SUN, 40);
    const reach = mix(11.5, 1.7, near);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 90 });
    sun.shadow.camera.updateProjectionMatrix();

    const skyA = skyOf(k > 5 ? 6 : k);
    const skyB = k > 5 ? skyA : skyOf(k + 1);
    const out = k < 5 ? 0 : k > 5 ? 1 : inOut(step(0.1, 0.95, t));
    const lit = k < 5 ? 0 : k > 5 ? 1 : step(0.55, 0.92, t);
    const time = performance.now() / 1000;
    waves = waves.filter((w) => time - w.start < 2.2);

    for (let i = 0; i < 100; i++) {
      const r = random(i);
      const a = spots[Math.min(k, 5)][i];
      let grow = 1;
      let u = 0;
      turn.identity();
      if (k < 5) {
        const b = spots[k + 1][i];
        const wait = 0.62 * clamp(a[0] / 14 + 0.5) + 0.38 * r;
        u = clamp(t * 1.75 - wait * 0.75);
        const v = inOut(u);
        const arc = Math.sin(Math.PI * u);
        at.set(mix(a[0], b[0], v), mix(a[1], b[1], v) + arc * (0.8 + r * 2.2), mix(a[2], b[2], v) + arc * (r - 0.4) * 3);
        // A cube looks the same after a quarter turn. Halfway, the turn is counted from the other side, so it always lands square.
        const quarter = (i % 3 ? 1 : 2) * (r > 0.5 ? 1 : -1) * Math.PI * 0.5;
        turn.setFromAxisAngle(axes[i % 3], quarter * v - (u >= 0.5 ? quarter : 0));
        grow = 1 - arc * 0.12;
      } else {
        at.set(a[0] + (i < sale ? SLIDE * out : 0), a[1], a[2]);
        if (alone && i === chosen) {
          at.lerp(size.set(home[0], home[1], home[2]), inOut(step(0.02, 0.5, alone)));
          grow = cut && alone > 0.52 ? 0 : 1;
        } else if (alone) {
          const wait = (1 - clamp(far(a, start) / 7)) * 0.22;
          const go = step(0.02 + wait, 0.24 + wait, alone);
          grow = 1 - go;
          at.y -= go * 0.6;
        }
      }

      // Falls into place on the first visit.
      if (intro < 1) {
        const v = clamp(intro * 1.9 - (a[1] / 10) * 0.55 - clamp(a[0] / 10 + 0.5) * 0.25 - r * 0.1);
        const land = 1 - (1 - v) ** 4;
        at.y += (1 - land) * (13 + r * 7);
        turn.setFromAxisAngle(axes[i % 3], (1 - land) * Math.PI * (r > 0.5 ? 1 : -1));
        grow *= step(0, 0.25, v);
      }

      // The hand: blocks near the mouse come forward, and a tap sends a wave through all of them.
      const nudge = [0, 0, 0];
      const add = (side: number[], f: number) => side.forEach((n, j) => { nudge[j] += n * f; });
      if (still && !alone) {
        if (touched) add(touched.side, 0.62 * Math.exp(-(far(a, touched.at) ** 2) * 0.9));
        for (const w of waves) add(w.side, w.force * Math.sin(Math.PI * clamp((time - w.start - far(a, w.at) * 0.075) / 0.6)) ** 2);
      }
      nudge.forEach((n, j) => {
        const was = push[i * 3 + j];
        push[i * 3 + j] = was + (n * still - was) * (1 - Math.exp(-dt * 16));
        if (Math.abs(push[i * 3 + j] - n * still) > 0.002) moving = true;
      });
      at.x += push[i * 3]; at.y += push[i * 3 + 1]; at.z += push[i * 3 + 2];

      blocks.mesh.setMatrixAt(i, matrix.compose(at, turn, size.setScalar(Math.max(1e-4, grow))));
      blocks.mesh.setColorAt(i, color.lerpColors(WHITE, i < sale ? BLUE : LOCKED, lit));

      for (let j = 0; j < 6; j++) {
        const [p, q] = [skyA[i][j], skyB[i][j]];
        const value = k < 5 ? (u < 0.5 ? mix(p, 1, step(0, 0.3, u)) : mix(1, q, step(0.68, 1, u)))
          : k === 5 ? mix(p, q, out)
          : mix(p, 1, step(0.05, 0.3, alone));
        (j < 3 ? blocks.a : blocks.b)[i * 3 + (j % 3)] = value;
      }
    }
    blocks.sent();

    // The chosen block, cut into shares. One of them lifts out.
    shares.mesh.visible = cut && alone > 0.52;
    if (shares.mesh.visible) {
      const open = 1 + 0.16 * inOut(step(0.52, 0.86, alone));
      const rise = inOut(step(0.72, 1, alone)) * 0.3;
      const fade = step(0.56, 0.86, alone);
      turn.identity();
      shareCells.forEach((c, i) => {
        at.set(home[0] + ((c[0] + 0.5) / sa - 0.5) * open, home[1] + ((c[1] + 0.5) / sb) * open - 0.5 + (i === mine ? rise : 0), home[2] + ((c[2] + 0.5) / sc - 0.5) * open);
        shares.mesh.setMatrixAt(i, matrix.compose(at, turn, size.setScalar(1)));
        shares.mesh.setColorAt(i, i === mine ? BLUE : color.lerpColors(BLUE, PALE, fade));
        if (shareSky) for (let j = 0; j < 6; j++) (j < 3 ? shares.a : shares.b)[i * 3 + (j % 3)] = mix(shareSky[i][j], 1, fade * 0.35);
      });
      shares.sent();
    }

    // The blue of the page folds up and disappears behind the blocks on sale.
    if (s <= 5) ground.style.clipPath = "none";
    else if (s >= 6) ground.style.clipPath = "inset(50%)";
    else {
      const [x0, y0, x1, y1] = outline(slid.slice(0, sale || 1).map((p) => [p[0] - SLIDE * (1 - out), p[1], p[2]]), 0.5, angle);
      const [mx, my] = [(x1 - x0) * 0.3, (y1 - y0) * 0.36];
      const X = (x: number) => px + (x - cx) * scale, Y = (y: number) => py - (y - cy) * scale;
      const f = inOut(step(0.2, 0.86, t));
      const inset = [Y(y1 - my), box.w - X(x1 - mx), box.h - Y(y0 + my), X(x0 + mx)];
      ground.style.clipPath = `inset(${inset.map((n) => `${Math.max(0, n * f).toFixed(1)}px`).join(" ")})`;
    }

    renderer.render(scene, camera);
    return moving;
  }

  function tick(ms: number) {
    frame = 0;
    const dt = Math.min(0.05, Math.max(0.001, (ms - last) / 1000));
    last = ms;
    const before = now;
    now += (goal - now) * (1 - Math.exp(-dt * 7.5));
    if (Math.abs(goal - now) < 0.0004) now = goal;
    if (intro < 1) intro = Math.min(1, intro + dt / 1.7);
    if (!drag) {
      spin += (-yaw * 26 - spin * 8.5) * dt;
      yaw += spin * dt;
      if (Math.abs(yaw) + Math.abs(spin) < 0.002) yaw = spin = 0;
    }
    lean += (leanTo - lean) * (1 - Math.exp(-dt * 5));
    if (Math.abs(leanTo - lean) < 0.0008) lean = leanTo;
    const pushing = draw(dt);
    if (now !== before || now !== goal || intro < 1 || drag || pushing || waves.length || yaw || lean !== leanTo) wake();
  }
  function wake() {
    if (frame || !visible) return;
    if (performance.now() - last > 100) last = performance.now() - 16;
    frame = requestAnimationFrame(tick);
  }

  /** The block under a point on the screen, and the side that was hit. */
  function pick(event: PointerEvent): Hit | null {
    const k = Math.round(now);
    if (!view || k > 6) return null;
    const r = canvas.getBoundingClientRect();
    const vx = view.cx + (event.clientX - r.left - view.px) / view.scale;
    const vy = view.cy - (event.clientY - r.top - view.py) / view.scale;
    // A ray from the camera, turned into the space of the blocks.
    const [sp, cp, sy, cy] = [Math.sin(PITCH), Math.cos(PITCH), Math.sin(view.angle), Math.cos(view.angle)];
    const local = ([x, y, z]: Spot): Spot => [x * cy + z * sy, y, z * cy - x * sy];
    const o = local([vx, vy * cp + 80 * sp, 80 * cp - vy * sp]);
    const d = local([0, -sp, -cp]);
    let best: (Hit & { enter: number }) | null = null;
    for (const p of k === 6 ? slid : spots[k]) {
      let [enter, leave, side] = [-Infinity, Infinity, 0];
      for (let j = 0; j < 3; j++) {
        const [a, b] = [(p[j] - 0.5 - o[j]) / d[j], (p[j] + 0.5 - o[j]) / d[j]];
        if (Math.min(a, b) > enter) { enter = Math.min(a, b); side = j; }
        leave = Math.min(leave, Math.max(a, b));
      }
      if (enter < leave && (!best || enter < best.enter)) best = { enter, at: p, side: [0, 1, 2].map((j) => (j === side ? -Math.sign(d[j]) : 0)) };
    }
    return best;
  }
  function wave(hit: Hit | null, force: number) {
    if (!hit) return;
    waves.push({ at: hit.at, side: hit.side, force, start: performance.now() / 1000 });
    wake();
  }

  const up = (e: PointerEvent) => {
    if (drag && e.type === "pointerup" && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) wave(pick(e), 0.85);
    drag = null;
    wake();
  };
  const events: Record<string, (e: PointerEvent) => void> = {
    pointerdown(e) {
      if (e.button) return;
      drag = { x: e.clientX, y: e.clientY, yaw };
      touched = null;
      canvas.setPointerCapture(e.pointerId);
    },
    pointermove(e) {
      if (drag) {
        spin = 0;
        yaw = drag.yaw - (e.clientX - drag.x) * 0.0085;
      } else if (e.pointerType === "mouse") {
        leanTo = -(e.clientX / innerWidth - 0.5) * 0.2;
        touched = pick(e);
        canvas.style.cursor = touched ? "grab" : "";
      }
      wake();
    },
    pointerup: up,
    pointercancel: up,
    pointerleave() { touched = null; leanTo = 0; wake(); },
  };
  for (const [name, f] of Object.entries(events)) canvas.addEventListener(name, f as EventListener);

  // Soon after it has settled at the top of the page, the sculpture takes a breath, to show that it can be touched.
  // Only one: nothing should keep moving by itself next to text people are reading, and it lets a phone rest.
  let breathed = false;
  const breath = setInterval(() => {
    if (breathed || !visible || document.hidden || now > 0.05 || intro < 1 || touched || drag || waves.length) return;
    breathed = true;
    wave({ at: spots[0][Math.floor(Math.random() * 100)], side: [0, 0, 1] }, 0.42);
  }, 2600);

  // Work out the light of later shapes in small steps, ahead of time.
  let next = 1;
  const ahead = setInterval(() => { if (next > 6) clearInterval(ahead); else skyOf(next++); }, 180);

  function resize() {
    box = layout();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(box.w, box.h, false);
    if (visible) draw(0.016);
    wake();
  }
  resize();

  return {
    resize,
    scroll(p, jump = false) {
      goal = stopAt(p);
      if (goal > 0.05) breathed = false;
      if (jump) { now = goal; if (goal > 0.2) intro = 1; }
      wake();
    },
    show(on) { visible = on; wake(); },
    destroy() {
      visible = false;
      cancelAnimationFrame(frame);
      clearInterval(breath);
      clearInterval(ahead);
      for (const [name, f] of Object.entries(events)) canvas.removeEventListener(name, f as EventListener);
      scene.environment.dispose();
      for (const m of [blocks.mesh, shares.mesh, floor]) { m.geometry.dispose(); m.material.dispose(); m.dispose?.(); }
      renderer.dispose();
    },
  };
}
