import { Charset } from "./charset";
import { watchCanvasSize } from "./screen";
import { PageLayer, type PageTheme, type Rect, type Warp } from "./layer";
import { Sheet } from "./sheet";
import { Sky } from "./sky";

export interface Frame {
  t: number;
  dt: number;
  /** The screen, in cells, and CSS pixels per cell. */
  cols: number;
  rows: number;
  cell: number;
  vw: number;
  vh: number;
  scrollY: number;
  /** Document height in cells. */
  docRows: number;
  phone: boolean;
  /** Visitor prefers reduced motion: draw a still picture. */
  still: boolean;
  /** 1 normally, lower when the device is struggling: draw fewer points. */
  quality: number;
  sky: Sky;
  sheet: Sheet;
  /** Glyph -> index, for drawing exact glyphs on the sheet. */
  charset: Charset;
}

export interface Scene {
  /** Once, before the first frame: upload point clouds. */
  init?(f: Frame): void;
  /** After every layout change: read positions here, not per frame. */
  layout?(f: Frame): void;
  /** Every frame: move the camera and draw the sky. */
  drawSky(f: Frame): void;
  /** About 30 times a second: add light to the page layer inside stages. Rows are sheet rows. */
  light?(f: Frame, stage: (id: string) => Rect | null): void;
  /** Draw exact glyphs on the page layer. */
  solid?(f: Frame, stage: (id: string) => Rect | null): void;
  /** Before the page is measured: take off any transforms you put on it. */
  beforeLayout?(f: Frame): void;
  /** Move or hide the drawn cells of an element, for transitions. */
  warp?: Warp;
  /** 0..1: how much of an element is there; scales how strongly it hides the sky. */
  presence?(el: HTMLElement): number;
  /** True while the page layer moves: it is then redrawn every frame instead of about 30 times a second. */
  busy?(): boolean;
  /** Light of the sky behind a screen position (0..1, 0..1); headlines pick it up. */
  tint?(u: number, v: number): readonly [number, number, number];
}

export interface PageOptions {
  /** The fixed canvas behind everything. */
  canvas: HTMLCanvasElement;
  root: HTMLElement;
  scene: Scene;
  theme: PageTheme;
  font: string;
  weight?: number;
  /** Target cell size in CSS pixels. */
  cell?: { wide: number; phone: number };
  glow?: number;
  background?: [number, number, number];
  /** Radius of the light-bending ring that follows the pointer, in cells. 0 = off. */
  lens?: number;
}

export interface AsciiPage {
  readonly frame: Frame;
  /** Re-read the DOM after changing content. */
  refresh(): void;
  /** Draw one frame at time t (tests, screenshots). */
  renderAt(t: number, dt?: number): void;
  stats: { ms: number; quality: number; fps: number };
}

const DARK = [0, 0, 0] as const;

