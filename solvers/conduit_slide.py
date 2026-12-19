"""Conduit Slide solver.

A sliding-block circuit puzzle where rectangular blocks (N = non-conducting,
P = full conduit, D = diagonal-corner conduit with an internal link between
top-left and bottom-right) slide orthogonally inside a grid until all target
output cells are simultaneously powered from any source cell.
"""

from __future__ import annotations

from collections import deque
import heapq
from typing import Any, Callable, Dict, Generator, List, Optional, Set, Tuple

DEFAULT_BLOCKS: List[Dict[str, Any]] = [
    {"w": 2, "h": 1, "x": 0, "y": 0, "kind": "N"},
    {"w": 1, "h": 1, "x": 2, "y": 0, "kind": "N"},
    {"w": 2, "h": 1, "x": 0, "y": 2, "kind": "P"},
    {"w": 1, "h": 1, "x": 0, "y": 3, "kind": "N"},
    {"w": 1, "h": 1, "x": 1, "y": 3, "kind": "P"},
    {"w": 1, "h": 2, "x": 2, "y": 1, "kind": "P"},
    {"w": 1, "h": 1, "x": 2, "y": 3, "kind": "N"},
    {"w": 2, "h": 2, "x": 3, "y": 1, "kind": "N"},
    {"w": 2, "h": 1, "x": 3, "y": 3, "kind": "N"},
    {"w": 2, "h": 2, "x": 5, "y": 1, "kind": "D"},
    {"w": 1, "h": 1, "x": 5, "y": 3, "kind": "N"},
    {"w": 1, "h": 1, "x": 6, "y": 3, "kind": "P"},
    {"w": 1, "h": 1, "x": 7, "y": 0, "kind": "N"},
    {"w": 1, "h": 1, "x": 8, "y": 0, "kind": "P"},
    {"w": 1, "h": 1, "x": 9, "y": 0, "kind": "P"},
    {"w": 2, "h": 2, "x": 7, "y": 1, "kind": "P"},
    {"w": 1, "h": 1, "x": 9, "y": 1, "kind": "P"},
    {"w": 1, "h": 1, "x": 9, "y": 2, "kind": "N"},
    {"w": 2, "h": 1, "x": 7, "y": 3, "kind": "N"},
    {"w": 1, "h": 1, "x": 9, "y": 3, "kind": "N"},
]

DEFAULT_INITIAL_STATE: Dict[str, Any] = {
    "width": 10,
    "height": 4,
    "sources": [[0, 1], [0, 2]],
    "outputs": [[3, 0], [9, 1], [6, 3]],
    "blocks": [dict(b) for b in DEFAULT_BLOCKS],
}

META: Dict[str, Any] = {
    "slug": "conduit_slide",
    "name": "Conduit Slide",
    "category": "Path",
    "renderer": "custom",
    "custom_view": "/renderers/custom/conduit_slide.js",
    "description": (
        "Slide N (solid), P (full conduit), and D (diagonal corner-linked conduit) "
        "blocks so power flows from the source cells to every output simultaneously."
    ),
    "initial_state": DEFAULT_INITIAL_STATE,
    "params": [
        {
            "key": "search_mode",
            "label": "Search Mode",
            "type": "select",
            "options": ["greedy", "wastar", "bfs", "astar"],
            "default": "greedy",
        },
        {
            "key": "move_mode",
            "label": "Move Rule",
            "type": "select",
            "options": ["straight", "combo", "step"],
            "default": "straight",
        },
        {
            "key": "max_states",
            "label": "Max Expanded States",
            "type": "select",
            "options": ["100000", "250000", "500000", "1000000"],
            "default": "500000",
        },
    ],
}

DIRS: Tuple[Tuple[int, int, str], ...] = (
    (1, 0, "right"),
    (-1, 0, "left"),
    (0, 1, "down"),
    (0, -1, "up"),
)


def _normalize_kind(kind: Any) -> str:
    val = str(kind or "N").strip().upper()
    return val if val in ("N", "P", "D") else "N"


def _parse_state(state: Dict[str, Any]) -> Tuple[int, int, List[Tuple[int, int]], List[Tuple[int, int]], List[Dict[str, Any]]]:
    w = int(state.get("width", 10))
    h = int(state.get("height", 4))
    sources = [(int(c[0]), int(c[1])) for c in state.get("sources", [])]
    outputs = [(int(c[0]), int(c[1])) for c in state.get("outputs", [])]
    blocks: List[Dict[str, Any]] = []
    for raw in state.get("blocks", []):
        blocks.append(
            {
                "w": int(raw["w"]),
                "h": int(raw["h"]),
                "x": int(raw["x"]),
                "y": int(raw["y"]),
                "kind": _normalize_kind(raw.get("kind", "N")),
            }
        )
    return w, h, sources, outputs, blocks


