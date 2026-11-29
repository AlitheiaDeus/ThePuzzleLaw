"""Towers (Skyscrapers) visibility puzzle solver with line-consistency propagation and MRV search."""

from __future__ import annotations

from typing import Any, Callable, Dict, Generator, List, Optional, Set, Tuple

META: Dict[str, Any] = {
    "slug": "towers",
    "name": "Towers",
    "category": "State",
    "renderer": "custom",
    "custom_view": "/renderers/custom/towers_board.js",
    "description": (
        "Solves Skyscrapers visibility puzzles on N×N Latin squares using visibility bounds, "
        "exact line-consistency propagation, singles, and MRV backtracking."
    ),
    "params": [],
    "presets": {
        "4x4 Classic": {
            "size": 4,
            "top": [2, 2, 1, 3],
            "bottom": [3, 2, 2, 1],
            "left": [3, 1, 2, 3],
            "right": [2, 2, 3, 1],
            "board": [
                [0, 0, 0, 0],
                [0, 0, 0, 0],
                [0, 0, 0, 0],
                [0, 0, 0, 0],
            ],
        },
        "5x5 Medium": {
            "size": 5,
            "top": [2, 3, 1, 2, 2],
            "bottom": [3, 2, 4, 2, 1],
            "left": [2, 1, 4, 2, 3],
            "right": [2, 5, 2, 2, 1],
            "board": [
                [0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0],
            ],
        },
        "6x6 Challenge": {
            "size": 6,
            "top": [3, 2, 4, 1, 5, 3],
            "bottom": [2, 3, 2, 2, 1, 3],
            "left": [3, 2, 2, 1, 3, 3],
            "right": [2, 2, 1, 4, 3, 2],
            "board": [
                [0, 0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0, 0],
            ],
        },
    },
}


def _count_visible(seq: List[int]) -> int:
    seen = 0
    best = 0
    for h in seq:
        if h > best:
            best = h
            seen += 1
    return seen


def _clone_board(board: List[List[int]]) -> List[List[int]]:
    return [list(row) for row in board]


