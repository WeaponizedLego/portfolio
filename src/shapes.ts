// The shapes the points can take. Every shape has the same number of points, in random order, so any
// shape can turn into any other. Colours carry a phase: light runs along the shape in that order.

import { hash2 } from "./engine";

export const POINTS = 64000;
export type Vec = [number, number, number];
export interface Points { pos: Float32Array; col: Float32Array }

const TAU = Math.PI * 2;
const STILL = -1;
const mix = (a: Vec, b: Vec, m: number): Vec => [a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m, a[2] + (b[2] - a[2]) * m];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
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

// ---- 7: an iceberg: a small tip above the water, most of it below ----------------------------------
export const WATER = 0.3;
const BERG = Array.from({ length: 11 }, (_, j) => {
  const y = 0.86 - j * 0.2;
  const wide = y > WATER ? (0.9 - y) * 0.62 : 0.86 * Math.sqrt(Math.max(0, 1 - ((y - 0.02) / 1.22) ** 2));
  return Array.from({ length: 10 }, (_, i): Vec => {
    const a = ((i + (j % 2) * 0.5) / 10) * TAU;
    const d = wide * (0.72 + 0.5 * hash2(i, j, 14));
    return [d * Math.cos(a), y + 0.09 * (hash2(i, j, 15) - 0.5), d * Math.sin(a)];
  });
});
function iceberg(): Points {
  return build(8, (r, put) => {
    if (r(0) < 0.2) {
      // The water: rings that open out from the ice.
      const d = 0.42 + (Math.floor(r(1) * 12) / 11) * 1.25;
      const a = r(2) * TAU;
      return put([d * Math.cos(a), WATER + 0.02 * Math.sin(d * 16), d * Math.sin(a)], times(TEAL, 0.75 * (1.5 - d * 0.7)), d * 0.6);
    }
    const j = Math.min(9, Math.floor(r(3) ** 0.85 * 10));
    const i = Math.floor(r(4) * 10);
    const up = r(5) < 0.5;
    const odd = j % 2;
    const [A, B, C]: Vec[] = up
      ? [BERG[j][i], BERG[j][(i + 1) % 10], BERG[j + 1][(i + odd) % 10]]
      : [BERG[j + 1][i], BERG[j + 1][(i + 1) % 10], BERG[j][(i + 1 - odd) % 10]];
    // On an edge of the facet, or somewhere inside it.
    let u = r(6), v = r(7);
    const edge = r(8) < 0.5;
    if (edge) v = 0;
    else if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const p = [0, 1, 2].map((k) => A[k] + (B[k] - A[k]) * v + (C[k] - A[k]) * u) as Vec;
    const facet = 0.3 + 0.7 * hash2(i + (up ? 20 : 0), j, 16);
    const depth = clamp01((WATER - p[1]) / 1.4);
    const c = p[1] > WATER ? PAPER : mix(ICE, DEEP, depth * 0.9);
    put(p, times(c, (edge ? 1.15 : 0.5 * facet) * (p[1] > WATER ? 1.25 : 1)));
  });
}

// ---- 8: request and answer: two strands, joined step by step --------------------------------------------
export const strand = (y: number, s: number): Vec => [0.46 * Math.cos(y * 3.6 + s * Math.PI), y, 0.46 * Math.sin(y * 3.6 + s * Math.PI)];
function helix(): Points {
  return build(9, (r, put) => {
    const u = r(0);
    const side = r(1) < 0.5 ? 0 : 1;
    const color = side ? AMBER : ICE;
    if (u < 0.55) {
      const y = (r(2) * 2 - 1) * 1.35;
      const p = strand(y, side);
      const b = onSphere(r(3), r(4));
      // The request runs down, the answer runs up.
      put([p[0] + b[0] * 0.05, p[1] + b[1] * 0.05, p[2] + b[2] * 0.05], times(color, 0.85), (side ? y : -y) * 0.5 + 2);
    } else {
      const y = ((Math.floor(r(2) * 22) + 0.5) / 11 - 1) * 1.32;
      const a = strand(y, 0), b = strand(y, 1);
      const s = r(3);
      if (u < 0.85) put(mix(a, b, s), times(s < 0.5 ? ICE : AMBER, 0.42));
      else {
        const n = onSphere(r(4), r(5));
        const p = side ? b : a;
        put([p[0] + n[0] * 0.095, p[1] + n[1] * 0.095, p[2] + n[2] * 0.095], times(color, 1.1));
      }
    }
  });
}

