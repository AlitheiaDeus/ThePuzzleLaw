"""Net / Rotating Pipe Network solver (AC-3 edge propagation + Union-Find + MRV backtracking)."""

from __future__ import annotations

import copy
from collections import deque
from typing import Any, Callable, Dict, Generator, List, Optional, Set, Tuple

# 4-bit orthogonal port bitmask
N, E, S, W = 1, 2, 4, 8
DIRS: List[Tuple[int, int, int, int, str]] = [
    (N, S, -1, 0, "North"),
    (E, W, 0, 1, "East"),
    (S, N, 1, 0, "South"),
    (W, E, 0, -1, "West"),
]
OBSTACLE_ROLES = {"wall", "hole", "hazard"}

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


def rotate_cw(mask: int, times: int = 1) -> int:
    m = mask & 15
    for _ in range(times % 4):
        nxt = 0
        if m & N:
            nxt |= E
        if m & E:
            nxt |= S
        if m & S:
            nxt |= W
        if m & W:
            nxt |= N
        m = nxt
    return m


def distinct_rotations(mask: int) -> List[int]:
    m = mask & 15
    if m == 0:
        return [0]
    seen: List[int] = []
    cur = m
    for _ in range(4):
        if cur not in seen:
            seen.append(cur)
        cur = rotate_cw(cur, 1)
    return seen


def mask_label(mask: int) -> str:
    m = mask & 15
    glyph = MASK_GLYPH.get(m, "?")
    parts = [name for bit, name in ((N, "N"), (E, "E"), (S, "S"), (W, "W")) if m & bit]
    return f"{glyph} ({'-'.join(parts) if parts else 'empty'})"


def _cell(mask: int, role: str = "pipe", color: int = 0, locked: bool = False) -> Dict[str, Any]:
    return {
        "mask": int(mask) & 15,
        "role": role,
        "color": int(color),
        "locked": bool(locked),
    }


def _build_preset_from_solved(
    solved_masks: List[List[int]],
    rotations: List[List[int]],
    roles: Optional[Dict[Tuple[int, int], Tuple[str, int, bool]]] = None,
    wrap: bool = False,
    no_loops: bool = True,
    require_all_lit: bool = True,
) -> Dict[str, Any]:
    rows = len(solved_masks)
    cols = len(solved_masks[0])
    role_map = roles or {}
    cells: List[List[Dict[str, Any]]] = []
    for r in range(rows):
        row_cells: List[Dict[str, Any]] = []
        for c in range(cols):
            role, color, locked = role_map.get((r, c), ("pipe", 0, False))
            base_mask = solved_masks[r][c]
            if role in OBSTACLE_ROLES:
                row_cells.append(_cell(0, role=role, color=0, locked=True))
            else:
                rot = 0 if locked else rotations[r][c]
                row_cells.append(_cell(rotate_cw(base_mask, rot), role=role, color=color, locked=locked))
        cells.append(row_cells)
    lit, cell_colors = _compute_lit(rows, cols, cells, wrap)
    return {
        "rows": rows,
        "cols": cols,
        "wrap": wrap,
        "no_loops": no_loops,
        "require_all_lit": require_all_lit,
        "cells": cells,
        "lit": lit,
        "cell_colors": cell_colors,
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
    wrap: bool,
) -> Tuple[List[List[int]], List[List[int]]]:
    """Trace power flow from all sources along matching connected pipe ports."""
    cell_colors = [[0 for _ in range(cols)] for _ in range(rows)]
    q: deque[Tuple[int, int, int]] = deque()
    sources = []
    for r in range(rows):
        for c in range(cols):
            cell = cells[r][c]
            if cell["role"] == "source" and cell["mask"] != 0:
                ch = cell["color"] if cell["color"] > 0 else 1
                cell_colors[r][c] = ch
                q.append((r, c, ch))
                sources.append((r, c))

    if not sources:
        # No explicit source (e.g. Infinity Loop): light cells whose open ports all match neighbors
        lit: List[List[int]] = []
        for r in range(rows):
            for c in range(cols):
                m = cells[r][c]["mask"]
                if m == 0 or cells[r][c]["role"] in OBSTACLE_ROLES:
                    continue
                ok = True
                for bit, opp, dr, dc, _ in DIRS:
                    if not (m & bit):
                        continue
                    nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                    if nb is None:
                        ok = False
                        break
                    nr, nc = nb
                    if cells[nr][nc]["role"] in OBSTACLE_ROLES or not (cells[nr][nc]["mask"] & opp):
                        ok = False
                        break
                if ok:
                    cell_colors[r][c] = 1
                    lit.append([r, c])
        return lit, cell_colors

    while q:
        r, c, ch = q.popleft()
        m = cells[r][c]["mask"]
        for bit, opp, dr, dc, _ in DIRS:
            if not (m & bit):
                continue
            nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
            if nb is None:
                continue
            nr, nc = nb
            ncell = cells[nr][nc]
            if ncell["role"] in OBSTACLE_ROLES or not (ncell["mask"] & opp):
                continue
            if cell_colors[nr][nc] == 0:
                cell_colors[nr][nc] = ch
                q.append((nr, nc, ch))

    lit = [[r, c] for r in range(rows) for c in range(cols) if cell_colors[r][c] > 0]
    return lit, cell_colors