def _validate_board(
    w: int,
    h: int,
    sources: List[Tuple[int, int]],
    outputs: List[Tuple[int, int]],
    blocks: List[Dict[str, Any]],
) -> Optional[str]:
    if w <= 0 or h <= 0:
        return "Board dimensions must be positive."
    if not sources:
        return "At least one source cell is required."
    if not outputs:
        return "At least one output cell is required."
    for sx, sy in sources:
        if not (0 <= sx < w and 0 <= sy < h):
            return f"Source ({sx},{sy}) is out of bounds for {w}x{h}."
    for ox, oy in outputs:
        if not (0 <= ox < w and 0 <= oy < h):
            return f"Output ({ox},{oy}) is out of bounds for {w}x{h}."

    occupied: Dict[Tuple[int, int], int] = {}
    for idx, b in enumerate(blocks):
        bw, bh, bx, by = b["w"], b["h"], b["x"], b["y"]
        if bw <= 0 or bh <= 0:
            return f"Block {idx} has invalid size {bw}x{bh}."
        if bx < 0 or by < 0 or bx + bw > w or by + bh > h:
            return f"{bw}x{bh} {b['kind']} block at ({bx},{by}) is out of bounds for {w}x{h}."
        for dy in range(bh):
            for dx in range(bw):
                cell = (bx + dx, by + dy)
                if cell in occupied:
                    return f"Block {idx} overlaps block {occupied[cell]} at ({cell[0]},{cell[1]})."
                occupied[cell] = idx
    return None


def _compute_powered_cells(
    w: int,
    h: int,
    sources: List[Tuple[int, int]],
    blocks: List[Dict[str, Any]],
) -> List[List[int]]:
    """Return sorted list of [x, y] cells that are energized from sources."""
    cond: Set[Tuple[int, int]] = set()
    diag_links: Dict[Tuple[int, int], List[Tuple[int, int]]] = {}

    for b in blocks:
        kind = b["kind"]
        if kind == "N":
            continue
        bx, by, bw, bh = b["x"], b["y"], b["w"], b["h"]
        if kind == "P":
            for dy in range(bh):
                for dx in range(bw):
                    cond.add((bx + dx, by + dy))
        elif kind == "D":
            c1 = (bx, by)
            c2 = (bx + bw - 1, by + bh - 1)
            cond.add(c1)
            cond.add(c2)
            if c1 != c2:
                diag_links.setdefault(c1, []).append(c2)
                diag_links.setdefault(c2, []).append(c1)

    powered: Set[Tuple[int, int]] = set()
    q: deque[Tuple[int, int]] = deque()
    for s in sources:
        if s in cond and s not in powered:
            powered.add(s)
            q.append(s)

    while q:
        cx, cy = q.popleft()
        for dx, dy, _ in DIRS:
            nxt = (cx + dx, cy + dy)
            if 0 <= nxt[0] < w and 0 <= nxt[1] < h and nxt in cond and nxt not in powered:
                powered.add(nxt)
                q.append(nxt)
        for nxt in diag_links.get((cx, cy), ()):
            if nxt not in powered:
                powered.add(nxt)
                q.append(nxt)

    return [[x, y] for x, y in sorted(powered, key=lambda p: (p[1], p[0]))]


