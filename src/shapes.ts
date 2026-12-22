// The shapes the points can take. Every shape has the same number of points, in random order, so any
// shape can turn into any other. Colours carry a phase: light runs along the shape in that order.

import { hash2 } from "./engine";

export const POINTS = 64000;
export type Vec = [number, number, number];
export interface Points { pos: Float32Array; col: Float32Array }

const TAU = Math.PI * 2;
const STILL = -1;
const mix = (a: Vec, b: Vec, m: number): Vec => [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, a[2] + (b[2] - a[2]) * m];
const times = (c: Vec, k: number): Vec => [c[0] * k, c[1] * k, c[2] * k];

const ICE: Vec = [0.62, 0.82, 1];
const DEEP: Vec = [0.1, 0.2, 0.46];
const PAPER: Vec = [1, 0.95, 0.88];
const AMBER: Vec = [1, 0.6, 0.2];
const TEAL: Vec = [0.25, 0.85, 0.75];
const VIOLET: Vec = [0.62, 0.5, 1];
const CORAL: Vec = [1, 0.4, 0.32];
const LIME: Vec = [0.7, 0.92, 0.4];

type Rand = (k: number) => number;
type Put = (p: Vec, c: Vec, phase?: number) => void;

function build(seed: number, point: (r: Rand, put: Put) => void): Points {
  const pos = new Float32Array(POINTS * 3);
  const col = new Float32Array(POINTS * 4);
  for (let i = 0; i < POINTS; i++)
    point(
      (k) => hash2(i, k, seed),
      (p, c, phase = STILL) => {
        pos.set(p, i * 3);
        col.set([...c, phase], i * 4);
      },
    );
  return { pos, col };
}

function onSphere(a: number, b: number): Vec {
  const y = a * 2 - 1;
  const q = Math.sqrt(1 - y * y);
  return [q * Math.cos(b * TAU), y, q * Math.sin(b * TAU)];
}

/** A point on one of the 12 edges of a box. */
function onEdges(r: Rand, k: number, c: Vec, half: Vec): Vec {
  const axis = Math.floor(r(k) * 3);
  const p: Vec = [r(k + 1) < 0.5 ? -1 : 1, r(k + 2) < 0.5 ? -1 : 1, r(k + 3) < 0.5 ? -1 : 1];
  p[axis] = r(k + 4) * 2 - 1;
  return [c[0] + p[0] * half[0], c[1] + p[1] * half[1], c[2] + p[2] * half[2]];
}

// ---- 0: a cumulus cloud that rains ----------------------------------------------------------
const PUFFS: [number, number, number, number][] = [
  [0, 0.12, 0, 0.62], [0.52, 0.02, 0.12, 0.46], [-0.55, 0, 0.05, 0.48], [0.26, 0.42, -0.08, 0.42], [-0.26, 0.38, 0.1, 0.4],
  [1, -0.12, 0, 0.32], [-1.02, -0.12, 0.04, 0.34], [0.1, 0, 0.45, 0.42], [-0.1, 0, -0.45, 0.42], [1.3, -0.2, 0.02, 0.18], [-1.34, -0.2, 0, 0.2],
];
const WEIGHT = PUFFS.map((p) => p[3] ** 2).reduce<number[]>((a, w) => [...a, (a.at(-1) ?? 0) + w], []);

function cloud(): Points {
  return build(1, (r, put) => {
    if (r(0) < 0.07) {
      const id = Math.floor(r(1) * 90);
      const x = (hash2(id, 1, 5) - 0.5) * 2.2;
      const z = (hash2(id, 2, 5) - 0.5) * 0.7;
      const d = r(2);
      put([x, -0.3 - d * 0.95, z], times(ICE, 0.35 * (1 - d * 0.8)), d * 0.8 + hash2(id, 3, 5));
      return;
    }
    let best: Vec = [0, 0, 0];
    let normal: Vec = [0, 1, 0];
    // Try again when the point is buried inside a neighbouring puff.
    for (let t = 0; t < 6; t++) {
      const w = r(3 + t * 4) * WEIGHT.at(-1)!;
      const at = WEIGHT.findIndex((v) => v >= w);
      const [x, y, z, s] = PUFFS[at];
      normal = onSphere(r(4 + t * 4), r(5 + t * 4));
      const bump = 1 + 0.07 * Math.sin(normal[0] * 11 + at) * Math.sin(normal[1] * 9 + at * 2) + 0.05 * Math.sin(normal[2] * 17);
      const d = s * bump * (0.86 + 0.14 * r(6 + t * 4));
      best = [x + normal[0] * d, y + normal[1] * d, z + normal[2] * d];
      if (!PUFFS.some((p, i) => i !== at && Math.hypot(best[0] - p[0], best[1] - p[1], best[2] - p[2]) < p[3] * 0.84)) break;
    }
    if (best[1] < -0.24) best[1] = -0.24 + (best[1] + 0.24) * 0.3 + (r(40) - 0.5) * 0.1;
    const lit = Math.max(0, normal[0] * -0.42 + normal[1] * 0.82 + normal[2] * 0.4);
    put(best, times(lit < 0.5 ? mix(DEEP, ICE, lit * 2) : mix(ICE, PAPER, lit * 2 - 1), 0.1 + 1.03 * lit ** 1.4));
  });
}

