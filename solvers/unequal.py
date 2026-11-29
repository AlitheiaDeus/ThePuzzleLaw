"""Unequal (Futoshiki) inequality puzzle solver with AC-3 bounds propagation and MRV search."""

from __future__ import annotations

from typing import Any, Callable, Dict, Generator, List, Optional, Set, Tuple

META: Dict[str, Any] = {
    "slug": "unequal",
    "name": "Unequal",
    "category": "State",
    "renderer": "custom",
    "custom_view": "/renderers/custom/unequal_board.js",
    "description": (
        "Solves Futoshiki inequality puzzles on N×N Latin squares using inequality arc consistency "
        "(bounds propagation), singles, and MRV backtracking."
    ),
    "params": [],
    "presets": {
        "4x4 Classic": {
            "size": 4,
            "board": [
                [0, 3, 0, 0],
                [0, 0, 0, 0],
                [0, 0, 0, 1],
                [0, 0, 0, 0],
            ],
            "h_ineq": [
                ["<", "", ">"],
                ["", ">", ""],
                ["<", "", ""],
                ["", "<", "<"],
            ],
            "v_ineq": [
                ["<", "", "", ""],
                ["", "", "<", ""],
                ["", "", "", "<"],
            ],
        },
        "5x5 Medium": {
            "size": 5,
            "board": [
                [2, 0, 0, 0, 0],
                [0, 0, 0, 2, 0],
                [0, 0, 0, 0, 0],
                [0, 5, 0, 0, 0],
                [0, 0, 0, 0, 5],
            ],
            "h_ineq": [
                ["", "<", "", "<"],
                [">", "", "", ""],
                ["", "", "<", ""],
                ["<", "", "", "<"],
                ["", ">", "", ""],
            ],
            "v_ineq": [
                ["", "", ">", "", ""],
                ["", ">", "", "", "<"],
                ["<", "", "", ">", ""],
                ["", "", ">", "", ""],
            ],
        },
        "6x6 Challenge": {
            "size": 6,
            "board": [
                [0, 0, 2, 0, 0, 0],
                [0, 0, 0, 0, 3, 0],
                [5, 0, 0, 0, 0, 0],
                [0, 0, 0, 3, 0, 0],
                [0, 0, 0, 0, 0, 3],
                [0, 2, 0, 0, 0, 0],
            ],
            "h_ineq": [
                ["<", "", "", "", "<"],
                ["", ">", "", "", ""],
                ["", "", ">", "", "<"],
                [">", "", "", "", ""],
                ["", "<", "", "<", ""],
                ["", "", "<", "", ">"],
            ],
            "v_ineq": [
                ["", "<", "", "", "", "<"],
                ["", "", "", ">", "", ""],
                ["", ">", "", "", "<", ""],
                ["", "", "<", "", "", ""],
                ["<", "", "", "", "<", ""],
            ],
        },
    },
}


