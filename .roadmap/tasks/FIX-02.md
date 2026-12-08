# FIX-02: Numberlink — Emit Final Connecting Step Into Each Target Endpoint

## Goal
In `solvers/numberlink.py`, when a pipe reaches its matching target endpoint, the final connecting segment is currently skipped/folded into a later step instead of being yielded as a visible connection step.

## Target Files
- `solvers/numberlink.py`
- `tests/test_solvers.py`

## Verification
- `uv run pytest` exits `0`.
- Step through Numberlink presets in the browser (`uv run python -m app.main`) and confirm every pipe visibly completes its final segment into the target endpoint.
