# TKT-07: Add Sliding Pipe Solver (Roll the Ball / Torus Pipe)

## Goal
Add a pure-Python `Path` solver (`solvers/pipe_slide.py`) and custom interactive renderer (`web/renderers/custom/pipe_slide_board.js`) for non-rotating sliding pipe puzzles, sharing pipe SVG primitives with `TKT-06` (`web/renderers/custom/pipe_shared.js`).

## Core Rules & Variants
- **Fixed-orientation tiles**: Pipes do not rotate; they move into blank (`b`) spaces or shift cyclically across rows/columns.
- **Slide Modes (`slide_mode`)**:
  - `blank`: Orthogonal sliding of non-locked tiles into adjacent blanks.
  - `wrap_blank`: Blank sliding that wraps across opposite board borders.
  - `torus_shift`: Cyclic row/column shifting (skips rows/cols with locked tiles).
- **Goal & Constraints**:
  - Connect Start `()` to End `[]` with a valid matching-port pipe path.
  - `no_loops` (bool): Forbid closed loops in the active Start→End network.
  - `use_all_pipes` (bool): Optional toggle requiring every pipe tile to be connected.
  - `wrap_pipes` (bool): Optional toroidal pipe connections across borders.
  - **Locked tiles (`!`)**: Cannot slide or shift.
  - **Hazard tiles (`X`)**: No touch — active pipe network cannot connect into a hazard.
- **Compact Text Import**: Supports pasting grids like `b, ns, ew, se, [w]` / `(s)` / `ns!` / `X` / `#`.

## Target Files
- `solvers/pipe_slide.py` (`META`, `solve`, `parse_pipe_text`)
- `web/renderers/custom/pipe_shared.js` (shared SVG pipe rendering & text notation parser)
- `web/renderers/custom/pipe_slide_board.js` (editor, text drawer, slide animation playback)
- `web/renderers/hub_thumbs.js` (SVG thumbnail for `pipe_slide`)
- `tests/test_registry.py` & `tests/test_solvers.py`

## Verification
- `uv run pytest` passes all presets and edge-case tests with exit code `0`.
