// Shared WebGL pieces: compiling, the glyph atlas, and the shader that turns cells into glyphs.

import { buildAtlas } from "./atlas";
import type { Charset } from "./charset";

export type GL = WebGL2RenderingContext;

export const QUAD = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Cells -> glyphs. uBack (0..1) is how much each cell hides what is behind this canvas. */
export const GLYPHS = `#version 300 es
precision highp float;
uniform sampler2D uCells, uGlowMap, uAtlas, uBack;
uniform vec2 uGrid, uView, uAtlasGrid, uOffset;
uniform float uCell, uGlow, uOpaque;
uniform vec3 uBg;
out vec4 o;
void main() {
  vec2 cp = (vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) - uOffset) / uCell;
  vec2 uv = cp / uGrid;
  vec4 cell = texelFetch(uCells, clamp(ivec2(floor(cp)), ivec2(0), ivec2(uGrid) - 1), 0);
  float g = floor(cell.a * 255.0 + 0.5);
  vec3 ink = vec3(0.0);
  if (g > 0.5) {
    vec2 tile = vec2(mod(g, uAtlasGrid.x), floor(g / uAtlasGrid.x));
    ink = cell.rgb * texture(uAtlas, (tile + fract(cp)) / uAtlasGrid).a;
  }
  vec3 glow = (textureLod(uGlowMap, uv, 1.2).rgb + textureLod(uGlowMap, uv, 3.2).rgb) * 0.5 * uGlow;
  float back = max(uOpaque, texture(uBack, uv).r);
  o = vec4(uBg * back + glow + ink, max(back, max(ink.r, max(ink.g, ink.b))));
}`;

export function program(gl: GL, vert: string, frag: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link error");
  const at = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(p),
    u(name: string) {
      if (!at.has(name)) at.set(name, gl.getUniformLocation(p, name));
      return at.get(name)!;
    },
  };
}

export function texture(gl: GL, unit: number, linear = false, mip = false) {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : linear ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear || mip ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** The glyph atlas for one context; rebuilt when the cell size or the loaded fonts change. */
export class Atlas {
  ink: Uint8Array = new Uint8Array(256);
  rows = 1;
  private tile = 0;
  private version = -1;
  private stale = false;
  private tex: WebGLTexture;
  constructor(private gl: GL, private unit: number, private charset: Charset, private font: string, private weight: number) {
    this.tex = texture(gl, unit, true);
    document.fonts?.addEventListener?.("loadingdone", () => (this.stale = true));
    void document.fonts?.ready.then(() => (this.stale = true));
  }
  ensure(cell: number) {
    const tile = Math.min(96, Math.max(12, Math.ceil(cell * 2)));
    if (tile === this.tile && this.version === this.charset.version && !this.stale) return;
    this.tile = tile;
    this.version = this.charset.version;
    this.stale = false;
    const a = buildAtlas(this.charset.chars, tile, this.font, this.weight);
    this.ink = a.ink;
    this.rows = a.rows;
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + this.unit);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a.canvas);
  }
}
