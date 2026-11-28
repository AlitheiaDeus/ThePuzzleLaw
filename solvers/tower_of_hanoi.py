"""Tower of Hanoi solver supporting arbitrary valid starting states and 3-5 pegs.

Uses first-principles inductive decomposition for 3 pegs (exact optimal move sequence
from any valid configuration) and BFS shortest-path search for 4+ pegs.
"""

from __future__ import annotations

from collections import deque
from typing import Any, Callable, Dict, Generator, List, Optional, Tuple

META: Dict[str, Any] = {
    "slug": "tower_of_hanoi",
    "name": "Tower of Hanoi",
    "category": "Path",
    "renderer": "stack",
    "stack_meta": {
        "style": "hanoi",
        "min_pegs": 3,
        "max_pegs": 5,
        "min_disks": 2,
        "max_disks": 8,
    },
    "description": (
        "Optimal Tower of Hanoi solver using inductive largest-disk-first decomposition "
        "(3 pegs) and shortest-path BFS (4+ pegs), supporting custom starting configurations."
    ),
    "presets": {
        "Classic 4 Disks (3 Pegs)": {
            "pegs": [[4, 3, 2, 1], [], []],
            "target_peg": "Last Peg",
        },
        "Classic 5 Disks (3 Pegs)": {
            "pegs": [[5, 4, 3, 2, 1], [], []],
            "target_peg": "Last Peg",
        },
        "4 Pegs (5 Disks)": {
            "pegs": [[5, 4, 3, 2, 1], [], [], []],
            "target_peg": "Last Peg",
        },
        "Mid-Game Custom (4 Disks)": {
            "pegs": [[4, 2], [3], [1]],
            "target_peg": "Last Peg",
        },
    },
    "params": [
        {
            "key": "target_peg",
            "label": "Target Peg",
            "type": "select",
            "options": ["Last Peg", "Middle Peg", "First Peg"],
            "default": "Last Peg",
        }
    ],
}


def _peg_name(idx: int) -> str:
    return chr(65 + idx) if idx < 26 else str(idx + 1)


def _validate_pegs(pegs: List[List[int]]) -> Tuple[bool, str, int]:
    if not isinstance(pegs, list) or len(pegs) < 3:
        return False, "At least 3 pegs are required.", 0
    seen: List[int] = []
    for p_idx, peg in enumerate(pegs):
        if not isinstance(peg, list):
            return False, f"Peg {_peg_name(p_idx)} is invalid.", 0
        for i in range(len(peg)):
            d = peg[i]
            if not isinstance(d, int) or d < 1:
                return False, f"Invalid disk {d!r} on Peg {_peg_name(p_idx)}.", 0
            if i > 0 and peg[i] >= peg[i - 1]:
                return (
                    False,
                    f"Illegal stack on Peg {_peg_name(p_idx)}: disk {peg[i]} cannot rest on smaller disk {peg[i - 1]}.",
                    0,
                )
            seen.append(d)
    if not seen:
        return False, "Place at least 1 disk on the pegs.", 0
    n = len(seen)
    if sorted(seen) != list(range(1, n + 1)):
        return False, f"Disks must be uniquely numbered 1..{n}.", 0
    return True, "", n


def _resolve_target_idx(num_pegs: int, target_param: str) -> int:
    if target_param == "First Peg":
        return 0
    if target_param == "Middle Peg":
        return num_pegs // 2
    return num_pegs - 1


def _solve_3peg_inductive(
    pegs: List[List[int]],
    num_disks: int,
    target_idx: int,
    should_abort: Callable[[], bool],
) -> Optional[List[Tuple[int, int, int, str]]]:
    """Exact optimal move sequence for 3 pegs from any valid starting state.

    Invariant: To place disk d onto dest, all smaller disks 1..d-1 must first
    be cleared onto the single auxiliary peg (3 - src - dest), then disk d moves
    directly from src to dest.
    """
    pos = [0] * (num_disks + 1)
    for p_idx, peg in enumerate(pegs):
        for d in peg:
            pos[d] = p_idx

    moves: List[Tuple[int, int, int, str]] = []

    def move_tower_to(disk: int, dest: int, reason_disk: Optional[int] = None) -> bool:
        if should_abort():
            return False
        if disk == 0:
            return True
        src = pos[disk]
        if src == dest:
            return move_tower_to(disk - 1, dest, reason_disk)
        aux = 3 - src - dest
        if not move_tower_to(disk - 1, aux, disk):
            return False
        if reason_disk is not None:
            desc = (
                f"Move disk {disk} from Peg {_peg_name(src)} to Peg {_peg_name(dest)} "
                f"to clear the way for disk {reason_disk}."
            )
        else:
            desc = (
                f"Move disk {disk} from Peg {_peg_name(src)} to its goal Peg {_peg_name(dest)}."
            )
        moves.append((disk, src, dest, desc))
        pos[disk] = dest
        return move_tower_to(disk - 1, dest, reason_disk)

    if not move_tower_to(num_disks, target_idx):
        return None
    return moves


