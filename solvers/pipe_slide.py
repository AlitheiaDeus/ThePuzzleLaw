"""Sliding Pipe (Roll the Ball / Torus Pipe) solver using informed A* state-space search."""

from __future__ import annotations

import copy
import heapq
from collections import deque
from typing import Any, Callable, Dict, Generator, List, Optional, Set, Tuple

# 4-bit orthogonal port bitmask (shared with net_pipes)
N, E, S, W = 1, 2, 4, 8
DIRS: List[Tuple[int, int, int, int, str]] = [
    (N, S, -1, 0, "North"),
    (E, W, 0, 1, "East"),
    (S, N, 1, 0, "South"),
    (W, E, 0, -1, "West"),
]
OBSTACLE_ROLES = {"wall", "hazard"}

MASK_GLYPH: Dict[int, str] = {
    0: "·",
    N: "╹",
    E: "╺",
    S: "╻",
    W: "╸",
    N | S: "┃",
    E | W: "━",
    N | E: "┗",
    E | S: "┏",
    S | W: "┓",
    W | N: "┛",
    N | E | S: "┣",
    E | S | W: "┳",
    S | W | N: "┫",
    W | N | E: "┻",
    N | E | S | W: "╋",
}

DIR_CHAR_TO_BIT = {"n": N, "e": E, "s": S, "w": W}


def mask_label(mask: int) -> str:
    m = mask & 15
    glyph = MASK_GLYPH.get(m, "?")
    parts = [name for bit, name in ((N, "N"), (E, "E"), (S, "S"), (W, "W")) if m & bit]
    return f"{glyph} ({'-'.join(parts) if parts else 'blank'})"


def _cell(mask: int, role: str = "pipe", locked: bool = False) -> Dict[str, Any]:
    return {
        "mask": int(mask) & 15,
        "role": role,
        "locked": bool(locked),
    }


def parse_pipe_text(
    text: str,
    slide_mode: str = "blank",
    no_loops: bool = True,
    use_all_pipes: bool = False,
    wrap_pipes: bool = False,
) -> Dict[str, Any]:
    """Parse compact grid text like 'b, ns, ew, se, [w]' / '(s)' / 'X' / '#' / 'ns!'."""
    lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    cells: List[List[Dict[str, Any]]] = []
    for ln in lines:
        raw_tokens = [tok.strip() for tok in ln.replace(",", " ").split() if tok.strip()]
        row_cells: List[Dict[str, Any]] = []
        for tok in raw_tokens:
            locked = False
            s = tok
            if s.endswith("!"):
                locked = True
                s = s[:-1]
            low = s.lower()
            if low in ("b", ".", "_"):
                row_cells.append(_cell(0, role="blank", locked=False))
            elif low in ("x", "h", "hazard"):
                row_cells.append(_cell(0, role="hazard", locked=True))
            elif low in ("#", "wall"):
                row_cells.append(_cell(0, role="wall", locked=True))
            elif s.startswith("(") and s.endswith(")"):
                inner = s[1:-1].lower()
                mask = 0
                for ch in inner:
                    mask |= DIR_CHAR_TO_BIT.get(ch, 0)
                row_cells.append(_cell(mask, role="start", locked=True))
            elif s.startswith("[") and s.endswith("]"):
                inner = s[1:-1].lower()
                mask = 0
                for ch in inner:
                    mask |= DIR_CHAR_TO_BIT.get(ch, 0)
                row_cells.append(_cell(mask, role="end", locked=True))
            else:
                mask = 0
                for ch in low:
                    mask |= DIR_CHAR_TO_BIT.get(ch, 0)
                role = "pipe" if mask > 0 else "blank"
                row_cells.append(_cell(mask, role=role, locked=locked))
        if row_cells:
            cells.append(row_cells)

    rows = len(cells)
    cols = max((len(r) for r in cells), default=0)
    for r in cells:
        while len(r) < cols:
            r.append(_cell(0, role="blank", locked=False))

    lit = _compute_lit(rows, cols, cells, wrap_pipes)
    return {
        "rows": rows,
        "cols": cols,
        "slide_mode": slide_mode,
        "no_loops": no_loops,
        "use_all_pipes": use_all_pipes,
        "wrap_pipes": wrap_pipes,
        "cells": cells,
        "lit": lit,
    }


