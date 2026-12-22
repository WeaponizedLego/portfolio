# portfolio

Glen Jensen's portfolio: a terminal in a cloud, drawn live in text characters. It uses the engine from
[ascii-galaxy](../ascii-galaxy), with two additions: point shapes that morph into each other, and drawn text that can be moved cell by cell.

## Run it

Needs Node 22.19+ and pnpm 10.16+.

```sh
pnpm install
pnpm dev
pnpm build          # type check and build
pnpm preview        # production build with the real headers
pnpm run deploy     # Cloudflare; "run" matters
```

## Where things are

- `index.html`: all the copy. One `<section class="view">` per stop, still a normal page without WebGL.
- `src/main.ts`: cameras, terminal commands, input, and the wiring.
- `src/tour.ts`: the transitions (zoom, shift, vortex, pour, lift, crush, wave, fold).
- `src/bleed.ts`: the terminal window and the ink that reveals it.
- `src/shapes.ts`: the shapes the points take. All have the same number of points.
- `src/engine/`: the engine. `Sky.shape` / `Sky.morph` and the `warp`, `presence`, `busy` and `beforeLayout` scene hooks are new here.

To add a stop: a section in `index.html`, a shape and colour in `shapes.ts`, a camera, turn, sway and labels in `main.ts`,
a transition in `tour.ts`, and a link in `#status`. `data-tour` says which folder a stop belongs to; the order in `index.html` is the order everywhere.

Open with `?test` to stop the clock, then draw frames from the console with `page.renderAt(seconds)`.
