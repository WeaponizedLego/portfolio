// Tracks a canvas's real device-pixel size across resizes, rotation, zoom and monitor changes.

/**
 * Call `onSize(widthPx, heightPx)` with the canvas's device-pixel size now and
 * whenever it changes. Also sets canvas.width/height. Returns a stop function.
 */
export function watchCanvasSize(canvas: HTMLCanvasElement, onSize: (w: number, h: number) => void): () => void {
  let last = "";
  const apply = (w: number, h: number) => {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    const key = `${w}x${h}`;
    if (key === last) return;
    last = key;
    canvas.width = w;
    canvas.height = h;
    onSize(w, h);
  };
  const measure = () => {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    apply(r.width * dpr, r.height * dpr);
  };
  const ro = new ResizeObserver((entries) => {
    const e = entries[0];
    const dpr = window.devicePixelRatio || 1;
    const css = e.contentBoxSize?.[0];
    const w = css ? css.inlineSize * dpr : e.contentRect.width * dpr;
    const h = css ? css.blockSize * dpr : e.contentRect.height * dpr;
    // Use the exact device-pixel box only when it agrees with CSS size x DPR
    // (some browsers and emulators report it without the real pixel ratio).
    const box = e.devicePixelContentBoxSize?.[0];
    if (box && Math.abs(box.inlineSize - w) < 2 && Math.abs(box.blockSize - h) < 2) apply(box.inlineSize, box.blockSize);
    else apply(w, h);
  });
  try {
    ro.observe(canvas, { box: "device-pixel-content-box" });
  } catch {
    ro.observe(canvas);
  }
  let mq: MediaQueryList | null = null;
  const onDpr = () => {
    measure();
    watchDpr();
  };
  const watchDpr = () => {
    mq?.removeEventListener("change", onDpr);
    mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener("change", onDpr, { once: true });
  };
  watchDpr();
  measure();
  return () => {
    ro.disconnect();
    mq?.removeEventListener("change", onDpr);
  };
}