def _masks_from_edges(
    rows: int,
    cols: int,
    edges: List[Tuple[Tuple[int, int], Tuple[int, int]]],
    wrap: bool = False,
) -> List[List[int]]:
    """Build symmetric port bitmasks directly from undirected cell adjacency edges."""
    masks = [[0] * cols for _ in range(rows)]
    for (r1, c1), (r2, c2) in edges:
        matched = False
        for bit, opp, dr, dc, _ in DIRS:
            nb = _neighbor(r1, c1, dr, dc, rows, cols, wrap)
            if nb == (r2, c2):
                masks[r1][c1] |= bit
                masks[r2][c2] |= opp
                matched = True
                break
        if not matched:
            raise ValueError(f"Non-adjacent edge ({r1},{c1}) -- ({r2},{c2}) with wrap={wrap}")
    return masks


# --- Verified Presets ---

# Preset 1: 5x5 Classic Net (25-node spanning tree, single source at center (2,2))
_P1_EDGES = [
    ((2, 2), (1, 2)), ((2, 2), (2, 1)), ((2, 2), (2, 3)), ((2, 2), (3, 2)),
    ((1, 2), (0, 2)), ((0, 2), (0, 1)), ((0, 1), (0, 0)), ((0, 0), (1, 0)),
    ((0, 2), (0, 3)), ((0, 3), (0, 4)), ((0, 4), (1, 4)), ((1, 4), (1, 3)),
    ((2, 1), (1, 1)), ((2, 1), (2, 0)), ((2, 0), (3, 0)), ((3, 0), (4, 0)),
    ((4, 0), (4, 1)), ((4, 1), (3, 1)),
    ((2, 3), (2, 4)), ((2, 4), (3, 4)), ((3, 4), (4, 4)), ((4, 4), (4, 3)),
    ((3, 2), (3, 3)), ((3, 2), (4, 2)),
]
_P1_SOLVED = _masks_from_edges(5, 5, _P1_EDGES, wrap=False)
_P1_ROTS = [
    [1, 1, 2, 3, 2],
    [1, 3, 1, 2, 1],
    [2, 1, 3, 1, 2],
    [3, 1, 2, 1, 3],
    [2, 1, 1, 3, 2],
]
_P1_ROLES = {
    (2, 2): ("source", 0, False),
    (1, 0): ("bulb", 0, False),
    (1, 1): ("bulb", 0, False),
    (1, 3): ("bulb", 0, False),
    (3, 1): ("bulb", 0, False),
    (3, 3): ("bulb", 0, False),
    (4, 2): ("bulb", 0, False),
    (4, 3): ("bulb", 0, False),
}

