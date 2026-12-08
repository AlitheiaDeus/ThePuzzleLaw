# FIX-03: Chess Attack — Verify & Fix Eliminated-Cell Visibility in Playback

## Goal
During early `Common-Attack Exclusion` deduction steps in `solvers/chess_attack.py`, eliminated cells are highlighted in `highlights.cells` (`color: "secondary"`) but their eliminated state/marker is not clearly visible on the board (possible layer/z-index or `grid_meta` label/color issue in `web/renderers/grid.js` or `solvers/chess_attack.py`).

## Target Files
- `solvers/chess_attack.py`
- `web/renderers/grid.js`
- `tests/test_solvers.py`

## Verification
- `uv run pytest` exits `0`.
- Step through Chess Attack presets in the browser (`uv run python -m app.main`) and verify eliminated cells are clearly visible during deduction steps before pieces are placed.
