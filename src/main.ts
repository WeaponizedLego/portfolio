import { createPage, hash2, lookThrough, mixCameras, type Cloud, type OrbitCamera, type Projector, type Scene, type Shape } from "./engine";
import { arrival, BLEED, drawWindow } from "./bleed";
import { costAt, GATES, LIGHT, listener, POINTS, SHAPES, strand, SUN, tool, WARD, WATER, WORLDS, type Vec } from "./shapes";
import { ease, Tour } from "./tour";
import "./style.css";

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const all = <T extends HTMLElement>(s: string) => [...document.querySelectorAll<T>(s)];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const root = document.documentElement;

const views = all<HTMLElement>(".view");
const HOME = 0;
const term = $(".term");
const labels = $("#labels");
const status = all<HTMLAnchorElement>("#status a:not(.esc)");
/** The stops of a tour, as view numbers. Home belongs to none. */
const stopsOf = (tour?: string) => views.flatMap((v, i) => (tour && v.dataset.tour === tour ? [i] : []));
const viewAt = () => Math.max(0, views.findIndex((v) => `#${v.id}` === location.hash));

// ---- cameras and labels, one per view ----------------------------------------------------------
const base: OrbitCamera = { tx: 0, ty: 0, tz: 0, yaw: 1.57, pitch: 0.1, roll: 0, dist: 3, zoom: 1.1, sx: 0, sy: 0, light: 1 };
const wide: OrbitCamera[] = [
  { ...base, pitch: -0.05, dist: 3, zoom: 1.4, sy: -0.15, ty: 0.1, light: 1 },
  { ...base, yaw: 0.7, pitch: 0.5, dist: 4.3, zoom: 1.25, sx: 0.23, sy: 0.02, light: 1.1 },
  { ...base, yaw: 2.2, pitch: 0.42, dist: 5, zoom: 1.2, sx: -0.24, light: 1 },
  { ...base, tx: 0.2, yaw: -1.08, pitch: 0.24, dist: 4.7, zoom: 1.25, sx: 0.21, light: 0.8 },
  { ...base, yaw: -1.95, pitch: 0.42, dist: 4, zoom: 1.2, sx: -0.23, sy: 0.02, light: 0.75 },
  { ...base, yaw: 0.4, pitch: 0.3, dist: 4.2, zoom: 1.2, sx: 0.23, light: 0.8 },
  { ...base, yaw: 2.6, pitch: 0.25, dist: 4.6, zoom: 1.15, sx: -0.24, light: 0.95 },
  { ...base, ty: -0.1, yaw: 0.6, pitch: 0.13, dist: 5.1, zoom: 1.2, sx: 0.23, light: 0.9 },
  { ...base, yaw: 1.2, pitch: 0.12, roll: 0.42, dist: 5.6, zoom: 1.15, sx: -0.23, light: 0.8 },
  { ...base, yaw: 0.9, pitch: 0.46, dist: 4.4, zoom: 1.2, sx: 0.23, light: 0.85 },
  { ...base, ty: 0.08, yaw: -1.35, pitch: 0.26, dist: 5.9, zoom: 1.2, sx: -0.24, light: 1.2 },
  { ...base, yaw: 0.85, pitch: 0.55, dist: 5.3, zoom: 1.2, sx: 0.24, light: 1.1 },
  { ...base, ty: 0.02, yaw: -1.4, pitch: 0.2, dist: 6.2, zoom: 1.2, sx: -0.24, light: 1.2 },
  { ...base, yaw: 0.5, pitch: 0.42, dist: 7.7, zoom: 1.2, sx: 0.23, light: 1 },
  { ...base, yaw: 0.8, pitch: 0.62, dist: 6, zoom: 1.2, sx: -0.24, light: 0.95 },
  { ...base, yaw: -1.4, pitch: 0.08, dist: 7.6, zoom: 1.2, sx: 0.23, light: 0.95 },
  { ...base, yaw: -1.57, pitch: 0.14, dist: 7.9, zoom: 1.2, sx: -0.24, light: 1 },
  { ...base, yaw: -1.2, pitch: 0.42, dist: 6.2, zoom: 1.2, sx: 0.23, light: 1 },
  { ...base, yaw: -1.25, pitch: 0.28, dist: 6.5, zoom: 1.2, sx: -0.24, light: 0.95 },
  { ...base, yaw: -1.57, pitch: 0.08, dist: 7.6, zoom: 1.2, sx: 0.23, light: 1 },
  { ...base, yaw: 0.6, pitch: 0.6, roll: 0.18, dist: 4.9, zoom: 1.2, sx: -0.24, light: 1.05 },
];
const tall: Partial<OrbitCamera>[] = [{ sy: -0.33, zoom: 1.5 }, ...Array.from({ length: wide.length - 1 }, () => ({ sx: 0, sy: -0.29, zoom: 1.2 }))];
/** How much each view turns by itself: a full turn (rad/s) or a sway (rad). */
const TURN = [0, 0.05, 0.07, 0, 0, 0.09, 0.08, 0.08, 0.16, 0.04, 0, 0, 0, 0.06, 0, 0, 0, 0, 0, 0, 0.05];
const SWAY = [0.16, 0, 0, 0.16, 0.14, 0, 0, 0, 0, 0, 0.22, 0.3, 0.25, 0, 0.3, 0.24, 0.2, 0.26, 0.2, 0.24, 0];

