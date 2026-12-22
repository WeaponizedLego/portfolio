// Glyph set shared by the renderer and the cell buffer.
// Index 0 is always "empty" (nothing drawn). Up to 255 glyphs.

/** Printable ASCII plus a handful of useful extras that most monospace fonts have. */
export const DEFAULT_CHARS =
  "!\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~" +
  "·¦°•×÷¬«»░▒▓█▀▄▌▐─│┌┐└┘├┤┬┴┼╱╲╳←↑→↓▲▼◄►◆◇○●◦";

/** Glyphs that turn into each other when a sprite is mirrored horizontally. */
const MIRROR_PAIRS = ["/\\", "()", "<>", "[]", "{}", "╱╲", "┌┐", "└┘", "├┤", "▌▐", "←→", "◄►", "«»"];

export class Charset {
  /** Glyph per index; chars[0] is the empty glyph. */
  readonly chars: string[] = [""];
  private readonly map = new Map<string, number>();
  private flipTable = new Uint8Array(256);
  /** Bumped whenever a glyph is added, so renderers know to rebuild their atlas. */
  version = 0;

  constructor(initial: string = DEFAULT_CHARS) {
    for (const ch of initial) this.index(ch);
  }

  /** Index for a glyph, adding it if new. Space and "" map to 0 (empty). */
  index(ch: string): number {
    if (!ch || ch === " ") return 0;
    let i = this.map.get(ch);
    if (i !== undefined) return i;
    if (this.chars.length >= 255) return this.map.get("?") ?? 0;
    i = this.chars.length;
    this.chars.push(ch);
    this.map.set(ch, i);
    this.version++;
    this.rebuildFlip();
    return i;
  }

  char(i: number): string {
    return this.chars[i] ?? "";
  }

  /** Glyph index to use when the sprite is mirrored left-right. */
  flip(i: number): number {
    return this.flipTable[i];
  }

  private rebuildFlip() {
    const t = new Uint8Array(256);
    for (let i = 0; i < 256; i++) t[i] = i;
    for (const [a, b] of MIRROR_PAIRS.map((p) => Array.from(p))) {
      const ia = this.map.get(a);
      const ib = this.map.get(b);
      if (ia !== undefined && ib !== undefined) {
        t[ia] = ib;
        t[ib] = ia;
      }
    }
    this.flipTable = t;
  }
}