def _line_valid_domains(
    fixed: List[int],
    doms: List[Set[int]],
    clue_fwd: int,
    clue_rev: int,
    n: int,
    should_abort: Callable[[], bool],
) -> Optional[List[Set[int]]]:
    """Return exact union of valid values per slot along a line, or None if unsatisfiable."""
    valid_sets: List[Set[int]] = [set() for _ in range(n)]
    line = [0] * n
    used = [False] * (n + 1)
    aborted = False

    def dfs(idx: int, vis_fwd: int, max_fwd: int) -> None:
        nonlocal aborted
        if aborted or should_abort():
            aborted = True
            return
        if clue_fwd > 0:
            if vis_fwd > clue_fwd:
                return
            if vis_fwd + (n - max_fwd) < clue_fwd:
                return
        if idx == n:
            if clue_fwd > 0 and vis_fwd != clue_fwd:
                return
            if clue_rev > 0 and _count_visible(list(reversed(line))) != clue_rev:
                return
            for i, val in enumerate(line):
                valid_sets[i].add(val)
            return

        opts = [fixed[idx]] if fixed[idx] != 0 else sorted(doms[idx])
        for v in opts:
            if used[v]:
                continue
            used[v] = True
            line[idx] = v
            n_vis = vis_fwd + (1 if v > max_fwd else 0)
            n_max = v if v > max_fwd else max_fwd
            dfs(idx + 1, n_vis, n_max)
            used[v] = False
            if aborted:
                return

    dfs(0, 0, 0)
    if aborted:
        return None
    if any(not s for s in valid_sets):
        return None
    return valid_sets


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    raw_board = state.get("board", [])
    n = int(state.get("size") or len(raw_board))
    top = list(state.get("top", [0] * n))
    bottom = list(state.get("bottom", [0] * n))
    left = list(state.get("left", [0] * n))
    right = list(state.get("right", [0] * n))
    board = _clone_board(raw_board)

    def snap(b: List[List[int]]) -> Dict[str, Any]:
        return {
            "size": n,
            "top": list(top),
            "bottom": list(bottom),
            "left": list(left),
            "right": list(right),
            "board": _clone_board(b),
        }

    yield {
        "type": "start",
        "state": snap(board),
        "highlights": {},
        "desc": f"Initial {n}×{n} Towers puzzle loaded",
        "stats": {"logic_deductions": 0, "backtracks": 0},
    }

    if should_abort():
        return

    # Basic structural validation
    if n < 2 or n > 9 or len(board) != n or any(len(row) != n for row in board):
        yield {
            "type": "failed",
            "state": snap(board),
            "highlights": {},
            "desc": f"Invalid board dimensions for size {n}.",
            "stats": {},
        }
        return

    for label, clues in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        if len(clues) != n or any((not isinstance(c, int) or c < 0 or c > n) for c in clues):
            yield {
                "type": "failed",
                "state": snap(board),
                "highlights": {},
                "desc": f"Invalid {label} clues: expected {n} integers in 0..{n}.",
                "stats": {},
            }
            return

    # Impossible opposite clues check
    for idx in range(n):
        for name_a, ca, name_b, cb, cells in (
            ("Top", top[idx], "Bottom", bottom[idx], [[r, idx] for r in range(n)]),
            ("Left", left[idx], "Right", right[idx], [[idx, c] for c in range(n)]),
        ):
            if ca > 0 and cb > 0:
                if ca + cb > n + 1:
                    yield {
                        "type": "failed",
                        "state": snap(board),
                        "highlights": {"cells": cells, "color": "hot"},
                        "desc": (
                            f"Impossible opposite clues ({name_a} {idx + 1} = {ca}, {name_b} {idx + 1} = {cb}): "
                            f"sum {ca + cb} exceeds maximum {n + 1}."
                        ),
                        "stats": {},
                    }
                    return
                if n > 1 and ca == 1 and cb == 1:
                    yield {
                        "type": "failed",
                        "state": snap(board),
                        "highlights": {"cells": cells, "color": "hot"},
                        "desc": f"Impossible opposite clues: {name_a} {idx + 1} and {name_b} {idx + 1} cannot both be 1.",
                        "stats": {},
                    }
                    return

    # Validate initial cell values and Latin uniqueness
    for r in range(n):
        seen_r: Dict[int, int] = {}
        for c in range(n):
            v = board[r][c]
            if not isinstance(v, int) or v < 0 or v > n:
                yield {
                    "type": "failed",
                    "state": snap(board),
                    "highlights": {"cells": [[r, c]], "color": "hot"},
                    "desc": f"Invalid height {v} at ({r + 1}, {c + 1}).",
                    "stats": {},
                }
                return
            if v != 0:
                if v in seen_r:
                    yield {
                        "type": "failed",
                        "state": snap(board),
                        "highlights": {"cells": [[r, seen_r[v]], [r, c]], "color": "hot"},
                        "desc": f"Conflict: duplicate height {v} in row {r + 1}.",
                        "stats": {},
                    }
                    return
                seen_r[v] = c

    for c in range(n):
        seen_c: Dict[int, int] = {}
        for r in range(n):
            v = board[r][c]
            if v != 0:
                if v in seen_c:
                    yield {
                        "type": "failed",
                        "state": snap(board),
                        "highlights": {"cells": [[seen_c[v], c], [r, c]], "color": "hot"},
                        "desc": f"Conflict: duplicate height {v} in column {c + 1}.",
                        "stats": {},
                    }
                    return
                seen_c[v] = r

    # Initialize candidate domains with Latin peers + direct visibility bounds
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
                # Visibility upper bounds: h <= n - clue + 1 + dist
                if left[r] > 0:
                    max_h = n - left[r] + 1 + c
                    cand = {h for h in cand if h <= max_h}
                if right[r] > 0:
                    max_h = n - right[r] + 1 + (n - 1 - c)
                    cand = {h for h in cand if h <= max_h}
                if top[c] > 0:
                    max_h = n - top[c] + 1 + r
                    cand = {h for h in cand if h <= max_h}
                if bottom[c] > 0:
                    max_h = n - bottom[c] + 1 + (n - 1 - r)
                    cand = {h for h in cand if h <= max_h}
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
                        return False, f"Contradiction at ({r + 1}, {c + 1}): no valid heights remain."

            progressed = False

            # 1. Naked Singles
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
                            "desc": f"Naked Single at ({r + 1}, {c + 1}): only height {val} remains valid",
                            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                        })
                        progressed = True
            if progressed:
                continue

            # 2. Hidden Singles in rows & columns
            for r in range(n):
                present = {b[r][c] for c in range(n) if b[r][c] != 0}
                for val in range(1, n + 1):
                    if val in present:
                        continue
                    locs = [c for c in range(n) if b[r][c] == 0 and val in doms[r][c]]
                    if not locs:
                        return False, f"Row {r + 1} has no valid cell for height {val}."
                    if len(locs) == 1:
                        c = locs[0]
                        assign_cell(b, doms, r, c, val)
                        logic_count += 1
                        events.append({
                            "type": "deduce",
                            "state": snap(b),
                            "highlights": {"cells": [[r, c]], "color": "secondary"},
                            "desc": f"Hidden Single in Row {r + 1}: height {val} can only go at ({r + 1}, {c + 1})",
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
                        return False, f"Column {c + 1} has no valid cell for height {val}."
                    if len(locs) == 1:
                        r = locs[0]
                        assign_cell(b, doms, r, c, val)
                        logic_count += 1
                        events.append({
                            "type": "deduce",
                            "state": snap(b),
                            "highlights": {"cells": [[r, c]], "color": "secondary"},
                            "desc": f"Hidden Single in Column {c + 1}: height {val} can only go at ({r + 1}, {c + 1})",
                            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                        })
                        progressed = True
                        break
                if progressed:
                    break
            if progressed:
                continue

            # 3. Exact Visibility Line-Consistency on rows and columns with clues
            for r in range(n):
                if left[r] == 0 and right[r] == 0:
                    continue
                fixed_line = [b[r][c] for c in range(n)]
                dom_line = [doms[r][c] for c in range(n)]
                valid = _line_valid_domains(fixed_line, dom_line, left[r], right[r], n, should_abort)
                if should_abort():
                    return False, "ABORT"
                if valid is None:
                    return False, f"Row {r + 1} cannot satisfy visibility clues ({left[r] or '-'} / {right[r] or '-'})."
                for c in range(n):
                    if b[r][c] == 0:
                        pruned = doms[r][c] & valid[c]
                        if not pruned:
                            return False, f"Visibility contradiction at ({r + 1}, {c + 1}) in Row {r + 1}."
                        if len(pruned) < len(doms[r][c]):
                            doms[r][c] = pruned
                            progressed = True
                            if len(pruned) == 1:
                                val = next(iter(pruned))
                                assign_cell(b, doms, r, c, val)
                                logic_count += 1
                                events.append({
                                    "type": "deduce",
                                    "state": snap(b),
                                    "highlights": {"cells": [[r, c]], "color": "primary"},
                                    "desc": f"Visibility deduction on Row {r + 1}: ({r + 1}, {c + 1}) must be {val}",
                                    "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                                })
                                break
                if progressed:
                    break
            if progressed:
                continue

            for c in range(n):
                if top[c] == 0 and bottom[c] == 0:
                    continue
                fixed_line = [b[r][c] for r in range(n)]
                dom_line = [doms[r][c] for r in range(n)]
                valid = _line_valid_domains(fixed_line, dom_line, top[c], bottom[c], n, should_abort)
                if should_abort():
                    return False, "ABORT"
                if valid is None:
                    return False, f"Column {c + 1} cannot satisfy visibility clues ({top[c] or '-'} / {bottom[c] or '-'})."
                for r in range(n):
                    if b[r][c] == 0:
                        pruned = doms[r][c] & valid[r]
                        if not pruned:
                            return False, f"Visibility contradiction at ({r + 1}, {c + 1}) in Column {c + 1}."
                        if len(pruned) < len(doms[r][c]):
                            doms[r][c] = pruned
                            progressed = True
                            if len(pruned) == 1:
                                val = next(iter(pruned))
                                assign_cell(b, doms, r, c, val)
                                logic_count += 1
                                events.append({
                                    "type": "deduce",
                                    "state": snap(b),
                                    "highlights": {"cells": [[r, c]], "color": "primary"},
                                    "desc": f"Visibility deduction on Column {c + 1}: ({r + 1}, {c + 1}) must be {val}",
                                    "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
                                })
                                break
                if progressed:
                    break
            if progressed:
                continue

            break

        # Final verification if full
        if all(b[r][c] != 0 for r in range(n) for c in range(n)):
            for r in range(n):
                if left[r] > 0 and _count_visible(b[r]) != left[r]:
                    return False, f"Row {r + 1} fails left visibility clue {left[r]}."
                if right[r] > 0 and _count_visible(list(reversed(b[r]))) != right[r]:
                    return False, f"Row {r + 1} fails right visibility clue {right[r]}."
            for c in range(n):
                col = [b[r][c] for r in range(n)]
                if top[c] > 0 and _count_visible(col) != top[c]:
                    return False, f"Column {c + 1} fails top visibility clue {top[c]}."
                if bottom[c] > 0 and _count_visible(list(reversed(col))) != bottom[c]:
                    return False, f"Column {c + 1} fails bottom visibility clue {bottom[c]}."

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
        best_len = n + 1
        for r in range(n):
            for c in range(n):
                if b[r][c] == 0:
                    dlen = len(doms[r][c])
                    if dlen < best_len:
                        best_len = dlen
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
                "desc": f"Branch at ({r + 1}, {c + 1}): try height {val} from {sorted(doms[r][c])}",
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
                "desc": f"Backtrack at ({r + 1}, {c + 1}): height {val} leads to contradiction",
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
                f"Solved {n}×{n} Towers puzzle "
                f"({logic_count} deductions, {backtrack_count} backtracks)"
            ),
            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
        }
    else:
        yield {
            "type": "failed",
            "state": snap(board),
            "highlights": {},
            "desc": f"No valid solution exists for this {n}×{n} Towers configuration.",
            "stats": {"logic_deductions": logic_count, "backtracks": backtrack_count},
        }