// ---- 1: a landing zone: buildings on a grid, all wired to one hub ------------------------------
const PLOTS: { at: Vec; half: Vec; color: Vec }[] = [];
for (let i = -2; i <= 2; i++)
  for (let j = -2; j <= 2; j++) {
    if (!i && !j) continue;
    const h = 0.07 + 0.3 * hash2(i, j, 3) ** 2;
    PLOTS.push({ at: [i * 0.44, -0.3 + h, j * 0.44], half: [0.12, h, 0.12], color: i < -0.5 ? TEAL : i > 0.5 ? ICE : VIOLET });
  }

function landing(): Points {
  return build(2, (r, put) => {
    const u = r(0);
    if (u < 0.13) {
      const line = (Math.floor(r(1) * 11) - 5) * 0.22;
      const v = (r(2) * 2 - 1) * 1.1;
      put(r(3) < 0.5 ? [line, -0.3, v] : [v, -0.3, line], times(DEEP, 0.9));
    } else if (u < 0.24) put(onEdges(r, 1, [0, 0.05, 0], [0.14, 0.35, 0.14]), AMBER);
    else if (u < 0.3) put([(r(1) - 0.5) * 0.28, -0.3 + r(2) * 0.7, (r(3) - 0.5) * 0.28], times(AMBER, 0.35));
    else {
      const p = PLOTS[Math.floor(r(1) * PLOTS.length)];
      if (u < 0.52) {
        // Along x, then along z.
        const a = Math.abs(p.at[0]);
        const b = Math.abs(p.at[2]);
        const d = r(2) * (a + b);
        put([Math.sign(p.at[0]) * Math.min(d, a), -0.29, Math.sign(p.at[2]) * Math.max(0, d - a)], times(AMBER, 0.4), d * 0.55);
      } else if (u < 0.88) put(onEdges(r, 3, p.at, p.half), p.color);
      else put([p.at[0] + (r(3) - 0.5) * 0.24, -0.3 + r(4) * p.half[1] * 2, p.at[2] + (r(5) - 0.5) * 0.24], times(p.color, 0.3));
    }
  });
}

// ---- 2: a block made of smaller, identical blocks; a few are being slotted in -------------------
function library(): Points {
  return build(3, (r, put) => {
    const id = Math.floor(r(0) * 64);
    const c: Vec = [((id & 3) - 1.5) * 0.4, (((id >> 2) & 3) - 1.5) * 0.4, ((id >> 4) - 1.5) * 0.4];
    const fresh = hash2(id, 1, 8) < 0.17 && Math.max(Math.abs(c[0]), Math.abs(c[1]), Math.abs(c[2])) > 0.5;
    const out = fresh ? 1.42 : 1;
    const at: Vec = [c[0] * out, c[1] * out, c[2] * out];
    const p = r(6) < 0.86 ? onEdges(r, 1, at, [0.145, 0.145, 0.145]) : ([at[0] + (r(1) - 0.5) * 0.29, at[1] + (r(2) - 0.5) * 0.29, at[2] + (r(3) - 0.5) * 0.29] as Vec);
    put(p, times(fresh ? AMBER : mix(VIOLET, ICE, (c[1] + 0.6) / 1.2), fresh ? 1.3 : 0.62), (p[0] + p[1] + p[2]) * 0.28 + 1);
  });
}

// ---- 3: a pipeline: gates on a stream that ends in three environments ---------------------------
export const GATES = [-1.15, -0.6, -0.05, 0.5];
function pipeline(): Points {
  return build(4, (r, put) => {
    const u = r(0);
    if (u < 0.3) {
      const g = Math.floor(r(1) * GATES.length);
      const a = r(2) * TAU;
      const d = (r(3) < 0.6 ? 0.42 : 0.36) + 0.01 * r(4);
      put([GATES[g] + (r(5) - 0.5) * 0.05, d * Math.sin(a), d * Math.cos(a)], g === GATES.length - 1 ? AMBER : TEAL, a / TAU);
    } else if (u < 0.82) {
      const x = -1.7 + r(1) * 3.1;
      const lane = Math.floor(r(2) * 3);
      const split = Math.max(0, (x - 0.5) / 0.9);
      const s = split * split * (3 - 2 * split);
      const a = (lane / 3) * TAU + x * 5;
      const d = 0.15 * (1 - s) + 0.02 * r(3);
      put([x, d * Math.sin(a) + (lane - 1) * 0.5 * s, d * Math.cos(a)], times(mix(ICE, AMBER, s), 0.42), (x + 1.7) * 0.6 + Math.floor(r(4) * 5) * 0.2);
    } else {
      const lane = Math.floor(r(1) * 3) - 1;
      put(onEdges(r, 2, [1.56, lane * 0.5, 0], [0.15, 0.15, 0.15]), lane === 1 ? AMBER : ICE);
    }
  });
}

