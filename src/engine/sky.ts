// The layer behind the page: clouds of 3D points seen through a camera, all on the GPU.
//   points -> light per cell (half-float) -> eased over time -> glyph per cell -> screen
// The JavaScript side only sets a camera, so it keeps up with fast displays and phones.

import type { Charset } from "./charset";
import { Atlas, GLYPHS, program, QUAD, texture, type GL } from "./glyphs";
import { DEFAULT_RAMP } from "./light";

const POINTS = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aCol;
uniform vec3 uEye, uF, uR, uU;
uniform vec3 uProj;   // focal length, screen x, screen y (cells)
uniform vec2 uGrid;
uniform float uGain, uCap, uRef, uOpen, uTime;
uniform int uKind;    // 0 = stars, 1 = dust, 2 = far stars (directions, at infinity)
flat out vec2 vAt;
flat out vec4 vCol;
flat out float vSharp;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 1.0;
  vCol = vec4(0.0); vAt = vec2(0.0); vSharp = 0.0;
  vec3 d;
  if (uKind == 2) d = aPos;
  else {
    float s = (1.0 - uOpen) * (1.0 - uOpen);
    float k = 1.0 + s * (0.6 + 2.2 * fract(float(gl_VertexID) * 0.61803));
    d = aPos * vec3(k, 1.0 + s * 14.0, k) - uEye;
  }
  float z = dot(d, uF);
  if (z < (uKind == 2 ? 0.15 : 0.02)) return;
  vec2 at = uProj.yz + uProj.x * vec2(dot(d, uR), -dot(d, uU)) / z;
  if (at.x < -2.0 || at.y < -2.0 || at.x > uGrid.x + 2.0 || at.y > uGrid.y + 2.0) return;
  float w = min(uCap, uRef * uRef / (z * z) * uGain);
  if (uKind == 2) {
    float q = aCol.y;
    float v = aCol.x * uGain * (0.65 + 0.35 * sin(uTime * (0.6 + q * 2.4) + q * 60.0));
    vCol = vec4(v * (q < 0.3 ? 1.0 : 0.8), v * 0.88, v * (q < 0.3 ? 0.7 : 1.0), 0.0);
    vSharp = 1.0;
  } else if (uKind == 1) vCol = vec4(0.0, 0.0, 0.0, w);
  else {
    vCol = vec4(aCol * w, 0.0);
    vSharp = (1.0 - smoothstep(0.6, 1.1, z)) * step(0.1, w);
  }
  vAt = at;
  gl_PointSize = uKind == 1 ? 5.0 : 3.0;
  gl_Position = vec4(at / uGrid * 2.0 - 1.0, 0.0, 1.0);
}`;

// Points that travel from one shape to another. Each point leaves at its own moment, and `uWarp` bends
// the way there: burst (outwards), swirl (turns), shift (sideways, in bands), drip (down).
const MORPH = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aCol;
layout(location = 2) in vec3 bPos;
layout(location = 3) in vec4 bCol;
uniform vec3 uEye, uF, uR, uU, uProj;
uniform vec2 uGrid;
uniform vec4 uWarp;
uniform float uGain, uCap, uRef, uOpen, uTime, uMix, uPulse;
flat out vec2 vAt;
flat out vec4 vCol;
flat out float vSharp;
float hash(uint n) {
  n = (n ^ 61u) ^ (n >> 16); n *= 9u; n ^= n >> 4; n *= 0x27d4eb2du; n ^= n >> 15;
  return float(n & 0xffffu) / 65535.0;
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 1.0;
  vCol = vec4(0.0); vAt = vec2(0.0); vSharp = 0.0;
  uint id = uint(gl_VertexID);
  float r = hash(id), q = hash(id + 77777u);
  float m = smoothstep(0.0, 1.0, clamp(uMix * 1.5 - r * 0.5, 0.0, 1.0));
  float k = sin(3.14159265 * m);
  vec3 p = mix(aPos, bPos, m);
  float a = uWarp.y * k * (0.5 + 0.5 * q);
  p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz;
  p *= 1.0 + uWarp.x * k * (0.3 + 1.4 * q);
  p.x += uWarp.z * k * (0.4 + 0.6 * sin(floor(p.y * 9.0) * 2.4));
  p.y -= uWarp.w * k * q * q;
  p += 0.09 * k * sin(p.yzx * 6.0 + uTime + r * 6.0);
  float s = (1.0 - uOpen) * (1.0 - uOpen);
  p *= 1.0 + s * (0.6 + 2.2 * r);
  vec3 d = p - uEye;
  float z = dot(d, uF);
  if (z < 0.05) return;
  vec2 at = uProj.yz + uProj.x * vec2(dot(d, uR), -dot(d, uU)) / z;
  if (at.x < -2.0 || at.y < -2.0 || at.x > uGrid.x + 2.0 || at.y > uGrid.y + 2.0) return;
  vec4 c = mix(aCol, bCol, m);
  // Light running along the shape; a phase below 0 stays still.
  float phase = m < 0.5 ? aCol.a : bCol.a;
  if (phase >= 0.0) c.rgb *= 1.0 + uPulse * 7.0 * exp(-9.0 * fract(uTime * 0.22 - phase));
  float w = min(uCap, uRef * uRef / (z * z) * uGain);
  vCol = vec4(c.rgb * w * (1.0 + 0.5 * k), 0.0);
  vAt = at;
  gl_PointSize = 3.0;
  gl_Position = vec4(at / uGrid * 2.0 - 1.0, 0.0, 1.0);
}`;

