"""Ring Swap solver for touching cyclic rings with swap-and-rotate moves.

Each move chooses two slots on the same ring (according to the swap rule,
defaulting to any non-adjacent pair), swaps their pieces, and rotates that
ring by one step (default: swap first, then rotate clockwise).
"""

from __future__ import annotations

from collections import deque
import heapq
from typing import Any, Callable, Dict, Generator, List, Optional, Tuple


def _build_default_state() -> Dict[str, Any]:
    """Return the default 4-6-4 touching rings animal puzzle."""
    slots = [
        {"id": 0, "label": "L0", "piece": "toucan", "target": "toucan", "bg": "leaves"},
        {"id": 1, "label": "L1/M0", "piece": "spider", "target": "bee", "bg": "honeycomb"},
        {"id": 2, "label": "L2", "piece": "frog", "target": "spider", "bg": "spiderweb"},
        {"id": 3, "label": "L3", "piece": "fish", "target": "owl", "bg": "nightsky"},
        {"id": 4, "label": "M1", "piece": "butterfly", "target": "goat", "bg": "mountains"},
        {"id": 5, "label": "M2", "piece": "deer", "target": "squirrel", "bg": "acorns"},
        {"id": 6, "label": "M3/R3", "piece": "owl", "target": "fish", "bg": "underwater"},
        {"id": 7, "label": "M4", "piece": "bee", "target": "deer", "bg": "forest"},
        {"id": 8, "label": "M5", "piece": "squirrel", "target": "frog", "bg": "lilypad"},
        {"id": 9, "label": "R0", "piece": "panda", "target": "panda", "bg": "bamboo"},
        {"id": 10, "label": "R1", "piece": "raven", "target": "raven", "bg": "black feathers"},
        {"id": 11, "label": "R2", "piece": "goat", "target": "butterfly", "bg": "flowers"},
    ]
    rings = [
        {"name": "L", "slots": [0, 1, 2, 3]},
        {"name": "M", "slots": [1, 4, 5, 6, 7, 8]},
        {"name": "R", "slots": [9, 10, 11, 6]},
    ]
    return {"slots": slots, "rings": rings}


DEFAULT_INITIAL_STATE: Dict[str, Any] = _build_default_state()

META: Dict[str, Any] = {
    "slug": "ring_swap",
    "name": "Ring Swap",
    "category": "Path",
    "renderer": "custom",
    "custom_view": "/renderers/custom/ring_swap.js",
    "description": (
        "Swap two non-adjacent pieces on any touching ring, then rotate that ring by 1 step. "
        "Goal: align every piece with its matching target background."
    ),
    "initial_state": DEFAULT_INITIAL_STATE,
    "params": [
        {
            "key": "swap_rule",
            "label": "Swap Rule",
            "type": "select",
            "options": ["non_adjacent", "distance_2", "opposite"],
            "default": "non_adjacent",
        },
        {
            "key": "rotate_dir",
            "label": "Rotation",
            "type": "select",
            "options": ["cw", "ccw", "either"],
            "default": "cw",
        },
        {
            "key": "move_order",
            "label": "Move Order",
            "type": "select",
            "options": ["swap_then_rotate", "rotate_then_swap"],
            "default": "swap_then_rotate",
        },
        {
            "key": "search_mode",
            "label": "Search Mode",
            "type": "select",
            "options": ["wastar", "astar", "greedy", "bfs"],
            "default": "wastar",
        },
        {
            "key": "max_states",
            "label": "Max Expanded States",
            "type": "select",
            "options": ["250000", "500000", "1000000", "2000000"],
            "default": "1000000",
        },
    ],
}