// ---- 4: a year of cost, one ridge per service -------------------------------------------------
const RIDGES = 30;
export function costAt(x: number, z: number): number {
  const wave = 0.5 + 0.5 * Math.sin(x * 9 + z * 4) * Math.sin(x * 3.1 - z * 6);
  return 0.62 * Math.exp(-((x - 0.35) ** 2) * 5 - (z + 0.1) ** 2 * 4) + 0.34 * Math.exp(-((x + 0.55) ** 2) * 9 - (z - 0.45) ** 2 * 7) + 0.09 * wave;
}
function cost(): Points {
  return build(5, (r, put) => {
    const z = (Math.floor(r(0) * RIDGES) / (RIDGES - 1)) * 2 - 1;
    const x = (r(1) * 2 - 1) * 1.25;
    const h = costAt(x, z);
    const hot = Math.min(1, h * 1.7);
    put([x, -0.32 + h, z * 0.95], times(hot < 0.4 ? mix(DEEP, TEAL, hot / 0.4) : mix(TEAL, AMBER, (hot - 0.4) / 0.6), 0.5 + 0.8 * hot), (x + 1.25) * 0.4);
  });
}

// ---- 5: shells around one small, bright core ----------------------------------------------------
function guard(): Points {
  return build(6, (r, put) => {
    const u = r(0);
    if (u < 0.1) return put(times(onSphere(r(1), r(2)), 0.15), AMBER);
    const s = u < 0.28 ? 0 : u < 0.56 ? 1 : 2;
    const radius = [0.42, 0.74, 1.08][s];
    const rings = [7, 9, 11][s];
    let a = r(2) * TAU;
    // Each shell is open on another side: there is a way in, but not a straight one.
    if (a % TAU < 1.1) a = 1.1 + r(3) * (TAU - 1.1);
    const lat = r(4) < 0.6 ? ((Math.floor(r(1) * rings) + 0.5) / rings - 0.5) * Math.PI * 0.94 : (r(1) - 0.5) * Math.PI * 0.94;
    if (r(4) >= 0.6) a = 1.1 + (Math.floor(r(5) * 13) / 12) * (TAU - 1.1);
    const turn = a + s * 2.1;
    put([radius * Math.cos(lat) * Math.cos(turn), radius * Math.sin(lat), radius * Math.cos(lat) * Math.sin(turn)], times([CORAL, VIOLET, ICE][s], [0.9, 0.62, 0.5][s]), a / TAU + s * 0.33);
  });
}

// ---- 6: one gateway, many tools ---------------------------------------------------------------
const TOOLS = Array.from({ length: 16 }, (_, i) => onSphere((i + 0.5) / 16, i * 0.381966));
export const tool = (i: number): Vec => TOOLS[i];
function gateway(): Points {
  return build(7, (r, put) => {
    const u = r(0);
    const i = Math.floor(r(1) * TOOLS.length);
    const t = TOOLS[i];
    if (u < 0.2) {
      const a = r(2) * TAU;
      const b = r(3) * TAU;
      const d = 0.27 + 0.05 * Math.cos(b);
      const p: Vec = [d * Math.cos(a), 0.05 * Math.sin(b), d * Math.sin(a)];
      put(r(4) < 0.5 ? p : [p[0], p[2], p[1]], AMBER, a / TAU);
    } else if (u < 0.68) {
      const s = 0.3 + 0.62 * r(2);
      const bow = Math.sin(((s - 0.3) / 0.62) * Math.PI) * 0.16;
      put([t[0] * s - t[2] * bow, t[1] * s + bow, t[2] * s + t[0] * bow], times(i % 3 ? LIME : ICE, 0.5), (i % 2 ? s : 1 - s) + i * 0.37 + 1);
    } else {
      const b = onSphere(r(2), r(3));
      put([t[0] + b[0] * 0.085, t[1] + b[1] * 0.085, t[2] + b[2] * 0.085], times(i % 3 ? LIME : ICE, 0.75));
    }
  });
}

export const SHAPES: (() => Points)[] = [cloud, landing, library, pipeline, cost, guard, gateway];
/** The colour each shape throws on the headlines. */
export const LIGHT: Vec[] = [ICE, TEAL, VIOLET, TEAL, AMBER, CORAL, LIME];