def _clone_board(board: List[List[int]]) -> List[List[int]]:
    return [list(row) for row in board]


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    raw_board = state.get("board", [])
    n = int(state.get("size") or len(raw_board))
    board = _clone_board(raw_board)
    h_ineq: List[List[str]] = [list(row) for row in state.get("h_ineq", [[""] * max(0, n - 1) for _ in range(n)])]
    v_ineq: List[List[str]] = [list(row) for row in state.get("v_ineq", [[""] * n for _ in range(max(0, n - 1))])]

    def snap(b: List[List[int]]) -> Dict[str, Any]:
        return {
            "size": n,
            "board": _clone_board(b),
            "h_ineq": [list(r) for r in h_ineq],
            "v_ineq": [list(r) for r in v_ineq],
        }

    yield {
        "type": "start",
        "state": snap(board),
        "highlights": {},
        "desc": f"Initial {n}×{n} Unequal puzzle loaded",
        "stats": {"logic_deductions": 0, "backtracks": 0},
    }

    if should_abort():
        return

    # Validate dimensions and symbols
    if n < 2 or n > 9 or len(board) != n or any(len(row) != n for row in board):
        yield {
            "type": "failed",
            "state": snap(board),
            "highlights": {},
            "desc": f"Invalid board dimensions for size {n}.",
            "stats": {},
        }
        return

    if len(h_ineq) != n or any(len(row) != n - 1 for row in h_ineq):
        yield {
            "type": "failed",
            "state": snap(board),
            "highlights": {},
            "desc": f"Invalid horizontal inequality matrix dimensions for size {n}.",
            "stats": {},
        }
        return

    if len(v_ineq) != n - 1 or any(len(row) != n for row in v_ineq):
        yield {
            "type": "failed",
            "state": snap(board),
            "highlights": {},
            "desc": f"Invalid vertical inequality matrix dimensions for size {n}.",
            "stats": {},
        }
        return

    for r in range(n):
        for c in range(n - 1):
            if h_ineq[r][c] not in ("", "<", ">"):
                yield {
                    "type": "failed",
                    "state": snap(board),
                    "highlights": {"cells": [[r, c], [r, c + 1]], "color": "hot"},
                    "desc": f"Invalid horizontal inequality symbol '{h_ineq[r][c]}' at row {r + 1}, col {c + 1}.",
                    "stats": {},
                }
                return

    for r in range(n - 1):
        for c in range(n):
            if v_ineq[r][c] not in ("", "<", ">"):
                yield {
                    "type": "failed",
                    "state": snap(board),
                    "highlights": {"cells": [[r, c], [r + 1, c]], "color": "hot"},
                    "desc": f"Invalid vertical inequality symbol '{v_ineq[r][c]}' at row {r + 1}, col {c + 1}.",
                    "stats": {},
                }
                return

    # Validate initial cell values and Latin uniqueness
    for r in range(n):
        seen_r: Dict[int, int] = {}
        for c in range(n):
            val = board[r][c]
            if not isinstance(val, int) or val < 0 or val > n:
                yield {
                    "type": "failed",
                    "state": snap(board),
                    "highlights": {"cells": [[r, c]], "color": "hot"},
                    "desc": f"Invalid cell value {val} at ({r + 1}, {c + 1}).",
                    "stats": {},
                }
                return
            if val != 0:
                if val in seen_r:
                    yield {
                        "type": "failed",
                        "state": snap(board),
                        "highlights": {"cells": [[r, seen_r[val]], [r, c]], "color": "hot"},
                        "desc": f"Conflict: duplicate {val} in row {r + 1}.",
                        "stats": {},
                    }
                    return
                seen_r[val] = c

    for c in range(n):
        seen_c: Dict[int, int] = {}
        for r in range(n):
            val = board[r][c]
            if val != 0:
                if val in seen_c:
                    yield {
                        "type": "failed",
                        "state": snap(board),
                        "highlights": {"cells": [[seen_c[val], c], [r, c]], "color": "hot"},
                        "desc": f"Conflict: duplicate {val} in column {c + 1}.",
                        "stats": {},
                    }
                    return
                seen_c[val] = r

    # Build directed inequality edges (A < B) and check given conflicts + cycles
    edges: List[Tuple[Tuple[int, int], Tuple[int, int]]] = []
    adj: Dict[Tuple[int, int], List[Tuple[int, int]]] = {(r, c): [] for r in range(n) for c in range(n)}
    deg: Dict[Tuple[int, int], int] = {(r, c): 0 for r in range(n) for c in range(n)}

    def add_edge(a: Tuple[int, int], b: Tuple[int, int]) -> None:
        edges.append((a, b))
        adj[a].append(b)
        deg[a] += 1
        deg[b] += 1

    for r in range(n):
        for c in range(n - 1):
            sym = h_ineq[r][c]
            if sym == "<":
                add_edge((r, c), (r, c + 1))
            elif sym == ">":
                add_edge((r, c + 1), (r, c))

    for r in range(n - 1):
        for c in range(n):
            sym = v_ineq[r][c]
            if sym == "<":
                add_edge((r, c), (r + 1, c))
            elif sym == ">":
                add_edge((r + 1, c), (r, c))

    for (r1, c1), (r2, c2) in edges:
        v1, v2 = board[r1][c1], board[r2][c2]
        if v1 != 0 and v2 != 0 and not (v1 < v2):
            yield {
                "type": "failed",
                "state": snap(board),
                "highlights": {"cells": [[r1, c1], [r2, c2]], "color": "hot"},
                "desc": (
                    f"Inequality conflict: ({r1 + 1}, {c1 + 1}) = {v1} must be "
                    f"strictly less than ({r2 + 1}, {c2 + 1}) = {v2}."
                ),
                "stats": {},
            }
            return

    # Directed cycle check via 3-color DFS (0=unvisited, 1=visiting, 2=done)
    color: Dict[Tuple[int, int], int] = {(r, c): 0 for r in range(n) for c in range(n)}
    parent: Dict[Tuple[int, int], Optional[Tuple[int, int]]] = {}

    def find_cycle(u: Tuple[int, int]) -> Optional[List[List[int]]]:
        color[u] = 1
        for v in adj[u]:
            if color[v] == 1:
                cyc = [[v[0], v[1]], [u[0], u[1]]]
                cur = u
                while cur != v and cur in parent and parent[cur] is not None:
                    cur = parent[cur]  # type: ignore[assignment]
                    cyc.append([cur[0], cur[1]])
                return cyc
            if color[v] == 0:
                parent[v] = u
                res = find_cycle(v)
                if res is not None:
                    return res
        color[u] = 2
        return None

    for r in range(n):
        for c in range(n):
            if color[(r, c)] == 0:
                cyc = find_cycle((r, c))
                if cyc is not None:
                    yield {
                        "type": "failed",
                        "state": snap(board),
                        "highlights": {"cells": cyc, "color": "hot"},
                        "desc": "Contradictory inequality cycle detected (strict inequalities form a loop).",
                        "stats": {},
                    }
                    return

    # Initialize candidate domains
    domains: List[List[Set[int]]] = [[set() for _ in range(n)] for _ in range(n)]
    for r in range(n):
        for c in range(n):
            if board[r][c] == 0:
                cand = set(range(1, n + 1))
                for k in range(n):
                    if board[r][k] != 0:
                        cand.discard(board[r][k])
                    if board[k][c] != 0:
                        cand.discard(board[k][c])
                domains[r][c] = cand

    logic_count = 0
    backtrack_count = 0

    def assign_cell(
        b: List[List[int]],
        doms: List[List[Set[int]]],
        r: int,
        c: int,
        val: int,
    ) -> None:
        b[r][c] = val
        doms[r][c].clear()
        for k in range(n):
            doms[r][k].discard(val)
            doms[k][c].discard(val)

    def cell_opts(b: List[List[int]], doms: List[List[Set[int]]], r: int, c: int) -> Set[int]:
        return {b[r][c]} if b[r][c] != 0 else doms[r][c]

    def propagate(
        b: List[List[int]],
        doms: List[List[Set[int]]],
        events: List[Dict[str, Any]],
    ) -> Tuple[bool, str]:
        nonlocal logic_count
        while True:
            if should_abort():
                return False, "ABORT"

            for r in range(n):
                for c in range(n):
                    if b[r][c] == 0 and not doms[r][c]:
                        return False, f"Contradiction at ({r + 1}, {c + 1}): no valid values remain."

            progressed = False

            # 1. Inequality Arc Consistency (AC-3 / Bounds Propagation)
            ineq_changed = True
            while ineq_changed:
                if should_abort():
                    return False, "ABORT"
                ineq_changed = False
                for (r1, c1), (r2, c2) in edges:
                    opts1 = cell_opts(b, doms, r1, c1)
                    opts2 = cell_opts(b, doms, r2, c2)
                    if not opts1 or not opts2:
                        return False, f"Inequality contradiction between ({r1 + 1}, {c1 + 1}) and ({r2 + 1}, {c2 + 1})."
                    min1, max2 = min(opts1), max(opts2)
                    if min1 >= max2:
                        return False, (
                            f"Inequality contradiction: ({r1 + 1}, {c1 + 1}) < ({r2 + 1}, {c2 + 1}) "
                            f"cannot hold (min {min1} >= max {max2})."
                        )
                    if b[r1][c1] == 0:
                        pruned1 = {v for v in doms[r1][c1] if v < max2}
                        if not pruned1:
                            return False, f"Inequality bound leaves no values for ({r1 + 1}, {c1 + 1})."
                        if len(pruned1) < len(doms[r1][c1]):
                            doms[r1][c1] = pruned1
                            ineq_changed = True
                            progressed = True
                            if len(pruned1) == 1:
                                val = next(iter(pruned1))
                                assign_cell(b, doms, r1, c1, val)
                                logic_count += 1
                                events.append({
                                    "type": "deduce",
                                    "state": snap(b),
                                    "highlights": {"cells": [[r1, c1], [r2, c2]], "color": "primary"},
                                    "desc": (
                                        f"Inequality bound ({r1 + 1}, {c1 + 1}) < ({r2 + 1}, {c2 + 1}): "
                                        f"({r1 + 1}, {c1 + 1}) must be {val}"
                                    ),
                                    "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                                })
                                break
                    if b[r2][c2] == 0:
                        opts1_now = cell_opts(b, doms, r1, c1)
                        min1_now = min(opts1_now)
                        pruned2 = {v for v in doms[r2][c2] if v > min1_now}
                        if not pruned2:
                            return False, f"Inequality bound leaves no values for ({r2 + 1}, {c2 + 1})."
                        if len(pruned2) < len(doms[r2][c2]):
                            doms[r2][c2] = pruned2
                            ineq_changed = True
                            progressed = True
                            if len(pruned2) == 1:
                                val = next(iter(pruned2))
                                assign_cell(b, doms, r2, c2, val)
                                logic_count += 1
                                events.append({
                                    "type": "deduce",
                                    "state": snap(b),
                                    "highlights": {"cells": [[r1, c1], [r2, c2]], "color": "primary"},
                                    "desc": (
                                        f"Inequality bound ({r1 + 1}, {c1 + 1}) < ({r2 + 1}, {c2 + 1}): "
                                        f"({r2 + 1}, {c2 + 1}) must be {val}"
                                    ),
                                    "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                                })
                                break
            if progressed:
                continue

            # 2. Naked Singles
            for r in range(n):
                for c in range(n):
                    if b[r][c] == 0 and len(doms[r][c]) == 1:
                        val = next(iter(doms[r][c]))
                        assign_cell(b, doms, r, c, val)
                        logic_count += 1
                        events.append({
                            "type": "deduce",
                            "state": snap(b),
                            "highlights": {"cells": [[r, c]], "color": "primary"},
                            "desc": f"Naked Single at ({r + 1}, {c + 1}): only value {val} remains",
                            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                        })
                        progressed = True
            if progressed:
                continue

            # 3. Hidden Singles in rows & columns
            for r in range(n):
                present = {b[r][c] for c in range(n) if b[r][c] != 0}
                for val in range(1, n + 1):
                    if val in present:
                        continue
                    locs = [c for c in range(n) if b[r][c] == 0 and val in doms[r][c]]
                    if not locs:
                        return False, f"Row {r + 1} has no valid cell for value {val}."
                    if len(locs) == 1:
                        c = locs[0]
                        assign_cell(b, doms, r, c, val)
                        logic_count += 1
                        events.append({
                            "type": "deduce",
                            "state": snap(b),
                            "highlights": {"cells": [[r, c]], "color": "secondary"},
                            "desc": f"Hidden Single in Row {r + 1}: value {val} can only go at ({r + 1}, {c + 1})",
                            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                        })
                        progressed = True
                        break
                if progressed:
                    break
            if progressed:
                continue

            for c in range(n):
                present = {b[r][c] for r in range(n) if b[r][c] != 0}
                for val in range(1, n + 1):
                    if val in present:
                        continue
                    locs = [r for r in range(n) if b[r][c] == 0 and val in doms[r][c]]
                    if not locs:
                        return False, f"Column {c + 1} has no valid cell for value {val}."
                    if len(locs) == 1:
                        r = locs[0]
                        assign_cell(b, doms, r, c, val)
                        logic_count += 1
                        events.append({
                            "type": "deduce",
                            "state": snap(b),
                            "highlights": {"cells": [[r, c]], "color": "secondary"},
                            "desc": f"Hidden Single in Column {c + 1}: value {val} can only go at ({r + 1}, {c + 1})",
                            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                        })
                        progressed = True
                        break
                if progressed:
                    break
            if progressed:
                continue

            break

        return True, ""

    def search(b: List[List[int]], doms: List[List[Set[int]]]) -> Generator[Dict[str, Any], None, Optional[List[List[int]]]]:
        nonlocal backtrack_count
        if should_abort():
            return None

        events: List[Dict[str, Any]] = []
        ok, err = propagate(b, doms, events)
        for ev in events:
            if should_abort():
                return None
            yield ev

        if not ok:
            if err == "ABORT":
                return None
            return None

        best_cell: Optional[Tuple[int, int]] = None
        best_key = (n + 1, 1)
        for r in range(n):
            for c in range(n):
                if b[r][c] == 0:
                    key = (len(doms[r][c]), -deg[(r, c)])
                    if key < best_key:
                        best_key = key
                        best_cell = (r, c)

        if best_cell is None:
            return b

        r, c = best_cell
        for val in sorted(doms[r][c]):
            if should_abort():
                return None
            nb = _clone_board(b)
            ndoms = [[set(doms[rr][cc]) for cc in range(n)] for rr in range(n)]
            assign_cell(nb, ndoms, r, c, val)
            yield {
                "type": "branch",
                "state": snap(nb),
                "highlights": {"cells": [[r, c]], "color": "secondary"},
                "desc": f"Branch at ({r + 1}, {c + 1}): try value {val} from {sorted(doms[r][c])}",
                "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
            }
            solved = yield from search(nb, ndoms)
            if should_abort():
                return None
            if solved is not None:
                return solved
            backtrack_count += 1
            yield {
                "type": "backtrack",
                "state": snap(b),
                "highlights": {"cells": [[r, c]], "color": "hot"},
                "desc": f"Backtrack at ({r + 1}, {c + 1}): value {val} leads to contradiction",
                "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
            }

        return None

    solution = yield from search(board, domains)
    if should_abort():
        return

    if solution is not None:
        yield {
            "type": "solution",
            "state": snap(solution),
            "highlights": {},
            "desc": (
                f"Solved {n}×{n} Unequal puzzle "
                f"({logic_count} deductions, {backtrack_count} backtracks)"
            ),
            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
        }
    else:
        yield {
            "type": "failed",
            "state": snap(board),
            "highlights": {},
            "desc": f"No valid solution exists for this {n}×{n} Unequal configuration.",
            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
        }
