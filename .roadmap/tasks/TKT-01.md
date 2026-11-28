# TKT-01: 0-index playback timeline counter (0 / N)

## Goal
Start the playback timeline counter at `0 / N` on the initial `"start"` step (since step 0 is the initial state before any move), progressing to `N / N` at the final step.

## Changes
- [web/app.js](file:///web/app.js): Updated `updateTransport()` (`els.stepCounter.textContent`) from `` `${state.stepIdx + 1} / ${total}` `` to `` `${state.stepIdx} / ${total - 1}` ``.

## Verification
- `uv run pytest` passes.
