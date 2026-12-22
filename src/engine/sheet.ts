// The page layer: a see-through canvas that is part of the document. Because it scrolls with
// the text (the browser moves both together), headlines and borders can never drift from it,
// whatever the frame rate. It covers a bit more than the screen and hops ahead when needed.

import { CellBuffer } from "./buffer";
import type { Charset } from "./charset";
import { Atlas, GLYPHS, program, QUAD, texture, type GL } from "./glyphs";
import { LightField } from "./light";

export class Sheet {
  readonly canvas = document.createElement("canvas");
  readonly light: LightField;
  readonly buf = new CellBuffer(1, 1);
  /** 0..1 per cell: how much the scene behind is hidden. */
  back = new Float32Array(1);
  cols = 1;
  rows = 1;
  /** Document row of the first row of the sheet. */
  row0 = -1;
  private gl: GL;
  private prog;
  private atlas: Atlas;
  private cells = new Uint8Array(4);
  private glow = new Uint8Array(4);
  private back8 = new Uint8Array(1);
  private none = new Float32Array(1);
  private cell = 8;
  private dpr = 1;
  private shift = 0;

  constructor(host: HTMLElement, charset: Charset, private o: { font: string; weight: number; glow: number; background: [number, number, number] }) {
    const wrap = document.createElement("div");
    wrap.setAttribute("aria-hidden", "true");
    wrap.style.cssText = "position:absolute;inset:0;overflow:hidden;overflow:clip;z-index:-1;pointer-events:none";
    this.canvas.style.cssText = "position:absolute;left:0;top:0;display:block;will-change:transform";
    wrap.append(this.canvas);
    host.prepend(wrap);
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.light = new LightField(charset);
    this.prog = program(gl, QUAD, GLYPHS);
    this.atlas = new Atlas(gl, 0, charset, o.font, o.weight);
    texture(gl, 1);
    texture(gl, 2, true, true);
    texture(gl, 3, true);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindVertexArray(gl.createVertexArray());
  }

  resize(cols: number, rows: number, cell: number, dpr: number) {
    const { gl } = this;
    Object.assign(this, { cols, rows, cell, dpr, row0: -1 });
    this.canvas.width = Math.round(cols * cell);
    this.canvas.height = Math.round(rows * cell);
    this.canvas.style.width = `${this.canvas.width / dpr}px`;
    this.canvas.style.height = `${this.canvas.height / dpr}px`;
    const n = cols * rows;
    this.light.resize(cols, rows);
    this.buf.resize(cols, rows);
    this.back = new Float32Array(n);
    this.none = new Float32Array(n);
    this.cells = new Uint8Array(n * 4);
    this.glow = new Uint8Array(n * 4);
    this.back8 = new Uint8Array(n);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Keep the sheet over the screen. Returns true if it moved (and must be redrawn now). */
  follow(topRow: number, viewRows: number, docRows: number): boolean {
    const spare = this.rows - viewRows;
    const max = Math.max(0, Math.ceil(docRows) - this.rows);
    const at = topRow - this.row0;
    const ok = this.row0 >= 0 && this.row0 <= max && (at > spare * 0.2 || this.row0 === 0) && (at < spare * 0.8 || this.row0 === max);
    if (ok) return false;
    const next = Math.max(0, Math.min(max, Math.round(topRow - spare / 2)));
    if (next === this.row0) return false;
    this.row0 = next;
    const dev = this.row0 * this.cell;
    this.shift = dev - Math.round(dev); // keep the canvas on whole device pixels
    this.canvas.style.transform = `translateY(${Math.round(dev) / this.dpr}px)`;
    return true;
  }

  clear() {
    this.light.clear();
    this.buf.clear();
    this.back.fill(0);
  }

  /** Light added so far becomes glyphs; draw exact glyphs over it afterwards. */
  resolve() {
    this.light.resolve(this.buf, this.none);
  }

  hide(x: number, y: number, v: number) {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    const k = (y | 0) * this.cols + (x | 0);
    if (v > this.back[k]) this.back[k] = v;
  }

  show() {
    const { gl, prog: p, cells, glow, back8, back, buf, cols, rows } = this;
    this.atlas.ensure(this.cell);
    const { ink } = this.atlas;
    for (let k = 0, o = 0, q = 0; k < back.length; k++, o += 3, q += 4) {
      const g = buf.glyph[k];
      const w = g ? 110 + ((ink[g] * 145) >> 8) : 0;
      for (let c = 0; c < 3; c++) {
        cells[q + c] = buf.rgb[o + c];
        glow[q + c] = (buf.rgb[o + c] * w) >> 8;
      }
      cells[q + 3] = g;
      back8[k] = back[k] * 255;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, cells);
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, glow);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE3);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cols, rows, 0, gl.RED, gl.UNSIGNED_BYTE, back8);
    p.use();
    gl.uniform1i(p.u("uAtlas"), 0);
    gl.uniform1i(p.u("uCells"), 1);
    gl.uniform1i(p.u("uGlowMap"), 2);
    gl.uniform1i(p.u("uBack"), 3);
    gl.uniform2f(p.u("uGrid"), cols, rows);
    gl.uniform2f(p.u("uView"), this.canvas.width, this.canvas.height);
    gl.uniform2f(p.u("uAtlasGrid"), 16, this.atlas.rows);
    gl.uniform2f(p.u("uOffset"), 0, this.shift);
    gl.uniform1f(p.u("uCell"), this.cell);
    gl.uniform1f(p.u("uGlow"), this.o.glow);
    gl.uniform1f(p.u("uOpaque"), 0);
    gl.uniform3fv(p.u("uBg"), this.o.background);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
