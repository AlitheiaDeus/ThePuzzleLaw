# TKT-04: Polish puzzle visuals with a shared theme-adapted palette

## Goal
Expose a wide, standardized palette of common piece colors in `web/styles.css` so each theme shifts those colors (and applies its own fill texture, line texture, and shape) centrally. Puzzle renderers pick from the shared palette instead of hardcoding hex values—decoupling plugins from themes.

## Architecture
1. **Theme Palette Tokens (`web/styles.css`)**:
   - Define a 12–16 color semantic palette (`--pal-red`, `--pal-orange`, `--pal-yellow`, `--pal-lime`, `--pal-green`, `--pal-teal`, `--pal-cyan`, `--pal-blue`, `--pal-indigo`, `--pal-purple`, `--pal-pink`, `--pal-brown`, `--pal-gray`, `--pal-white`) plus `--pal-ink` for legible glyph/text contrast.
   - Tune the palette per theme (`chalk` = dusty chalk pastels, `plum` = jewel/berry tones, `slate` = muted mineral hues, `forge` = molten/forged tones, `ramapillar` = soft candy pastels).
   - Provide shared material classes (fill texture `--tile-shade`, line/stroke filters, corner geometry) so any renderer element gets theme texture/shape automatically.
2. **Shared Palette Helper (`web/renderers/palette.js`)**:
   - Export named and indexed `var(--pal-*)` lookups for `grid.js` and `web/renderers/custom/*.js`.
3. **Migrate Renderers**:
   - Replace hardcoded hex/rgba piece colors in `web/renderers/grid.js` and `web/renderers/custom/` (`block_escape.js`, `liquid_tubes.js`, `loop_board.js`, `poly_loop_board.js`, `hex_maze.js`, `rubiks_cube.js`).

## Verification
- Visual check across all 5 themes (`uv run python -m app.main`) + `uv run pytest`.