// ---- 9: ripples: one source, everybody hears it ----------------------------------------------------------
const LISTENERS = Array.from({ length: 13 }, (_, i): Vec => {
  const a = i * 2.39996 + 0.4;
  const d = 0.55 + 0.75 * Math.sqrt((i + 0.5) / 13);
  return [d * Math.cos(a), 0.12 + 0.3 * hash2(i, 2, 17), d * Math.sin(a)];
});
export const listener = (i: number): Vec => LISTENERS[i];
function ripples(): Points {
  return build(10, (r, put) => {
    const u = r(0);
    if (u < 0.66) {
      const d = 0.08 + (Math.floor(Math.sqrt(r(1)) * 24) / 23) * 1.4;
      const a = r(2) * TAU;
      const fade = 1.1 - d * 0.5;
      put([d * Math.cos(a), -0.25 + 0.13 * Math.cos(d * 15) * fade, d * Math.sin(a)], times(mix(TEAL, DEEP, clamp01(d / 1.5)), 0.95 * fade), d * 0.55);
    } else if (u < 0.76) {
      const s = r(1);
      const w = 0.045 * (1 - s) + 0.008;
      put([w * Math.cos(r(2) * TAU), -0.2 + s * 0.95, w * Math.sin(r(2) * TAU)], AMBER, 1 - s);
    } else if (u < 0.81) {
      const b = onSphere(r(1), r(2));
      put([b[0] * 0.09, 0.78 + b[1] * 0.09, b[2] * 0.09], times(AMBER, 1.2));
    } else {
      const p = LISTENERS[Math.floor(r(1) * 13)];
      const b = onSphere(r(2), r(3));
      if (r(4) < 0.68) put([p[0] + b[0] * 0.065, p[1] + b[1] * 0.065, p[2] + b[2] * 0.065], times(ICE, 0.9), Math.hypot(p[0], p[2]) * 0.55);
      else put([p[0], -0.25 + r(5) * (p[1] + 0.25), p[2]], times(ICE, 0.35));
    }
  });
}

// ---- 10: two databases and what flows between them ----------------------------------------------------------
function databases(): Points {
  return build(11, (r, put) => {
    const u = r(0);
    if (u < 0.3) {
      // Records on their way, in five arcs.
      const s = r(1);
      const lane = Math.floor(r(2) * 5) - 2;
      const b = onSphere(r(3), r(4));
      const h = Math.sin(s * Math.PI);
      return put([-0.62 + s * 1.24 + b[0] * 0.02, 0.38 + h * (0.42 + lane * 0.07) + b[1] * 0.02, lane * 0.16 * (0.5 + h) + b[2] * 0.02], times(mix(ICE, AMBER, s), 0.7), s * 0.8 + lane * 0.21 + 1);
    }
    const right = r(1) < 0.5;
    const x = right ? 0.82 : -0.82;
    const color = right ? AMBER : VIOLET;
    const disk = Math.floor(r(2) * 4);
    const y = -0.55 + disk * 0.24;
    const a = r(3) * TAU;
    const k = r(4);
    if (k < 0.5) put([x + 0.44 * Math.cos(a), y + (r(5) < 0.5 ? 0 : 0.17), 0.44 * Math.sin(a)], color);
    else if (k < 0.8) put([x + 0.44 * Math.cos((Math.floor(r(5) * 24) / 24) * TAU), y + r(6) * 0.17, 0.44 * Math.sin((Math.floor(r(5) * 24) / 24) * TAU)], times(color, 0.55), y + 1);
    else {
      const d = 0.44 * Math.sqrt(r(5));
      put([x + d * Math.cos(a), 0.34, d * Math.sin(a)], times(color, 0.45));
    }
  });
}