const SPLAT = `#version 300 es
precision highp float;
precision highp int;
flat in vec2 vAt;
flat in vec4 vCol;
flat in float vSharp;
uniform int uKind;
out vec4 o;
void main() {
  vec2 d = abs(gl_FragCoord.xy - vAt);
  if (uKind == 1) { o = vCol * exp(-dot(d, d) * 1.4) * 0.45; return; }
  // Shared between neighbouring cells, always adding up to 1, so points glide from cell to cell.
  vec2 t = max(vec2(0.0), 1.0 - d);
  vec2 s = t * t * (3.0 - 2.0 * t);
  s = s * s * (3.0 - 2.0 * s);
  t = mix(t, s, vSharp);
  o = vCol * t.x * t.y;
}`;

const EASE = `#version 300 es
precision highp float;
uniform sampler2D uNew, uOld;
uniform float uMix;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 n = texelFetch(uNew, p, 0);
  // Dust reddens what it dims.
  vec3 c = n.rgb * exp(-n.a * vec3(0.8, 1.0, 1.2));
  o = vec4(mix(texelFetch(uOld, p, 0).rgb, c, uMix), 1.0);
}`;

const RESOLVE = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uLight;
uniform vec2 uGrid;
uniform vec3 uLens;      // centre and ring radius, in cells
uniform float uRamp[24]; // glyph index per brightness step
uniform float uInk[24];
uniform int uSteps;
layout(location = 0) out vec4 oCell;
layout(location = 1) out vec4 oGlow;
float hash(uvec2 p) {
  uint h = p.x * 374761393u + p.y * 668265263u + 1013904223u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float((h ^ (h >> 16)) & 0xffffu) / 65535.0;
}
void main() {
  vec2 at = gl_FragCoord.xy;
  float boost = 1.0;
  vec3 c = texelFetch(uLight, ivec2(at), 0).rgb;
  if (uLens.z > 0.3) {
    // A mass bends light: what you see at r came from r - R^2 / r.
    vec2 d = at - uLens.xy;
    float r = max(length(d), 0.01);
    float R = uLens.z;
    float edge = clamp((R * 4.5 - r) / (R * 2.0), 0.0, 1.0);
    if (edge > 0.0) {
      float q = (r - R) / (R * 0.35);
      c = texture(uLight, (uLens.xy + d * (1.0 - edge * R * R / (r * r))) / uGrid).rgb * (1.0 + 0.9 * exp(-q * q));
    }
  }
  float top = max(c.r, max(c.g, c.b));
  float v = min(1.0, log(1.0 + top * 4.0) / 4.0);
  oCell = vec4(0.0);
  oGlow = vec4(0.0, 0.0, 0.0, 1.0);
  if (v < 0.045) return;
  int i = clamp(int(floor((v + (hash(uvec2(at)) - 0.5) * 0.12) * float(uSteps))), 0, uSteps - 1);
  vec3 col = c / top * min(1.0, 0.16 + 1.05 * v);
  // Faint cells fade in instead of popping.
  col *= smoothstep(0.045, 0.09, v);
  oCell = vec4(col, uRamp[i] / 255.0);
  oGlow = vec4(col * (0.43 + 0.57 * uInk[i]), 1.0);
}`;

export type CloudKind = "stars" | "dust" | "far";
export interface Cloud {
  vao: WebGLVertexArrayObject;
  count: number;
  kind: CloudKind;
}

export interface View {
  eye: [number, number, number];
  forward: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  /** Focal length and the screen position of the view axis, in cells. */
  focal: number;
  x: number;
  y: number;
}

export interface CloudOptions {
  gain: number;
  /** Most light a single point may give. */
  cap?: number;
  /** Distance at which a point has brightness 1. */
  ref?: number;
  /** 0 = scattered, 1 = in place. */
  open?: number;
  /** Fraction of the points to draw (brightness is corrected). */
  part?: number;
}

/** A set of points that can morph into any other shape. */
export interface Shape {
  pos: WebGLBuffer;
  col: WebGLBuffer;
  count: number;
}
export interface MorphOptions extends CloudOptions {
  mix: number;
  /** burst, swirl, shift, drip */
  warp?: [number, number, number, number];
  /** Strength of the light that runs along the shape. */
  pulse?: number;
}

export class Sky {
  readonly gl: GL;
  cols = 1;
  rows = 1;
  private cell = 8;
  private view: View | null = null;
  private pairs = new Map<Shape, Map<Shape, WebGLVertexArrayObject>>();
  private pPoints; private pMorph; private pEase; private pResolve; private pGlyphs;
  private atlas: Atlas;
  private ramp: number[];
  private tNew; private tHist: WebGLTexture[]; private tCells; private tGlow;
  private fNew; private fHist: WebGLFramebuffer[]; private fCells;
  private flip = 0;
  private fresh = true;
  private empty: WebGLVertexArrayObject;
  private time = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    charset: Charset,
    private o: { font: string; weight: number; glow: number; background: [number, number, number] },
  ) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 is not available");
    if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("half-float rendering is not available");
    this.gl = gl;
    this.pPoints = program(gl, POINTS, SPLAT);
    this.pMorph = program(gl, MORPH, SPLAT);
    this.pEase = program(gl, QUAD, EASE);
    this.pResolve = program(gl, QUAD, RESOLVE);
    this.pGlyphs = program(gl, QUAD, GLYPHS);
    this.atlas = new Atlas(gl, 0, charset, o.font, o.weight);
    this.ramp = Array.from(DEFAULT_RAMP, (c) => charset.index(c));
    this.tNew = texture(gl, 1);
    this.tHist = [texture(gl, 2, true), texture(gl, 3, true)];
    this.tCells = texture(gl, 4);
    this.tGlow = texture(gl, 5, true, true);
    texture(gl, 6);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.fNew = gl.createFramebuffer()!;
    this.fHist = [gl.createFramebuffer()!, gl.createFramebuffer()!];
    this.fCells = gl.createFramebuffer()!;
    this.empty = gl.createVertexArray()!;
  }

  cloud(kind: CloudKind, pos: Float32Array, col?: Float32Array): Cloud {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    [pos, col].forEach((data, i) => {
      if (!data) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
    });
    return { vao, count: pos.length / 3, kind };
  }

  resize(cols: number, rows: number, cell: number) {
    const { gl } = this;
    Object.assign(this, { cols, rows, cell });
    const bind = (unit: number, t: WebGLTexture, half: boolean) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, cols, rows, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    };
    bind(1, this.tNew, true);
    bind(2, this.tHist[0], true);
    bind(3, this.tHist[1], true);
    bind(4, this.tCells, false);
    bind(5, this.tGlow, false);
    const attach = (f: WebGLFramebuffer, ...t: WebGLTexture[]) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      t.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0));
      gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    };
    attach(this.fNew, this.tNew);
    attach(this.fHist[0], this.tHist[0]);
    attach(this.fHist[1], this.tHist[1]);
    attach(this.fCells, this.tCells, this.tGlow);
    this.fresh = true;
  }

  /** Start a frame. */
  begin(view: View, time: number) {
    const { gl, pPoints: p } = this;
    this.view = view;
    this.time = time;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fNew);
    gl.viewport(0, 0, this.cols, this.rows);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    p.use();
    this.aim(p, view);
  }

  /** Points that can turn into another shape: 3 numbers per position; RGB and a phase (-1 = no pulse) per colour. */
  shape(pos: Float32Array, col: Float32Array): Shape {
    const { gl } = this;
    const upload = (data: Float32Array) => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return b;
    };
    return { pos: upload(pos), col: upload(col), count: pos.length / 3 };
  }

  /** Draw the points of `a` on their way to `b`; mix 0 is a, 1 is b. */
  morph(a: Shape, b: Shape, o: MorphOptions) {
    const { gl, pMorph: p, view, time } = this;
    if (!view) return;
    const known = this.pairs.get(a) ?? new Map<Shape, WebGLVertexArrayObject>();
    this.pairs.set(a, known);
    let vao = known.get(b);
    if (!vao) {
      vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      ([[a.pos, 3], [a.col, 4], [b.pos, 3], [b.col, 4]] as const).forEach(([buffer, size], i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0);
      });
      known.set(b, vao);
    }
    const part = o.part ?? 1;
    p.use();
    this.aim(p, view);
    gl.uniform1i(p.u("uKind"), 0);
    gl.uniform4f(p.u("uWarp"), ...(o.warp ?? [0, 0, 0, 0]));
    gl.uniform1f(p.u("uGain"), o.gain / part);
    gl.uniform1f(p.u("uCap"), o.cap ?? 3);
    gl.uniform1f(p.u("uRef"), o.ref ?? 1);
    gl.uniform1f(p.u("uOpen"), o.open ?? 1);
    gl.uniform1f(p.u("uTime"), time);
    gl.uniform1f(p.u("uMix"), o.mix);
    gl.uniform1f(p.u("uPulse"), o.pulse ?? 0);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.POINTS, 0, Math.floor(Math.min(a.count, b.count) * part));
  }

  private aim(p: ReturnType<typeof program>, view: View) {
    const { gl } = this;
    gl.uniform3fv(p.u("uEye"), view.eye);
    gl.uniform3fv(p.u("uF"), view.forward);
    gl.uniform3fv(p.u("uR"), view.right);
    gl.uniform3fv(p.u("uU"), view.up);
    gl.uniform3f(p.u("uProj"), view.focal, view.x, view.y);
    gl.uniform2f(p.u("uGrid"), this.cols, this.rows);
  }

  add(c: Cloud, o: CloudOptions) {
    const { gl, pPoints: p } = this;
    if (!this.view || o.gain <= 0) return;
    const part = o.part ?? 1;
    p.use();
    gl.uniform1i(p.u("uKind"), c.kind === "stars" ? 0 : c.kind === "dust" ? 1 : 2);
    gl.uniform1f(p.u("uGain"), c.kind === "far" ? o.gain : o.gain / part);
    gl.uniform1f(p.u("uCap"), o.cap ?? 3);
    gl.uniform1f(p.u("uRef"), o.ref ?? 1);
    gl.uniform1f(p.u("uOpen"), o.open ?? 1);
    gl.uniform1f(p.u("uTime"), this.time);
    gl.bindVertexArray(c.vao);
    gl.drawArrays(gl.POINTS, 0, Math.floor(c.count * part));
  }

  /** Turn the light into glyphs and show it. `mix` (0..1) is how fast light may change this frame. */
  end(mix: number, lens: [number, number, number]) {
    const { gl } = this;
    this.atlas.ensure(this.cell);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.empty);
    const from = this.flip;
    const to = (this.flip = 1 - from);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fHist[to]);
    this.pEase.use();
    gl.uniform1i(this.pEase.u("uNew"), 1);
    gl.uniform1i(this.pEase.u("uOld"), 2 + from);
    gl.uniform1f(this.pEase.u("uMix"), this.fresh ? 1 : mix);
    this.fresh = false;
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const r = this.pResolve;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fCells);
    r.use();
    gl.uniform1i(r.u("uLight"), 2 + to);
    gl.uniform2f(r.u("uGrid"), this.cols, this.rows);
    gl.uniform3f(r.u("uLens"), ...lens);
    gl.uniform1fv(r.u("uRamp[0]"), this.ramp);
    gl.uniform1fv(r.u("uInk[0]"), this.ramp.map((g) => this.atlas.ink[g] / 255));
    gl.uniform1i(r.u("uSteps"), this.ramp.length);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE5);
    gl.generateMipmap(gl.TEXTURE_2D);

    const g = this.pGlyphs;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    g.use();
    gl.uniform1i(g.u("uAtlas"), 0);
    gl.uniform1i(g.u("uCells"), 4);
    gl.uniform1i(g.u("uGlowMap"), 5);
    gl.uniform1i(g.u("uBack"), 6);
    gl.uniform2f(g.u("uGrid"), this.cols, this.rows);
    gl.uniform2f(g.u("uView"), this.canvas.width, this.canvas.height);
    gl.uniform2f(g.u("uAtlasGrid"), 16, this.atlas.rows);
    gl.uniform1f(g.u("uCell"), this.cell);
    gl.uniform1f(g.u("uGlow"), this.o.glow);
    gl.uniform1f(g.u("uOpaque"), 1);
    gl.uniform3fv(g.u("uBg"), this.o.background);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
