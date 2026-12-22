// Reads the real page and draws it in characters. Mark up normal HTML with:
//
//   data-a="type"    a headline rebuilt from glyph cells (the DOM text stays, invisible, for
//                    selection, search and screen readers). Wrap lines in <span class="l">.
//   data-a="clear"   dims the scene behind the element so its text stays readable
//   data-a="box"     a border made of characters
//   data-a="button"  a border that fills with characters on hover and focus
//   data-a="row"     a line of a menu: filled with characters while it has a data-on attribute
//   data-a="rule"    a horizontal line of characters
//   data-snap        moves the element onto the character grid, so its text lines up with the cells
//   data-stage="id"  an empty area the scene can draw in (its rectangle is passed to the scene)

import type { Charset } from "./charset";
import { hash2 } from "./light";
import type { Sheet } from "./sheet";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TypeLine {
  col: number;
  row: number; // document rows
  w: number;
  h: number;
  cov: Float32Array;
  halo: Float32Array;
}

interface Item {
  el: HTMLElement;
  kind: string;
  rect: Rect; // CSS px, document coordinates
  lines: TypeLine[];
  heat: number;
}

/** Where to draw a cell of `el`: x, y and strength 0..1. Null leaves it out. The array may be reused. */
export type Warp = (el: HTMLElement, x: number, y: number) => readonly [number, number, number] | null;

export interface PageTheme {
  ink: [number, number, number];
  line: [number, number, number];
  accent: [number, number, number];
}

const SS = 4; // samples per cell side when rasterising type
const HALO = 2;

export class PageLayer {
  items: Item[] = [];
  stages = new Map<string, Rect>();
  private solid: number[];
  private mid: number[];
  private thin: number[];
  private g: Record<string, number> = {};
  private hot = new Set<Element>();

  constructor(
    charset: Charset,
    private theme: PageTheme,
  ) {
    const idx = (s: string) => Array.from(s, (c) => charset.index(c));
    this.solid = idx("@%#8&@#%");
    this.mid = idx("*oxo+*");
    this.thin = idx(":-·:");
    for (const c of "+-|.:=#") this.g[c] = charset.index(c);
    const on = (e: Event) => {
      const b = (e.target as Element | null)?.closest?.('[data-a="button"]');
      if (b) this.hot.add(b);
    };
    const off = (e: Event) => {
      const b = (e.target as Element | null)?.closest?.('[data-a="button"]');
      if (b && !b.contains((e as PointerEvent).relatedTarget as Node | null)) this.hot.delete(b);
    };
    document.addEventListener("pointerover", on);
    document.addEventListener("pointerout", off);
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
  }