// ---- 11: a crowd; the new version reaches a few, then more, then all ------------------------------------------
const CROWD = 15;
function crowd(): Points {
  return build(12, (r, put) => {
    const i = Math.floor(r(0) * CROWD), j = Math.floor(r(1) * CROWD);
    const x = (i / (CROWD - 1) - 0.5) * 2.5, z = (j / (CROWD - 1) - 0.5) * 2.5;
    const d = Math.hypot(x - 0.35, z - 0.2) + (hash2(i, j, 19) - 0.5) * 0.3;
    const on = d < 0.78;
    const h = on ? 0.3 - d * 0.16 : 0;
    const phase = d * 0.42;
    const k = r(2);
    if (k < 0.62) {
      const b = onSphere(r(3), r(4));
      put([x + b[0] * 0.05, h + 0.02 + b[1] * 0.05, z + b[2] * 0.05], times(on ? AMBER : ICE, on ? 1.1 : 0.42), phase);
    } else {
      const a = r(3) * TAU;
      const y = r(4);
      const w = 0.03 + 0.03 * (1 - y);
      put([x + w * Math.cos(a), -0.24 + y * (h + 0.2), z + w * Math.sin(a)], times(on ? AMBER : DEEP, on ? 0.45 : 0.8), phase);
    }
  });
}

// ---- 12: a funnel: tangled lines go in, tidy rows come out ----------------------------------------------------
function funnel(): Points {
  return build(13, (r, put) => {
    const u = r(0);
    if (u < 0.42) {
      const id = Math.floor(r(1) * 46);
      const s = r(2);
      const a = hash2(id, 1, 23) * TAU + s * (2 + 5 * hash2(id, 2, 23));
      const y = 1.15 - s * 1.1;
      const d = 0.06 + (y - 0.05) ** 1.5 * (0.55 + 0.35 * hash2(id, 3, 23));
      const wild = 0.12 * (1 - s) * Math.sin(s * 40 + id);
      put([(d + wild) * Math.cos(a), y + wild, (d + wild) * Math.sin(a)], times(mix(CORAL, LIME, s), 0.55), s * 0.8 + hash2(id, 4, 23));
    } else if (u < 0.62) {
      const y = 0.05 + (Math.floor(r(1) * 7) / 6) * 0.98;
      const a = r(2) * TAU;
      const d = 0.09 + (y - 0.05) ** 1.5 * 0.92;
      put([d * Math.cos(a), y, d * Math.sin(a)], times(ICE, 0.6), a / TAU);
    } else if (u < 0.68) put([0.03 * Math.cos(r(1) * TAU), 0.05 - r(2) * 0.3, 0.03 * Math.sin(r(1) * TAU)], LIME, r(2) * 0.3 + 0.8);
    else {
      const row = Math.floor(r(1) * 6);
      const w = 0.8 - row * 0.1;
      const p = onEdges(r, 2, [-0.8 + w, -0.32 - row * 0.15, 0], [w, 0.045, 0.2]);
      put(p, times(row === 0 ? AMBER : LIME, 0.95 - row * 0.07), (p[0] + 0.8) * 0.3 + row * 0.12);
    }
  });
}