def _solve_multi_peg_bfs(
    pegs: List[List[int]],
    num_disks: int,
    target_idx: int,
    should_abort: Callable[[], bool],
) -> Optional[List[Tuple[int, int, int, str]]]:
    """Shortest-path BFS for 4+ pegs from any valid configuration."""
    num_pegs = len(pegs)
    start_pos = [0] * num_disks
    for p_idx, peg in enumerate(pegs):
        for d in peg:
            start_pos[d - 1] = p_idx
    start = tuple(start_pos)
    goal = (target_idx,) * num_disks
    if start == goal:
        return []

    q = deque([start])
    parent: Dict[Tuple[int, ...], Tuple[Optional[Tuple[int, ...]], Tuple[int, int, int]]] = {
        start: (None, (0, 0, 0))
    }

    while q:
        if should_abort():
            return None
        cur = q.popleft()
        # Top (smallest) disk on each peg
        top_disk = [num_disks + 1] * num_pegs
        for d_idx in range(num_disks - 1, -1, -1):
            top_disk[cur[d_idx]] = d_idx + 1

        for src in range(num_pegs):
            d = top_disk[src]
            if d > num_disks:
                continue
            for dst in range(num_pegs):
                if dst == src or top_disk[dst] < d:
                    continue
                nxt_list = list(cur)
                nxt_list[d - 1] = dst
                nxt = tuple(nxt_list)
                if nxt in parent:
                    continue
                parent[nxt] = (cur, (d, src, dst))
                if nxt == goal:
                    raw: List[Tuple[int, int, int, str]] = []
                    node: Optional[Tuple[int, ...]] = nxt
                    while node is not None:
                        prev, mv = parent[node]
                        if prev is not None:
                            md, ms, mt = mv
                            desc = (
                                f"Move disk {md} from Peg {_peg_name(ms)} to Peg {_peg_name(mt)} "
                                f"along the shortest {num_pegs}-peg sequence."
                            )
                            raw.append((md, ms, mt, desc))
                        node = prev
                    raw.reverse()
                    return raw
                q.append(nxt)
    return None


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    raw_pegs = state.get("pegs", [[4, 3, 2, 1], [], []])
    pegs = [list(p) for p in raw_pegs]
    target_param = str(params.get("target_peg") or state.get("target_peg") or "Last Peg")
    ok, err, num_disks = _validate_pegs(pegs)

    yield {
        "type": "start",
        "state": {"pegs": [list(p) for p in pegs], "target_peg": target_param},
        "highlights": {},
        "desc": f"Loaded {num_disks} disks across {len(pegs)} pegs (target: {target_param}).",
        "stats": {"disks": num_disks, "pegs": len(pegs)},
    }

    if not ok:
        yield {
            "type": "failed",
            "state": {"pegs": [list(p) for p in pegs], "target_peg": target_param},
            "highlights": {},
            "desc": err,
            "stats": {},
        }
        return

    target_idx = _resolve_target_idx(len(pegs), target_param)
    if len(pegs) == 3:
        moves = _solve_3peg_inductive(pegs, num_disks, target_idx, should_abort)
    else:
        moves = _solve_multi_peg_bfs(pegs, num_disks, target_idx, should_abort)

    if should_abort():
        return
    if moves is None:
        yield {
            "type": "failed",
            "state": {"pegs": [list(p) for p in pegs], "target_peg": target_param},
            "highlights": {},
            "desc": "No solution found.",
            "stats": {},
        }
        return

    if not moves:
        yield {
            "type": "solution",
            "state": {"pegs": [list(p) for p in pegs], "target_peg": target_param},
            "highlights": {"dst": target_idx},
            "desc": f"All {num_disks} disks are already stacked on Peg {_peg_name(target_idx)}.",
            "stats": {"moves": 0},
        }
        return

    cur_pegs = [list(p) for p in pegs]
    total = len(moves)
    for idx, (disk, src, dst, desc) in enumerate(moves, 1):
        popped = cur_pegs[src].pop()
        cur_pegs[dst].append(popped)
        is_last = idx == total
        yield {
            "type": "solution" if is_last else "explore",
            "state": {"pegs": [list(p) for p in cur_pegs], "target_peg": target_param},
            "highlights": {"src": src, "dst": dst},
            "desc": desc,
            "stats": {"move": idx, "total": total},
        }