def _neighbor(r: int, c: int, dr: int, dc: int, rows: int, cols: int, wrap: bool) -> Optional[Tuple[int, int]]:
    nr, nc = r + dr, c + dc
    if wrap:
        return nr % rows, nc % cols
    if 0 <= nr < rows and 0 <= nc < cols:
        return nr, nc
    return None


def _compute_lit(
    rows: int,
    cols: int,
    cells: List[List[Dict[str, Any]]],
    wrap_pipes: bool,
) -> List[List[int]]:
    """Trace connected pipe cells reachable from all Start tiles."""
    visited: Set[Tuple[int, int]] = set()
    q: deque[Tuple[int, int]] = deque()
    for r in range(rows):
        for c in range(cols):
            if cells[r][c]["role"] == "start":
                visited.add((r, c))
                q.append((r, c))
    while q:
        r, c = q.popleft()
        m = cells[r][c]["mask"]
        for bit, opp, dr, dc, _ in DIRS:
            if not (m & bit):
                continue
            nb = _neighbor(r, c, dr, dc, rows, cols, wrap_pipes)
            if nb is None:
                continue
            nr, nc = nb
            ncell = cells[nr][nc]
            if ncell["role"] in OBSTACLE_ROLES or ncell["role"] == "blank":
                continue
            if (ncell["mask"] & opp) and (nr, nc) not in visited:
                visited.add((nr, nc))
                q.append((nr, nc))
    return [[r, c] for r, c in sorted(visited)]


# --- Verified Presets ---

# Preset 1: User's exact 5x5 Start-to-End Sliding Pipe puzzle
_PRESET_5X5_USER = parse_pipe_text(
    """
    b, ns, ew, se, [w]
    ne, se, ns, ew, (s)
    ew, ne, sw, nw, ew
    ns, ew, nw, ns, ns
    se, sw, ne, nw, b
    """,
    slide_mode="blank",
    no_loops=True,
    use_all_pipes=False,
    wrap_pipes=False,
)

# Preset 2: 4x4 Locked & Hazard (routes around hazard X through locked ew! tile)
_PRESET_4X4_HAZARD = parse_pipe_text(
    """
    (s), ew, ns, se
    b, X, sw, ew
    ns, ew!, ne, nw
    ne, b, se, [w]
    """,
    slide_mode="blank",
    no_loops=True,
    use_all_pipes=False,
    wrap_pipes=False,
)

# Preset 3: 4x4 Wrapped Blank Slide
_PRESET_4X4_WRAP_BLANK = parse_pipe_text(
    """
    (e), b, sw, ew
    ns, se, ew, nw
    ne, ns, ew, b
    ew, nw, ne, [w]
    """,
    slide_mode="wrap_blank",
    no_loops=True,
    use_all_pipes=False,
    wrap_pipes=False,
)

# Preset 4: 4x4 Torus Row/Col Shift (no blanks needed; shift rows/cols cyclically!)
_PRESET_4X4_TORUS = parse_pipe_text(
    """
    (e)!, ew, sw, ne
    nw, se, ns, ew
    ew, ns, ne, sw
    se, nw, ew, [w]!
    """,
    slide_mode="torus_shift",
    no_loops=True,
    use_all_pipes=False,
    wrap_pipes=False,
)


