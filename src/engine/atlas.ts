// Draws every glyph once into a texture, and measures how much ink each one has.

export const ATLAS_COLS = 16;

export function buildAtlas(chars: readonly string[], tile: number, font: string, weight: number) {
  const rows = Math.ceil(Math.max(1, chars.length) / ATLAS_COLS);
  const c = document.createElement("canvas");
  c.width = ATLAS_COLS * tile;
  c.height = rows * tile;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${weight} ${Math.round(tile * 0.98)}px ${font}`;
  for (let i = 1; i < chars.length; i++) {
    const x = (i % ATLAS_COLS) + 0.5;
    const y = Math.floor(i / ATLAS_COLS) + 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect((i % ATLAS_COLS) * tile, Math.floor(i / ATLAS_COLS) * tile, tile, tile);
    ctx.clip();
    ctx.fillText(chars[i], x * tile, y * tile + tile * 0.04);
    ctx.restore();
  }
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  const sums = new Float32Array(chars.length);
  for (let i = 1; i < chars.length; i++) {
    const x0 = (i % ATLAS_COLS) * tile;
    const y0 = Math.floor(i / ATLAS_COLS) * tile;
    let sum = 0;
    for (let y = y0; y < y0 + tile; y++) for (let x = x0; x < x0 + tile; x++) sum += px[(y * c.width + x) * 4 + 3];
    sums[i] = sum;
  }
  let max = 1;
  for (let i = 1; i < sums.length; i++) max = Math.max(max, sums[i]);
  const ink = new Uint8Array(256);
  for (let i = 1; i < chars.length; i++) ink[i] = Math.round((sums[i] / max) * 255);
  return { canvas: c, ink, rows };
}