def _apply_move(
    state: Tuple[int, ...],
    a: int,
    b: int,
    ring: Tuple[int, ...],
    rotate_dir: str,
    move_order: str,
) -> Tuple[int, ...]:
    s = list(state)
    k = len(ring)

    def do_swap() -> None:
        s[a], s[b] = s[b], s[a]

    def do_rotate() -> None:
        vals = [s[idx] for idx in ring]
        if rotate_dir == "cw":
            for i in range(k):
                s[ring[i]] = vals[(i - 1) % k]
        else:
            for i in range(k):
                s[ring[i]] = vals[(i + 1) % k]

    if move_order == "swap_then_rotate":
        do_swap()
        do_rotate()
    else:
        do_rotate()
        do_swap()
    return tuple(s)


def _permutation_parity(perm: Tuple[int, ...]) -> int:
    visited = [False] * len(perm)
    swaps = 0
    for i in range(len(perm)):
        if not visited[i]:
            j = i
            cycle = 0
            while not visited[j]:
                visited[j] = True
                j = perm[j]
                cycle += 1
            if cycle > 1:
                swaps += cycle - 1
    return swaps % 2


def _build_moves(
    rings: List[Dict[str, Any]],
    swap_rule: str,
    rotate_dir: str,
    move_order: str,
    n_slots: int,
) -> List[Tuple[str, int, int, str, Tuple[int, ...]]]:
    dirs = ["cw", "ccw"] if rotate_dir == "either" else [rotate_dir]
    identity = tuple(range(n_slots))
    moves: List[Tuple[str, int, int, str, Tuple[int, ...]]] = []

    for r in rings:
        rname = str(r["name"])
        ring = tuple(int(x) for x in r["slots"])
        k = len(ring)
        for i in range(k):
            for j in range(i + 1, k):
                dist = min(j - i, k - (j - i))
                if swap_rule == "non_adjacent" and dist < 2:
                    continue
                if swap_rule == "distance_2" and dist != 2:
                    continue
                if swap_rule == "opposite" and dist * 2 != k:
                    continue
                a, b = ring[i], ring[j]
                for d in dirs:
                    perm = _apply_move(identity, a, b, ring, d, move_order)
                    moves.append((rname, a, b, d, perm))
    return moves


def _make_render_state(
    slots_meta: List[Dict[str, Any]],
    rings: List[Dict[str, Any]],
    perm: Tuple[int, ...],
    target_names: List[str],
) -> Dict[str, Any]:
    out_slots = []
    matched = 0
    for i, meta in enumerate(slots_meta):
        piece_name = target_names[perm[i]]
        is_match = piece_name == meta["target"]
        if is_match:
            matched += 1
        out_slots.append(
            {
                "id": i,
                "label": meta["label"],
                "piece": piece_name,
                "target": meta["target"],
                "bg": meta.get("bg", ""),
                "matched": is_match,
            }
        )
    return {
        "slots": out_slots,
        "rings": rings,
        "matched": matched,
        "total": len(slots_meta),
    }


def _parse_state(
    state: Dict[str, Any],
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], Tuple[int, ...], List[str], Optional[str]]:
    raw_slots = state.get("slots") or DEFAULT_INITIAL_STATE["slots"]
    raw_rings = state.get("rings") or DEFAULT_INITIAL_STATE["rings"]
    slots_meta = [
        {
            "id": int(s.get("id", i)),
            "label": str(s.get("label", f"S{i}")),
            "piece": str(s.get("piece", "")).strip(),
            "target": str(s.get("target", "")).strip(),
            "bg": str(s.get("bg", "")).strip(),
        }
        for i, s in enumerate(raw_slots)
    ]
    rings = [
        {"name": str(r.get("name", f"R{i}")), "slots": [int(x) for x in r.get("slots", [])]}
        for i, r in enumerate(raw_rings)
    ]
    n = len(slots_meta)
    target_names = [s["target"] for s in slots_meta]
    goal_map: Dict[str, List[int]] = {}
    for idx, tname in enumerate(target_names):
        goal_map.setdefault(tname, []).append(idx)

    # Validate piece multiset matches target multiset
    piece_counts: Dict[str, int] = {}
    for s in slots_meta:
        piece_counts[s["piece"]] = piece_counts.get(s["piece"], 0) + 1
    target_counts = {k: len(v) for k, v in goal_map.items()}
    if piece_counts != target_counts:
        return (
            slots_meta,
            rings,
            tuple(range(n)),
            target_names,
            "Pieces do not match the target backgrounds (1-to-1 multiset required).",
        )

    # Assign unique canonical ids to pieces (first available matching target slot)
    used_counts: Dict[str, int] = {}
    start_perm: List[int] = []
    for s in slots_meta:
        p = s["piece"]
        occ = used_counts.get(p, 0)
        used_counts[p] = occ + 1
        start_perm.append(goal_map[p][occ])

    return slots_meta, rings, tuple(start_perm), target_names, None