// ---- 13: seven small worlds around one core, one for each project --------------------------------------------
const GOLD: Vec = [1, 0.78, 0.36];
const orbit = (radius: number, a: number): Vec => [radius * Math.cos(a), radius * 0.16 * Math.sin(a + radius * 3), radius * Math.sin(a)];
export const WORLDS = [
  { name: "weeve", radius: 0.42, angle: 0.6, size: 0.09, color: TEAL },
  { name: "kestrel", radius: 0.6, angle: 2.9, size: 0.12, color: CORAL },
  { name: "claude-view", radius: 0.78, angle: 5, size: 0.11, color: LIME },
  { name: "mage-defender", radius: 0.96, angle: 1.3, size: 0.13, color: AMBER },
  { name: "shardbox", radius: 1.14, angle: 3.6, size: 0.13, color: VIOLET },
  { name: "hunters-ui", radius: 1.32, angle: 5.6, size: 0.16, color: GOLD },
  { name: "milky-way", radius: 1.5, angle: 2.2, size: 0.13, color: ICE },
].map((w) => ({ ...w, at: orbit(w.radius, w.angle) }));
function worlds(): Points {
  return build(14, (r, put) => {
    const u = r(0);
    const w = WORLDS[Math.floor(r(1) * WORLDS.length)];
    if (u < 0.14) put(times(onSphere(r(2), r(3)), 0.2), times(AMBER, 1.1));
    else if (u < 0.52) {
      const a = r(2) * TAU;
      const p = orbit(w.radius + (r(3) - 0.5) * 0.014, a);
      put(p, times(w.color, 0.42), a / TAU + w.radius);
    } else {
      // Bands of latitude, so each world reads as a ball.
      const b = r(4) < 0.6 ? onSphere((Math.floor(r(2) * 8) + 0.5) / 8, r(3)) : onSphere(r(2), r(3));
      put([w.at[0] + b[0] * w.size, w.at[1] + b[1] * w.size, w.at[2] + b[2] * w.size], times(w.color, 0.55 + 0.45 * Math.max(0, b[1])));
    }
  });
}

// ---- 14: cloth: every app is a thread, held together by the ones that cross them ---------------------------------
const THREADS = 13;
function cloth(): Points {
  const gap = 2 / (THREADS - 1);
  return build(15, (r, put) => {
    const i = Math.floor(r(1) * THREADS);
    const at = i * gap - 1;
    const warp = r(0) < 0.5;
    const s = r(2) * 2.5 - 1.25; // the ends hang loose
    const over = Math.cos((s + 1) / gap * Math.PI + i * Math.PI) * (warp ? 1 : -1);
    const b = onSphere(r(3), r(4));
    const x = warp ? at : s, z = warp ? s : at;
    const drape = 0.13 * Math.sin(x * 2.1 + 0.6) * Math.cos(z * 1.7);
    const color = warp ? [TEAL, ICE, VIOLET, LIME, CORAL][i % 5] : AMBER;
    put([x + b[0] * 0.032, drape + over * 0.04 + b[1] * 0.032, z + b[2] * 0.032], times(color, 0.6 + 0.4 * over), s * 0.4 + hash2(i, warp ? 1 : 2, 25));
  });
}

// ---- 15: a wall of photos, with one taken down to look at ------------------------------------------------------------
const FRAMES: [number, number] = [9, 6];
/** A small landscape: sky, a sun and a ridge. (u, v) is -1..1 across the photo; `id` makes each one different. */
function photo(u: number, v: number, id: number): Vec {
  const warm = hash2(id, 1, 31);
  const ridge = -0.25 + 0.35 * Math.sin(u * 2.3 + id * 1.7) + 0.16 * Math.sin(u * 6.1 + id);
  if (v < ridge) return times(mix(DEEP, TEAL, hash2(id, 2, 31)), 0.55 + 0.35 * (v + 1));
  if (Math.hypot(u - hash2(id, 3, 31) + 0.5, (v - 0.45) * 0.7) < 0.2) return times(PAPER, 1.3);
  return times(mix(warm < 0.5 ? AMBER : ICE, warm < 0.5 ? CORAL : VIOLET, clamp01((v + 0.4) / 1.4)), 0.5);
}
function photos(): Points {
  return build(19, (r, put) => {
    const u = r(3) * 2 - 1, v = r(4) * 2 - 1;
    const rim = r(5);
    const x = rim < 0.15 ? Math.sign(u) : u, y = rim >= 0.15 && rim < 0.35 ? Math.sign(v) : v;
    if (r(0) < 0.24) {
      const c = rim < 0.35 ? times(PAPER, 1.15) : times(photo(u, v, 4), 1.15);
      return put([0.3 + x * 0.54, -0.1 + y * 0.38, 0.75], c);
    }
    const i = Math.floor(r(1) * FRAMES[0]), j = Math.floor(r(2) * FRAMES[1]);
    const id = i * FRAMES[1] + j + 10;
    // The wall bends around whoever stands in front of it.
    const a = ((i + x * 0.36 + 0.5) / FRAMES[0] - 0.5) * 1.75;
    const c = rim < 0.35 ? times(ICE, 0.8) : times(photo(u, v, id), 0.7);
    put([1.75 * Math.sin(a), (j + y * 0.35 - (FRAMES[1] - 1) / 2) * 0.34, 1.35 - 1.75 * Math.cos(a)], c, i * 0.07 + j * 0.03);
  });
}