# Preset 2: 5x5 Toroidal Wrap (25-node spanning tree using top/bottom and left/right wrap edges)
_P2_EDGES = [
    ((2, 2), (1, 2)), ((2, 2), (2, 1)), ((2, 2), (3, 2)),
    ((1, 2), (0, 2)), ((0, 2), (4, 2)),  # vertical wrap (0,2)-(4,2)
    ((4, 2), (4, 1)), ((4, 1), (4, 0)), ((4, 0), (4, 4)),  # horizontal wrap (4,0)-(4,4)
    ((4, 4), (4, 3)), ((4, 3), (3, 3)),
    ((0, 2), (0, 1)), ((0, 1), (0, 0)), ((0, 0), (0, 4)),  # horizontal wrap (0,0)-(0,4)
    ((0, 4), (0, 3)), ((0, 3), (1, 3)), ((1, 3), (1, 4)),
    ((2, 1), (2, 0)), ((2, 0), (2, 4)),  # horizontal wrap (2,0)-(2,4)
    ((2, 4), (2, 3)), ((2, 4), (3, 4)),
    ((2, 1), (1, 1)), ((1, 1), (1, 0)),
    ((3, 2), (3, 1)), ((3, 1), (3, 0)),
]
_P2_SOLVED = _masks_from_edges(5, 5, _P2_EDGES, wrap=True)
_P2_ROTS = [
    [2, 1, 3, 1, 2],
    [1, 2, 1, 1, 3],
    [3, 2, 1, 1, 2],
    [1, 1, 2, 3, 1],
    [1, 3, 1, 2, 1],
]
_P2_ROLES = {
    (2, 2): ("source", 0, False),
    (1, 0): ("bulb", 0, False),
    (1, 4): ("bulb", 0, False),
    (2, 3): ("bulb", 0, False),
    (3, 0): ("bulb", 0, False),
    (3, 3): ("bulb", 0, False),
    (3, 4): ("bulb", 0, False),
}

# Preset 3: 5x5 Locked & Hazard (obstacles: hazard at (1,2), hole at (3,2), wall at (4,4); locked source & corner)
_P3_EDGES = [
    ((2, 2), (2, 1)), ((2, 2), (2, 3)),
    ((2, 1), (2, 0)), ((2, 0), (1, 0)), ((1, 0), (0, 0)), ((0, 0), (0, 1)),
    ((0, 1), (0, 2)), ((0, 2), (0, 3)), ((0, 3), (0, 4)), ((0, 4), (1, 4)),
    ((1, 4), (1, 3)), ((1, 0), (1, 1)),
    ((2, 0), (3, 0)), ((3, 0), (4, 0)), ((4, 0), (4, 1)), ((4, 1), (3, 1)),
    ((4, 1), (4, 2)), ((4, 2), (4, 3)), ((4, 3), (3, 3)), ((3, 3), (3, 4)),
    ((2, 3), (2, 4)),
]
_P3_SOLVED = _masks_from_edges(5, 5, _P3_EDGES, wrap=False)
_P3_ROTS = [
    [0, 1, 1, 2, 3],
    [1, 2, 0, 1, 1],
    [2, 1, 0, 1, 2],
    [1, 3, 0, 2, 1],
    [3, 1, 1, 2, 0],
]
_P3_ROLES = {
    (0, 0): ("pipe", 0, True),
    (2, 2): ("source", 0, True),
    (1, 2): ("hazard", 0, True),
    (3, 2): ("hole", 0, True),
    (4, 4): ("wall", 0, True),
    (1, 1): ("bulb", 0, False),
    (1, 3): ("bulb", 0, False),
    (2, 4): ("bulb", 0, False),
    (3, 1): ("bulb", 0, False),
    (3, 4): ("bulb", 0, False),
}

# Preset 4: 4x4 Dual-Color Sources (Color 1 = top-left region, Color 2 = bottom-right region, no mixing!)
_P4_SOLVED = [
    [E | S, W | E, W | S, S],
    [N | S, S, N | E, N | W],
    [N | E, N | W, E | S, W | S],
    [E, W | E, N | W, N],
]
_P4_ROTS = [
    [2, 1, 1, 3],
    [1, 2, 3, 1],
    [1, 3, 2, 1],
    [2, 1, 1, 2],
]
_P4_ROLES = {
    (0, 0): ("source", 1, True),
    (1, 1): ("bulb", 1, False),
    (0, 3): ("bulb", 1, False),
    (3, 3): ("source", 2, True),
    (3, 0): ("bulb", 2, False),
}

# Preset 5: 4x4 Infinity Loop (no_loops=False, closed loop with zero loose ends)
_P5_SOLVED = [
    [E | S, W | E, W | E, S | W],
    [N | S, E | S, S | W, N | S],
    [N | S, N | E, N | W, N | S],
    [N | E, W | E, W | E, N | W],
]
_P5_ROTS = [
    [1, 1, 1, 2],
    [1, 3, 1, 1],
    [1, 2, 3, 1],
    [3, 1, 1, 1],
]


