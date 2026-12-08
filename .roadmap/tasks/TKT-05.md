# TKT-05: Expose Driving Clues in Deterministic Solvers & Batch Nonogram Deductions

## Goal
Improve playback readability for deterministic `State` solvers:
1. Expose the **driving clues / reason cells** (e.g., `highlights.clues` or `highlights.reason_cells`) in deterministic deduction steps so the frontend can subtly pulse the clue(s) that forced a deduction alongside the deduced cell(s).
2. In `solvers/nonogram.py`, group/batch simultaneous line deductions cleanly (or yield grouped batches) so playback doesn't crawl through single-cell updates when an entire line is forced at once.

## Target Files
- `solvers/nonogram.py` and other deterministic `State` solvers (`sudoku.py`, `minesweeper.py`, `towers.py`, `unequal.py`, `slitherlink.py`, etc.)
- `web/renderers/grid.js` (and custom State renderers) to highlight `highlights.clues` / `highlights.reason_cells` in `--accent-secondary`

## Verification
- `uv run pytest` exits `0`.
- Step through Nonogram and deterministic State presets in the browser (`uv run python -m app.main`) to confirm driving clues pulse clearly and Nonogram batches play briskly.