def solve(
    state: Dict[str, Any],
    params: Optional[Dict[str, Any]] = None,
    should_abort: Optional[Callable[[], bool]] = None,
) -> Generator[Dict[str, Any], None, None]:
    params = params or {}
    if should_abort is None:
        should_abort = lambda: False

    swap_rule = str(params.get("swap_rule", "non_adjacent"))
    rotate_dir = str(params.get("rotate_dir", "cw"))
    move_order = str(params.get("move_order", "swap_then_rotate"))
    search_mode = str(params.get("search_mode", "wastar"))
    try:
        max_states = max(1000, int(params.get("max_states", 1_000_000)))
    except (TypeError, ValueError):
        max_states = 1_000_000

    slots_meta, rings, start_perm, target_names, err = _parse_state(state)
    n = len(slots_meta)
    goal_perm = tuple(range(n))
    start_render = _make_render_state(slots_meta, rings, start_perm, target_names)

    yield {
        "type": "start",
        "state": start_render,
        "highlights": {},
        "desc": (
            f"Loaded {n} slots across {len(rings)} rings "
            f"({start_render['matched']}/{n} already matched)."
        ),
        "stats": {"moves": 0, "expanded": 0, "matched": start_render["matched"], "total": n},
    }

    if err is not None:
        yield {
            "type": "failed",
            "state": start_render,
            "highlights": {},
            "desc": err,
            "stats": {"moves": 0, "expanded": 0, "matched": start_render["matched"], "total": n},
        }
        return

    if should_abort():
        return

    if start_perm == goal_perm:
        yield {
            "type": "solution",
            "state": start_render,
            "highlights": {"solved": True},
            "desc": "All pieces already match their target backgrounds!",
            "stats": {"moves": 0, "expanded": 0, "matched": n, "total": n},
        }
        return

    moves = _build_moves(rings, swap_rule, rotate_dir, move_order, n)
    if not moves:
        yield {
            "type": "failed",
            "state": start_render,
            "highlights": {},
            "desc": f"No legal moves available under swap_rule='{swap_rule}'.",
            "stats": {"moves": 0, "expanded": 0, "matched": start_render["matched"], "total": n},
        }
        return

    # Parity check when all target labels are unique and all moves are even
    all_unique = len(set(target_names)) == n
    if all_unique and all(_permutation_parity(m[4]) == 0 for m in moves):
        if _permutation_parity(start_perm) != 0:
            yield {
                "type": "failed",
                "state": start_render,
                "highlights": {},
                "desc": "Unsolvable parity: every legal move is an even permutation, but the starting state is odd.",
                "stats": {"moves": 0, "expanded": 0, "matched": start_render["matched"], "total": n},
            }
            return

    max_ring_size = max(len(r["slots"]) for r in rings) if rings else 1

    def is_goal(p: Tuple[int, ...]) -> bool:
        if all_unique:
            return p == goal_perm
        return all(target_names[p[i]] == target_names[i] for i in range(n))

    def heuristic(p: Tuple[int, ...]) -> int:
        mis = sum(1 for i in range(n) if target_names[p[i]] != target_names[i])
        return (mis + max_ring_size - 1) // max_ring_size

    parent: Dict[Tuple[int, ...], Tuple[Optional[Tuple[int, ...]], int]] = {start_perm: (None, -1)}
    expanded = 0
    solved_state: Optional[Tuple[int, ...]] = None

    if search_mode == "bfs":
        queue = deque([start_perm])
        while queue:
            if should_abort():
                return
            cur = queue.popleft()
            if is_goal(cur):
                solved_state = cur
                break
            expanded += 1
            if expanded > max_states:
                break
            for mv_idx, (_, _, _, _, perm) in enumerate(moves):
                nxt = tuple(cur[i] for i in perm)
                if nxt not in parent:
                    parent[nxt] = (cur, mv_idx)
                    if is_goal(nxt):
                        solved_state = nxt
                        break
                    queue.append(nxt)
            if solved_state is not None:
                break
    else:
        weight = 2 if search_mode == "wastar" else 1
        is_greedy = search_mode == "greedy"
        h0 = heuristic(start_perm)
        f0 = h0 if is_greedy else h0 * weight
        tie = 0
        heap: List[Tuple[int, int, int, int, Tuple[int, ...]]] = [(f0, h0, 0, tie, start_perm)]
        best_g: Dict[Tuple[int, ...], int] = {start_perm: 0}

        while heap:
            if should_abort():
                return
            _, _, g, _, cur = heapq.heappop(heap)
            if g > best_g.get(cur, 10**9):
                continue
            if is_goal(cur):
                solved_state = cur
                break
            expanded += 1
            if expanded > max_states:
                break
            ng = g + 1
            for mv_idx, (_, _, _, _, perm) in enumerate(moves):
                nxt = tuple(cur[i] for i in perm)
                if ng < best_g.get(nxt, 10**9):
                    best_g[nxt] = ng
                    parent[nxt] = (cur, mv_idx)
                    nh = heuristic(nxt)
                    nf = nh if is_greedy else (ng + nh * weight)
                    tie += 1
                    heapq.heappush(heap, (nf, nh, ng, tie, nxt))

    if solved_state is None:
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
            "stats": {"moves": 0, "expanded": expanded, "matched": start_render["matched"], "total": n},
        }
        return

    # Reconstruct path
    chain: List[Tuple[Tuple[int, ...], int]] = []
    cur = solved_state
    while cur in parent:
        prev, mv_idx = parent[cur]
        chain.append((cur, mv_idx))
        if prev is None:
            break
        cur = prev
    chain.reverse()

    total_moves = len(chain) - 1
    prev_perm = chain[0][0]
    for step_idx in range(1, len(chain)):
        if should_abort():
            return
        nxt_perm, mv_idx = chain[step_idx]
        rname, a, b, d, _ = moves[mv_idx]
        piece_a = target_names[prev_perm[a]]
        piece_b = target_names[prev_perm[b]]
        step_render = _make_render_state(slots_meta, rings, nxt_perm, target_names)
        is_last = step_idx == total_moves
        dir_label = d.upper()
        if move_order == "swap_then_rotate":
            desc = (
                f"[{rname}] Swap {piece_a} ({slots_meta[a]['label']}) ↔ "
                f"{piece_b} ({slots_meta[b]['label']}), then rotate {rname} {dir_label}."
            )
        else:
            desc = (
                f"[{rname}] Rotate {rname} {dir_label}, then swap "
                f"({slots_meta[a]['label']}) ↔ ({slots_meta[b]['label']})."
            )
        if is_last:
            desc += " All pieces matched!"

        yield {
            "type": "solution" if is_last else "step",
            "state": step_render,
            "highlights": {
                "ring": rname,
                "swap": [a, b],
                "rotate_dir": d,
                "solved": is_last,
            },
            "desc": desc,
            "stats": {
                "moves": step_idx,
                "total_moves": total_moves,
                "expanded": expanded,
                "matched": step_render["matched"],
                "total": n,
            },
        }
        prev_perm = nxt_perm