META: Dict[str, Any] = {
    "slug": "net_pipes",
    "name": "Net / Pipe Network",
    "category": "State",
    "renderer": "custom",
    "custom_view": "/renderers/custom/net_board.js",
    "description": (
        "Solves rotating pipe network puzzles (Net / Netwalk / Infinity Loop) using "
        "AC-3 edge consistency, Union-Find cycle/color pruning, and MRV backtracking."
    ),
    "presets": {
        "5x5 Classic Net": _build_preset_from_solved(_P1_SOLVED, _P1_ROTS, _P1_ROLES, wrap=False, no_loops=True),
        "5x5 Toroidal Wrap": _build_preset_from_solved(_P2_SOLVED, _P2_ROTS, _P2_ROLES, wrap=True, no_loops=True),
        "5x5 Locked & Hazard": _build_preset_from_solved(_P3_SOLVED, _P3_ROTS, _P3_ROLES, wrap=False, no_loops=True),
        "4x4 Dual-Color Sources": _build_preset_from_solved(_P4_SOLVED, _P4_ROTS, _P4_ROLES, wrap=False, no_loops=True),
        "4x4 Infinity Loop": _build_preset_from_solved(_P5_SOLVED, _P5_ROTS, {}, wrap=False, no_loops=False),
    },
    "params": [
        {
            "key": "wrap",
            "label": "Toroidal Wrap",
            "type": "bool",
            "default": False,
        },
        {
            "key": "no_loops",
            "label": "Strict Tree (No Loops)",
            "type": "bool",
            "default": True,
        },
        {
            "key": "require_all_lit",
            "label": "Power All Tiles",
            "type": "bool",
            "default": True,
        },
    ],
}


def _normalize_state(state: Dict[str, Any], params: Dict[str, Any]) -> Tuple[int, int, List[List[Dict[str, Any]]], bool, bool, bool]:
    raw_cells = state.get("cells") or []
    rows = int(state.get("rows") or len(raw_cells))
    cols = int(state.get("cols") or (len(raw_cells[0]) if raw_cells else 0))
    wrap = bool(params.get("wrap", state.get("wrap", False)))
    no_loops = bool(params.get("no_loops", state.get("no_loops", True)))
    require_all_lit = bool(params.get("require_all_lit", state.get("require_all_lit", True)))

    cells: List[List[Dict[str, Any]]] = []
    for r in range(rows):
        row_out: List[Dict[str, Any]] = []
        for c in range(cols):
            raw = raw_cells[r][c] if r < len(raw_cells) and c < len(raw_cells[r]) else {}
            role = str(raw.get("role", "pipe"))
            mask = 0 if role in OBSTACLE_ROLES else (int(raw.get("mask", 0)) & 15)
            color = int(raw.get("color", 0))
            locked = bool(raw.get("locked", False)) or role in OBSTACLE_ROLES
            row_out.append(_cell(mask, role=role, color=color, locked=locked))
        cells.append(row_out)
    return rows, cols, cells, wrap, no_loops, require_all_lit


def _snapshot(
    rows: int,
    cols: int,
    base_cells: List[List[Dict[str, Any]]],
    domains: List[List[List[int]]],
    wrap: bool,
    no_loops: bool,
    require_all_lit: bool,
) -> Dict[str, Any]:
    cells: List[List[Dict[str, Any]]] = []
    for r in range(rows):
        row_out: List[Dict[str, Any]] = []
        for c in range(cols):
            b = base_cells[r][c]
            dom = domains[r][c]
            mask = dom[0] if len(dom) == 1 else b["mask"]
            row_out.append(_cell(mask, role=b["role"], color=b["color"], locked=b["locked"]))
        cells.append(row_out)
    lit, cell_colors = _compute_lit(rows, cols, cells, wrap)
    return {
        "rows": rows,
        "cols": cols,
        "wrap": wrap,
        "no_loops": no_loops,
        "require_all_lit": require_all_lit,
        "cells": cells,
        "lit": lit,
        "cell_colors": cell_colors,
    }


