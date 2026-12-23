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
LOCKED_SPECIAL_ROLES = {"source", "bulb", "hazard", "bridge"}

PRESETS: Dict[str, Dict[str, Any]] = {
    "classic": {
        "wrap": False,
        "no_loops": True,
        "require_all_lit": True,
        "allow_loose_ends": False,
        "allow_off_board": False,
        "click_cost": "none",
        "lock_terminals": False,
    },
    "bulbrush": {
        "wrap": False,
        "no_loops": False,
        "require_all_lit": False,
        "allow_loose_ends": True,
        "allow_off_board": True,
        "click_cost": "cw",
        "lock_terminals": True,
    },
}


def _is_obstacle(cell: Dict[str, Any]) -> bool:
    role = cell.get("role", "pipe")
    if role in ("wall", "hole"):
        return True
    if role == "hazard" and (int(cell.get("mask", 0)) & 15) == 0:
        return True
    return False


def _rotation_clicks(init_mask: int, target_mask: int, direction: str) -> int:
    """Return minimum 90-degree clicks (0..3) in `direction` ('cw' or 'ccw') from init_mask to target_mask."""
    init_m = init_mask & 15
    tgt_m = target_mask & 15
    if init_m == tgt_m:
        return 0
    for k in range(1, 4):
        cand = rotate_cw(init_m, k if direction == "cw" else (4 - k))
        if cand == tgt_m:
            return k
    return 0


def _opposite_bit(bit: int) -> int:
    if bit == N:
        return S
    if bit == S:
        return N
    if bit == E:
        return W
    if bit == W:
        return E
    return 0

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
    """Trace power flow from all sources along matching connected pipe ports (bridges isolate N-S and E-W)."""
    cell_colors = [[0 for _ in range(cols)] for _ in range(rows)]
    q: deque[Tuple[int, int, int, int]] = deque()
    # visited tracks (r, c, channel): channel=0 normal, 1=NS bridge, 2=EW bridge
    visited: Set[Tuple[int, int, int]] = set()
    sources = []
    for r in range(rows):
        for c in range(cols):
            cell = cells[r][c]
            if cell["role"] == "source" and cell["mask"] != 0:
                ch = cell["color"] if cell["color"] > 0 else 1
                cell_colors[r][c] = ch
                visited.add((r, c, 0))
                q.append((r, c, ch, 0))
                sources.append((r, c))

    if not sources:
        # No explicit source (e.g. Infinity Loop): light cells whose open ports all match neighbors
        lit: List[List[int]] = []
        for r in range(rows):
            for c in range(cols):
                m = cells[r][c]["mask"]
                if m == 0 or _is_obstacle(cells[r][c]):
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
                    if _is_obstacle(cells[nr][nc]) or not (cells[nr][nc]["mask"] & opp):
                        ok = False
                        break
                if ok:
                    cell_colors[r][c] = 1
                    lit.append([r, c])
        return lit, cell_colors

    while q:
        r, c, ch, lane = q.popleft()
        cell = cells[r][c]
        m = cell["mask"]
        for bit, opp, dr, dc, _ in DIRS:
            if not (m & bit):
                continue
            if lane == 1 and bit not in (N, S):
                continue
            if lane == 2 and bit not in (E, W):
                continue
            nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
            if nb is None:
                continue
            nr, nc = nb
            ncell = cells[nr][nc]
            if _is_obstacle(ncell) or not (ncell["mask"] & opp):
                continue
            nlane = 0
            if ncell["role"] == "bridge":
                nlane = 1 if opp in (N, S) else 2
            if (nr, nc, nlane) not in visited:
                visited.add((nr, nc, nlane))
                if cell_colors[nr][nc] == 0:
                    cell_colors[nr][nc] = ch
                q.append((nr, nc, ch, nlane))

    lit = [[r, c] for r in range(rows) for c in range(cols) if cell_colors[r][c] > 0]
    return lit, cell_colors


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
    "initial_state": {
        "rows": 5,
        "cols": 5,
        "wrap": False,
        "no_loops": True,
        "require_all_lit": True,
        "cells": [[_cell(0, role="hole", color=0, locked=False) for _ in range(5)] for _ in range(5)],
        "lit": [],
        "cell_colors": [[0] * 5 for _ in range(5)],
    },
    "params": [
        {
            "key": "preset",
            "label": "Ruleset Preset",
            "type": "select",
            "default": "classic",
            "options": [
                {"value": "classic", "label": "Classic Net"},
                {"value": "bulbrush", "label": "BulbRush"},
            ],
            "presets": {
                k: {
                    "wrap": v["wrap"],
                    "no_loops": v["no_loops"],
                    "require_all_lit": v["require_all_lit"],
                    "allow_loose_ends": v["allow_loose_ends"],
                    "allow_off_board": v["allow_off_board"],
                    "lock_terminals": v["lock_terminals"],
                    "click_cost": v["click_cost"],
                }
                for k, v in PRESETS.items()
            },
        },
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
        {
            "key": "allow_loose_ends",
            "label": "Allow Loose Ends",
            "type": "bool",
            "default": False,
        },
        {
            "key": "allow_off_board",
            "label": "Allow Off-Board Ends",
            "type": "bool",
            "default": False,
        },
        {
            "key": "lock_terminals",
            "label": "Lock Source/Bulb/Hazard",
            "type": "bool",
            "default": False,
        },
        {
            "key": "click_cost",
            "label": "Minimize Clicks",
            "type": "select",
            "default": "none",
            "options": [
                {"value": "none", "label": "Any Solution"},
                {"value": "cw", "label": "Minimize CW Clicks"},
                {"value": "ccw", "label": "Minimize CCW Clicks"},
            ],
        },
    ],
}