  /** Re-read the layout. Call on resize, when fonts load, and when content changes. */
  measure(root: HTMLElement, cell: number) {
    const all = [...root.querySelectorAll<HTMLElement>("[data-a], [data-snap]")];
    const boxed = all.filter((el) => el.dataset.a === "box" || el.dataset.a === "button");
    const snapped = all.filter((el) => "snap" in el.dataset || boxed.includes(el));
    // Put the DOM itself on the grid, so borders sit evenly around their text.
    for (const el of snapped) el.style.translate = "";
    for (const el of boxed) el.style.width = el.style.height = "";
    const sizes = boxed.map((el) => el.getBoundingClientRect());
    boxed.forEach((el, i) => {
      if (!sizes[i].width) return;
      el.style.width = `${Math.ceil(sizes[i].width / cell - 0.02) * cell}px`;
      el.style.height = `${Math.round(sizes[i].height / cell) * cell}px`;
    });
    const sy = window.scrollY;
    // Outer elements first: moving them moves what is inside.
    for (const el of snapped) {
      const b = el.getBoundingClientRect();
      if (!b.width) continue;
      const x = Math.round(b.left / cell) * cell - b.left;
      const y = Math.round((b.top + sy) / cell) * cell - b.top - sy;
      el.style.translate = `${x.toFixed(3)}px ${y.toFixed(3)}px`;
    }

    const old = new Map(this.items.map((i) => [i.el, i.heat]));
    this.items = [];
    for (const el of root.querySelectorAll<HTMLElement>("[data-a]")) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const kind = el.dataset.a!;
      this.items.push({
        el,
        kind,
        rect: { x: b.left, y: b.top + sy, w: b.width, h: b.height },
        lines: kind === "type" ? this.rasterise(el, cell, sy) : [],
        heat: old.get(el) ?? 0,
      });
    }
    this.stages.clear();
    for (const el of root.querySelectorAll<HTMLElement>("[data-stage]")) {
      const b = el.getBoundingClientRect();
      this.stages.set(el.dataset.stage!, { x: b.left, y: b.top + sy, w: b.width, h: b.height });
    }
  }

  /**
   * Letters are fitted to the grid: whole-cell widths, a baseline and capital height on cell
   * boundaries, and the first stem flush with the left edge of the text below.
   */
  private rasterise(el: HTMLElement, cell: number, sy: number): TypeLine[] {
    const cs = getComputedStyle(el);
    const parts = el.querySelectorAll<HTMLElement>(".l");
    const lines: HTMLElement[] = parts.length ? [...parts] : [el];
    const out: TypeLine[] = [];
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d", { willReadFrequently: true })!;
    const stretch = parseFloat(cs.fontStretch) >= 112 ? "semi-expanded " : "";
    const font = `${stretch}${cs.fontWeight} ${(parseFloat(cs.fontSize) / cell) * SS}px ${cs.fontFamily}`;
    for (const line of lines) {
      const text = Array.from(line.textContent!.trim());
      const b = line.getBoundingClientRect();
      const top = b.top + sy;
      ctx.font = font;
      const m = ctx.measureText("H");
      const adv = Math.max(1, Math.round(m.width / SS));
      const cap = Math.max(1, Math.round(m.actualBoundingBoxAscent / SS));
      const kx = (adv * SS) / m.width;
      const ky = (cap * SS) / m.actualBoundingBoxAscent;
      const inkLeft = Math.max(0, -ctx.measureText(text[0]).actualBoundingBoxLeft * kx);
      const asc = m.fontBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent;
      const base = Math.round((top + b.height / 2) / cell + (asc - desc) / 2 / SS); // document row
      const above = Math.ceil(asc / SS) + HALO;
      const col = Math.round(b.left / cell) - HALO;
      const row = base - above;
      const w = text.length * adv + HALO * 2 + 1;
      const h = above + Math.ceil((desc / SS) * 1.1) + HALO;
      cv.width = w * SS;
      cv.height = h * SS;
      ctx.font = font;
      ctx.fillStyle = "#fff";
      text.forEach((c, i) => {
        ctx.setTransform(kx, 0, 0, ky, (HALO + i * adv) * SS - inkLeft, above * SS);
        ctx.fillText(c, 0, 0);
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
      const cov = new Float32Array(w * h);
      for (let y = 0; y < h * SS; y++) for (let x = 0; x < w * SS; x++) cov[((y / SS) | 0) * w + ((x / SS) | 0)] += data[(y * w * SS + x) * 4 + 3] / 255 / (SS * SS);
      const halo = new Float32Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let v = 0;
          for (let j = -HALO; j <= HALO; j++) for (let i = -HALO; i <= HALO; i++) if (x + i >= 0 && x + i < w && y + j >= 0 && y + j < h) v = Math.max(v, cov[(y + j) * w + x + i] * (1 - 0.22 * Math.hypot(i, j)));
          halo[y * w + x] = Math.min(1, v * 1.3);
        }
      out.push({ col, row, w, h, cov, halo });
    }
    return out;
  }

  /** Hide the scene where the page needs quiet. */
  shade(sheet: Sheet, cell: number, presence: (el: HTMLElement) => number = () => 1) {
    const { cols, rows, row0 } = sheet;
    for (const it of this.items) {
      const y0 = it.rect.y / cell - row0;
      const y1 = y0 + it.rect.h / cell;
      if (y0 > rows + 20 || y1 < -20) continue;
      const there = presence(it.el);
      if (there <= 0) continue;
      if (it.kind === "clear" || it.kind === "button") {
        const button = it.kind === "button";
        const amount = there * (button ? 0.96 : Number(it.el.dataset.dim ?? 0.9));
        const F = button ? 2 : Number(it.el.dataset.feather ?? 7);
        const x0 = it.rect.x / cell;
        const x1 = x0 + it.rect.w / cell;
        for (let y = Math.max(0, Math.floor(y0 - F)); y < Math.min(rows, y1 + F); y++)
          for (let x = Math.max(0, Math.floor(x0 - F)); x < Math.min(cols, x1 + F); x++) {
            const dx = Math.max(0, x0 - x - 0.5, x + 0.5 - x1);
            const dy = Math.max(0, y0 - y - 0.5, y + 0.5 - y1);
            const d = Math.min(1, Math.hypot(dx, dy) / F);
            sheet.hide(x, y, amount * (1 - d * d * (3 - 2 * d)));
          }
      }
      for (const l of it.lines)
        for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) sheet.hide(l.col + x, l.row - row0 + y, there * l.halo[y * l.w + x]);
    }
  }

  /** Draw headlines, borders and buttons. `tint` gives the light of the scene behind a cell. */
  draw(sheet: Sheet, cell: number, t: number, dt: number, still: boolean, tint: (x: number, y: number) => readonly [number, number, number], warp?: Warp) {
    const { buf: cells, row0: r0 } = sheet;
    let el: HTMLElement;
    const buf = {
      rows: cells.rows,
      cols: cells.cols,
      put(x: number, y: number, glyph: number, r: number, g: number, b: number) {
        const w = warp ? warp(el, x, y) : null;
        if (!warp) cells.put(x, y, glyph, r, g, b);
        else if (w) cells.put(Math.round(w[0]), Math.round(w[1]), glyph, r * w[2], g * w[2], b * w[2]);
      },
    };
    const [IR, IG, IB] = this.theme.ink;
    for (const it of this.items) {
      el = it.el;
      const x0 = Math.round(it.rect.x / cell);
      const x1 = Math.round((it.rect.x + it.rect.w) / cell) - 1;
      const y0 = Math.round(it.rect.y / cell) - r0;
      const y1 = Math.round((it.rect.y + it.rect.h) / cell) - 1 - r0;
      if (y0 > buf.rows + 40 || y1 < -40) continue;
      if (it.kind === "type") {
        const tick = still ? 0 : Math.floor(t * 5);
        for (const l of it.lines) {
          const top = l.row - r0;
          for (let y = Math.max(0, top); y < Math.min(buf.rows, top + l.h); y++)
            for (let x = Math.max(0, l.col); x < Math.min(buf.cols, l.col + l.w); x++) {
              const c = l.cov[(y - top) * l.w + x - l.col];
              if (c < 0.2) continue;
              // Each cell flickers to a new glyph now and then, on its own clock.
              const slow = hash2(x, y + r0, 11);
              const n = hash2(x, y + r0, 12 + Math.floor((tick + slow * 40) / 40));
              const set = c > 0.55 ? this.solid : c > 0.38 ? this.mid : this.thin;
              const gl = set[Math.floor(n * set.length)];
              // Ink is lit by whatever the scene has behind it.
              const [R, G, B] = tint(x, y);
              const L = Math.max(R, G, B);
              const a = 0.5 * (1 - Math.exp(-L * 0.9));
              const v = (c > 0.55 ? 1 : 0.1 + c) * (0.88 + 0.12 * n);
              const s = L > 0 ? 255 / L : 0;
              buf.put(x, y, gl, (IR * (1 - a) + R * s * a) * v, (IG * (1 - a) + G * s * a) * v, (IB * (1 - a) + B * s * a) * v);
            }
        }
      } else if (it.kind === "box" || it.kind === "button") {
        const button = it.kind === "button";
        const want = button && (this.hot.has(it.el) || it.el.getAttribute("aria-selected") === "true" || it.el.getAttribute("aria-pressed") === "true") ? 1 : 0;
        it.heat += (want - it.heat) * (still ? 1 : Math.min(1, dt * 12));
        const h = it.heat;
        const [LR, LG, LB] = this.theme.line;
        const [AR, AG, AB] = this.theme.accent;
        const cr = LR + (AR - LR) * h;
        const cg = LG + (AG - LG) * h;
        const cb = LB + (AB - LB) * h;
        for (let x = x0; x <= x1; x++) {
          const end = x === x0 || x === x1;
          buf.put(x, y0, this.g[end ? "+" : "-"], cr, cg, cb);
          buf.put(x, y1, this.g[end ? "+" : "-"], cr, cg, cb);
        }
        for (let y = y0 + 1; y < y1; y++) {
          buf.put(x0, y, this.g["|"], cr, cg, cb);
          buf.put(x1, y, this.g["|"], cr, cg, cb);
        }
        if (h > 0.02)
          for (let y = y0 + 1; y < y1; y++)
            for (let x = x0 + 1; x < x1; x++) {
              const n = hash2(x, y + r0, 40 + (still ? 0 : Math.floor(t * 6 + hash2(x, y, 3) * 6)));
              if ((x - x0) / (x1 - x0) > h * 1.15 || n < 0.35) continue;
              buf.put(x, y, this.g[n > 0.8 ? ":" : "."], AR * 0.4 * h, AG * 0.4 * h, AB * 0.4 * h);
            }
      } else if (it.kind === "row") {
        it.heat += ((it.el.hasAttribute("data-on") ? 1 : 0) - it.heat) * (still ? 1 : Math.min(1, dt * 14));
        const h = it.heat;
        if (h < 0.02) continue;
        const [AR, AG, AB] = this.theme.accent;
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const u = (x - x0) / Math.max(1, x1 - x0);
            if (u > h * 1.05) continue;
            const edge = x === x0 || y === y0 || y === y1;
            const n = hash2(x, y + r0, 40 + (still ? 0 : Math.floor(t * 6 + hash2(x, y, 3) * 6)));
            if (!edge && n < 0.3) continue;
            const v = (x === x0 ? 1 : (edge ? 0.62 : 0.34) * (1 - 0.75 * u)) * h;
            buf.put(x, y, this.g[x === x0 ? "#" : edge ? "-" : n > 0.8 ? ":" : "."], AR * v, AG * v, AB * v);
          }
      } else if (it.kind === "rule") {
        const [LR, LG, LB] = this.theme.line;
        for (let x = x0; x <= x1; x++) buf.put(x, y0, this.g["-"], LR, LG, LB);
      }
    }
  }
}