const LABELS: { text: string; at: Vec }[][] = [
  [],
  [{ text: "shared network", at: [0, 0.55, 0] }, { text: "workloads", at: [0.88, 0.3, 0.44] }, { text: "sandboxes", at: [-0.88, 0.3, -0.44] }],
  [],
  ["tag", "build", "check", "deploy"].map((text, i) => ({ text, at: [GATES[i], 0.56, 0] as Vec })),
  [{ text: "one feature, one day", at: [0.35, -0.2 + costAt(0.35, -0.1), -0.1] }],
  [{ text: "one job", at: [0, 0.26, 0] }],
  [{ text: "gateway", at: [0, 0.4, 0] }, ...["logs", "metrics", "cost"].map((text, i) => ({ text, at: tool([12, 8, 3][i]).map((v) => v * 1.18) as Vec }))],
  [{ text: "what users see", at: [0, 1.02, 0] }, { text: "what I build", at: [0, WATER - 0.75, 0] }],
  [{ text: "request", at: strand(0.75, 0) }, { text: "answer", at: strand(-0.55, 1) }],
  [{ text: "one update", at: [0, 0.98, 0] }, { text: "every listener", at: listener(3).map((v, i) => (i === 1 ? v + 0.17 : v)) as Vec }],
  [{ text: "before", at: [-0.82, -0.72, 0] }, { text: "after", at: [0.82, -0.72, 0] }],
  [{ text: "new version", at: [0.35, 0.5, 0.2] }, { text: "still on the old one", at: [-0.95, 0.24, -0.95] }],
  [{ text: "raw logs", at: [0, 1.32, 0] }, { text: "slowest first", at: [0, -1.24, 0] }],
  WORLDS.map(({ name, at, size }) => ({ text: name, at: [at[0], at[1] + size + 0.12, at[2]] as Vec })),
  [{ text: "one app", at: [0.95, 0.3, -0.95] }, { text: "one account", at: [-0.95, 0.3, 0.95] }],
  [{ text: "the whole library", at: [-0.6, 1.14, -0.2] }, { text: "one photo", at: [0.3, -0.68, 0.75] }],
  ["agents", "tools", "files"].map((text, i) => ({ text, at: [[-1.05, 0, 1.05][i], 0.98, 0] as Vec })),
  [{ text: "the ward", at: [0, 0.42, WARD + 0.1] }, { text: "wave after wave", at: [0, 0.3, -1.25] }],
  [{ text: "one file", at: [-0.95, 0.72, 0] }, { text: "encrypted pieces", at: [0.85, 1.02, 0] }],
  [{ text: "health", at: [0.45, 0.56, 0] }, { text: "action bar", at: [0.1, -0.78, 0] }],
  [{ text: "you are here", at: [SUN[0], SUN[1] + 0.16, SUN[2]] }],
];
/** Document area of the text in the current view, CSS px; labels keep out of it. */
let copy: DOMRect | null = null;
let pins: { el: HTMLElement; at: Vec }[] = [];

