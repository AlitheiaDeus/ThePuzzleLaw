# TKT-06: Add Net / Rotating Pipe Network Solver (with Variant Rules)

## Goal
Add a pure-Python solver (`solvers/net_pipes.py`) and custom interactive renderer (`web/renderers/custom/net_board.js`) for rotating pipe/network puzzles (Simon Tatham's *Net* / *Netwalk* / *Pipes* family), where each tile has fixed port geometry (`terminator`, `line`, `corner`, `tee`, `cross`, plus optional `source` / `bulb` / `wall` / `hole` / `hazard`) and the player rotates tiles in 90° increments to power the network.

## Core Rule Set (Classic Net / Netwalk)
- **Tile types**: Source (can be any tile type), Line (`│`), Corner (`└`), Terminator (`╵`), Tee (`├`), Cross (`┼`).
- **No loose ends**: Every open port on a tile must connect to a matching port on the adjacent tile (zero dangling/unbound edges).
- **Toroidal / Orthogonal Wrap** (configurable param `wrap: bool`): Edges on the top/bottom and left/right borders optionally wrap around to the opposite side.
- **Strict Tree / No Closed Loops** (configurable param `no_loops: bool`): All lit tiles must form a single connected spanning tree rooted at the source (no cycles, no disconnected powered islands).

## Variant Rules to Support / Scope
Because rotating-pipe puzzles have many rule variants, design the solver around composable constraints rather than hardcoded tricks:
1. **Colored Sources → Matching Bulbs**: Multiple colored sources where each terminating bulb must be powered by a path from a matching-color source (and distinct colors cannot short-circuit / mix).
2. **No-Loose-Ends / Infinity-Loop Mode**: Relax the strict-tree requirement (`no_loops: false`) when all that matters is zero unbound ports and powering all bulbs/tiles.
3. **Obstacles & Locked Tiles**: Blockades/walls (impassable edges or dead cells), holes (void cells that cannot be connected into), hazards (cells that must remain unpowered/untouched), and locked tiles (no turn / domain size 1).

## Reasoning-First Solver Design
- Represent each cell's domain as its valid 90° rotation states (1 for cross, 2 for line, 4 for corner/tee/terminator).
- **Constraint propagation (AC-3 / edge consistency)**:
  - Deduce forced `ON` / `OFF` edges between neighboring cells (e.g., border walls when `wrap=False`, adjacent terminators cannot connect to each other unless 2-cell trivial, single remaining rotation matching known edge states).
  - Track connected components / Union-Find when `no_loops=True` to prune any rotation that creates a cycle or isolates a sub-component from the source.
  - Yield plain-English deduction steps explaining *why* a tile's orientation is forced before falling back to MRV backtracking.

## Target Files
- `solvers/net_pipes.py` (`META`, `solve`)
- `web/renderers/custom/net_board.js` (click/drag-to-rotate or tile-type palette in `EDIT` mode; lit-network visualization in playback)
- `web/renderers/hub_thumbs.js` (custom SVG thumbnail for `net_pipes`)
- `tests/test_registry.py` & `tests/test_solvers.py` (register slug, test presets, wrap/no-wrap, unsolvable, and abort)

## Verification
- `uv run pytest` passes all presets and edge-case tests with exit code `0`.