META: Dict[str, Any] = {
    "slug": "pipe_slide",
    "name": "Sliding Pipe",
    "category": "Path",
    "renderer": "custom",
    "custom_view": "/renderers/custom/pipe_slide_board.js",
    "description": (
        "Solves non-rotating sliding pipe puzzles (Roll the Ball / Torus Pipe) using informed A* search. "
        "Supports blank sliding, wrapped blank sliding, toroidal row/col shifts, locked tiles, and hazards."
    ),
    "presets": {
        "5x5 Start-to-End (Classic)": _PRESET_5X5_USER,
        "4x4 Locked & Hazard": _PRESET_4X4_HAZARD,
        "4x4 Wrapped Blank": _PRESET_4X4_WRAP_BLANK,
        "4x4 Torus Row/Col Shift": _PRESET_4X4_TORUS,
    },
    "params": [
        {
            "key": "slide_mode",
            "label": "Slide Mode",
            "type": "select",
            "default": "blank",
            "options": [
                {"value": "blank", "label": "Blank Slide"},
                {"value": "wrap_blank", "label": "Wrapped Blank Slide"},
                {"value": "torus_shift", "label": "Torus Row/Col Shift"},
            ],
        },
        {
            "key": "no_loops",
            "label": "Forbid Loops",
            "type": "bool",
            "default": True,
        },
        {
            "key": "use_all_pipes",
            "label": "Use All Pipes",
            "type": "bool",
            "default": False,
        },
        {
            "key": "wrap_pipes",
            "label": "Wrap Pipe Edges",
            "type": "bool",
            "default": False,
        },
    ],
}


# Compact tile representation for fast search: (mask, role_id, locked_bool)
ROLE_TO_ID = {"blank": 0, "pipe": 1, "start": 2, "end": 3, "hazard": 4, "wall": 5}
ID_TO_ROLE = {v: k for k, v in ROLE_TO_ID.items()}
Tile = Tuple[int, int, bool]


def _encode_board(cells: List[List[Dict[str, Any]]]) -> Tuple[Tile, ...]:
    out: List[Tile] = []
    for row in cells:
        for cell in row:
            rid = ROLE_TO_ID.get(str(cell.get("role", "pipe")), 1)
            mask = 0 if rid in (0, 4, 5) else (int(cell.get("mask", 0)) & 15)
            locked = bool(cell.get("locked", False)) or rid in (2, 3, 4, 5)
            out.append((mask, rid, locked))
    return tuple(out)


def _decode_board(
    board: Tuple[Tile, ...],
    rows: int,
    cols: int,
    slide_mode: str,
    no_loops: bool,
    use_all_pipes: bool,
    wrap_pipes: bool,
) -> Dict[str, Any]:
    cells: List[List[Dict[str, Any]]] = []
    for r in range(rows):
        row_cells: List[Dict[str, Any]] = []
        for c in range(cols):
            mask, rid, locked = board[r * cols + c]
            row_cells.append(_cell(mask, role=ID_TO_ROLE[rid], locked=locked))
        cells.append(row_cells)
    lit = _compute_lit(rows, cols, cells, wrap_pipes)
    return {
        "rows": rows,
        "cols": cols,
        "slide_mode": slide_mode,
        "no_loops": no_loops,
        "use_all_pipes": use_all_pipes,
        "wrap_pipes": wrap_pipes,
        "cells": cells,
        "lit": lit,
    }