// ---- 16: agents on the left, their tools in the middle, the files they touch on the right -----------------------------
const AGENTS = Array.from({ length: 6 }, (_, i): Vec => [-1.05 + (i % 2 ? 0.17 : -0.17), 0.58 - Math.floor(i / 2) * 0.58, 0]);
const KIT = Array.from({ length: 5 }, (_, i): Vec => [0, 0.68 - i * 0.34, 0]);
const FILES = Array.from({ length: 10 }, (_, i): Vec => [0.95 + (i % 3 ? 0.13 : 0), 0.74 - i * 0.165, 0]);
function agents(): Points {
  return build(20, (r, put) => {
    const u = r(0);
    const deep = (r(9) - 0.5) * 0.06;
    if (u < 0.4) {
      // A call flies from an agent, through a tool, to a file.
      const id = Math.floor(r(1) * 20);
      const from = AGENTS[id % 6], via = KIT[Math.floor(hash2(id, 1, 33) * 5)], to = FILES[Math.floor(hash2(id, 2, 33) * 10)];
      const s = r(2) * 2;
      const [p, q, k] = s < 1 ? [from, via, s] : [via, to, s - 1];
      const e = k * k * (3 - 2 * k);
      const bow = Math.sin(k * Math.PI) * 0.3 * (hash2(id, 3, 33) - 0.5) * 2;
      put([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * e, bow + deep * 0.4], times(id % 9 ? mix(LIME, ICE, s / 2) : CORAL, 0.6), s * 0.45 + hash2(id, 4, 33));
    } else if (u < 0.62) {
      const p = AGENTS[Math.floor(r(1) * 6)];
      const a = r(2) * TAU;
      const ring = r(3);
      if (ring < 0.45) put([p[0] + 0.125 * Math.cos(a), p[1] + 0.125 * Math.sin(a), deep], LIME, a / TAU);
      else if (ring < 0.65) put([p[0] + 0.09 * Math.cos(a * 0.7), p[1] + 0.09 * Math.sin(a * 0.7), deep], times(ICE, 0.7));
      else {
        const b = onSphere(r(4), r(5));
        put([p[0] + b[0] * 0.05, p[1] + b[1] * 0.05, b[2] * 0.05], times(PAPER, 1.1));
      }
    } else if (u < 0.7) {
      // One card for each session.
      const card = Math.floor(r(1) * 3);
      put(onEdges(r, 2, [-1.05, 0.58 - card * 0.58, 0], [0.38, 0.23, 0.03]), times(TEAL, 0.75));
    } else if (u < 0.85) {
      const p = KIT[Math.floor(r(1) * 5)];
      if (r(2) < 0.7) put(onEdges(r, 3, p, [0.19, 0.095, 0.05]), AMBER);
      else put([(r(3) - 0.5) * 0.36, p[1] + (r(4) - 0.5) * 0.17, deep], times(AMBER, 0.4));
    } else {
      const i = Math.floor(r(1) * 10);
      const p = FILES[i];
      const w = 0.3 + 0.32 * hash2(i, 5, 33);
      put([p[0] + r(2) * w, p[1] + (r(3) - 0.5) * 0.055, deep], times(i % 3 ? ICE : VIOLET, 0.8), r(2) * 0.3 + i * 0.1);
    }
  });
}

