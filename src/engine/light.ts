// A field of light, one RGB value per character cell. Scenes add light to it
// (stars, dust, glows); it is then turned into glyphs: more light, denser glyph.

import type { CellBuffer } from "./buffer";
import type { Charset } from "./charset";

export const DEFAULT_RAMP = ".·:-~+=xo*08#%@";

export function hash2(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class LightField {
  cols = 1;
  rows = 1;
  r = new Float32Array(1);
  g = new Float32Array(1);
  b = new Float32Array(1);
  private ramp: Uint8Array;
  private jitter = new Float32Array(1);

  constructor(charset: Charset, ramp = DEFAULT_RAMP) {
    this.ramp = Uint8Array.from(Array.from(ramp), (c) => charset.index(c));
  }

  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    const n = cols * rows;
    this.r = new Float32Array(n);
    this.g = new Float32Array(n);
    this.b = new Float32Array(n);
    this.jitter = new Float32Array(n);
    for (let y = 0, k = 0; y < rows; y++) for (let x = 0; x < cols; x++, k++) this.jitter[k] = hash2(x, y, 5) - 0.5;
  }

  clear() {
    this.r.fill(0);
    this.g.fill(0);
    this.b.fill(0);
  }

  /** Add light at a fractional position, spread over the 4 nearest cells so motion is smooth. */
  splat(x: number, y: number, r: number, g: number, b: number) {
    x -= 0.5;
    y -= 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    if (x0 < 0 || y0 < 0 || x0 >= this.cols - 1 || y0 >= this.rows - 1) return;
    const fx = x - x0;
    const fy = y - y0;
    const k = y0 * this.cols + x0;
    const c = this.cols;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    const { r: R, g: G, b: B } = this;
    R[k] += r * w00; G[k] += g * w00; B[k] += b * w00;
    R[k + 1] += r * w10; G[k + 1] += g * w10; B[k + 1] += b * w10;
    R[k + c] += r * w01; G[k + c] += g * w01; B[k + c] += b * w01;
    R[k + c + 1] += r * w11; G[k + c + 1] += g * w11; B[k + c + 1] += b * w11;
  }

  add(x: number, y: number, r: number, g: number, b: number) {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    const k = y * this.cols + x;
    this.r[k] += r;
    this.g[k] += g;
    this.b[k] += b;
  }

  /** Soft round glow. */
  glow(cx: number, cy: number, radius: number, r: number, g: number, b: number) {
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(this.rows - 1, cy + radius); y++)
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(this.cols - 1, cx + radius); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius;
        if (d >= 1) continue;
        const f = (1 - d) ** 3;
        this.add(x, y, r * f, g * f, b * f);
      }
  }

  /** Light -> glyphs. `mask` (0..1 per cell) dims cells that sit under text. */
  resolve(out: CellBuffer, mask: Float32Array) {
    const { r, g, b, ramp, jitter } = this;
    const n = ramp.length;
    const { glyph, rgb } = out;
    for (let k = 0, o = 0; k < r.length; k++, o += 3) {
      const m = 1 - mask[k];
      const R = r[k] * m;
      const G = g[k] * m;
      const B = b[k] * m;
      const top = R > G ? (R > B ? R : B) : G > B ? G : B;
      // Logarithmic, like the eye: detail stays visible in both faint arms and the bright core.
      const v = Math.min(1, Math.log(1 + top * 4) / 4);
      if (v < 0.05) {
        glyph[k] = 0;
        rgb[o] = rgb[o + 1] = rgb[o + 2] = 0;
        continue;
      }
      let i = Math.floor((v + jitter[k] * 0.12) * n);
      i = i < 0 ? 0 : i >= n ? n - 1 : i;
      glyph[k] = ramp[i];
      const f = (Math.min(1, 0.16 + 1.05 * v) * 255) / top;
      rgb[o] = R * f;
      rgb[o + 1] = G * f;
      rgb[o + 2] = B * f;
    }
  }
}
