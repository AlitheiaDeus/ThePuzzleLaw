# TKT-02: Rewrite solver move logs in clear natural-language reasoning

## Goal
Update `desc` strings across `solvers/*.py` so every step (`start`, `deduce`, `explore`, `backtrack`, `solution`, `failed`) explains *why* the move or deduction follows in clear, plain English—avoiding cryptic internal notation or terse coordinate dumps.

## Scope
Audit and improve step descriptions in `solvers/*.py`:
- Path solvers (`block_escape.py`, `sliding_tile.py`, `peg_solitaire.py`, `rubiks_cube.py`, `maze_navigator.py`, `liquid_sorter.py`, `flood.py`, `flow.py`)
- State / constraint solvers (`sudoku.py`, `flip.py`, `loop_games.py`, `poly_slitherlink.py`, `palisade.py`, `unruly.py`, `urjo.py`, `chess_attack.py`, `packing_grids.py`, `polyomino_dlx.py`)
- Cipher solvers (`cipher_suite.py`, `morse_decoder.py`)

## Guidelines
- Follow the **Reasoning First** principle in `AGENTS.md`: state the logical cause (e.g., *"Row 3 only allows 7 in column 5"* or *"Slide Green G1 right 2 spaces to clear the path for Target"*).
- Ensure JSON-serializable step structure (`type`, `state`, `highlights`, `desc`, `stats`) remains intact.

## Verification
- `uv run pytest` passes with all presets and edge cases.
