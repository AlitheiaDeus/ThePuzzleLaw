# FIX-01: Palisade — Prevent Stray Internal Lines & Emit OFF Edges Consistently

## Goal
Fix two playback/correctness issues in `solvers/palisade.py`:
1. The solver can currently allow a stray internal wall (`1`) dividing cells that belong to the same connected zone.
2. Some yielded deduction/backtrack steps omit `-1` (OFF) edge updates in `h_edges` / `v_edges`, so OFF edges don't appear consistently during step playback.

## Target Files
- `solvers/palisade.py`
- `web/renderers/custom/loop_board.js` (verify rendering once solver emits OFF edges)
- `tests/test_solvers.py` (add regression test ensuring no stray internal edges exist inside any solved region)

## Verification
- `uv run pytest` exits `0`.
- Verify all Palisade presets in the browser (`uv run python -m app.main`): every solved zone is clean with no stray internal walls, and OFF (`-1`) edges render consistently on steps.