// ---- 17: a lane with a ward across it: mages behind, the dead in front --------------------------------------------------
export const WARD = 0.55;
const FLOOR = -0.4;
/** The lane is a fan: wide where the dead come from, narrow at the camp. */
const laneAt = (z: number) => 0.62 + 0.36 * clamp01((WARD - z) / 2);
function ward(): Points {
  return build(21, (r, put) => {
    const u = r(0);
    if (u < 0.14) {
      const z = -1.45 + r(1) * 2.75;
      const along = r(2) < 0.5;
      const q = along ? (Math.floor(r(3) * 9) / 8) * 2 - 1 : r(3) * 2 - 1;
      const row = along ? z : -1.45 + (Math.floor(r(1) * 13) / 12) * 2.75;
      put([q * laneAt(row), FLOOR, row], times(DEEP, 0.95));
    } else if (u < 0.44) {
      // The ward: a bent, honeycombed curtain of light.
      const a = r(1) * 2 - 1;
      const h = r(2);
      const cell = Math.abs(Math.sin(a * 13 + h * 7)) < 0.2 || Math.abs(Math.sin(a * 13 - h * 7)) < 0.2;
      if (!cell && r(3) < 0.6) return put([a * 0.76, r(4) < 0.5 ? FLOOR : FLOOR + 0.72 - 0.12 * a * a, WARD - 0.2 * (1 - a * a)], times(ICE, 1.1), Math.abs(a));
      put([a * 0.76, FLOOR + h * (0.72 - 0.12 * a * a), WARD - 0.2 * (1 - a * a)], times(mix(TEAL, ICE, h), 0.85), Math.abs(a) * 0.6 + h * 0.3);
    } else if (u < 0.8) {
      const id = Math.floor(r(1) ** 1.2 * 70);
      const big = id === 0;
      const z = big ? -0.95 : 0.1 - 1.5 * hash2(id, 1, 35);
      const x = big ? 0 : (hash2(id, 2, 35) * 2 - 1) * laneAt(z) * 0.9;
      const size = big ? 2.6 : 0.8 + 0.5 * hash2(id, 3, 35);
      const b = onSphere(r(2), r(3));
      const c = times(id % 4 ? CORAL : VIOLET, big ? 1.1 : 0.8);
      if (r(4) < 0.35) put([x + b[0] * 0.032 * size, FLOOR + (0.16 + b[1] * 0.035) * size, z + b[2] * 0.032 * size], times(c, 1.25), z * -0.5 + 1);
      else {
        const y = r(5);
        const w = 0.045 * size * (1 - y * 0.7);
        put([x + w * Math.cos(r(6) * TAU), FLOOR + y * 0.13 * size, z + w * Math.sin(r(6) * TAU)], times(c, 0.6), z * -0.5 + 1);
      }
    } else {
      const id = Math.floor(r(1) * 5);
      const x = (id - 2) * 0.24, z = WARD + 0.34 + 0.1 * hash2(id, 4, 35);
      const hue = [AMBER, ICE, LIME, GOLD, VIOLET][id];
      const k = r(2);
      if (k < 0.5) {
        // Robe and pointed hat.
        const y = r(3);
        const w = y < 0.6 ? 0.075 * (1 - y) : 0.075 * (1 - (y - 0.6) / 0.4);
        put([x + w * Math.cos(r(4) * TAU), FLOOR + y * 0.34, z + w * Math.sin(r(4) * TAU)], times(hue, 0.9));
      } else {
        // A spell on its way over the ward.
        const s = r(3);
        const to: Vec = [x * 1.6 + (hash2(id, 5, 35) - 0.5) * 0.5, FLOOR + 0.12, -0.25 - 0.6 * hash2(id, 6, 35)];
        const from: Vec = [x, FLOOR + 0.3, z];
        const p = mix(from, to, s);
        const b = onSphere(r(4), r(5));
        put([p[0] + b[0] * 0.014, p[1] + Math.sin(s * Math.PI) * 0.55 + b[1] * 0.014, p[2] + b[2] * 0.014], times(hue, 0.8), s * 0.8 + id * 0.23);
      }
    }
  });
}