def _build_uf_components(
    rows: int,
    cols: int,
    cells: List[List[Dict[str, Any]]],
    domains: List[List[List[int]]],
    wrap: bool,
) -> Tuple[Optional[List[int]], Optional[Dict[int, int]], bool]:
    """Build Union-Find over currently forced-ON edges. Returns (parent, comp_color, has_cycle_or_color_clash)."""
    n = rows * cols
    parent = list(range(n))
    comp_color: Dict[int, int] = {}

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for r in range(rows):
        for c in range(cols):
            idx = r * cols + c
            col = cells[r][c]["color"]
            if col > 0:
                comp_color[idx] = col

    must_have = [[0] * cols for _ in range(rows)]
    for r in range(rows):
        for c in range(cols):
            dom = domains[r][c]
            if not dom:
                return None, None, True
            mh = 15
            for m in dom:
                mh &= m
            must_have[r][c] = mh

    # Check undirected forced-ON edges (only E and S to avoid double-counting, except wrap on 1-row/1-col)
    seen_edges: Set[Tuple[int, int]] = set()
    has_cycle = False
    for r in range(rows):
        for c in range(cols):
            u = r * cols + c
            for bit, opp, dr, dc, _ in DIRS:
                if not (must_have[r][c] & bit):
                    continue
                nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                if nb is None:
                    return None, None, True
                nr, nc = nb
                if not (must_have[nr][nc] & opp):
                    continue
                v = nr * cols + nc
                edge = (u, v) if u <= v else (v, u)
                if edge in seen_edges:
                    continue
                seen_edges.add(edge)
                ru, rv = find(u), find(v)
                if ru == rv:
                    has_cycle = True
                else:
                    cu = comp_color.get(ru, 0)
                    cv = comp_color.get(rv, 0)
                    if cu > 0 and cv > 0 and cu != cv:
                        return None, None, True
                    parent[rv] = ru
                    merged_color = cu or cv
                    if merged_color > 0:
                        comp_color[ru] = merged_color

    return parent, comp_color, has_cycle


def _propagate(
    rows: int,
    cols: int,
    cells: List[List[Dict[str, Any]]],
    domains: List[List[List[int]]],
    wrap: bool,
    no_loops: bool,
    require_all_lit: bool,
    sources: List[Tuple[int, int]],
    total_active: int,
    record_deductions: bool = False,
) -> Tuple[bool, List[Tuple[int, int, int, str]]]:
    """AC-3 edge consistency + Union-Find cycle/color pruning. Returns (consistent, deductions)."""
    deductions: List[Tuple[int, int, int, str]] = []
    q: deque[Tuple[int, int]] = deque((r, c) for r in range(rows) for c in range(cols))
    in_q = [[True] * cols for _ in range(rows)]
    has_sources = len(sources) > 0

    def enqueue(rr: int, cc: int) -> None:
        if not in_q[rr][cc]:
            in_q[rr][cc] = True
            q.append((rr, cc))

    while True:
        while q:
            r, c = q.popleft()
            in_q[r][c] = False
            dom = domains[r][c]
            if not dom:
                return False, deductions

            cell = cells[r][c]
            if cell["role"] in OBSTACLE_ROLES or dom == [0]:
                # Force all neighbors' incoming ports OFF
                for bit, opp, dr, dc, dname in DIRS:
                    nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                    if nb is None:
                        continue
                    nr, nc = nb
                    ndom = domains[nr][nc]
                    filtered = [m for m in ndom if not (m & opp)]
                    if len(filtered) != len(ndom):
                        if not filtered:
                            return False, deductions
                        domains[nr][nc] = filtered
                        enqueue(nr, nc)
                        if record_deductions and len(filtered) == 1:
                            deductions.append((nr, nc, filtered[0], f"avoiding {cell['role']} at ({r}, {c})"))
                continue

            # Filter own domain against borders / obstacles / degree-1 isolation
            was_multi = len(dom) > 1
            new_dom: List[int] = []
            for m in dom:
                valid = True
                for bit, opp, dr, dc, _ in DIRS:
                    if not (m & bit):
                        continue
                    nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                    if nb is None:
                        valid = False
                        break
                    nr, nc = nb
                    ncell = cells[nr][nc]
                    if ncell["role"] in OBSTACLE_ROLES or domains[nr][nc] == [0]:
                        valid = False
                        break
                    # Sound rule: two non-source degree-1 terminators cannot connect to each other
                    if (
                        has_sources
                        and require_all_lit
                        and total_active > 2
                        and bin(m).count("1") == 1
                        and cell["role"] != "source"
                        and ncell["role"] != "source"
                        and len(domains[nr][nc]) > 0
                        and all(bin(nm).count("1") == 1 for nm in domains[nr][nc])
                    ):
                        valid = False
                        break
                    # Neighbor must have at least one rotation with matching opp port
                    if not any(nm & opp for nm in domains[nr][nc]):
                        valid = False
                        break
                if valid:
                    new_dom.append(m)

            if not new_dom:
                return False, deductions
            if len(new_dom) != len(dom):
                domains[r][c] = new_dom
                dom = new_dom
                enqueue(r, c)
                if record_deductions and was_multi and len(dom) == 1:
                    deductions.append((r, c, dom[0], "border and neighbor port constraints"))

            # Compute must_have & can_have and propagate to neighbors
            must_have = 15
            can_have = 0
            for m in dom:
                must_have &= m
                can_have |= m

            for bit, opp, dr, dc, _ in DIRS:
                nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                if nb is None:
                    continue
                nr, nc = nb
                ndom = domains[nr][nc]
                if not ndom:
                    return False, deductions
                was_nb_multi = len(ndom) > 1
                if must_have & bit:
                    filtered = [nm for nm in ndom if (nm & opp)]
                    reason = f"forced connection from ({r}, {c})"
                elif not (can_have & bit):
                    filtered = [nm for nm in ndom if not (nm & opp)]
                    reason = f"no open port from ({r}, {c})"
                else:
                    continue

                if len(filtered) != len(ndom):
                    if not filtered:
                        return False, deductions
                    domains[nr][nc] = filtered
                    enqueue(nr, nc)
                    if record_deductions and was_nb_multi and len(filtered) == 1:
                        deductions.append((nr, nc, filtered[0], reason))

        # Union-Find pass for cycle avoidance (no_loops) and multi-color non-mixing
        parent, comp_color, bad_uf = _build_uf_components(rows, cols, cells, domains, wrap)
        if parent is None or comp_color is None:
            return False, deductions
        if no_loops and bad_uf:
            return False, deductions

        def find_root(x: int) -> int:
            while parent[x] != x:
                x = parent[x]
            return x

        must_have_grid = [[0] * cols for _ in range(rows)]
        for r in range(rows):
            for c in range(cols):
                mh = 15
                for m in domains[r][c]:
                    mh &= m
                must_have_grid[r][c] = mh

        pruned_any = False
        for r in range(rows):
            for c in range(cols):
                dom = domains[r][c]
                if len(dom) <= 1:
                    continue
                own_col = cells[r][c]["color"]
                filtered: List[int] = []
                for m in dom:
                    roots_hit: Set[int] = set()
                    colors_hit: Set[int] = {own_col} if own_col > 0 else set()
                    ok = True
                    for bit, opp, dr, dc, _ in DIRS:
                        if not (m & bit):
                            continue
                        nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                        if nb is None:
                            ok = False
                            break
                        nr, nc = nb
                        if not (must_have_grid[nr][nc] & opp):
                            continue
                        rt = find_root(nr * cols + nc)
                        if no_loops and rt in roots_hit:
                            ok = False
                            break
                        roots_hit.add(rt)
                        rc = comp_color.get(rt, 0)
                        if rc > 0:
                            colors_hit.add(rc)
                            if len(colors_hit) > 1:
                                ok = False
                                break
                    if ok:
                        filtered.append(m)
                if not filtered:
                    return False, deductions
                if len(filtered) != len(dom):
                    domains[r][c] = filtered
                    enqueue(r, c)
                    pruned_any = True
                    if record_deductions and len(filtered) == 1:
                        reason = "cycle avoidance" if no_loops else "color separation"
                        deductions.append((r, c, filtered[0], reason))

        if not pruned_any:
            break

    return True, deductions