/** With reduced motion nothing is drawn until something changes, so say when it does. */
const redraw = () => { if (page?.frame.still) page.refresh(); };

// ---- changing view -------------------------------------------------------------------------------
let page: ReturnType<typeof createPage> | undefined;
/** On a phone a long tour does not fit in the status line, so keep the current stop in sight. */
function centreStop() {
  const bar = $("#status"), here = bar.querySelector<HTMLElement>("[aria-current]");
  if (here) bar.scrollLeft = here.offsetLeft - (bar.clientWidth - here.offsetWidth) / 2;
}
document.fonts.ready.then(centreStop); // the font changes the widths
function show(k: number) {
  views.forEach((v, i) => v.classList.toggle("on", i === k));
  root.classList.toggle("touring", k !== HOME);
  status.forEach((a, i) => {
    if (k !== HOME) a.hidden = a.dataset.tour !== views[k].dataset.tour;
    if (i + 1 === k) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  centreStop();
  pins = LABELS[k].map(({ text, at }) => {
    const el = document.createElement("span");
    const b = document.createElement("b");
    b.textContent = text;
    el.append(b);
    return { el, at };
  });
  labels.replaceChildren(...pins.map((p) => p.el));
  window.scrollTo({ top: 0, behavior: "instant" });
  document.title = k === HOME ? "Glen Jensen, platform engineer" : `${views[k].id}, Glen Jensen`;
  page?.refresh();
}
/** The real text cannot be measured while it is moved, so transforms come off first. */
function still(k: number) {
  const s = views[k].style;
  s.transform = s.opacity = s.transformOrigin = "";
}
const tour = new Tour(
  (k) => {
    still(tour.from);
    show(k);
  },
  () => {
    still(tour.at);
    if (tour.at === HOME) select(sel, true);
    else views[tour.at].querySelector<HTMLElement>("h2")!.focus({ preventScroll: true });
  },
);
for (const h of all("h2")) h.tabIndex = -1;
const open = (k: number) => {
  if (k >= 0 && k < views.length && k !== tour.target) location.hash = views[k].id;
};
addEventListener("hashchange", () => {
  if (!page) return;
  skipIntro();
  tour.go(viewAt());
  redraw();
});

// ---- the terminal ------------------------------------------------------------------------------------
const rows = all<HTMLElement>("#menu [data-cmd]");
const typed = $("#typed");
const out = $("#out");
if (matchMedia("(pointer: coarse)").matches) out.textContent = "Tap a folder to open it.";
let sel = 0;
let line = "";
let jolt = 0; // the cloud is shaken when a command fails

function select(i: number, focus = false) {
  sel = (i + rows.length) % rows.length;
  rows.forEach((r, k) => r.toggleAttribute("data-on", k === sel));
  if (focus) rows[sel].focus({ preventScroll: true });
  redraw();
}
const say = (s: string) => (out.textContent = s);
function type(s: string) {
  line = s.slice(0, 40);
  typed.textContent = line;
}
function run(input: string) {
  const [cmd = "", ...args] = input.trim().toLowerCase().split(/\s+/);
  const name = (["cd", "open", "cat", "ls"].includes(cmd) && args[0] ? args[0] : cmd).replace(/^\.\/|\/$/g, "");
  type("");
  const stop = views.findIndex((v) => v.id === name);
  if (stop > HOME) return open(stop);
  if (rows.some((r) => r.dataset.cmd === name)) {
    jolt = 1;
    return say(`${name}: not deployed yet. platform/, backend/ and projects/ are up.`);
  }
  if (cmd === "help") return say("Commands: ls, open platform, open backend, open projects, whoami, clear. Or use the arrow keys and Enter.");
  if (cmd === "ls") return say(rows.map((r) => `${r.dataset.cmd}/`).join("  "));
  if (cmd === "whoami") return say("You are a visitor. I am Glen.");
  if (cmd === "clear") return say("");
  if (cmd === "sudo") return say("Denied. Ask for a role with one job.");
  if (cmd) {
    jolt = 0.6;
    say(`${cmd}: command not found. Try help.`);
  }
}
rows.forEach((r, i) => {
  r.addEventListener("pointerenter", (e) => e.pointerType !== "touch" && select(i));
  r.addEventListener("focus", () => select(i));
  if (r.tagName === "BUTTON") r.addEventListener("click", () => run(r.dataset.cmd!));
});

// ---- keyboard, wheel and swipe ---------------------------------------------------------------------------
const scrolls = () => root.scrollHeight > innerHeight + 2;
addEventListener("keydown", (e) => {
  if (!page || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (tour.target === HOME) {
    if (e.key === "Tab" || e.key === "Shift") return;
    if (introRuns()) skipIntro();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") select(sel + (e.key === "ArrowDown" ? 1 : -1), true);
    else if (e.key === "Enter") line ? run(line) : rows[sel].click();
    else if (e.key === "Backspace") type(line.slice(0, -1));
    else if (e.key === "Escape") type("");
    else if (e.key.length === 1 && (line || e.key !== " ")) type(line + e.key);
    else return;
    e.preventDefault();
    return;
  }
  const k = tour.target;
  const stops = stopsOf(views[k].dataset.tour);
  const last = stops[stops.length - 1];
  const vertical = !scrolls();
  if (e.key === "Escape") open(HOME);
  else if (e.key === "ArrowRight" || (vertical && (e.key === "ArrowDown" || e.key === "PageDown"))) open(Math.min(last, k + 1));
  else if (e.key === "ArrowLeft" || (vertical && (e.key === "ArrowUp" || e.key === "PageUp"))) open(Math.max(stops[0], k - 1));
  else if (/^\d$/.test(e.key) && stops[Number(e.key)]) open(stops[Number(e.key)]);
  else return;
  e.preventDefault();
});
/** One stop on or back. Before the first stop is the terminal, unless `home` is off. */
function step(by: number, home = true) {
  const k = tour.target;
  if (k === HOME) {
    if (by > 0) open(Math.max(1, views.findIndex((v) => v.id === rows[sel].dataset.cmd)));
    return;
  }
  const stops = stopsOf(views[k].dataset.tour);
  const next = stops.indexOf(k) + by;
  if (stops[next]) open(stops[next]);
  else if (next < 0 && home) open(HOME);
}
let pushed = 0;
let lastWheel = 0;
let quiet = true; // one step per gesture: wait for the wheel to rest
addEventListener("wheel", (e) => {
  if (!page || e.ctrlKey) return;
  const now = performance.now();
  if (now - lastWheel > 160) { quiet = true; pushed = 0; }
  lastWheel = now;
  const down = e.deltaY > 0;
  if (scrolls() && (down ? scrollY + innerHeight < root.scrollHeight - 2 : scrollY > 2)) return;
  if (tour.moving || !quiet) return;
  pushed += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  if (Math.abs(pushed) < 50) return;
  step(Math.sign(pushed));
  quiet = false;
}, { passive: true });
let touch: Touch | null = null;
addEventListener("touchstart", (e) => (touch = e.touches.length === 1 ? e.touches[0] : null), { passive: true });
addEventListener("touchend", (e) => {
  if (!page || !touch || tour.target === HOME) return;
  const dx = e.changedTouches[0].clientX - touch.clientX;
  const dy = e.changedTouches[0].clientY - touch.clientY;
  if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) step(-Math.sign(dx), false);
}, { passive: true });

// ---- the intro: ink runs down, then lines appear as it passes ------------------------------------------------
let born = -1;
let now = 0;
let skipped = false;
const lines = all<HTMLElement>("[data-line]");
let lineAt: number[] = [];
let termBox = { top: 0, height: 1 };
let linesDone = false;
const age = () => (skipped || page?.frame.still ? 99 : now - born);
const introRuns = () => age() < BLEED;
function skipIntro() { skipped = true; }
function revealLines(still: boolean) {
  if (linesDone) return;
  const a = still ? 99 : age();
  linesDone = a > BLEED + 0.8;
  lines.forEach((el, i) => {
    const p = linesDone ? 1 : clamp((a - 1.15 - lineAt[i] * 1.5) / 0.55);
    el.style.clipPath = p >= 1 ? "" : `inset(0 ${((1 - p) * 100).toFixed(1)}% 0 0)`;
    el.style.opacity = p > 0 ? "" : "0";
  });
}
addEventListener("pointerdown", () => introRuns() && skipIntro());

// ---- the scene ---------------------------------------------------------------------------------------------------
let shapes: Shape[] = [];
let stars: Cloud;
let project: Projector;

const scene: Scene = {
  init(f) {
    shapes = SHAPES.map((make) => {
      const { pos, col } = make();
      return f.sky.shape(pos, col);
    });
    const dir = new Float32Array(1500 * 3), lum = new Float32Array(1500 * 3);
    for (let i = 0; i < 1500; i++) {
      const y = hash2(i, 1, 9) * 2 - 1, a = hash2(i, 2, 9) * 6.28318, q = Math.sqrt(1 - y * y);
      dir.set([q * Math.cos(a), y, q * Math.sin(a)], i * 3);
      lum.set([0.05 + 1.1 * hash2(i, 3, 9) ** 9, hash2(i, 4, 9), 0], i * 3);
    }
    stars = f.sky.cloud("far", dir, lum);
  },
  beforeLayout: () => still(tour.shown),
  layout() {
    copy = views[tour.shown].querySelector(".copy")?.getBoundingClientRect() ?? null;
    const b = term.getBoundingClientRect();
    if (b.height) termBox = { top: b.top + window.scrollY, height: b.height };
    if (b.height) lineAt = lines.map((el) => (el.getBoundingClientRect().top - b.top) / b.height);
  },
  drawSky(f) {
    if (born < 0) born = f.t;
    now = f.t;
    tour.update(f.t, f.dt, f.still);
    const { m, at, from, dir } = tour;

    const stop = (k: number): OrbitCamera => {
      const c = { ...wide[k], ...(f.phone ? tall[k] : {}) };
      if (!f.still) c.yaw += TURN[k] * (f.t - born) + SWAY[k] * Math.sin((f.t - born) * 0.21);
      return c;
    };
    let cam = stop(at);
    if (tour.moving) {
      cam = mixCameras(stop(from), cam, ease(m));
      const k = Math.sin(m * Math.PI);
      if (from === HOME || at === HOME) {
        // Straight through the cloud.
        cam.dist *= 1 - 0.62 * k;
        cam.light *= 1 - 0.35 * k;
        cam.roll += dir * 0.5 * k;
      } else if (tour.style === "zoom") cam.dist *= 1 - 0.55 * k, (cam.light *= 1 - 0.55 * k);
      else cam.dist *= 1 + 0.12 * k;
    }
    const look = lookThrough(f, cam);
    project = look.project;
    jolt *= Math.exp(-f.dt * 3.5);
    const scatter = f.still ? 1 : 1 - (1 - clamp((f.t - born) / 2.8)) ** 3;
    f.sky.begin(look.view, f.still ? 3 : f.t);
    f.sky.add(stars, { gain: 0.45 });
    f.sky.morph(shapes[from], shapes[at], {
      mix: ease(m) * 0.5 + m * 0.5, warp: tour.skyWarp, pulse: 1, ref: 3, open: scatter - jolt * 0.3, part: f.quality,
      gain: cam.light * 0.62 * (look.size / 170) ** 2 * (64000 / POINTS),
    });

    revealLines(f.still);
    const p = tour.presence;
    if (tour.moving) {
      const s = views[tour.shown].style;
      s.transformOrigin = `50% ${f.scrollY + f.vh / 2}px`;
      s.transform = tour.css(f.vw);
      s.opacity = (p * p).toFixed(3);
    }
    const seen = tour.moving ? (tour.shown === at ? ease((m - 0.75) * 4) : p) : 1;
    labels.style.opacity = f.phone ? "0" : (seen * (f.still ? 1 : clamp((f.t - born) / 2 - 0.5))).toFixed(3);
    for (const l of pins) {
      const [x, y] = project(...l.at);
      const px = x * f.cell;
      // Not over the copy, the status line or the edge of the screen.
      const edge = Math.min(px - 40, f.vw - px - 40, y * f.cell + 48, (f.vh - 48 - y * f.cell) * 2);
      const away = copy ? Math.max(copy.left - px, px - copy.left - Math.min(copy.width, 620)) : 99;
      l.el.style.opacity = clamp(Math.min(away, edge) / 40 - 1.5).toFixed(2);
      l.el.style.transform = `translate3d(${(x * f.cell).toFixed(1)}px, ${(y * f.cell).toFixed(1)}px, 0)`;
    }
  },
  solid(f, stage) {
    const s = tour.shown === HOME && stage("terminal");
    if (s) drawWindow(f, term, s, f.still ? 99 : age(), tour.presence, scene.warp!);
  },
  warp(el, x, y) {
    const { sheet, cols, rows: high, scrollY, cell, still } = page!.frame;
    // During the intro, drawn letters wait for the ink.
    if (!still && el !== term && tour.shown === HOME && introRuns()) {
      if (age() < arrival(x, (y + sheet.row0 - termBox.top / cell) / (termBox.height / cell)) + 0.4 + 0.5 * hash2(x, y, 6)) return null;
    }
    return tour.warp(x, y, cols / 2, scrollY / cell - sheet.row0 + high / 2, cols);
  },
  presence: () => (tour.shown === HOME && introRuns() ? clamp(age() / 2 - 0.5) : 1) * tour.presence,
  busy: () => tour.moving || introRuns(),
  tint(u, v) {
    const k = tour.shown;
    const c = LIGHT[k];
    const x = 0.5 + wide[k].sx, d = Math.exp(-(((u - x) * 2) ** 2) - ((v - 0.45) * 1.6) ** 2);
    return [c[0] * d, c[1] * d, c[2] * d];
  },
};

// ---- start --------------------------------------------------------------------------------------------------------
const first = viewAt();
tour.at = tour.from = first;
if (first !== HOME) skipIntro();
select(0);
show(first);
try {
  page = createPage({
    canvas: $<HTMLCanvasElement>("#sky"),
    root: document.body,
    scene,
    font: '"Martian Mono Variable", "DejaVu Sans Mono", monospace',
    weight: 500,
    cell: { wide: 7.5, phone: 5 },
    glow: 0.2,
    background: [0.01, 0.02, 0.038],
    lens: 6,
    theme: { ink: [236, 244, 250], line: [92, 114, 134], accent: [255, 159, 69] },
  });
  page.refresh();
  Object.assign(window, { page, tour });
} catch (e) {
  for (const el of lines) el.style.clipPath = el.style.opacity = "";
  console.warn("Characters are off, showing plain HTML:", e);
}
