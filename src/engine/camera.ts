// A camera that orbits a point, and the link between scrolling and camera stops.

import type { Frame } from "./page";
import type { View } from "./sky";

export interface OrbitCamera {
  /** Point looked at. */
  tx: number; ty: number; tz: number;
  /** Angles in radians. Pitch 0 looks from the side, 1.57 straight down. */
  yaw: number;
  pitch: number;
  roll: number;
  dist: number;
  /** Focal length, in units of the view size. */
  zoom: number;
  /** Where the target sits on screen, as a fraction of the screen from its centre. */
  sx: number; sy: number;
  /** Brightness of the scene. */
  light: number;
}

/** 3D point -> screen cell x, y and depth. */
export type Projector = (x: number, y: number, z: number) => [number, number, number];

export function lookThrough(f: Frame, cam: OrbitCamera): { view: View; project: Projector; size: number } {
  const { cols, rows } = f;
  const cy = Math.cos(cam.pitch), sy = Math.sin(cam.pitch);
  const eye: View["eye"] = [cam.tx + cam.dist * cy * Math.cos(cam.yaw), cam.ty + cam.dist * sy, cam.tz + cam.dist * cy * Math.sin(cam.yaw)];
  const F: View["forward"] = [-cy * Math.cos(cam.yaw), -sy, -cy * Math.sin(cam.yaw)];
  // Right and up, turned by the roll.
  const rx = -Math.sin(cam.yaw), rz = Math.cos(cam.yaw);
  const ux = -sy * Math.cos(cam.yaw), uy = cy, uz = -sy * Math.sin(cam.yaw);
  const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
  const right: View["right"] = [rx * cr + ux * sr, uy * sr, rz * cr + uz * sr];
  const up: View["up"] = [ux * cr - rx * sr, uy * cr, uz * cr - rz * sr];
  const size = f.phone ? cols * 1.25 : Math.min(cols, rows * 1.7);
  const view: View = { eye, forward: F, right, up, focal: cam.zoom * size, x: cols * (0.5 + cam.sx), y: rows * (0.5 + cam.sy) };
  const project: Projector = (x, y, z) => {
    const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2];
    const q = dx * F[0] + dy * F[1] + dz * F[2];
    return [view.x + (view.focal * (dx * right[0] + dy * right[1] + dz * right[2])) / q, view.y - (view.focal * (dx * up[0] + dy * up[1] + dz * up[2])) / q, q];
  };
  return { view, project, size };
}

/** Between two stops. Turns the short way round; distance and light change by ratio, so zooms feel even. */
export function mixCameras<C extends OrbitCamera>(a: C, b: C, m: number): C {
  const out = { ...a };
  for (const k of Object.keys(a) as (keyof C)[]) out[k] = ((a[k] as number) + ((b[k] as number) - (a[k] as number)) * m) as C[keyof C];
  const turn = ((((b.yaw - a.yaw) % 6.28318) + 9.42478) % 6.28318) - 3.14159;
  out.yaw = a.yaw + turn * m;
  out.dist = a.dist * (b.dist / a.dist) ** m;
  out.light = a.light > 0 && b.light > 0 ? a.light * (b.light / a.light) ** m : a.light + (b.light - a.light) * m;
  return out;
}

/** Scroll position as a "section number": 0 at the first section, 1.5 halfway from the second to the third. */
export class ScrollPath {
  at = -1;
  /** 1 when a section is centred, 0 when a neighbour is. */
  weights: number[] = [];
  private centres: number[] = [];
  constructor(private sections: HTMLElement[]) {}

  /** Call from the scene's layout(). */
  measure(f: Frame) {
    const y = window.scrollY;
    const last = this.sections.length - 1;
    this.centres = this.sections.map((s, i) => {
      const b = s.getBoundingClientRect();
      return i === 0 ? f.vh / 2 : i === last ? f.docRows * f.cell - f.vh / 2 : b.top + y + b.height / 2;
    });
  }

  /** Call once per frame, first thing in drawSky(). */
  update(f: Frame): number {
    const c = this.centres;
    const mid = f.scrollY + f.vh / 2;
    let i = 0;
    while (i < c.length - 2 && mid > c[i + 1]) i++;
    const s = c.length < 2 ? 0 : Math.max(0, Math.min(1, (mid - c[i]) / (c[i + 1] - c[i])));
    // Slows down near each stop, without ever standing still while the visitor scrolls.
    const raw = i + (0.25 * s + 0.75 * s * s * (3 - 2 * s));
    // With reduced motion, cut between the stops instead of flying.
    if (f.still) this.at = Math.round(raw);
    else this.at = this.at < 0 || f.dt >= 1 ? raw : this.at + (raw - this.at) * (1 - Math.exp(-f.dt * 6));
    this.weights = this.sections.map((_, k) => Math.max(0, Math.min(1, 1 - Math.abs(this.at - k))));
    return this.at;
  }

  /** The camera for this moment, from a function that gives the camera at stop k. */
  camera<C extends OrbitCamera>(stop: (k: number) => C): C {
    if (this.sections.length < 2) return stop(0);
    const a = Math.min(this.sections.length - 2, Math.max(0, Math.floor(this.at)));
    return mixCameras(stop(a), stop(a + 1), this.at - a);
  }
}