def _validate_solution(
    rows: int,
    cols: int,
    cells: List[List[Dict[str, Any]]],
    domains: List[List[List[int]]],
    wrap: bool,
    no_loops: bool,
    require_all_lit: bool,
    sources: List[Tuple[int, int]],
) -> bool:
    # 1. All ports matched & no obstacle/border leaks
    active_nodes: Set[Tuple[int, int]] = set()
    adj: Dict[Tuple[int, int], List[Tuple[int, int]]] = {}
    for r in range(rows):
        for c in range(cols):
            m = domains[r][c][0]
            role = cells[r][c]["role"]
            if role in OBSTACLE_ROLES or m == 0:
                continue
            active_nodes.add((r, c))
            adj[(r, c)] = []
            for bit, opp, dr, dc, _ in DIRS:
                if not (m & bit):
                    continue
                nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                if nb is None:
                    return False
                nr, nc = nb
                if cells[nr][nc]["role"] in OBSTACLE_ROLES:
                    return False
                if not (domains[nr][nc][0] & opp):
                    return False
                adj[(r, c)].append((nr, nc))

    # 2. Cycle check when no_loops=True
    visited: Set[Tuple[int, int]] = set()
    components: List[Set[Tuple[int, int]]] = []
    for node in active_nodes:
        if node in visited:
            continue
        comp: Set[Tuple[int, int]] = set()
        edge_twice = 0
        q: deque[Tuple[int, int]] = deque([node])
        visited.add(node)
        while q:
            u = q.popleft()
            comp.add(u)
            edge_twice += len(adj[u])
            for v in adj[u]:
                if v not in visited:
                    visited.add(v)
                    q.append(v)
        if no_loops and (edge_twice // 2) != len(comp) - 1:
            return False
        components.append(comp)

    # 3. Source power & color matching
    if sources:
        for comp in components:
            comp_sources = [pt for pt in comp if cells[pt[0]][pt[1]]["role"] == "source"]
            if not comp_sources:
                if require_all_lit:
                    return False
                # Even if require_all_lit is False, bulbs must be powered
                if any(cells[pt[0]][pt[1]]["role"] == "bulb" for pt in comp):
                    return False
                continue
            src_colors = {cells[r][c]["color"] for r, c in comp_sources if cells[r][c]["color"] > 0}
            if len(src_colors) > 1:
                return False
            active_color = next(iter(src_colors), 0)
            for r, c in comp:
                c_col = cells[r][c]["color"]
                if c_col > 0 and active_color > 0 and c_col != active_color:
                    return False
                if cells[r][c]["role"] == "bulb" and c_col > 0 and active_color == 0:
                    return False
    return True


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    rows, cols, cells, wrap, no_loops, require_all_lit = _normalize_state(state, params)

    domains: List[List[List[int]]] = []
    sources: List[Tuple[int, int]] = []
    total_active = 0
    for r in range(rows):
        row_dom: List[List[int]] = []
        for c in range(cols):
            cell = cells[r][c]
            if cell["role"] in OBSTACLE_ROLES or cell["mask"] == 0:
                row_dom.append([0])
            else:
                total_active += 1
                if cell["role"] == "source":
                    sources.append((r, c))
                if cell["locked"]:
                    row_dom.append([cell["mask"]])
                else:
                    row_dom.append(distinct_rotations(cell["mask"]))
        domains.append(row_dom)

    lit0, colors0 = _compute_lit(rows, cols, cells, wrap)
    start_state = {
        "rows": rows,
        "cols": cols,
        "wrap": wrap,
        "no_loops": no_loops,
        "require_all_lit": require_all_lit,
        "cells": copy.deepcopy(cells),
        "lit": lit0,
        "cell_colors": colors0,
    }
    yield {
        "type": "start",
        "state": start_state,
        "highlights": {},
        "desc": (
            f"Starting {rows}×{cols} pipe network "
            f"({'wrap ON' if wrap else 'wrap OFF'}, {'strict tree' if no_loops else 'loops allowed'})."
        ),
        "stats": {"active_tiles": total_active, "deductions": 0, "branches": 0},
    }

    if should_abort():
        return

    if total_active == 0:
        yield {
            "type": "failed",
            "state": start_state,
            "highlights": {},
            "desc": "No pipe tiles found on the board.",
            "stats": {"active_tiles": 0, "deductions": 0, "branches": 0},
        }
        return

    # Phase 1: Initial constraint propagation with explainable deduction steps
    ok, init_deductions = _propagate(
        rows, cols, cells, domains, wrap, no_loops, require_all_lit, sources, total_active, record_deductions=True
    )
    if should_abort():
        return

    deduction_count = len(init_deductions)
    if not ok:
        yield {
            "type": "failed",
            "state": _snapshot(rows, cols, cells, domains, wrap, no_loops, require_all_lit),
            "highlights": {},
            "desc": "Contradiction found during edge-consistency propagation: no valid orientation satisfies all border, obstacle, and port rules.",
            "stats": {"active_tiles": total_active, "deductions": deduction_count, "branches": 0},
        }
        return

    # Yield readable deduction steps (cap individual frames to 20, batching if larger)
    if init_deductions:
        if len(init_deductions) <= 20:
            # Replay domains incrementally for clean visual playback
            prog_dom = [
                [
                    [0]
                    if (cells[r][c]["role"] in OBSTACLE_ROLES or cells[r][c]["mask"] == 0)
                    else ([cells[r][c]["mask"]] if cells[r][c]["locked"] else distinct_rotations(cells[r][c]["mask"]))
                    for c in range(cols)
                ]
                for r in range(rows)
            ]
            for i, (dr, dc, forced_mask, reason) in enumerate(init_deductions, start=1):
                if should_abort():
                    return
                prog_dom[dr][dc] = [forced_mask]
                yield {
                    "type": "deduce",
                    "state": _snapshot(rows, cols, cells, prog_dom, wrap, no_loops, require_all_lit),
                    "highlights": {"placed": [[dr, dc]]},
                    "desc": f"Deduced tile ({dr}, {dc}) = {mask_label(forced_mask)} via {reason}.",
                    "stats": {"active_tiles": total_active, "deductions": i, "branches": 0},
                }
        else:
            coords = [[dr, dc] for dr, dc, _, _ in init_deductions]
            yield {
                "type": "deduce",
                "state": _snapshot(rows, cols, cells, domains, wrap, no_loops, require_all_lit),
                "highlights": {"placed": coords},
                "desc": f"Constraint propagation deduced {len(init_deductions)} forced tile orientations.",
                "stats": {"active_tiles": total_active, "deductions": deduction_count, "branches": 0},
            }

    # Phase 2: MRV Backtracking
    stats = {"branches": 0, "backtracks": 0, "steps_emitted": 0}
    max_branch_frames = 35
    solved_domains: Optional[List[List[List[int]]]] = None

    def choose_mrv(doms: List[List[List[int]]]) -> Optional[Tuple[int, int]]:
        best: Optional[Tuple[int, int]] = None
        best_score = (999, 999)
        for r in range(rows):
            for c in range(cols):
                k = len(doms[r][c])
                if k <= 1:
                    continue
                # Prefer smallest domain, tie-break by most already-fixed neighbors
                fixed_nbs = 0
                for _, _, dr, dc, _ in DIRS:
                    nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                    if nb is not None and len(doms[nb[0]][nb[1]]) == 1:
                        fixed_nbs += 1
                score = (k, -fixed_nbs)
                if score < best_score:
                    best_score = score
                    best = (r, c)
        return best

    def backtrack(doms: List[List[List[int]]]) -> Generator[Dict[str, Any], None, bool]:
        nonlocal solved_domains
        if should_abort():
            return False

        target = choose_mrv(doms)
        if target is None:
            if _validate_solution(rows, cols, cells, doms, wrap, no_loops, require_all_lit, sources):
                solved_domains = doms
                return True
            return False

        r, c = target
        for cand in doms[r][c]:
            if should_abort():
                return False
            stats["branches"] += 1
            next_doms = [[list(cell_dom) for cell_dom in row_dom] for row_dom in doms]
            next_doms[r][c] = [cand]
            consistent, _ = _propagate(
                rows, cols, cells, next_doms, wrap, no_loops, require_all_lit, sources, total_active, record_deductions=False
            )
            if not consistent:
                stats["backtracks"] += 1
                continue

            if stats["steps_emitted"] < max_branch_frames:
                stats["steps_emitted"] += 1
                yield {
                    "type": "branch",
                    "state": _snapshot(rows, cols, cells, next_doms, wrap, no_loops, require_all_lit),
                    "highlights": {"active": [[r, c]]},
                    "desc": f"Trying tile ({r}, {c}) = {mask_label(cand)} ({len(doms[r][c])} choices) and propagating.",
                    "stats": {
                        "active_tiles": total_active,
                        "deductions": deduction_count,
                        "branches": stats["branches"],
                    },
                }

            found = yield from backtrack(next_doms)
            if found:
                return True
            if should_abort():
                return False
            stats["backtracks"] += 1

        return False

    found_solution = yield from backtrack(domains)
    if should_abort():
        return

    if found_solution and solved_domains is not None:
        final_state = _snapshot(rows, cols, cells, solved_domains, wrap, no_loops, require_all_lit)
        yield {
            "type": "solution",
            "state": final_state,
            "highlights": {"lit": final_state["lit"]},
            "desc": (
                f"Solved! All {len(final_state['lit'])} active tiles are cleanly connected "
                f"({deduction_count} deductions, {stats['branches']} branch tries)."
            ),
            "stats": {
                "active_tiles": total_active,
                "deductions": deduction_count,
                "branches": stats["branches"],
            },
        }
    else:
        yield {
            "type": "failed",
            "state": _snapshot(rows, cols, cells, domains, wrap, no_loops, require_all_lit),
            "highlights": {},
            "desc": "No valid pipe network orientation satisfies all constraints.",
            "stats": {
                "active_tiles": total_active,
                "deductions": deduction_count,
                "branches": stats["branches"],
            },
        }
