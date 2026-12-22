/** One glyph index and one RGB colour per cell. */
export class CellBuffer {
  glyph: Uint8Array;
  rgb: Uint8ClampedArray;

  constructor(
    public cols: number,
    public rows: number,
  ) {
    this.glyph = new Uint8Array(cols * rows);
    this.rgb = new Uint8ClampedArray(cols * rows * 3);
  }

  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.glyph = new Uint8Array(cols * rows);
    this.rgb = new Uint8ClampedArray(cols * rows * 3);
  }

  clear() {
    this.glyph.fill(0);
    this.rgb.fill(0);
  }

  put(x: number, y: number, glyph: number, r: number, g: number, b: number) {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    const k = y * this.cols + x;
    this.glyph[k] = glyph;
    this.rgb[k * 3] = r;
    this.rgb[k * 3 + 1] = g;
    this.rgb[k * 3 + 2] = b;
  }
}
