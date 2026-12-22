// The terminal window: a frame of characters, revealed by ink that runs down the screen.

import { hash2, type Frame, type Rect, type Warp } from "./engine";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const WET = Array.from("@%#8&0*xo+=~:");
const HOT = [255, 150, 60], COLD = [150, 40, 34], LINE = [112, 138, 160];
/** Seconds until all of the ink has run through. */
export const BLEED = 3.2;

/** When the ink reaches a cell: u is its column, v its height in the window (0 top, 1 bottom). */
export function arrival(x: number, v: number): number {
  const slow = 0.5 + 0.5 * Math.sin(x * 0.11 + 1.9 * Math.sin(x * 0.043 + 2));
  const own = hash2(x, 1, 21);
  // Neighbouring columns run together, with a few that race ahead.
  return 0.25 + 0.55 * slow + 0.25 * own + Math.max(0, v) * (1.05 + 0.5 * slow - (own > 0.88 ? 0.55 : 0));
}

/** Draws the window for `age` seconds after the ink started. `there` is 0..1 during transitions. */
export function drawWindow(f: Frame, el: HTMLElement, box: Rect, age: number, there: number, warp: Warp) {
  const { sheet, charset } = f;
  const x0 = Math.round(box.x), x1 = Math.round(box.x + box.w) - 1;
  const y0 = Math.round(box.y), y1 = Math.round(box.y + box.h) - 1;
  const bar = y0 + 5;
  const put = (x: number, y: number, g: string, r: number, gr: number, b: number, k = 1) => {
    const w = warp(el, x, y);
    if (w) sheet.buf.put(Math.round(w[0]), Math.round(w[1]), charset.index(g), r * k * w[2], gr * k * w[2], b * k * w[2]);
  };

  for (let y = y0; y <= y1 + 2; y++)
    for (let x = x0; x <= x1 + 3; x++) {
      const since = age - arrival(x, (y - y0) / (y1 - y0));
      if (since < 0) continue;
      const inside = x <= x1 && y <= y1;
      if (!inside) {
        // Drop shadow, to the right and below.
        if (x < x0 + 3 || y < y0 + 2) continue;
        sheet.hide(x, y, 0.8 * there * clamp(since));
        if (hash2(x, y, 9) > 0.35) put(x, y, ":", 40, 52, 66, clamp(since));
        continue;
      }
      sheet.hide(x, y, 0.94 * there * clamp(since / 0.3));
      const edge = x === x0 || x === x1, flat = y === y0 || y === y1 || y === bar;
      const [r, g, b] = LINE;
      if (edge && flat) put(x, y, "+", r, g, b);
      else if (edge) put(x, y, "|", r, g, b);
      else if (flat) put(x, y, y === bar ? "-" : "=", r, g, b);
      else if (y < bar) {
        const button = [3, 6, 9].indexOf(x - x0);
        if (button >= 0 && y === y0 + 2) put(x, y, "o", ...([[255, 159, 69], [159, 177, 194], [159, 177, 194]][button] as [number, number, number]));
        else if (x > x1 - 16 && x < x1 - 2 && hash2(x, y, 4) > 0.4) put(x, y, "/", r, g, b, 0.5);
      }
      // Wet ink on top, drying from orange to dark red to nothing.
      if (since < 0.85) {
        const dry = since / 0.85;
        if (hash2(x, y, 31) < dry * dry) continue;
        const i = Math.floor(clamp(dry + (hash2(x, y, 32) - 0.5) * 0.25) * (WET.length - 1));
        const k = since < 0.06 ? 1.15 : 1 - 0.55 * dry;
        put(x, y, WET[i], HOT[0] + (COLD[0] - HOT[0]) * dry, HOT[1] + (COLD[1] - HOT[1]) * dry, HOT[2] + (COLD[2] - HOT[2]) * dry, k);
      }
    }

  // Ink that runs on past the bottom edge, and later a slow drip now and then.
  for (let x = x0 + 1; x < x1; x++) {
    const n = hash2(x, 2, 41);
    if (n > 0.3) continue;
    const reach = 5 + 26 * hash2(x, 3, 41) ** 2;
    const since = age - arrival(x, 1);
    if (since > 0 && since < 4.5) {
      const head = reach * (1 - Math.exp(-since * 1.6));
      const k = 1 - clamp((since - 1.2) / 3.2);
      for (let d = 1; d <= head; d++) {
        if (hash2(x, d, 43) > k * 1.4) continue;
        put(x, y1 + d, d + 1 > head ? "0" : d > head * 0.6 ? "|" : ":", HOT[0], HOT[1], HOT[2], k * (0.3 + (0.7 * d) / head));
      }
    } else if (!f.still && n < 0.05) {
      const period = 7 + 160 * n;
      const s = (age + period * hash2(x, 5, 41)) % period;
      const fall = s < 1.4 ? 1 : 1 + (s - 1.4) ** 2 * 26;
      if (fall < 60) for (let d = 0; d < 4; d++) if (fall - d >= 1) put(x, y1 + Math.round(fall - d), d ? (d < 2 ? "|" : "·") : "o", HOT[0], HOT[1], HOT[2], Math.min(1, s) * (0.8 - d * 0.18) * clamp(2 - fall / 30));
    }
  }
}