def _trace_component(
    board: Tuple[Tile, ...],
    rows: int,
    cols: int,
    seeds: List[int],
    wrap_pipes: bool,
) -> Tuple[Set[int], List[Tuple[int, int]], bool, bool]:
    """
    BFS from seed indices.
    Returns (visited_indices, open_frontier_targets, touched_hazard, has_cycle).
    """
    visited: Set[int] = set(seeds)
    q: deque[int] = deque(seeds)
    open_targets: List[Tuple[int, int]] = []
    touched_hazard = False
    edge_twice = 0

    while q:
        idx = q.popleft()
        r, c = divmod(idx, cols)
        mask, _, _ = board[idx]
        for bit, opp, dr, dc, _ in DIRS:
            if not (mask & bit):
                continue
            nb = _neighbor(r, c, dr, dc, rows, cols, wrap_pipes)
            if nb is None:
                continue
            nr, nc = nb
            nidx = nr * cols + nc
            nmask, nrid, _ = board[nidx]
            if nrid == 4:  # hazard
                touched_hazard = True
                continue
            if nrid in (0, 5):  # blank or wall
                if nrid == 0:
                    open_targets.append((nr, nc))
                continue
            if nmask & opp:
                edge_twice += 1
                if nidx not in visited:
                    visited.add(nidx)
                    q.append(nidx)
            else:
                open_targets.append((nr, nc))

    has_cycle = (edge_twice // 2) > max(0, len(visited) - len(seeds))
    return visited, open_targets, touched_hazard, has_cycle


def _is_goal(
    board: Tuple[Tile, ...],
    rows: int,
    cols: int,
    start_indices: List[int],
    end_indices: List[int],
    total_pipe_tiles: int,
    no_loops: bool,
    use_all_pipes: bool,
    wrap_pipes: bool,
) -> bool:
    comp, _, touched_hazard, has_cycle = _trace_component(board, rows, cols, start_indices, wrap_pipes)
    if touched_hazard:
        return False
    if no_loops and has_cycle:
        return False
    if not all(ei in comp for ei in end_indices):
        return False
    if use_all_pipes and len(comp) < total_pipe_tiles:
        return False
    return True


def _grid_dist(r1: int, c1: int, r2: int, c2: int, rows: int, cols: int, wrap: bool) -> int:
    dr = abs(r1 - r2)
    dc = abs(c1 - c2)
    if wrap:
        dr = min(dr, rows - dr)
        dc = min(dc, cols - dc)
    return dr + dc


def _heuristic(
    board: Tuple[Tile, ...],
    rows: int,
    cols: int,
    start_indices: List[int],
    end_indices: List[int],
    total_pipe_tiles: int,
    slide_mode: str,
    no_loops: bool,
    use_all_pipes: bool,
    wrap_pipes: bool,
) -> int:
    s_comp, s_open, s_haz, s_cyc = _trace_component(board, rows, cols, start_indices, wrap_pipes)
    if all(ei in s_comp for ei in end_indices) and not s_haz and not (no_loops and s_cyc):
        if not use_all_pipes or len(s_comp) >= total_pipe_tiles:
            return 0
        return max(1, total_pipe_tiles - len(s_comp))

    e_comp, e_open, _, _ = _trace_component(board, rows, cols, end_indices, wrap_pipes)

    s_pts = s_open if s_open else [divmod(i, cols) for i in s_comp]
    e_pts = e_open if e_open else [divmod(i, cols) for i in e_comp]

    best_gap = 999
    for r1, c1 in s_pts:
        for r2, c2 in e_pts:
            d = _grid_dist(r1, c1, r2, c2, rows, cols, wrap_pipes)
            if d < best_gap:
                best_gap = d
                if best_gap == 0:
                    break
        if best_gap == 0:
            break

    h = best_gap + 1
    if not s_open:
        h += 2
    if not e_open:
        h += 2
    if s_haz:
        h += 3
    if no_loops and s_cyc:
        h += 2
    if use_all_pipes:
        h += max(0, total_pipe_tiles - len(s_comp) - len(e_comp))

    # In blank-sliding modes, reward having a blank close to a frontier target
    if slide_mode in ("blank", "wrap_blank") and (s_open or e_open):
        blanks = [divmod(i, cols) for i, t in enumerate(board) if t[1] == 0]
        if blanks:
            wrap_move = slide_mode == "wrap_blank"
            frontiers = s_open + e_open
            min_b = min(
                _grid_dist(br, bc, fr, fc, rows, cols, wrap_move)
                for br, bc in blanks
                for fr, fc in frontiers
            )
            h += min_b

    return h


def _neighbors(
    board: Tuple[Tile, ...],
    rows: int,
    cols: int,
    slide_mode: str,
) -> Generator[Tuple[Tuple[Tile, ...], str, List[List[int]]], None, None]:
    """Yield (next_board, plain_english_desc, moved_cells)."""
    if slide_mode in ("blank", "wrap_blank"):
        wrap_move = slide_mode == "wrap_blank"
        for idx, tile in enumerate(board):
            if tile[1] != 0:  # not blank
                continue
            br, bc = divmod(idx, cols)
            for _, _, dr, dc, dname in DIRS:
                nb = _neighbor(br, bc, dr, dc, rows, cols, wrap_move)
                if nb is None:
                    continue
                tr, tc = nb
                tidx = tr * cols + tc
                tmask, trid, tlocked = board[tidx]
                if trid == 0 or tlocked:
                    continue
                lst = list(board)
                lst[idx], lst[tidx] = lst[tidx], lst[idx]
                move_dir = {"North": "down", "South": "up", "East": "left", "West": "right"}[dname]
                wrapped_note = " (wrapped)" if (wrap_move and (abs(tr - br) > 1 or abs(tc - bc) > 1)) else ""
                desc = f"Slide {mask_label(tmask)} from ({tr}, {tc}) {move_dir} into blank at ({br}, {bc}){wrapped_note}."
                yield tuple(lst), desc, [[tr, tc], [br, bc]]
    elif slide_mode == "torus_shift":
        # Shift any unlocked row left/right by 1
        for r in range(rows):
            row_start = r * cols
            row_slice = board[row_start : row_start + cols]
            if any(t[2] for t in row_slice):
                continue
            # Shift right by 1
            lst = list(board)
            lst[row_start : row_start + cols] = [row_slice[-1]] + list(row_slice[:-1])
            yield tuple(lst), f"Shift row {r} right by 1 (wrapped).", [[r, c] for c in range(cols)]
            # Shift left by 1
            lst = list(board)
            lst[row_start : row_start + cols] = list(row_slice[1:]) + [row_slice[0]]
            yield tuple(lst), f"Shift row {r} left by 1 (wrapped).", [[r, c] for c in range(cols)]
        # Shift any unlocked column up/down by 1
        for c in range(cols):
            col_indices = [r * cols + c for r in range(rows)]
            col_slice = [board[i] for i in col_indices]
            if any(t[2] for t in col_slice):
                continue
            # Shift down by 1
            lst = list(board)
            shifted_down = [col_slice[-1]] + col_slice[:-1]
            for i, val in zip(col_indices, shifted_down):
                lst[i] = val
            yield tuple(lst), f"Shift column {c} down by 1 (wrapped).", [[r, c] for r in range(rows)]
            # Shift up by 1
            lst = list(board)
            shifted_up = col_slice[1:] + [col_slice[0]]
            for i, val in zip(col_indices, shifted_up):
                lst[i] = val
            yield tuple(lst), f"Shift column {c} up by 1 (wrapped).", [[r, c] for r in range(rows)]


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    raw_cells = state.get("cells") or []
    rows = int(state.get("rows") or len(raw_cells))
    cols = int(state.get("cols") or (len(raw_cells[0]) if raw_cells else 0))
    slide_mode = str(params.get("slide_mode", state.get("slide_mode", "blank")))
    no_loops = bool(params.get("no_loops", state.get("no_loops", True)))
    use_all_pipes = bool(params.get("use_all_pipes", state.get("use_all_pipes", False)))
    wrap_pipes = bool(params.get("wrap_pipes", state.get("wrap_pipes", False)))

    # Normalize cells grid
    norm_cells: List[List[Dict[str, Any]]] = []
    for r in range(rows):
        row_out: List[Dict[str, Any]] = []
        for c in range(cols):
            raw = raw_cells[r][c] if r < len(raw_cells) and c < len(raw_cells[r]) else {}
            role = str(raw.get("role", "blank"))
            mask = 0 if role in ("blank", "hazard", "wall") else (int(raw.get("mask", 0)) & 15)
            locked = bool(raw.get("locked", False)) or role in ("start", "end", "hazard", "wall")
            row_out.append(_cell(mask, role=role, locked=locked))
        norm_cells.append(row_out)

    start_board = _encode_board(norm_cells)
    start_indices = [i for i, t in enumerate(start_board) if t[1] == 2]
    end_indices = [i for i, t in enumerate(start_board) if t[1] == 3]
    total_pipe_tiles = sum(1 for t in start_board if t[1] in (1, 2, 3))
    blank_count = sum(1 for t in start_board if t[1] == 0)

    start_state = _decode_board(start_board, rows, cols, slide_mode, no_loops, use_all_pipes, wrap_pipes)
    yield {
        "type": "start",
        "state": start_state,
        "highlights": {},
        "desc": (
            f"Starting {rows}×{cols} sliding pipe puzzle "
            f"(mode: {slide_mode}, {'no loops' if no_loops else 'loops allowed'})."
        ),
        "stats": {"moves": 0, "expanded": 0},
    }

    if should_abort():
        return

    if not start_indices or not end_indices:
        yield {
            "type": "failed",
            "state": start_state,
            "highlights": {},
            "desc": "Board must contain at least one Start () tile and one End [] tile.",
            "stats": {"moves": 0, "expanded": 0},
        }
        return

    if slide_mode in ("blank", "wrap_blank") and blank_count == 0:
        yield {
            "type": "failed",
            "state": start_state,
            "highlights": {},
            "desc": "Blank-sliding mode requires at least one blank (b) tile on the board.",
            "stats": {"moves": 0, "expanded": 0},
        }
        return

    if _is_goal(start_board, rows, cols, start_indices, end_indices, total_pipe_tiles, no_loops, use_all_pipes, wrap_pipes):
        yield {
            "type": "solution",
            "state": start_state,
            "highlights": {"lit": start_state["lit"]},
            "desc": "Already solved! Start is cleanly connected to End in 0 moves.",
            "stats": {"moves": 0, "expanded": 0},
        }
        return

    # Informed A* (weighted for larger 5x5+ boards to guarantee fast interactive solve times)
    weight = 1 if rows * cols <= 12 else 2
    max_expansions = 120_000

    h0 = _heuristic(
        start_board, rows, cols, start_indices, end_indices,
        total_pipe_tiles, slide_mode, no_loops, use_all_pipes, wrap_pipes,
    )
    counter = 0
    heap: List[Tuple[int, int, int, Tuple[Tile, ...]]] = [(weight * h0, h0, counter, start_board)]
    g_score: Dict[Tuple[Tile, ...], int] = {start_board: 0}
    parent: Dict[Tuple[Tile, ...], Tuple[Optional[Tuple[Tile, ...]], str, List[List[int]]]] = {
        start_board: (None, "", [])
    }

    expanded = 0
    goal_board: Optional[Tuple[Tile, ...]] = None

    while heap:
        if should_abort():
            return
        _, _, _, cur = heapq.heappop(heap)
        cur_g = g_score[cur]
        expanded += 1
        if expanded > max_expansions:
            break

        for nxt, desc, moved in _neighbors(cur, rows, cols, slide_mode):
            ng = cur_g + 1
            if ng >= g_score.get(nxt, 10**9):
                continue
            g_score[nxt] = ng
            parent[nxt] = (cur, desc, moved)

            if _is_goal(nxt, rows, cols, start_indices, end_indices, total_pipe_tiles, no_loops, use_all_pipes, wrap_pipes):
                goal_board = nxt
                break

            h = _heuristic(
                nxt, rows, cols, start_indices, end_indices,
                total_pipe_tiles, slide_mode, no_loops, use_all_pipes, wrap_pipes,
            )
            counter += 1
            heapq.heappush(heap, (ng + weight * h, h, counter, nxt))

        if goal_board is not None:
            break

    if should_abort():
        return

    if goal_board is None:
        reason = (
            f"Search limit ({max_expansions:,} states) reached without finding a valid path."
            if expanded > max_expansions
            else "Exhausted all reachable board configurations — no valid Start-to-End pipe path exists."
        )
        yield {
            "type": "failed",
            "state": start_state,
            "highlights": {},
            "desc": reason,
            "stats": {"moves": 0, "expanded": expanded},
        }
        return

    # Reconstruct move trajectory
    path: List[Tuple[Tuple[Tile, ...], str, List[List[int]]]] = []
    node: Optional[Tuple[Tile, ...]] = goal_board
    while node is not None:
        prev, desc, moved = parent[node]
        if prev is not None:
            path.append((node, desc, moved))
        node = prev
    path.reverse()

    total_moves = len(path)
    for step_num, (board_state, desc, moved) in enumerate(path, start=1):
        if should_abort():
            return
        decoded = _decode_board(board_state, rows, cols, slide_mode, no_loops, use_all_pipes, wrap_pipes)
        is_last = step_num == total_moves
        yield {
            "type": "solution" if is_last else "move",
            "state": decoded,
            "highlights": {"moved": moved, "lit": decoded["lit"]},
            "desc": f"{desc} Start is now connected to End in {total_moves} moves!" if is_last else desc,
            "stats": {"moves": step_num, "expanded": expanded},
        }