/** Start drawing a page in characters. Throws if the browser can't, leaving plain HTML in place. */
export function createPage(o: PageOptions): AsciiPage {
  const charset = new Charset();
  const look = { font: o.font, weight: o.weight ?? 500, glow: o.glow ?? 0.14, background: o.background ?? ([0.006, 0.009, 0.011] as [number, number, number]) };
  const layer = new PageLayer(charset, o.theme);
  const sky = new Sky(o.canvas, charset, look);
  const sheet = new Sheet(o.root, charset, look);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const lens = { x: 0, y: 0, tx: 0, ty: 0, power: 0, seen: -10 };
  const stats = { ms: 0, quality: 1, fps: 0 };
  let dirty = true;
  let moved = true; // the page layer must be redrawn
  let sheetAt = -1;

  const frame: Frame = { t: 0, dt: 0, cols: 1, rows: 1, cell: 8, vw: 1, vh: 1, scrollY: 0, docRows: 1, phone: false, still: reduce.matches, quality: 1, sky, sheet, charset };
  const stage = (id: string): Rect | null => {
    const r = layer.stages.get(id);
    const c = frame.cell;
    return r ? { x: r.x / c, y: r.y / c - sheet.row0, w: r.w / c, h: r.h / c } : null;
  };

  const refresh = () => {
    o.scene.beforeLayout?.(frame);
    layer.measure(o.root, frame.cell);
    frame.docRows = o.root.getBoundingClientRect().height / frame.cell;
    o.scene.layout?.(frame);
    dirty = moved = true;
  };

  o.scene.init?.(frame);
  watchCanvasSize(o.canvas, (w, h) => {
    const box = o.canvas.getBoundingClientRect();
    const phone = box.width < 720;
    const cols = Math.round(box.width / (phone ? (o.cell?.phone ?? 5.5) : (o.cell?.wide ?? 8)));
    const dev = w / cols;
    const rows = Math.ceil(h / dev);
    Object.assign(frame, { cols, rows, cell: box.width / cols, vw: box.width, vh: box.height, phone });
    document.documentElement.style.setProperty("--cell", `${frame.cell}px`);
    sky.resize(cols, rows, dev);
    sheet.resize(cols, Math.ceil(rows * 1.6), dev, w / box.width);
    refresh();
  });
  let lastSize = "";
  new ResizeObserver(() => {
    const b = o.root.getBoundingClientRect();
    const key = `${b.width}x${b.height}`;
    if (key !== lastSize) {
      lastSize = key;
      refresh();
    }
  }).observe(o.root);
  void document.fonts?.ready.then(refresh);
  document.fonts?.addEventListener?.("loadingdone", refresh);
  reduce.addEventListener("change", () => {
    frame.still = reduce.matches;
    dirty = moved = true;
  });
  addEventListener("scroll", () => (dirty = true), { passive: true });
  for (const e of ["pointerover", "focusin", "focusout", "click"]) addEventListener(e, () => (dirty = moved = true), { passive: true });
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    if (lens.power < 0.02) [lens.x, lens.y] = [e.clientX, e.clientY];
    [lens.tx, lens.ty] = [e.clientX, e.clientY];
    lens.seen = performance.now() / 1000;
  }, { passive: true });

  function render(t: number, dt: number) {
    const t0 = performance.now();
    const { cell, rows, still } = frame;
    frame.t = t;
    frame.dt = dt;
    frame.scrollY = Math.max(0, window.scrollY);
    frame.quality = stats.quality;
    const follow = (k: number) => 1 - Math.exp(-dt * k);

    const awake = !still && performance.now() / 1000 - lens.seen < 3 ? 1 : 0;
    lens.power += (awake - lens.power) * follow(4);
    lens.x += (lens.tx - lens.x) * follow(14);
    lens.y += (lens.ty - lens.y) * follow(14);
    o.scene.drawSky(frame);
    sky.end(still ? 1 : follow(26), [lens.x / cell, lens.y / cell, (o.lens ?? 0) * lens.power]);

    const top = frame.scrollY / cell;
    if (sheet.follow(top, rows, frame.docRows)) moved = true;
    if (moved || o.scene.busy?.() || t - sheetAt > 0.03 || t < sheetAt) {
      const step = Math.min(1, Math.max(0, t - sheetAt)) || dt;
      sheetAt = t;
      moved = false;
      sheet.clear();
      o.scene.light?.(frame, stage);
      sheet.resolve();
      layer.shade(sheet, cell, o.scene.presence?.bind(o.scene));
      o.scene.solid?.(frame, stage);
      const drop = sheet.row0 - top;
      const tint = o.scene.tint;
      layer.draw(sheet, cell, t, step, still, (x, y) => (tint ? tint.call(o.scene, x / frame.cols, (y + drop) / rows) : DARK), o.scene.warp?.bind(o.scene));
      sheet.show();
    }
    stats.ms += (performance.now() - t0 - stats.ms) * 0.08;
  }

  let last = performance.now();
  let best = 34; // this display's frame time, in ms
  let avg = 16;
  let slow = 0;
  function tick(now: number) {
    requestAnimationFrame(tick);
    const gap = now - last;
    last = now;
    if (gap > 200) return;
    avg += (gap - avg) * 0.05;
    stats.fps = 1000 / avg;
    best = Math.min(best * 1.0005, Math.max(4, avg));
    if (frame.still && !dirty) return;
    dirty = false;
    render(frame.still ? 8 : now / 1000, Math.min(0.05, gap / 1000));
    // Draw fewer points on devices that can't keep up with their own screen.
    slow = avg > Math.max(18, best * 1.4) ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 60 && stats.quality > 0.35) {
      stats.quality *= 0.8;
      slow = 0;
    }
  }
  // The browser may take the graphics card away (phones do, for background tabs): show the plain page
  // meanwhile, and start again when it comes back.
  for (const c of [o.canvas, sheet.canvas]) {
    c.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      document.documentElement.classList.remove("ascii-on");
    });
    c.addEventListener("webglcontextrestored", () => location.reload());
  }
  if (!new URLSearchParams(location.search).has("test")) requestAnimationFrame(tick);
  document.documentElement.classList.add("ascii-on");
  return {
    frame, refresh, stats,
    renderAt(t, dt = 1) {
      moved = true;
      render(t, dt);
    },
  };
}