// ---- 18: a file that comes apart into pieces ----------------------------------------------------------------------
const CUTS = 5;
function shards(): Points {
  return build(16, (r, put) => {
    const i = Math.floor(r(0) * CUTS), j = Math.floor(r(1) * CUTS), k = Math.floor(r(2) * CUTS);
    const id = i + j * CUTS + k * CUTS * CUTS;
    const loose = clamp01((i - 1) / 3) ** 1.3;
    const push = 1 + loose * 0.95;
    const c: Vec = [
      -1.1 + i * 0.21 + loose * (0.75 + 0.55 * hash2(id, 1, 27)),
      (j - 2) * 0.21 * push + loose * (hash2(id, 2, 27) - 0.5) * 0.35,
      (k - 2) * 0.21 * push + loose * (hash2(id, 3, 27) - 0.5) * 0.35,
    ];
    const e = r(9) < 0.75 ? onEdges(r, 3, [0, 0, 0], [0.09, 0.09, 0.09]) : ([(r(3) - 0.5) * 0.18, (r(4) - 0.5) * 0.18, (r(5) - 0.5) * 0.18] as Vec);
    const a = loose * (hash2(id, 4, 27) - 0.5) * 3, b = loose * (hash2(id, 5, 27) - 0.5) * 3;
    const x = e[0] * Math.cos(a) - e[1] * Math.sin(a), y = e[0] * Math.sin(a) + e[1] * Math.cos(a);
    const z = e[2] * Math.cos(b) - y * Math.sin(b), v = e[2] * Math.sin(b) + y * Math.cos(b);
    put([c[0] + x, c[1] + v, c[2] + z], times(mix(ICE, VIOLET, loose), 0.6 + 0.35 * loose), (c[0] + 1.1) * 0.4);
  });
}

// ---- 19: a game's unit frame: a gilt medallion, slanted bars and a row of slots -------------------------------------
const LEAN = 0.44;
const BARS: { y: number; h: number; w: number; full: number; color: Vec }[] = [
  { y: 0.24, h: 0.15, w: 1.5, full: 0.78, color: CORAL },
  { y: -0.03, h: 0.05, w: 1.3, full: 0.6, color: TEAL },
  { y: -0.2, h: 0.03, w: 1.1, full: 0.4, color: AMBER },
];
function unitFrame(): Points {
  return build(17, (r, put) => {
    const u = r(0);
    const deep = (r(9) - 0.5) * 0.1;
    if (u < 0.24) {
      // The medallion's rims, with a bead at every step.
      const a = r(1) * TAU;
      const bead = Math.cos(a * 24) > 0.4 ? 0.025 : 0;
      const d = r(2) < 0.6 ? 0.46 + bead : 0.38;
      put([-0.92 + d * Math.cos(a), 0.06 + d * Math.sin(a), deep], times(GOLD, 0.95), a / TAU);
    } else if (u < 0.36) {
      // A bow and its arrow.
      const s = r(1) * 2 - 1;
      const k = r(2);
      const w = (r(3) - 0.5) * 0.02;
      if (k < 0.45) put([-1 + 0.2 * Math.cos(s * 1.35) + w, 0.06 + 0.27 * Math.sin(s * 1.35), deep * 0.3], PAPER);
      else if (k < 0.6) put([-0.956 + w * 0.4, 0.06 + s * 0.263, deep * 0.3], times(PAPER, 0.6));
      else if (k < 0.85) put([-0.92 + s * 0.24, 0.06 + w, deep * 0.3], AMBER);
      else put([-0.68 - Math.abs(s) * 0.08, 0.06 + s * 0.06 + w, deep * 0.3], AMBER);
    } else if (u < 0.8) {
      const pick = r(1);
      const b = BARS[pick < 0.62 ? 0 : pick < 0.85 ? 1 : 2];
      const rim = r(2) < 0.36;
      let s = r(3), v = r(4) * 2 - 1;
      if (rim) r(5) < 0.8 ? (v = v < 0 ? -1.25 : 1.25) : (s = s < 0.5 ? 0 : 1);
      else if (s > b.full && r(6) < 0.85) s *= b.full;
      const y = b.y + v * b.h;
      const p: Vec = [-0.36 + s * b.w + (y - b.y) * LEAN, y, rim ? deep : 0];
      const paint = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(s * 17 + v * 2.4 + Math.sin(s * 7) * 2));
      put(p, rim ? times(GOLD, 0.85) : times(b.color, (s > b.full ? 0.2 : 0.95) * paint), rim ? STILL : s * 0.8 + b.y);
    } else {
      const i = Math.floor(r(1) * 9);
      const x = -1.2 + i * 0.29;
      if (r(2) < 0.75) put(onEdges(r, 3, [x, -0.55, 0], [0.115, 0.115, 0.04]), times(GOLD, 0.8), i * 0.11);
      else put([x + (r(3) - 0.5) * 0.18, -0.55 + (r(4) - 0.5) * 0.18, 0], times([ICE, CORAL, TEAL, VIOLET][i % 4], 0.45));
    }
  });
}