def _resolve_rules(state: Dict[str, Any], params: Dict[str, Any]) -> Dict[str, Any]:
    preset_key = str(params.get("preset", state.get("preset", "classic")))
    base = PRESETS.get(preset_key, PRESETS["classic"])
    return {
        "preset": preset_key,
        "wrap": bool(params.get("wrap", state.get("wrap", base["wrap"]))),
        "no_loops": bool(params.get("no_loops", state.get("no_loops", base["no_loops"]))),
        "require_all_lit": bool(params.get("require_all_lit", state.get("require_all_lit", base["require_all_lit"]))),
        "allow_loose_ends": bool(params.get("allow_loose_ends", state.get("allow_loose_ends", base["allow_loose_ends"]))),
        "allow_off_board": bool(params.get("allow_off_board", state.get("allow_off_board", base["allow_off_board"]))),
        "click_cost": str(params.get("click_cost", state.get("click_cost", base["click_cost"]))),
        "lock_terminals": bool(params.get("lock_terminals", state.get("lock_terminals", base["lock_terminals"]))),
    }


def _normalize_state(state: Dict[str, Any], params: Dict[str, Any]) -> Tuple[int, int, List[List[Dict[str, Any]]], Dict[str, Any]]:
    raw_cells = state.get("cells") or []
    rows = int(state.get("rows") or len(raw_cells))
    cols = int(state.get("cols") or (len(raw_cells[0]) if raw_cells else 0))
    rules = _resolve_rules(state, params)

    cells: List[List[Dict[str, Any]]] = []
    for r in range(rows):
        row_out: List[Dict[str, Any]] = []
        for c in range(cols):
            raw = raw_cells[r][c] if r < len(raw_cells) and c < len(raw_cells[r]) else {}
            role = str(raw.get("role", "pipe"))
            raw_mask = int(raw.get("mask", 0)) & 15
            if role in ("wall", "hole"):
                mask = 0
            elif role == "bridge":
                mask = N | E | S | W
            else:
                mask = raw_mask
            color = int(raw.get("color", 0))
            is_obs = role in ("wall", "hole") or (role == "hazard" and mask == 0)
            auto_lock = role == "bridge" or (rules["lock_terminals"] and role in LOCKED_SPECIAL_ROLES)
            locked = bool(raw.get("locked", False)) or is_obs or auto_lock
            row_out.append(_cell(mask, role=role, color=color, locked=locked))
        cells.append(row_out)
    return rows, cols, cells, rules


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
    allow_loose_ends: bool = False,
    allow_off_board: bool = False,
) -> Tuple[bool, List[Tuple[int, int, int, str]]]:
    """AC-3 edge consistency + Union-Find cycle/color pruning. Returns (consistent, deductions)."""
    deductions: List[Tuple[int, int, int, str]] = []
    if allow_loose_ends:
        # Loose ends are permitted, so port-matching AC-3 pruning does not apply.
        return True, deductions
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
            if _is_obstacle(cell) or dom == [0]:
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
                        if not allow_off_board:
                            valid = False
                            break
                        continue
                    nr, nc = nb
                    ncell = cells[nr][nc]
                    if _is_obstacle(ncell) or domains[nr][nc] == [0]:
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
    allow_loose_ends: bool = False,
    allow_off_board: bool = False,
) -> bool:
    # 1. Check ports & build graph (supporting isolated bridge channels)
    active_nodes: Set[Tuple[int, int, int]] = set()
    adj: Dict[Tuple[int, int, int], List[Tuple[int, int, int]]] = {}
    for r in range(rows):
        for c in range(cols):
            m = domains[r][c][0]
            role = cells[r][c]["role"]
            if _is_obstacle(cells[r][c]) or m == 0:
                continue
            if role == "bridge":
                lanes = (1, 2)
            else:
                lanes = (0,)
            for lane in lanes:
                node = (r, c, lane)
                active_nodes.add(node)
                adj[node] = []
            for bit, opp, dr, dc, _ in DIRS:
                if not (m & bit):
                    continue
                lane = (1 if bit in (N, S) else 2) if role == "bridge" else 0
                nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                if nb is None:
                    if allow_off_board:
                        continue
                    return False
                nr, nc = nb
                ncell = cells[nr][nc]
                if _is_obstacle(ncell):
                    if allow_loose_ends:
                        continue
                    return False
                if not (domains[nr][nc][0] & opp):
                    if allow_loose_ends:
                        continue
                    return False
                nlane = (1 if opp in (N, S) else 2) if ncell["role"] == "bridge" else 0
                adj[(r, c, lane)].append((nr, nc, nlane))

    # 2. Cycle check when no_loops=True & component analysis
    visited: Set[Tuple[int, int, int]] = set()
    components: List[Set[Tuple[int, int, int]]] = []
    for node in active_nodes:
        if node in visited:
            continue
        comp: Set[Tuple[int, int, int]] = set()
        edge_twice = 0
        q: deque[Tuple[int, int, int]] = deque([node])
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

    # 3. Source power, hazard avoidance & color matching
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
            # Powered component must not touch any hazard tile
            if any(cells[pt[0]][pt[1]]["role"] == "hazard" for pt in comp):
                return False
            src_colors = {cells[r][c]["color"] for r, c, _ in comp_sources if cells[r][c]["color"] > 0}
            if len(src_colors) > 1:
                return False
            active_color = next(iter(src_colors), 0)
            for r, c, _ in comp:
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
    rows, cols, cells, rules = _normalize_state(state, params)
    wrap = rules["wrap"]
    no_loops = rules["no_loops"]
    require_all_lit = rules["require_all_lit"]
    allow_loose_ends = rules["allow_loose_ends"]
    allow_off_board = rules["allow_off_board"]
    click_cost = rules["click_cost"]
    preset_name = rules["preset"]

    init_masks = [[cells[r][c]["mask"] for c in range(cols)] for r in range(rows)]

    domains: List[List[List[int]]] = []
    sources: List[Tuple[int, int]] = []
    total_active = 0
    for r in range(rows):
        row_dom: List[List[int]] = []
        for c in range(cols):
            cell = cells[r][c]
            if _is_obstacle(cell) or cell["mask"] == 0:
                row_dom.append([0])
            else:
                total_active += 1
                if cell["role"] == "source":
                    sources.append((r, c))
                if cell["locked"]:
                    row_dom.append([cell["mask"]])
                else:
                    rots = distinct_rotations(cell["mask"])
                    if click_cost in ("cw", "ccw"):
                        rots.sort(key=lambda m: _rotation_clicks(init_masks[r][c], m, click_cost))
                    row_dom.append(rots)
        domains.append(row_dom)

    lit0, colors0 = _compute_lit(rows, cols, cells, wrap)
    start_state = {
        "rows": rows,
        "cols": cols,
        "preset": preset_name,
        "wrap": wrap,
        "no_loops": no_loops,
        "require_all_lit": require_all_lit,
        "allow_loose_ends": allow_loose_ends,
        "allow_off_board": allow_off_board,
        "click_cost": click_cost,
        "cells": copy.deepcopy(cells),
        "lit": lit0,
        "cell_colors": colors0,
    }
    yield {
        "type": "start",
        "state": start_state,
        "highlights": {},
        "desc": (
            f"Starting {rows}×{cols} pipe network [{preset_name}] "
            f"({'wrap ON' if wrap else 'wrap OFF'}, {'strict tree' if no_loops else 'loops allowed'}"
            f"{f', min {click_cost.upper()} clicks' if click_cost in ('cw', 'ccw') else ''})."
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
        rows, cols, cells, domains, wrap, no_loops, require_all_lit, sources, total_active,
        record_deductions=True, allow_loose_ends=allow_loose_ends, allow_off_board=allow_off_board,
    )
    if should_abort():
        return

    # Pre-pruning for loose-ends mode (safe & sound for locked source/bulb/hazard terminals)
    if allow_loose_ends and ok:
        for r in range(rows):
            for c in range(cols):
                if len(domains[r][c]) != 1:
                    continue
                role = cells[r][c]["role"]
                m = domains[r][c][0]
                if role not in ("source", "bulb", "hazard") or m == 0:
                    continue
                for bit, opp, dr, dc, _ in DIRS:
                    if not (m & bit):
                        continue
                    nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                    if nb is None:
                        continue
                    nr, nc = nb
                    if _is_obstacle(cells[nr][nc]):
                        continue
                    ndom = domains[nr][nc]
                    if role in ("source", "bulb"):
                        filtered = [nm for nm in ndom if (nm & opp)]
                    else:  # hazard: strip rotations connecting into the hazard
                        filtered = [nm for nm in ndom if not (nm & opp)]
                    if not filtered:
                        ok = False
                        break
                    if len(filtered) != len(ndom):
                        domains[nr][nc] = filtered
                        if len(filtered) == 1:
                            reason = f"connecting to {role} at ({r}, {c})" if role != "hazard" else f"avoiding hazard at ({r}, {c})"
                            init_deductions.append((nr, nc, filtered[0], reason))
                if not ok:
                    break
            if not ok:
                break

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
            prog_dom = [
                [
                    [0]
                    if (_is_obstacle(cells[r][c]) or cells[r][c]["mask"] == 0)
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

    # Phase 2: MRV Backtracking (with branch-and-bound when minimizing clicks)
    stats = {"branches": 0, "backtracks": 0, "steps_emitted": 0}
    max_branch_frames = 35
    solved_domains: Optional[List[List[List[int]]]] = None
    best_cost = 10**9
    optimizing = click_cost in ("cw", "ccw")

    def domain_cost(doms: List[List[List[int]]]) -> int:
        total = 0
        for r in range(rows):
            for c in range(cols):
                dom = doms[r][c]
                if len(dom) == 1:
                    total += _rotation_clicks(init_masks[r][c], dom[0], click_cost)
                elif dom:
                    total += min(_rotation_clicks(init_masks[r][c], m, click_cost) for m in dom)
        return total

    def choose_mrv(doms: List[List[List[int]]]) -> Optional[Tuple[int, int]]:
        best: Optional[Tuple[int, int]] = None
        best_score = (999, 999)
        for r in range(rows):
            for c in range(cols):
                k = len(doms[r][c])
                if k <= 1:
                    continue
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

    def _check_hazards_and_bulbs(doms: List[List[List[int]]]) -> Tuple[bool, bool]:
        """Trace fixed edges from sources. Returns (hazard_hit, all_bulbs_lit)."""
        if not sources:
            return False, False
        q: deque[Tuple[int, int, int]] = deque()
        visited: Set[Tuple[int, int, int]] = set()
        lit_bulbs: Set[Tuple[int, int]] = set()
        for sr, sc in sources:
            if len(doms[sr][sc]) == 1 and doms[sr][sc][0] != 0:
                visited.add((sr, sc, 0))
                q.append((sr, sc, 0))
        while q:
            r, c, lane = q.popleft()
            role = cells[r][c]["role"]
            if role == "hazard":
                return True, False
            if role == "bulb":
                lit_bulbs.add((r, c))
            m = doms[r][c][0]
            for bit, opp, dr, dc, _ in DIRS:
                if not (m & bit):
                    continue
                if lane == 1 and bit not in (N, S):
                    continue
                if lane == 2 and bit not in (E, W):
                    continue
                nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                if nb is None:
                    continue
                nr, nc = nb
                if len(doms[nr][nc]) != 1:
                    continue
                ncell = cells[nr][nc]
                if _is_obstacle(ncell) or not (doms[nr][nc][0] & opp):
                    continue
                nlane = (1 if opp in (N, S) else 2) if ncell["role"] == "bridge" else 0
                if (nr, nc, nlane) not in visited:
                    visited.add((nr, nc, nlane))
                    q.append((nr, nc, nlane))
        return False, len(lit_bulbs) == total_bulbs

    def _choose_frontier(doms: List[List[List[int]]]) -> Optional[Tuple[int, int, int, bool]]:
        """Pick an unfixed tile adjacent to an open port of a fixed source/bulb/connected tile.
        Returns (r, c, required_port_bit, must_connect) or None.
        """
        priority_q: List[Tuple[int, int]] = []
        for r in range(rows):
            for c in range(cols):
                if cells[r][c]["role"] in ("source", "bulb") and len(doms[r][c]) == 1:
                    priority_q.append((r, c))
        seen: Set[Tuple[int, int]] = set(priority_q)
        q: deque[Tuple[int, int]] = deque(priority_q)
        while q:
            r, c = q.popleft()
            m = doms[r][c][0]
            is_terminal = cells[r][c]["role"] in ("source", "bulb")
            for bit, opp, dr, dc, _ in DIRS:
                if not (m & bit):
                    continue
                nb = _neighbor(r, c, dr, dc, rows, cols, wrap)
                if nb is None:
                    continue
                nr, nc = nb
                if _is_obstacle(cells[nr][nc]):
                    continue
                if len(doms[nr][nc]) > 1:
                    return nr, nc, opp, is_terminal
                if (nr, nc) not in seen and (doms[nr][nc][0] & opp):
                    seen.add((nr, nc))
                    q.append((nr, nc))
        return None

    total_bulbs = sum(1 for r in range(rows) for c in range(cols) if cells[r][c]["role"] == "bulb")

    def backtrack(doms: List[List[List[int]]]) -> Generator[Dict[str, Any], None, bool]:
        nonlocal solved_domains, best_cost
        if should_abort():
            return False

        if optimizing and domain_cost(doms) >= best_cost:
            return False

        if allow_loose_ends and sources:
            hazard_hit, all_bulbs_lit = _check_hazards_and_bulbs(doms)
            if hazard_hit:
                return False
            if all_bulbs_lit:
                # Keep every untouched tile at its initial orientation (0 clicks)
                filled = [
                    [
                        [init_masks[r][c]] if len(doms[r][c]) > 1 else list(doms[r][c])
                        for c in range(cols)
                    ]
                    for r in range(rows)
                ]
                # Double-check untouched tiles didn't accidentally connect to a hazard
                if _validate_solution(
                    rows, cols, cells, filled, wrap, no_loops, require_all_lit, sources,
                    allow_loose_ends=allow_loose_ends, allow_off_board=allow_off_board,
                ):
                    if optimizing:
                        c_val = domain_cost(filled)
                        if c_val < best_cost:
                            best_cost = c_val
                            solved_domains = filled
                        return False
                    solved_domains = filled
                    return True

            frontier = _choose_frontier(doms)
            if frontier is not None:
                r, c, req_bit, must_connect = frontier
                candidates = [m for m in doms[r][c] if (m & req_bit)] if must_connect else list(doms[r][c])
                if not candidates:
                    return False
                for cand in candidates:
                    if should_abort():
                        return False
                    stats["branches"] += 1
                    next_doms = [[list(cell_dom) for cell_dom in row_dom] for row_dom in doms]
                    next_doms[r][c] = [cand]
                    if optimizing and domain_cost(next_doms) >= best_cost:
                        continue
                    if stats["steps_emitted"] < max_branch_frames:
                        stats["steps_emitted"] += 1
                        yield {
                            "type": "branch",
                            "state": _snapshot(rows, cols, cells, next_doms, wrap, no_loops, require_all_lit),
                            "highlights": {"active": [[r, c]]},
                            "desc": f"Connecting frontier tile ({r}, {c}) = {mask_label(cand)} to adjacent port.",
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
                return False
            # Frontier exhausted while bulbs remain unlit — dead end, prune immediately.
            return False

        target = choose_mrv(doms)
        if target is None:
            if _validate_solution(
                rows, cols, cells, doms, wrap, no_loops, require_all_lit, sources,
                allow_loose_ends=allow_loose_ends, allow_off_board=allow_off_board,
            ):
                if optimizing:
                    c_val = domain_cost(doms)
                    if c_val < best_cost:
                        best_cost = c_val
                        solved_domains = [[list(d) for d in row] for row in doms]
                    return False  # keep searching for strictly fewer clicks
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
            if optimizing and domain_cost(next_doms) >= best_cost:
                continue
            consistent, _ = _propagate(
                rows, cols, cells, next_doms, wrap, no_loops, require_all_lit, sources, total_active,
                record_deductions=False, allow_loose_ends=allow_loose_ends, allow_off_board=allow_off_board,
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

    yield from backtrack(domains)
    if should_abort():
        return

    if solved_domains is not None:
        final_state = _snapshot(rows, cols, cells, solved_domains, wrap, no_loops, require_all_lit)
        clicks_map = {}
        total_clicks = 0
        rotated_coords = []
        if optimizing:
            for r in range(rows):
                for c in range(cols):
                    k = _rotation_clicks(init_masks[r][c], solved_domains[r][c][0], click_cost)
                    if k > 0:
                        total_clicks += k
                        clicks_map[f"{r},{c}"] = k
                        rotated_coords.append([r, c])
        click_summary = f", {total_clicks} total {click_cost.upper()} click{'s' if total_clicks != 1 else ''}" if optimizing else ""
        yield {
            "type": "solution",
            "state": final_state,
            "highlights": {"lit": final_state["lit"], "rotated": rotated_coords, "clicks": clicks_map},
            "desc": (
                f"Solved! {len(final_state['lit'])} powered tiles"
                f"{click_summary} ({deduction_count} deductions, {stats['branches']} branch tries)."
            ),
            "stats": {
                "active_tiles": total_active,
                "deductions": deduction_count,
                "branches": stats["branches"],
                "total_clicks": total_clicks,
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