def _make_render_state(
    w: int,
    h: int,
    sources: List[Tuple[int, int]],
    outputs: List[Tuple[int, int]],
    blocks: List[Dict[str, Any]],
) -> Dict[str, Any]:
    powered = _compute_powered_cells(w, h, sources, blocks)
    powered_set = {(p[0], p[1]) for p in powered}
    powered_outputs = [[x, y] for x, y in outputs if (x, y) in powered_set]
    return {
        "width": w,
        "height": h,
        "sources": [[x, y] for x, y in sources],
        "outputs": [[x, y] for x, y in outputs],
        "blocks": [dict(b) for b in blocks],
        "powered": powered,
        "powered_outputs": powered_outputs,
    }


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    w, h, sources, outputs, blocks = _parse_state(state)
    start_render = _make_render_state(w, h, sources, outputs, blocks)
    err = _validate_board(w, h, sources, outputs, blocks)
    if err:
        yield {
            "type": "start",
            "state": start_render,
            "highlights": {},
            "desc": f"Conduit Slide {w}×{h} ({len(blocks)} blocks, {len(outputs)} outputs).",
            "stats": {"moves": 0, "expanded": 0, "powered_outputs": len(start_render["powered_outputs"]), "total_outputs": len(outputs)},
        }
        yield {
            "type": "failed",
            "state": start_render,
            "highlights": {},
            "desc": f"Invalid board: {err}",
            "stats": {"moves": 0, "expanded": 0, "powered_outputs": 0, "total_outputs": len(outputs)},
        }
        return

    yield {
        "type": "start",
        "state": start_render,
        "highlights": {},
        "desc": f"Starting Conduit Slide {w}×{h} — power all {len(outputs)} outputs simultaneously.",
        "stats": {
            "moves": 0,
            "expanded": 0,
            "powered_outputs": len(start_render["powered_outputs"]),
            "total_outputs": len(outputs),
        },
    }

    if should_abort():
        return

    n_blocks = len(blocks)
    if len(start_render["powered_outputs"]) == len(outputs):
        yield {
            "type": "solution",
            "state": start_render,
            "highlights": {"solved": True},
            "desc": "All outputs are already powered in the starting layout.",
            "stats": {"moves": 0, "expanded": 0, "powered_outputs": len(outputs), "total_outputs": len(outputs)},
        }
        return

    # Quick feasibility check: enough conducting cells to cover outputs + at least one source.
    total_cond_cells = 0
    for b in blocks:
        if b["kind"] == "P":
            total_cond_cells += b["w"] * b["h"]
        elif b["kind"] == "D":
            total_cond_cells += 1 if (b["w"] == 1 and b["h"] == 1) else 2
    if total_cond_cells < len(set(outputs)):
        yield {
            "type": "failed",
            "state": start_render,
            "highlights": {},
            "desc": "Impossible: fewer conducting cells than required output positions.",
            "stats": {"moves": 0, "expanded": 0, "powered_outputs": len(start_render["powered_outputs"]), "total_outputs": len(outputs)},
        }
        return

    search_mode = str(params.get("search_mode", "greedy") or "greedy").lower()
    raw_move_mode = params.get("move_mode")
    if raw_move_mode is not None:
        move_mode = str(raw_move_mode).lower()
    elif "multi_step" in params:
        move_mode = "straight" if bool(params["multi_step"]) else "step"
    else:
        move_mode = "straight"
    if move_mode not in ("straight", "combo", "step"):
        move_mode = "straight"
    try:
        max_states = max(1000, int(params.get("max_states", 500000)))
    except (TypeError, ValueError):
        max_states = 500000

    # Precompute bitmasks for fast state manipulation and flood fill.
    all_cells = w * h
    full_mask = (1 << all_cells) - 1
    left_col_mask = 0
    right_col_mask = 0
    for y in range(h):
        left_col_mask |= 1 << (y * w)
        right_col_mask |= 1 << (y * w + (w - 1))
    not_left_col = full_mask ^ left_col_mask
    not_right_col = full_mask ^ right_col_mask

    source_mask = 0
    for sx, sy in sources:
        source_mask |= 1 << (sy * w + sx)
    output_mask = 0
    output_bits: List[int] = []
    for ox, oy in outputs:
        bit = 1 << (oy * w + ox)
        if not (output_mask & bit):
            output_mask |= bit
            output_bits.append(bit)

    # Group blocks by (w, h, kind) for canonical symmetry-reduced hashing.
    type_info: List[Tuple[int, int, str]] = [(b["w"], b["h"], b["kind"]) for b in blocks]
    groups_map: Dict[Tuple[int, int, str], List[int]] = {}
    for idx, t in enumerate(type_info):
        groups_map.setdefault(t, []).append(idx)
    group_slices: List[Tuple[int, ...]] = [tuple(idxs) for idxs in groups_map.values()]
    has_non_trivial_symmetry = any(len(g) > 1 for g in group_slices)

    # Precompute placement masks and conduit masks for each block type at each top-left cell.
    pos_masks: List[List[int]] = []
    cond_masks: List[List[int]] = []
    is_conduit_block: List[bool] = []
    is_diag_block: List[bool] = []

    for bw, bh, kind in type_info:
        pm: List[int] = [0] * all_cells
        cm: List[int] = [0] * all_cells
        max_x = w - bw
        max_y = h - bh
        for y in range(max_y + 1):
            for x in range(max_x + 1):
                m = 0
                for dy in range(bh):
                    rb = (y + dy) * w + x
                    for dx in range(bw):
                        m |= 1 << (rb + dx)
                idx_cell = y * w + x
                pm[idx_cell] = m
                if kind == "P":
                    cm[idx_cell] = m
                elif kind == "D":
                    cm[idx_cell] = (1 << (y * w + x)) | (1 << ((y + bh - 1) * w + (x + bw - 1)))
        pos_masks.append(pm)
        cond_masks.append(cm)
        is_conduit_block.append(kind != "N")
        is_diag_block.append(kind == "D" and (bw > 1 or bh > 1))

    diag_indices = tuple(i for i, flag in enumerate(is_diag_block) if flag)
    cond_indices = tuple(i for i, flag in enumerate(is_conduit_block) if flag)

    # Precompute block geometry arrays for inner loop speed.
    block_w = [b["w"] for b in blocks]
    block_h = [b["h"] for b in blocks]

    def canonical_key(pos: Tuple[int, ...]) -> Tuple[int, ...]:
        if not has_non_trivial_symmetry:
            return pos
        out: List[int] = []
        for g in group_slices:
            if len(g) == 1:
                out.append(pos[g[0]])
            else:
                out.extend(sorted(pos[i] for i in g))
        return tuple(out)

    def flood_powered(pos: Tuple[int, ...], cond: int) -> int:
        powered = cond & source_mask
        if not powered:
            return 0
        while True:
            nxt = powered
            nxt |= ((powered & not_right_col) << 1) & cond
            nxt |= ((powered & not_left_col) >> 1) & cond
            nxt |= (powered << w) & cond
            nxt |= (powered >> w) & cond
            for di in diag_indices:
                dm = cond_masks[di][pos[di]]
                if nxt & dm:
                    nxt |= dm
            if nxt == powered:
                return powered
            powered = nxt

    def compute_masks(pos: Tuple[int, ...]) -> Tuple[int, int]:
        occ = 0
        cond = 0
        for i in range(n_blocks):
            p = pos[i]
            occ |= pos_masks[i][p]
            if is_conduit_block[i]:
                cond |= cond_masks[i][p]
        return occ, cond

    def heuristic(pos: Tuple[int, ...], cond: int) -> int:
        uncovered_out = 0
        for ob in output_bits:
            if not (cond & ob):
                uncovered_out += 1
        src_miss = 0 if (cond & source_mask) else 1
        if search_mode == "astar":
            return uncovered_out + src_miss
        # For wastar/greedy, add a cheap signal for powered outputs and proximity.
        powered = flood_powered(pos, cond) if (cond & source_mask) else 0
        unpowered_out = 0
        for ob in output_bits:
            if not (powered & ob):
                unpowered_out += 1
        if unpowered_out == 0:
            return 0
        # Add minimum Manhattan distance from any powered cell (or source) to each unpowered output
        # using only fast integer loops.
        dist_sum = 0
        if powered:
            p_bits = powered
            p_coords: List[Tuple[int, int]] = []
            while p_bits:
                lsb = p_bits & -p_bits
                ci = lsb.bit_length() - 1
                p_coords.append((ci % w, ci // w))
                p_bits ^= lsb
            for ox, oy in outputs:
                obit = 1 << (oy * w + ox)
                if not (powered & obit):
                    best_d = 999
                    for px, py in p_coords:
                        d = abs(px - ox) + abs(py - oy)
                        if d < best_d:
                            best_d = d
                    dist_sum += best_d
        return unpowered_out * 4 + uncovered_out * 2 + src_miss * 4 + dist_sum

    start_pos: Tuple[int, ...] = tuple(b["y"] * w + b["x"] for b in blocks)
    start_key = canonical_key(start_pos)
    start_occ, start_cond = compute_masks(start_pos)

    # Parent tracking by integer node ID for low memory overhead.
    nodes_pos: List[Tuple[int, ...]] = [start_pos]
    nodes_parent: List[int] = [-1]
    nodes_move: List[Optional[Tuple[int, int, int, int, int, str, int, Tuple[Tuple[int, int], ...]]]] = [None]
    # Move tuple: (block_idx, old_x, old_y, new_x, new_y, dir_name, dist, path_coords)

    visited: Set[Tuple[int, ...]] = {start_key}
    expanded = 0
    solved_node: Optional[int] = None

    def iter_block_moves(
        i: int,
        p: int,
        occ_wo: int,
    ) -> Generator[Tuple[int, int, int, str, int, Tuple[Tuple[int, int], ...]], None, None]:
        bx = p % w
        by = p // w
        bw = block_w[i]
        bh = block_h[i]
        pm_i = pos_masks[i]

        if move_mode == "combo":
            # Any sequence of orthogonal 1-cell slides on this block counts as 1 move.
            seen_cells = {p}
            parents: Dict[int, Tuple[int, str]] = {}
            q_local: deque[int] = deque([p])
            while q_local:
                cur_p = q_local.popleft()
                cx = cur_p % w
                cy = cur_p // w
                for dx, dy, dname in DIRS:
                    nx = cx + dx
                    ny = cy + dy
                    if nx < 0 or ny < 0 or nx + bw > w or ny + bh > h:
                        continue
                    np = ny * w + nx
                    if np in seen_cells:
                        continue
                    if occ_wo & pm_i[np]:
                        continue
                    seen_cells.add(np)
                    parents[np] = (cur_p, dname)
                    q_local.append(np)
                    # Reconstruct shortest orthogonal cell path for this single-block tick.
                    rev_path: List[Tuple[int, int]] = [(nx, ny)]
                    rev_dirs: List[str] = []
                    walk = np
                    while walk != p:
                        prev_p, step_dir = parents[walk]
                        rev_dirs.append(step_dir)
                        rev_path.append((prev_p % w, prev_p // w))
                        walk = prev_p
                    rev_path.reverse()
                    rev_dirs.reverse()
                    move_label = "combo" if len(set(rev_dirs)) > 1 else rev_dirs[0]
                    yield np, nx, ny, move_label, len(rev_dirs), tuple(rev_path)
            return

        for dx, dy, dname in DIRS:
            step = 1
            while True:
                nx = bx + dx * step
                ny = by + dy * step
                if nx < 0 or ny < 0 or nx + bw > w or ny + bh > h:
                    break
                np = ny * w + nx
                if occ_wo & pm_i[np]:
                    break
                yield np, nx, ny, dname, step, ((bx, by), (nx, ny))
                if move_mode == "step":
                    break
                step += 1

    def reconstruct_solution(
        node_id: int,
    ) -> List[Tuple[Tuple[int, ...], Optional[Tuple[int, int, int, int, int, str, int, Tuple[Tuple[int, int], ...]]]]]:
        chain: List[Tuple[Tuple[int, ...], Optional[Tuple[int, int, int, int, int, str, int, Tuple[Tuple[int, int], ...]]]]] = []
        cur = node_id
        while cur != -1:
            chain.append((nodes_pos[cur], nodes_move[cur]))
            cur = nodes_parent[cur]
        chain.reverse()
        return chain

    if search_mode == "bfs":
        frontier: deque[Tuple[int, int, int]] = deque([(0, start_occ, start_cond)])
        while frontier:
            if should_abort():
                return
            if expanded >= max_states:
                break
            nid, occ, cond = frontier.popleft()
            pos = nodes_pos[nid]
            expanded += 1

            for i in range(n_blocks):
                p = pos[i]
                bx = p % w
                by = p // w
                pm_i = pos_masks[i]
                cm_i = cond_masks[i]
                occ_wo = occ ^ pm_i[p]
                cond_wo = cond ^ cm_i[p] if is_conduit_block[i] else cond

                for np, nx, ny, dname, dist, path_coords in iter_block_moves(i, p, occ_wo):
                    new_mask = pm_i[np]
                    new_cond = cond_wo | cm_i[np] if is_conduit_block[i] else cond_wo
                    new_pos_list = list(pos)
                    new_pos_list[i] = np
                    new_pos = tuple(new_pos_list)
                    key = canonical_key(new_pos)
                    if key not in visited:
                        visited.add(key)
                        new_nid = len(nodes_pos)
                        nodes_pos.append(new_pos)
                        nodes_parent.append(nid)
                        nodes_move.append((i, bx, by, nx, ny, dname, dist, path_coords))
                        if (new_cond & output_mask) == output_mask and (new_cond & source_mask):
                            if (flood_powered(new_pos, new_cond) & output_mask) == output_mask:
                                solved_node = new_nid
                                break
                        frontier.append((new_nid, occ_wo | new_mask, new_cond))
                if solved_node is not None:
                    break
            if solved_node is not None:
                break
    else:
        weight = 1 if search_mode == "astar" else (2 if search_mode == "wastar" else 0)
        h0 = heuristic(start_pos, start_cond)
        f0 = h0 if search_mode == "greedy" else (weight * h0)
        heap: List[Tuple[int, int, int, int, int, int]] = [(f0, h0, 0, 0, start_occ, start_cond)]
        best_g: Dict[Tuple[int, ...], int] = {start_key: 0}

        while heap:
            if should_abort():
                return
            if expanded >= max_states:
                break
            _, _, g, nid, occ, cond = heapq.heappop(heap)
            pos = nodes_pos[nid]
            cur_key = canonical_key(pos)
            if search_mode == "astar" and g > best_g.get(cur_key, g):
                continue
            expanded += 1

            for i in range(n_blocks):
                p = pos[i]
                bx = p % w
                by = p // w
                pm_i = pos_masks[i]
                cm_i = cond_masks[i]
                occ_wo = occ ^ pm_i[p]
                cond_wo = cond ^ cm_i[p] if is_conduit_block[i] else cond

                for np, nx, ny, dname, dist, path_coords in iter_block_moves(i, p, occ_wo):
                    new_mask = pm_i[np]
                    new_cond = cond_wo | cm_i[np] if is_conduit_block[i] else cond_wo
                    new_pos_list = list(pos)
                    new_pos_list[i] = np
                    new_pos = tuple(new_pos_list)
                    key = canonical_key(new_pos)
                    ng = g + 1
                    if search_mode == "astar":
                        if key in best_g and best_g[key] <= ng:
                            continue
                        best_g[key] = ng
                    else:
                        if key in visited:
                            continue
                        visited.add(key)

                    new_nid = len(nodes_pos)
                    nodes_pos.append(new_pos)
                    nodes_parent.append(nid)
                    nodes_move.append((i, bx, by, nx, ny, dname, dist, path_coords))

                    if (new_cond & output_mask) == output_mask and (new_cond & source_mask):
                        if (flood_powered(new_pos, new_cond) & output_mask) == output_mask:
                            solved_node = new_nid
                            break

                    nh = heuristic(new_pos, new_cond)
                    nf = nh if search_mode == "greedy" else (ng + weight * nh)
                    heapq.heappush(heap, (nf, nh, ng, new_nid, occ_wo | new_mask, new_cond))
                if solved_node is not None:
                    break
            if solved_node is not None:
                break

    if solved_node is None:
        reason = (
            f"State limit reached ({expanded:,} expanded) without finding a solution."
            if expanded >= max_states
            else f"No solution found after exploring {expanded:,} reachable states."
        )
        yield {
            "type": "failed",
            "state": start_render,
            "highlights": {},
            "desc": reason,
            "stats": {
                "moves": 0,
                "expanded": expanded,
                "powered_outputs": len(start_render["powered_outputs"]),
                "total_outputs": len(outputs),
            },
        }
        return

    chain = reconstruct_solution(solved_node)
    total_moves = len(chain) - 1
    for step_idx in range(1, len(chain)):
        if should_abort():
            return
        pos, move = chain[step_idx]
        step_blocks: List[Dict[str, Any]] = []
        for bi, b in enumerate(blocks):
            step_blocks.append(
                {
                    "w": b["w"],
                    "h": b["h"],
                    "x": pos[bi] % w,
                    "y": pos[bi] // w,
                    "kind": b["kind"],
                }
            )
        step_render = _make_render_state(w, h, sources, outputs, step_blocks)
        bi, ox, oy, nx, ny, dname, dist, path_coords = move  # type: ignore[misc]
        b = blocks[bi]
        label = f"{b['w']}×{b['h']} {b['kind']}"
        is_last = step_idx == total_moves
        move_detail = (
            f"{dist} steps ({' → '.join(f'({px},{py})' for px, py in path_coords)})"
            if dname == "combo"
            else f"{dist} {dname}"
        )
        desc = (
            f"Slide {label} from ({ox},{oy}) to ({nx},{ny}) "
            f"[{move_detail}]. Powered outputs: {len(step_render['powered_outputs'])}/{len(outputs)}."
        )
        if is_last:
            desc += " All outputs energized!"
        yield {
            "type": "solution" if is_last else "step",
            "state": step_render,
            "highlights": {
                "moved_block": bi,
                "from": [ox, oy],
                "to": [nx, ny],
                "path": [[px, py] for px, py in path_coords],
                "solved": is_last,
            },
            "desc": desc,
            "stats": {
                "moves": step_idx,
                "total_moves": total_moves,
                "expanded": expanded,
                "powered_outputs": len(step_render["powered_outputs"]),
                "total_outputs": len(outputs),
            },
        }
