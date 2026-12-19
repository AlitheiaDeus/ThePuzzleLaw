"""Track Slide solver.

Slide colored pieces (B, G, P, O) one at a time along an orthogonal slot-track
graph. Each push glides a piece in a straight direction until it hits a track
end or another piece. Goal: every colored target spot holds a piece of the
matching color (same-color pieces are interchangeable).
"""

from __future__ import annotations

from collections import deque
import heapq
from typing import Any, Callable, Dict, Generator, List, Optional, Set, Tuple

COLORS: Tuple[str, ...] = ("B", "G", "P", "O")
COLOR_NAMES: Dict[str, str] = {
    "B": "Blue",
    "G": "Green",
    "P": "Purple",
    "O": "Orange",
}
DIRS: Tuple[Tuple[int, int, str], ...] = (
    (1, 0, "right"),
    (-1, 0, "left"),
    (0, 1, "down"),
    (0, -1, "up"),
)


def _norm_edge(x1: int, y1: int, x2: int, y2: int) -> Tuple[int, int, int, int]:
    if (y1, x1) <= (y2, x2):
        return (x1, y1, x2, y2)
    return (x2, y2, x1, y1)


def _build_default_state() -> Dict[str, Any]:
    """Return the default 8x6, 16-piece Track Slide puzzle."""
    return {
        "width": 8,
        "height": 6,
        "edges": [
            [0, 0, 0, 1], [0, 1, 0, 2], [0, 2, 0, 3], [2, 0, 3, 0], [3, 0, 4, 0], [4, 0, 5, 0],
            [2, 5, 3, 5], [3, 5, 4, 5], [4, 5, 5, 5], [7, 2, 7, 3], [7, 1, 7, 2], [7, 0, 7, 1],
            [6, 1, 7, 1], [6, 0, 6, 1], [5, 1, 6, 1], [6, 1, 6, 2], [5, 1, 5, 2], [4, 1, 5, 1],
            [5, 2, 6, 2], [5, 2, 5, 3], [4, 2, 5, 2], [5, 3, 5, 4], [5, 4, 6, 4], [4, 4, 5, 4],
            [6, 5, 7, 5], [7, 4, 7, 5], [6, 4, 7, 4], [6, 4, 6, 5], [6, 3, 6, 4], [6, 2, 6, 3],
            [4, 4, 4, 5], [4, 3, 4, 4], [3, 4, 4, 4], [4, 2, 4, 3], [3, 2, 4, 2], [3, 1, 4, 1],
            [3, 0, 3, 1], [2, 1, 3, 1], [1, 1, 2, 1], [1, 1, 1, 2], [0, 2, 1, 2], [1, 2, 1, 3],
            [1, 2, 2, 2], [2, 1, 2, 2], [2, 2, 3, 2], [3, 2, 3, 3], [3, 1, 3, 2], [3, 3, 3, 4],
            [2, 3, 3, 3], [2, 4, 3, 4], [2, 3, 2, 4], [1, 4, 1, 5], [0, 4, 1, 4], [0, 4, 0, 5],
            [0, 5, 1, 5], [1, 3, 1, 4], [1, 4, 2, 4], [1, 3, 2, 3],
        ],
        "targets": [
            {"x": 7, "y": 0, "color": "B"}, {"x": 7, "y": 1, "color": "B"},
            {"x": 7, "y": 2, "color": "B"}, {"x": 7, "y": 3, "color": "B"},
            {"x": 0, "y": 0, "color": "O"}, {"x": 0, "y": 1, "color": "O"},
            {"x": 0, "y": 2, "color": "O"}, {"x": 0, "y": 3, "color": "O"},
            {"x": 2, "y": 5, "color": "P"}, {"x": 3, "y": 5, "color": "P"},
            {"x": 4, "y": 5, "color": "P"}, {"x": 5, "y": 5, "color": "P"},
            {"x": 2, "y": 0, "color": "G"}, {"x": 3, "y": 0, "color": "G"},
            {"x": 4, "y": 0, "color": "G"}, {"x": 5, "y": 0, "color": "G"},
        ],
        "pieces": [
            {"x": 0, "y": 1, "color": "B"}, {"x": 2, "y": 0, "color": "B"},
            {"x": 4, "y": 2, "color": "B"}, {"x": 3, "y": 4, "color": "B"},
            {"x": 4, "y": 1, "color": "G"}, {"x": 5, "y": 2, "color": "G"},
            {"x": 4, "y": 5, "color": "G"}, {"x": 2, "y": 5, "color": "G"},
            {"x": 5, "y": 3, "color": "P"}, {"x": 3, "y": 2, "color": "P"},
            {"x": 2, "y": 2, "color": "P"}, {"x": 7, "y": 2, "color": "P"},
            {"x": 5, "y": 5, "color": "O"}, {"x": 3, "y": 3, "color": "O"},
            {"x": 2, "y": 3, "color": "O"}, {"x": 1, "y": 2, "color": "O"},
        ],
    }


