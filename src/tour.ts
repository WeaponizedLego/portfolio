// Moving between views. One transition has two halves: the old view's characters leave, the new view's
// arrive, and the points behind them morph the whole way through.

import { hash2 } from "./engine";

export type Style = "zoom" | "shift" | "vortex" | "pour" | "lift" | "crush" | "wave" | "fold";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
export const ease = (v: number) => { v = clamp(v); return v * v * v * (v * (v * 6 - 15) + 10); };

/** How the points travel: burst, swirl, shift, drip. */
const SKY_WARP: Record<Style, [number, number, number, number]> = {
  zoom: [1.3, 1.1, 0, 0],
  shift: [0.1, 0, 1.5, 0],
  vortex: [-0.45, 4.2, 0, 0],
  pour: [0.15, 0.3, 0, 1.9],
  lift: [0.5, -0.8, 0, -1.7],
  crush: [-0.94, 0.4, 0, 0],
  wave: [0.2, 1.6, 0.8, 0.3],
  fold: [-0.5, -2.6, 0.5, 0],
};
/** Between view k and k + 1. */
const BETWEEN: Style[] = ["zoom", "shift", "vortex", "pour", "zoom", "lift", "vortex", "crush", "wave", "fold", "zoom", "pour", "zoom", "wave", "shift", "zoom", "lift", "crush", "fold", "vortex"];

export class Tour {
  /** The view on screen, and the one it came from. */
  at = 0;
  from = 0;
  /** 0..1 through the transition; 1 when settled. */
  m = 1;
  style: Style = "zoom";
  dir = 1;
  private start = -1;
  private duration = 1.7;
  private next = -1;
  private swapped = true;
  private out: [number, number, number] = [0, 0, 1];

  /** `swap` shows a view (called when the old one is gone), `done` runs when everything has settled. */
  constructor(private swap: (k: number) => void, private done: () => void) {}

  get moving() { return this.m < 1; }
  /** The view whose text is on screen now. */
  get shown() { return this.swapped ? this.at : this.from; }
  get target() { return this.next >= 0 ? this.next : this.at; }

  go(k: number) {
    if (k === this.target) return;
    if (this.moving) {
      this.next = k; // finish this one first, faster
      return;
    }
    this.from = this.at;
    this.at = k;
    this.dir = k > this.from ? 1 : -1;
    this.style = Math.min(k, this.from) === 0 ? "zoom" : BETWEEN[Math.min(k, this.from)];
    this.duration = this.from === 0 || k === 0 ? 2 : 1.6;
    this.m = 0;
    this.start = -1;
    this.swapped = false;
  }

  /** Once per frame. */
  update(t: number, dt: number, still: boolean) {
    if (!this.moving) return;
    if (this.start < 0) this.start = t;
    if (this.next >= 0) this.start -= Math.min(dt, 0.05) * 2;
    this.m = still ? 1 : clamp((t - this.start) / this.duration);
    if (!this.swapped && this.m >= 0.46) {
      this.swapped = true;
      this.swap(this.at);
    }
    if (this.m >= 1) {
      this.done();
      const k = this.next;
      this.next = -1;
      if (k >= 0) this.go(k);
    }
  }

  /** How much of the current text is there. */
  get presence() {
    if (!this.moving) return 1;
    return this.swapped ? ease((this.m - 0.46) / 0.54) : 1 - ease(this.m / 0.46);
  }

  get skyWarp() { return SKY_WARP[this.style].map((v, i) => (i === 2 ? v * this.dir : v)) as [number, number, number, number]; }

  /** Whether the text now on screen sits on the near side (it grows past you) or the far side (it shrinks away). */
  private get near() { return (this.dir > 0) !== this.swapped; }

  /** Moves one drawn cell. (cx, cy) is the middle of the screen, cols the width, all in cells. */
  warp(x: number, y: number, cx: number, cy: number, cols: number): readonly [number, number, number] | null {
    const p = this.presence;
    const o = this.out;
    if (p >= 1) { o[0] = x; o[1] = y; o[2] = 1; return o; }
    const n = hash2(x, y, 77);
    if (n > p * 1.7) return null;
    const q = 1 - p;
    const side = this.swapped ? 1 : -1;
    let dx = x - cx, dy = y - cy;
    switch (this.style) {
      case "zoom": {
        const s = (this.near ? 1 + q * q * 3.2 : 1 - q * 0.72) * (1 + (n - 0.5) * q * 0.5);
        dx *= s; dy *= s;
        break;
      }
      case "shift":
        // Bands of rows leave at different speeds.
        dx += side * this.dir * q * q * cols * (0.35 + 0.75 * hash2(Math.floor(y / 3), 1, 5));
        break;
      case "vortex": {
        const s = 1 - q * 0.55;
        const a = side * this.dir * q * q * (1.1 + 26 / (12 + Math.hypot(dx, dy)));
        const c = Math.cos(a) * s, e = Math.sin(a) * s;
        [dx, dy] = [dx * c - dy * e, dx * e + dy * c];
        break;
      }
      case "crush":
        // Like an old tube switching off: down to one bright line.
        dy = dy * (1 - q) ** 2 + (n - 0.5) * q * 2;
        dx *= 1 + q * q * 0.9 * (0.4 + n);
        break;
      case "wave":
        // Rows swing out on a wave that grows.
        dx += side * this.dir * q * q * cols * 0.5 + Math.sin(dy * 0.16 + q * 7) * q * 26;
        dy += Math.sin(dx * 0.05 + q * 5) * q * 12;
        break;
      case "fold": {
        // Turns like a page around the middle of the screen.
        const c = Math.cos(q * 1.5);
        const depth = 1 + side * this.dir * (dx / cols) * Math.sin(q * 1.5) * 1.3;
        dx *= c; dy *= Math.max(0.2, depth);
        break;
      }
      case "pour":
      case "lift":
        // Columns run like wet paint.
        dy += (this.style === "pour" ? 1 : -1) * -side * this.dir * q * q * cols * (0.12 + 0.6 * hash2(x, 3, 5) ** 2);
        break;
    }
    o[0] = cx + dx; o[1] = cy + dy; o[2] = 0.35 + 0.65 * p;
    return o;
  }

  /** The same move for the real text, as a CSS transform. */
  css(vw: number): string {
    const q = 1 - this.presence;
    const side = this.swapped ? 1 : -1;
    switch (this.style) {
      case "zoom": return `scale(${(this.near ? 1 + q * q * 3.2 : 1 - q * 0.72).toFixed(4)})`;
      case "shift": return `translateX(${(side * this.dir * q * q * vw * 0.6).toFixed(1)}px)`;
      case "vortex": return `rotate(${(side * this.dir * q * q * 1.3).toFixed(4)}rad) scale(${(1 - q * 0.55).toFixed(4)})`;
      case "crush": return `scale(${(1 + q * q * 0.6).toFixed(4)}, ${Math.max(0.001, (1 - q) ** 2).toFixed(4)})`;
      case "wave": return `translateX(${(side * this.dir * q * q * vw * 0.5).toFixed(1)}px) skewX(${(Math.sin(q * 7) * q * 24).toFixed(2)}deg)`;
      case "fold": return `perspective(1200px) rotateY(${(side * this.dir * q * 86).toFixed(2)}deg)`;
      default: return `translateY(${((this.style === "pour" ? 1 : -1) * -side * this.dir * q * q * vw * 0.25).toFixed(1)}px)`;
    }
  }
}