// ---- 20: the Milky Way: a bar, four arms, and us on one of them --------------------------------------------------------
const armAt = (d: number, arm: number): number => 2.7 * Math.log(d / 0.28) + (arm * TAU) / 4;
export const SUN: Vec = [0.82 * Math.cos(armAt(0.82, 1)), 0.02, 0.82 * Math.sin(armAt(0.82, 1))];
function milkyWay(): Points {
  return build(18, (r, put) => {
    const u = r(0);
    const g = (k: number) => (r(k) + r(k + 1) + r(k + 2) - 1.5) / 1.5;
    if (u < 0.2) {
      const p = g(1), q = g(4), h = g(7);
      return put([p * 0.42, h * 0.15, q * 0.2], times(mix(PAPER, AMBER, clamp01(Math.abs(p))), 0.95));
    }
    if (u < 0.23) {
      const b = onSphere(r(1), r(2));
      return put([SUN[0] + b[0] * 0.035, SUN[1] + b[1] * 0.035, SUN[2] + b[2] * 0.035], times(AMBER, 1.4));
    }
    const arm = Math.floor(r(1) * 4);
    const d = 0.28 + r(2) ** 0.8 * 1.15;
    const wide = u < 0.82 ? 0.07 + d * 0.06 : 0.42;
    const a = armAt(d, arm);
    const p: Vec = [d * Math.cos(a) + g(3) * wide, g(6) * 0.05, d * Math.sin(a) + g(9) * wide];
    const birth = r(12) < 0.08;
    put(p, times(birth ? CORAL : mix(PAPER, ICE, clamp01(d)), (u < 0.82 ? 0.75 : 0.35) * (1.25 - d * 0.5) * (birth ? 1.4 : 1)), d * 0.6 + arm * 0.25);
  });
}

export const SHAPES: (() => Points)[] = [cloud, landing, library, pipeline, cost, guard, gateway, iceberg, helix, ripples, databases, crowd, funnel, worlds, cloth, photos, agents, ward, shards, unitFrame, milkyWay];
/** The colour each shape throws on the headlines. */
export const LIGHT: Vec[] = [ICE, TEAL, VIOLET, TEAL, AMBER, CORAL, LIME, ICE, ICE, TEAL, VIOLET, AMBER, LIME, AMBER, TEAL, CORAL, LIME, TEAL, VIOLET, GOLD, ICE];