DEFAULT_INITIAL_STATE: Dict[str, Any] = _build_default_state()

META: Dict[str, Any] = {
    "slug": "track_slide",
    "name": "Track Slide",
    "category": "Path",
    "renderer": "custom",
    "custom_view": "/renderers/custom/track_slide.js",
    "description": (
        "Glide colored pieces (Blue, Green, Purple, Orange) along connected slot tracks. "
        "Each push slides one piece to the end of the track or until blocked by another piece."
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
            "key": "max_states",
            "label": "Max Expanded States",
            "type": "select",
            "options": ["100000", "250000", "500000", "1000000"],
            "default": "500000",
        },
    ],
}


def _norm_color(val: Any) -> str:
    c = str(val or "B").strip().upper()[:1]
    return c if c in COLORS else "B"


def _parse_state(
    state: Dict[str, Any],
) -> Tuple[int, int, Set[Tuple[int, int, int, int]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    w = int(state.get("width", 8))
    h = int(state.get("height", 6))
    edges: Set[Tuple[int, int, int, int]] = set()
    for e in state.get("edges", []):
        if len(e) == 4:
            x1, y1, x2, y2 = int(e[0]), int(e[1]), int(e[2]), int(e[3])
            if abs(x1 - x2) + abs(y1 - y2) == 1:
                if 0 <= x1 < w and 0 <= y1 < h and 0 <= x2 < w and 0 <= y2 < h:
                    edges.add(_norm_edge(x1, y1, x2, y2))

    targets: List[Dict[str, Any]] = []
    for t in state.get("targets", []):
        tx, ty = int(t["x"]), int(t["y"])
        if 0 <= tx < w and 0 <= ty < h:
            targets.append({"x": tx, "y": ty, "color": _norm_color(t.get("color"))})

    pieces: List[Dict[str, Any]] = []
    for p in state.get("pieces", []):
        px, py = int(p["x"]), int(p["y"])
        if 0 <= px < w and 0 <= py < h:
            pieces.append({"x": px, "y": py, "color": _norm_color(p.get("color"))})

    return w, h, edges, targets, pieces


def _make_render_state(
    w: int,
    h: int,
    edges: Set[Tuple[int, int, int, int]],
    targets: List[Dict[str, Any]],
    pieces: List[Dict[str, Any]],
) -> Dict[str, Any]:
    target_map = {(t["x"], t["y"]): t["color"] for t in targets}
    matched = sum(1 for p in pieces if target_map.get((p["x"], p["y"])) == p["color"])
    return {
        "width": w,
        "height": h,
        "edges": [list(e) for e in sorted(edges)],
        "targets": [dict(t) for t in targets],
        "pieces": [dict(p) for p in pieces],
        "matched": matched,
        "total_targets": len(targets),
    }


def _validate(
    w: int,
    h: int,
    targets: List[Dict[str, Any]],
    pieces: List[Dict[str, Any]],
) -> Optional[str]:
    if w <= 0 or h <= 0:
        return "Board dimensions must be positive."
    if not targets:
        return "Add at least one colored target spot."
    if not pieces:
        return "Add at least one piece."
    seen_p: Set[Tuple[int, int]] = set()
    for p in pieces:
        coord = (p["x"], p["y"])
        if coord in seen_p:
            return f"Two pieces overlap at ({coord[0]},{coord[1]})."
        seen_p.add(coord)
    seen_t: Set[Tuple[int, int]] = set()
    for t in targets:
        coord = (t["x"], t["y"])
        if coord in seen_t:
            return f"Two targets overlap at ({coord[0]},{coord[1]})."
        seen_t.add(coord)
    for c in COLORS:
        nt = sum(1 for t in targets if t["color"] == c)
        np_ = sum(1 for p in pieces if p["color"] == c)
        if np_ < nt:
            return f"Not enough {COLOR_NAMES[c]} pieces ({np_}) for {nt} targets."
    return None


def solve(
    state: Dict[str, Any],
    params: Dict[str, Any],
    should_abort: Callable[[], bool],
) -> Generator[Dict[str, Any], None, None]:
    w, h, edges, targets, pieces = _parse_state(state)
    start_render = _make_render_state(w, h, edges, targets, pieces)
    err = _validate(w, h, targets, pieces)
    if err:
        yield {
            "type": "start",
            "state": start_render,
            "highlights": {},
            "desc": f"Track Slide {w}×{h} ({len(pieces)} pieces, {len(targets)} targets).",
            "stats": {"moves": 0, "expanded": 0, "matched": start_render["matched"], "total_targets": len(targets)},
        }
        yield {
            "type": "failed",
            "state": start_render,
            "highlights": {},
            "desc": f"Invalid board: {err}",
            "stats": {"moves": 0, "expanded": 0, "matched": start_render["matched"], "total_targets": len(targets)},
        }
        return

    yield {
        "type": "start",
        "state": start_render,
        "highlights": {},
        "desc": f"Starting Track Slide {w}×{h} — glide all pieces onto matching targets ({start_render['matched']}/{len(targets)}).",
        "stats": {"moves": 0, "expanded": 0, "matched": start_render["matched"], "total_targets": len(targets)},
    }

    if should_abort():
        return

    if start_render["matched"] == len(targets):
        yield {
            "type": "solution",
            "state": start_render,
            "highlights": {"solved": True},
            "desc": "All targets are already matched!",
            "stats": {"moves": 0, "expanded": 0, "matched": len(targets), "total_targets": len(targets)},
        }
        return

    search_mode = str(params.get("search_mode", "wastar") or "wastar").lower()
    if search_mode not in ("wastar", "greedy", "bfs", "astar"):
        search_mode = "wastar"
    try:
        max_states = max(1000, int(params.get("max_states", 500000)))
    except (TypeError, ValueError):
        max_states = 500000

    # Precompute neighbor cell index for each (cell, dir_idx), or -1 if no track edge.
    n_cells = w * h
    step_table: List[Tuple[int, int, int, int]] = []
    for y in range(h):
        for x in range(w):
            row: List[int] = []
            for dx, dy, _ in DIRS:
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and _norm_edge(x, y, nx, ny) in edges:
                    row.append(ny * w + nx)
                else:
                    row.append(-1)
            step_table.append((row[0], row[1], row[2], row[3]))

    # Group pieces by color for symmetry-reduced canonical state hashing.
    piece_colors: List[str] = [p["color"] for p in pieces]
    n_pieces = len(pieces)
    color_groups: Dict[str, List[int]] = {}
    for idx, c in enumerate(piece_colors):
        color_groups.setdefault(c, []).append(idx)
    group_slices: List[Tuple[int, ...]] = [tuple(idxs) for idxs in color_groups.values()]
    has_symmetry = any(len(g) > 1 for g in group_slices)

    # Precompute target masks, graph BFS distances, and pocket depths per color.
    target_map: Dict[int, str] = {}
    target_by_color: Dict[str, int] = {c: 0 for c in COLORS}
    target_cells_by_color: Dict[str, List[int]] = {c: [] for c in COLORS}
    for t in targets:
        ci = t["y"] * w + t["x"]
        c = t["color"]
        target_map[ci] = c
        target_by_color[c] |= 1 << ci
        target_cells_by_color[c].append(ci)

    dist_to_target: Dict[str, List[int]] = {}
    for c, tcells in target_cells_by_color.items():
        d = [999] * n_cells
        q_dist: deque[int] = deque()
        for tc in tcells:
            d[tc] = 0
            q_dist.append(tc)
        while q_dist:
            u = q_dist.popleft()
            du = d[u] + 1
            for v in step_table[u]:
                if v >= 0 and du < d[v]:
                    d[v] = du
                    q_dist.append(v)
        dist_to_target[c] = d

    # Pure graph depth of each target cell inside its same-color target pocket
    # (1 = directly adjacent to non-target cells; deeper cells get higher depth).
    target_depth: List[int] = [0] * n_cells
    q_depth: deque[int] = deque(ci for ci in range(n_cells) if ci not in target_map)
    while q_depth:
        u = q_depth.popleft()
        for v in step_table[u]:
            if v >= 0 and v in target_map and target_depth[v] == 0:
                if u not in target_map or target_map[u] == target_map[v]:
                    target_depth[v] = target_depth[u] + 1
                    q_depth.append(v)

    total_targets = len(targets)

    def canonical_key(pos: Tuple[int, ...]) -> Tuple[int, ...]:
        if not has_symmetry:
            return pos
        out: List[int] = []
        for g in group_slices:
            if len(g) == 1:
                out.append(pos[g[0]])
            else:
                out.extend(sorted(pos[i] for i in g))
        return tuple(out)

    def count_matched(pos: Tuple[int, ...]) -> int:
        m = 0
        for i in range(n_pieces):
            if target_by_color[piece_colors[i]] & (1 << pos[i]):
                m += 1
        return m

    def heuristic(pos: Tuple[int, ...]) -> int:
        matched = 0
        wrong_on_target = 0
        depth_score = 0
        dist_sum = 0
        for i in range(n_pieces):
            ci = pos[i]
            c = piece_colors[i]
            tc = target_map.get(ci)
            if tc == c:
                matched += 1
                depth_score += target_depth[ci]
            elif tc is not None:
                wrong_on_target += 1 + target_depth[ci]
            if tc != c:
                dist_sum += dist_to_target[c][ci]
        unmatched = total_targets - matched
        if unmatched == 0:
            return 0
        if search_mode == "astar":
            return unmatched
        # Strongly prioritize: clearing wrong colors out of deep pockets,
        # filling deeper matching targets first, and reducing track-graph distance.
        return unmatched * 20 + wrong_on_target * 14 - depth_score * 5 + dist_sum * 2

    start_pos: Tuple[int, ...] = tuple(p["y"] * w + p["x"] for p in pieces)
    start_occ = 0
    for ci in start_pos:
        start_occ |= 1 << ci
    start_key = canonical_key(start_pos)

    nodes_pos: List[Tuple[int, ...]] = [start_pos]
    nodes_parent: List[int] = [-1]
    nodes_move: List[Optional[Tuple[int, int, int, int, int, str, int]]] = [None]
    # Move tuple: (piece_idx, ox, oy, nx, ny, dir_name, dist)

    visited: Set[Tuple[int, ...]] = {start_key}
    expanded = 0
    solved_node: Optional[int] = None

    def reconstruct(node_id: int):
        chain = []
        cur = node_id
        while cur != -1:
            chain.append((nodes_pos[cur], nodes_move[cur]))
            cur = nodes_parent[cur]
        chain.reverse()
        return chain

    if search_mode == "bfs":
        frontier: deque[Tuple[int, int]] = deque([(0, start_occ)])
        while frontier:
            if should_abort():
                return
            if expanded >= max_states:
                break
            nid, occ = frontier.popleft()
            pos = nodes_pos[nid]
            expanded += 1

            for i in range(n_pieces):
                cur = pos[i]
                occ_wo = occ ^ (1 << cur)
                for di, (_, _, dname) in enumerate(DIRS):
                    nxt = cur
                    dist = 0
                    while True:
                        cand = step_table[nxt][di]
                        if cand < 0 or (occ_wo & (1 << cand)):
                            break
                        nxt = cand
                        dist += 1
                    if dist == 0:
                        continue
                    new_list = list(pos)
                    new_list[i] = nxt
                    new_pos = tuple(new_list)
                    key = canonical_key(new_pos)
                    if key in visited:
                        continue
                    visited.add(key)
                    new_nid = len(nodes_pos)
                    nodes_pos.append(new_pos)
                    nodes_parent.append(nid)
                    nodes_move.append((i, cur % w, cur // w, nxt % w, nxt // w, dname, dist))
                    if count_matched(new_pos) == total_targets:
                        solved_node = new_nid
                        break
                    frontier.append((new_nid, occ_wo | (1 << nxt)))
                if solved_node is not None:
                    break
            if solved_node is not None:
                break
    else:
        weight = 1 if search_mode == "astar" else (2 if search_mode == "wastar" else 0)
        h0 = heuristic(start_pos)
        f0 = h0 if search_mode == "greedy" else (weight * h0)
        heap: List[Tuple[int, int, int, int, int]] = [(f0, h0, 0, 0, start_occ)]
        best_g: Dict[Tuple[int, ...], int] = {start_key: 0}

        while heap:
            if should_abort():
                return
            if expanded >= max_states:
                break
            _, _, g, nid, occ = heapq.heappop(heap)
            pos = nodes_pos[nid]
            if search_mode == "astar" and g > best_g.get(canonical_key(pos), g):
                continue
            expanded += 1

            for i in range(n_pieces):
                cur = pos[i]
                occ_wo = occ ^ (1 << cur)
                for di, (_, _, dname) in enumerate(DIRS):
                    nxt = cur
                    dist = 0
                    while True:
                        cand = step_table[nxt][di]
                        if cand < 0 or (occ_wo & (1 << cand)):
                            break
                        nxt = cand
                        dist += 1
                    if dist == 0:
                        continue
                    new_list = list(pos)
                    new_list[i] = nxt
                    new_pos = tuple(new_list)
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
                    nodes_move.append((i, cur % w, cur // w, nxt % w, nxt // w, dname, dist))
                    if count_matched(new_pos) == total_targets:
                        solved_node = new_nid
                        break

                    nh = heuristic(new_pos)
                    nf = nh if search_mode == "greedy" else (ng + weight * nh)
                    heapq.heappush(heap, (nf, nh, ng, new_nid, occ_wo | (1 << nxt)))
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
            "stats": {"moves": 0, "expanded": expanded, "matched": start_render["matched"], "total_targets": total_targets},
        }
        return

    chain = reconstruct(solved_node)
    total_moves = len(chain) - 1
    for step_idx in range(1, len(chain)):
        if should_abort():
            return
        pos, move = chain[step_idx]
        step_pieces = [
            {"x": pos[bi] % w, "y": pos[bi] // w, "color": piece_colors[bi]}
            for bi in range(n_pieces)
        ]
        step_render = _make_render_state(w, h, edges, targets, step_pieces)
        bi, ox, oy, nx, ny, dname, dist = move  # type: ignore[misc]
        is_last = step_idx == total_moves
        desc = (
            f"Glide {COLOR_NAMES[piece_colors[bi]]} from ({ox},{oy}) to ({nx},{ny}) "
            f"[{dist} {dname}]. Matched: {step_render['matched']}/{total_targets}."
        )
        if is_last:
            desc += " All targets matched!"
        yield {
            "type": "solution" if is_last else "step",
            "state": step_render,
            "highlights": {
                "moved_piece": bi,
                "from": [ox, oy],
                "to": [nx, ny],
                "solved": is_last,
            },
            "desc": desc,
            "stats": {
                "moves": step_idx,
                "total_moves": total_moves,
                "expanded": expanded,
                "matched": step_render["matched"],
                "total_targets": total_targets,
            },
        }
