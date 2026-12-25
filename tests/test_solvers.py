"""Execute every discovered solver on its default preset and verify it reaches a valid solution step."""

import copy
import pytest

from app.registry import discover_solvers
from app.runner import run_solver_sync
from tests.scenarios import SCENARIOS

SOLVERS = discover_solvers()


ALL_SCENARIO_CASES = [
    (slug, scenario_name)
    for slug in sorted(SOLVERS.keys())
    for scenario_name in SCENARIOS[slug]
]


def test_every_solver_has_scenarios():
    assert set(SCENARIOS.keys()) == set(SOLVERS.keys())
    for slug, cases in SCENARIOS.items():
        assert isinstance(cases, dict) and len(cases) >= 1, f"{slug} missing scenarios"


@pytest.mark.parametrize("slug,scenario_name", ALL_SCENARIO_CASES)
def test_solver_all_scenarios_solve(slug: str, scenario_name: str):
    entry = SOLVERS[slug]
    initial_state = copy.deepcopy(SCENARIOS[slug][scenario_name])
    params = {p["key"]: p.get("default") for p in entry.meta.get("params", [])}
    for key in params:
        if key in initial_state:
            params[key] = initial_state[key]

    result = run_solver_sync(entry, initial_state, params)
    assert result["ok"] is True, f"{slug} [{scenario_name}] raised error: {result.get('error')}"
    steps = result["steps"]
    assert len(steps) >= 2, f"{slug} [{scenario_name}] yielded too few steps ({len(steps)})"
    assert steps[0]["type"] == "start"
    assert steps[-1]["type"] == "solution", f"{slug} [{scenario_name}] ended with {steps[-1]['type']}: {steps[-1]['desc']}"


def test_cooperative_abort_stops_immediately():
    entry = SOLVERS["sudoku"]
    first_preset = next(iter(SCENARIOS["sudoku"].values()))
    initial_state = copy.deepcopy(first_preset)
    steps = list(entry.solve(initial_state, {}, lambda: True))
    # Only the initial start step should be yielded before abort check triggers
    assert len(steps) == 1
    assert steps[0]["type"] == "start"


def test_sliding_tile_rectangular_and_unsolvable():
    entry = SOLVERS["sliding_tile"]
    # Solvable 3x4 rectangular board
    rect_state = {
        "rows": 3,
        "cols": 4,
        "board": [
            [1, 2, 3, 4],
            [5, 6, 7, 8],
            [9, 10, 0, 11],
        ],
    }
    res = run_solver_sync(entry, rect_state, {})
    assert res["ok"] is True
    assert res["steps"][-1]["type"] == "solution"

    # Unsolvable 3x3 (swapped 1 and 2)
    bad_state = {
        "rows": 3,
        "cols": 3,
        "board": [
            [2, 1, 3],
            [4, 5, 6],
            [7, 8, 0],
        ],
    }
    res_bad = run_solver_sync(entry, bad_state, {})
    assert res_bad["ok"] is True
    assert res_bad["steps"][-1]["type"] == "failed"
    assert "parity" in res_bad["steps"][-1]["desc"].lower()


def test_unsolvable_diagnostics():
    # Flip (2x2? No, 2x3 or 4x4 has unsolvable states; 4x4 single corner lit is unsolvable over GF(2)?)
    # Actually 5x5 with only (0,0) lit? Let's test 4x4 with a single lit cell or known unsolvable 5x5:
    flip_entry = SOLVERS["flip"]
    res_flip = run_solver_sync(flip_entry, {"board": [[1, 0, 0, 0, 0], [0]*5, [0]*5, [0]*5, [0]*5]}, {})
    assert res_flip["ok"] is True
    assert res_flip["steps"][0]["type"] == "start"
    assert res_flip["steps"][-1]["type"] == "failed"
    assert "gf(2)" in res_flip["steps"][-1]["desc"].lower()

    # Packing grids clue sum mismatch
    pack_entry = SOLVERS["packing_grids"]
    res_pack = run_solver_sync(
        pack_entry,
        {"row_clues": [[1], [1]], "col_clues": [[1], [0]], "board": [[0, 0], [0, 0]]},
        {},
    )
    assert res_pack["ok"] is True
    assert res_pack["steps"][-1]["type"] == "failed"
    assert "parity" in res_pack["steps"][-1]["desc"].lower()

    # Loop games impossible clue
    loop_entry = SOLVERS["loop_games"]
    res_loop = run_solver_sync(
        loop_entry,
        {"rows": 2, "cols": 2, "cell_clues": [[3, 0], [0, 0]], "h_edges": [[0]*2]*3, "v_edges": [[0]*3]*2},
        {},
    )
    assert res_loop["ok"] is True
    assert res_loop["steps"][-1]["type"] == "failed"

    # Palisade invalid region divisibility check
    pal_entry = SOLVERS["palisade"]
    res_pal = run_solver_sync(
        pal_entry,
        {"rows": 4, "cols": 4, "region_size": 5, "cell_clues": [[None] * 4 for _ in range(4)]},
        {},
    )
    assert res_pal["ok"] is True
    assert res_pal["steps"][-1]["type"] == "failed"
    assert "divisibility" in res_pal["steps"][-1]["desc"].lower()


def test_chess_attack_tactics_and_logs():
    entry = SOLVERS["chess_attack"]
    preset = copy.deepcopy(SCENARIOS["chess_attack"]["6x6 Rook+King"])
    res = run_solver_sync(entry, preset, {"piece_type": "Rook + King", "stars_per_unit": "1"})
    assert res["ok"] is True
    assert res["steps"][-1]["type"] == "solution"
    deduce_steps = [s for s in res["steps"] if s["type"] == "deduce"]
    assert len(deduce_steps) >= 5


def test_maze_geometries_and_tiebreakers():
    entry = SOLVERS["maze_navigator"]
    wt = copy.deepcopy(SCENARIOS["maze_navigator"]["Weighted Terrain 7x7"])

    res_manhattan = run_solver_sync(
        entry,
        copy.deepcopy(wt),
        {"algorithm": "Dijkstra", "maze_type": "Tile Walls", "movement": "Manhattan (4-Way)", "tie_breaker": "None"},
    )
    res_diag = run_solver_sync(
        entry,
        copy.deepcopy(wt),
        {"algorithm": "Dijkstra", "maze_type": "Tile Walls", "movement": "Diagonal Euclidean (8-Way)", "tie_breaker": "None"},
    )
    assert res_manhattan["steps"][-1]["type"] == "solution"
    assert res_diag["steps"][-1]["type"] == "solution"
    assert res_diag["steps"][-1]["stats"]["cost"] < res_manhattan["steps"][-1]["stats"]["cost"]

    # Manhattan default with Corner Arc tie-breaker preserves Manhattan cost and adds SVG arcs
    base6 = copy.deepcopy(SCENARIOS["maze_navigator"]["6x6"])
    res_tb_arc = run_solver_sync(
        entry,
        base6,
        {"algorithm": "A*", "maze_type": "Tile Walls", "movement": "Manhattan (4-Way)", "tie_breaker": "Corner Arc"},
    )
    assert res_tb_arc["steps"][-1]["type"] == "solution"
    assert res_tb_arc["steps"][-1]["stats"]["cost"] == 10
    assert any(op["op"] == "A" for op in res_tb_arc["steps"][-1]["highlights"]["path_svg"])

    # Hexagonal Corner Arc & Euclidean tie-breakers emit path_svg ops (arcs vs chords)
    hex_wt = copy.deepcopy(SCENARIOS["maze_navigator"]["Hex Weighted Terrain 7x7"])
    res_hex_arc = run_solver_sync(
        entry,
        copy.deepcopy(hex_wt),
        {"algorithm": "A*", "geometry": "Hexagonal (6-Way)", "tie_breaker": "Corner Arc"},
    )
    res_hex_euc = run_solver_sync(
        entry,
        copy.deepcopy(hex_wt),
        {"algorithm": "A*", "geometry": "Hexagonal (6-Way)", "tie_breaker": "Euclidean"},
    )
    assert res_hex_arc["steps"][-1]["type"] == "solution"
    assert res_hex_euc["steps"][-1]["type"] == "solution"
    assert any(op["op"] == "A" for op in res_hex_arc["steps"][-1]["highlights"]["path_svg"])
    assert all(op["op"] in ("M", "L") for op in res_hex_euc["steps"][-1]["highlights"]["path_svg"])

    # Show Ties collects multiple equal-cost optimal paths on an open 3x3 grid
    open_3x3 = {"board": [[2, 0, 0], [0, 0, 0], [0, 0, 3]]}
    res_ties = run_solver_sync(entry, open_3x3, {"algorithm": "A*", "show_tied_paths": True})
    assert len(res_ties["steps"][-1]["highlights"]["tied_paths"]) == 5
    assert len(res_ties["steps"][-1]["highlights"]["tied_paths_svg"]) == 5


def test_rectangular_resizing_and_unified_logs():
    # Rectangular even Unruly 4x6
    res_unruly = run_solver_sync(
        SOLVERS["unruly"],
        {"unique_rows_cols": True, "board": [[0] * 6 for _ in range(4)]},
        {"unique_rows_cols": True},
    )
    assert res_unruly["steps"][-1]["type"] == "solution"

    # Rectangular even Urjo 4x6
    res_urjo = run_solver_sync(
        SOLVERS["urjo"],
        {
            "board": [
                [1, 0, 0, 0, 0, 2],
                [0, 0, 0, 0, 0, 0],
                [0, 0, 0, 0, 0, 0],
                [2, 0, 0, 0, 0, 1],
            ],
            "clues": [[None] * 6 for _ in range(4)],
        },
        {},
    )
    assert res_urjo["steps"][-1]["type"] == "solution"

    # Search solvers emit explore steps (never deduce for heuristic/BFS steps)
    for slug in ("block_escape", "flood", "liquid_sorter", "maze_navigator"):
        e = SOLVERS[slug]
        pst = copy.deepcopy(next(iter(SCENARIOS[slug].values())))
        res = run_solver_sync(e, pst, {p["key"]: p.get("default") for p in e.meta.get("params", [])})
        assert all(s["type"] != "deduce" for s in res["steps"]), f"{slug} emitted deduce during pure search"
        assert any(s["type"] == "explore" for s in res["steps"]), f"{slug} missing explore step"


def test_liquid_sorter_variable_caps_tokens_and_validation():
    entry = SOLVERS["liquid_sorter"]

    # Variable capacity + mixed letter/number tokens (p,p,p,./1,1,./p,1,.,.)
    res_ok = run_solver_sync(
        entry,
        {
            "capacities": [4, 3, 4],
            "tubes": [["p", "p", "p"], ["1", "1"], ["p", "1"]],
        },
        {"allow_split_colors": False},
    )
    assert res_ok["ok"] is True
    assert res_ok["steps"][-1]["type"] == "solution"
    final_tubes = res_ok["steps"][-1]["state"]["tubes"]
    assert sorted(final_tubes, key=lambda t: (len(t), str(t))) == [[], ["1", "1", "1"], ["p", "p", "p", "p"]]

    # Floating tile rejected
    res_float = run_solver_sync(
        entry,
        {
            "capacities": [4, 4, 4],
            "tubes": [["p", None, "p"], ["p", "p"], []],
        },
        {"allow_split_colors": False},
    )
    assert res_float["steps"][-1]["type"] == "failed"
    assert "floating" in res_float["steps"][-1]["desc"].lower()

    # Mismatched capacity without split rejected
    res_mismatch = run_solver_sync(
        entry,
        {
            "capacities": [4, 4, 4],
            "tubes": [["p", "p", "p"], ["1", "1"], ["1"]],
        },
        {"allow_split_colors": False},
    )
    assert res_mismatch["steps"][-1]["type"] == "failed"

    # Split colors ON: must partition into full 1-color or empty tubes (8 p -> 4+4, 3 r -> 3)
    res_split_ok = run_solver_sync(
        entry,
        {
            "capacities": [4, 4, 3, 4],
            "tubes": [["p", "r", "p", "p"], ["p", "p", "r", "p"], ["r", "p"], ["p"]],
        },
        {"allow_split_colors": True},
    )
    assert res_split_ok["steps"][-1]["type"] == "solution"
    split_final = res_split_ok["steps"][-1]["state"]["tubes"]
    for idx, t in enumerate(split_final):
        assert len(t) == 0 or (len(set(t)) == 1 and len(t) == [4, 4, 3, 4][idx])

    # Split colors ON: impossible to fill whole tubes (5 p, 3 r in [4, 4, 4]) pre-filtered
    res_split_bad = run_solver_sync(
        entry,
        {
            "capacities": [4, 4, 4],
            "tubes": [["p", "p", "p"], ["r", "r", "r"], ["p", "p"]],
        },
        {"allow_split_colors": True},
    )
    assert res_split_bad["steps"][-1]["type"] == "failed"


def test_urjo_coupled_clues_deduction():
    from solvers.urjo import _propagate

    board = [[0] * 6 for _ in range(6)]
    clues = [[None] * 6 for _ in range(6)]
    # Bottom-edge pattern: B at (4,0), R5 at (4,1), B2 at (5,1) -> 3 empty shared neighbors (5,0),(4,2),(5,2)
    # B2 needs 1 more B in those 3 -> 2 R in those 3 -> R5 needs all 3 above it (3,0),(3,1),(3,2) to be R (2).
    board[4][0] = 1
    board[4][1] = 2
    clues[4][1] = 5
    board[5][1] = 1
    clues[5][1] = 2

    steps = []
    ok = _propagate(board, clues, 6, 6, collector=steps)
    assert ok is True
    assert board[3][0] == 2
    assert board[3][1] == 2
    assert board[3][2] == 2
    assert any("Coupled" in reason for _, _, _, reason in steps)


def test_urjo_clue_row_balance_coupling():
    from solvers.urjo import _propagate

    # 6x6: Row 0 has 4 empty cells (0,0)..(0,3) and needs 2 Blues.
    # Clue at (1,1)=1 (Blue) with clue 1 has 0 Blue neighbors and 3 empty neighbors (0,0),(0,1),(0,2).
    # So {(0,0),(0,1),(0,2)} has 1 Blue, forcing (0,3) = 1 (Blue)!
    board = [
        [0, 0, 0, 0, 1, 2],
        [2, 1, 2, 0, 0, 0],
        [2, 2, 2, 0, 0, 0],
        [0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0],
    ]
    clues = [[None] * 6 for _ in range(6)]
    clues[1][1] = 1
    steps = []
    ok = _propagate(board, clues, 6, 6, collector=steps)
    assert ok is True
    assert board[0][3] == 1
    assert any("Coupled Clue (2,2) & Row 1" in reason for _, _, _, reason in steps)


def test_urjo_streams_branch_deductions_and_backtracks():
    entry = SOLVERS["urjo"]
    # Empty 4x4 with a single clue forcing branching & backtracking before finding a valid solution
    state = {
        "board": [[0] * 4 for _ in range(4)],
        "clues": [
            [1, None, None, None],
            [None, None, None, None],
            [None, None, None, None],
            [None, None, None, None],
        ],
    }
    res = run_solver_sync(entry, state, {})
    assert res["ok"] is True
    types = [s["type"] for s in res["steps"]]
    assert "explore" in types
    assert "deduce" in types
    assert types[-1] == "solution"
    # Verify branch deductions are interleaved after explore steps rather than batched
    first_explore = types.index("explore")
    assert "deduce" in types[first_explore:]


def test_rubiks_cube_diagnostics_and_abort():
    from solvers.rubiks_cube import _solved_faces, _is_solved_faces

    entry = SOLVERS["rubiks_cube"]
    solved = {"faces": _solved_faces()}
    res_ok = run_solver_sync(entry, solved, {})
    assert res_ok["ok"] is True
    assert res_ok["steps"][0]["type"] == "start"
    assert res_ok["steps"][-1]["type"] == "solution"
    assert _is_solved_faces(res_ok["steps"][-1]["state"]["faces"])

    # Unsolvable: single corner twisted (swap U[2][2] and R[0][0] on URF corner)
    bad_twist = {"faces": _solved_faces()}
    bad_twist["faces"]["U"][2][2], bad_twist["faces"]["R"][0][0] = (
        bad_twist["faces"]["R"][0][0],
        bad_twist["faces"]["U"][2][2],
    )
    res_twist = run_solver_sync(entry, bad_twist, {})
    assert res_twist["ok"] is True
    assert res_twist["steps"][-1]["type"] == "failed"
    assert "twist" in res_twist["steps"][-1]["desc"].lower()

    # Unsolvable: single edge flipped (swap U[2][1] and F[0][1] on UF edge)
    bad_flip = {"faces": _solved_faces()}
    bad_flip["faces"]["U"][2][1], bad_flip["faces"]["F"][0][1] = (
        bad_flip["faces"]["F"][0][1],
        bad_flip["faces"]["U"][2][1],
    )
    res_flip = run_solver_sync(entry, bad_flip, {})
    assert res_flip["ok"] is True
    assert res_flip["steps"][-1]["type"] == "failed"
    assert "edge flip" in res_flip["steps"][-1]["desc"].lower()

    # Cooperative abort stops after start
    first_preset = copy.deepcopy(next(iter(SCENARIOS["rubiks_cube"].values())))
    aborted_steps = list(entry.solve(first_preset, {}, lambda: True))
    assert len(aborted_steps) == 1
    assert aborted_steps[0]["type"] == "start"


def test_polyomino_dlx_diagnostics_and_flip():
    entry = SOLVERS["polyomino_dlx"]

    # Area mismatch -> failed cleanly
    res_mismatch = run_solver_sync(
        entry,
        {
            "board": [[0, 0], [0, 0]],
            "pieces": {"I": [[0, 0], [1, 0], [2, 0]]},
        },
        {},
    )
    assert res_mismatch["ok"] is True
    assert res_mismatch["steps"][-1]["type"] == "failed"
    assert "area mismatch" in res_mismatch["steps"][-1]["desc"].lower()

    # Asymmetric L-pentomino on 2x3 with 1 hole needs flip if mirrored:
    # Actually 1x5 I-pentomino on 1x5 solves; unsolvable 2x5 with two L-pentominoes of same chirality vs flip
    asymmetric_state = {
        "board": [[0, 0, 0], [0, 0, -1]],
        "pieces": {"F": [[0, 1], [0, 2], [1, 0], [1, 1], [2, 1]]},
    }
    res_no_sol = run_solver_sync(entry, asymmetric_state, {"allow_flip": False})
    assert res_no_sol["ok"] is True
    assert res_no_sol["steps"][-1]["type"] == "failed"

    # Cooperative abort stops after start
    first_preset = copy.deepcopy(next(iter(SCENARIOS["polyomino_dlx"].values())))
    aborted_steps = list(entry.solve(first_preset, {}, lambda: True))
    assert len(aborted_steps) == 1
    assert aborted_steps[0]["type"] == "start"


def test_hex_maze_weighted_and_unreachable():
    entry = SOLVERS["maze_navigator"]
    # Weighted hex board: direct path through 4x swamp (5) vs detour through empty (0)
    hex_state = {
        "geometry": "Hexagonal (6-Way)",
        "board": [
            [2, 5, 3],
            [0, 0, 0],
        ],
    }
    res_astar = run_solver_sync(entry, hex_state, {"algorithm": "A*", "geometry": "Hexagonal (6-Way)"})
    assert res_astar["ok"] is True
    assert res_astar["steps"][-1]["type"] == "solution"
    assert res_astar["steps"][-1]["stats"]["cost"] < 5

    res_bfs = run_solver_sync(entry, hex_state, {"algorithm": "BFS", "geometry": "Hexagonal (6-Way)"})
    assert res_bfs["ok"] is True
    assert res_bfs["steps"][-1]["stats"]["steps"] == 2

    # Unreachable hex goal via tile walls
    blocked_hex = {
        "geometry": "Hexagonal (6-Way)",
        "board": [
            [2, 1, 3],
            [1, 1, 1],
        ],
    }
    res_fail = run_solver_sync(entry, blocked_hex, {"algorithm": "A*", "geometry": "Hexagonal (6-Way)"})
    assert res_fail["ok"] is True
    assert res_fail["steps"][-1]["type"] == "failed"
    assert "no path" in res_fail["steps"][-1]["desc"].lower()

    # Unreachable hex goal via hex_walls (edge walls only, no tile walls)
    edge_blocked_hex = {
        "geometry": "Hexagonal (6-Way)",
        "board": [
            [2, 0, 3],
            [0, 0, 0],
        ],
        "hex_walls": ["0,0|0,1", "0,0|1,0"],
    }
    res_edge_fail = run_solver_sync(entry, edge_blocked_hex, {"algorithm": "A*", "geometry": "Hexagonal (6-Way)"})
    assert res_edge_fail["ok"] is True
    assert res_edge_fail["steps"][-1]["type"] == "failed"


def test_block_escape_distinct_touching_greens_and_search_modes():
    entry = SOLVERS["block_escape"]
    # g1 (2x1) and g2 (1x1) touch each other; if merged, g1+g2 could not clear the way for t to reach T.
    state = {
        "terrain": (
            "o o o o\n"
            "o o o T\n"
            "o o o o"
        ),
        "blocks": (
            "o  g1 g1 o\n"
            "t  g2 o  o\n"
            "o  o  o  o"
        ),
        "chains": [],
    }
    for mode in ("bfs", "astar", "greedy"):
        res = run_solver_sync(entry, state, {"search_mode": mode})
        assert res["ok"] is True
        assert res["steps"][-1]["type"] == "solution"
        pieces = res["steps"][0]["state"]["pieces"]
        # g1 cells share the same piece id, distinct from g2's piece id
        assert pieces[0][1] == pieces[0][2] >= 0
        assert pieces[1][1] >= 0
        assert pieces[0][1] != pieces[1][1]


def test_block_escape_target_dirs_and_portal_glitches():
    entry = SOLVERS["block_escape"]
    # Horizontal-only target 'tr' cannot move vertically to reach T above it
    blocked_dir = {
        "terrain": "o T\no o",
        "blocks": "o o\no tr",
        "chains": [],
    }
    res_fail = run_solver_sync(entry, blocked_dir, {})
    assert res_fail["steps"][-1]["type"] == "failed"

    # Portal skip: A at (2,1) and (1,2), T at (3,1).
    # Normal mode must teleport to (1,2), Tap back to (2,1), then slide to T (3 moves).
    # With glitches_allowed=True it can skip A on the first slide and reach T in 2 moves.
    glitch_state = {
        "terrain": "o A T\nA x x",
        "blocks": "tr o o\no o o",
        "chains": [],
    }
    # With multi_step=True, non-ice 'tr' can slide 2 cells past A to T in 1 move.
    res_drag = run_solver_sync(entry, glitch_state, {"glitches_allowed": False, "multi_step": True})
    assert res_drag["steps"][-1]["type"] == "solution"
    assert res_drag["steps"][-1]["stats"]["moves"] == 1

    # With multi_step=False (1 cell/move), normal mode teleports to (1,2), Taps back, then slides to T (3 moves);
    # with glitches_allowed=True it can skip A and swipe off on the next move (2 moves).
    res_normal = run_solver_sync(entry, glitch_state, {"glitches_allowed": False, "multi_step": False})
    assert res_normal["steps"][-1]["type"] == "solution"
    assert res_normal["steps"][-1]["stats"]["moves"] == 3

    res_glitch = run_solver_sync(entry, glitch_state, {"glitches_allowed": True, "multi_step": False})
    assert res_glitch["steps"][-1]["type"] == "solution"
    assert res_glitch["steps"][-1]["stats"]["moves"] == 2

    # Chained tiles strictly bound, but can use portals to displace relative parity
    chained_portal = {
        "terrain": (
            "o A o o\n"
            "o o o A\n"
            "o o o T"
        ),
        "blocks": (
            "g1 o  o  o\n"
            "t  o  o  o\n"
            "o  o  o  o"
        ),
        "chains": [[["t", "g1"], "same"]],
    }
    # Without portal, t is 1 row below g1 and cannot reach (4,3) while g1 stays in bounds;
    # sliding right puts g1 onto A(2,1) -> teleports to A(4,2), displacing parity so t can reach T(4,3)!
    res_chain = run_solver_sync(entry, chained_portal, {})
    assert res_chain["steps"][-1]["type"] == "solution"

    # Numbered portal pairs (A1<->B1, A2<->B2) + wastar search mode + directional unreachable fast-fail
    numbered_portals = {
        "terrain": (
            "o A1 x o\n"
            "B1 A2 x B2\n"
            "o o  x T"
        ),
        "blocks": (
            "t o o o\n"
            "o o o o\n"
            "o o o o"
        ),
        "chains": [],
    }
    res_np = run_solver_sync(entry, numbered_portals, {"search_mode": "wastar"})
    assert res_np["steps"][-1]["type"] == "solution"

    unreachable_dir = {
        "terrain": "o T\no o",
        "blocks": "o o\no ts",
        "chains": [],
    }
    res_unreach = run_solver_sync(entry, unreachable_dir, {})
    assert res_unreach["steps"][-1]["type"] == "failed"
    assert "reach goal" in res_unreach["steps"][-1]["desc"].lower()


def test_rubiks_cube_variants_and_methods():
    entry = SOLVERS["rubiks_cube"]
    deep = copy.deepcopy(SCENARIOS["rubiks_cube"]["Deep Scramble"])

    for method in ("CFOP", "ZZ", "1-Alg: T-Perm Only", "1-Alg: Jb-Perm Only"):
        res = run_solver_sync(entry, copy.deepcopy(deep), {"method": method})
        assert res["ok"] is True
        assert res["steps"][-1]["type"] == "solution", f"{method} failed: {res['steps'][-1]['desc']}"

    res_2gen = run_solver_sync(entry, copy.deepcopy(SCENARIOS["rubiks_cube"]["2-Gen <R, U> Scramble"]), {"method": "2-Gen <R, U>"})
    assert res_2gen["steps"][-1]["type"] == "solution"

    # Invalid subgroup rejected cleanly
    res_bad_2gen = run_solver_sync(entry, copy.deepcopy(deep), {"method": "2-Gen <R, U>"})
    assert res_bad_2gen["steps"][-1]["type"] == "failed"

    res_jb_u = run_solver_sync(entry, copy.deepcopy(SCENARIOS["rubiks_cube"]["PLL (Jb-Perm)"]), {"method": "Jb-Perm + U Only"})
    assert res_jb_u["steps"][-1]["type"] == "solution"


def test_beefed_deterministic_deductions():
    # 1. Sudoku: hard puzzle solved purely via deterministic deductions (0 backtracks, Pointing/Subsets/Fish)
    norvig_hard = "400000805030000000000700000020000060000080400000010000000603070500200000104000000"
    hard_board = [[int(norvig_hard[r * 9 + c]) for c in range(9)] for r in range(9)]
    res_sud = run_solver_sync(SOLVERS["sudoku"], {"grid_dim": 9, "box_w": 3, "box_h": 3, "board": hard_board}, {})
    assert res_sud["steps"][-1]["type"] == "solution"
    assert res_sud["steps"][-1]["stats"]["backtracks"] == 0
    sud_deds = [s["desc"] for s in res_sud["steps"] if s["type"] == "deduce"]
    assert any("Pointing" in d or "Claiming" in d or "Naked Pair" in d or "X-Wing" in d for d in sud_deds)

    # 2. Slitherlink 5x5 should fire corner/3-3/vertex theorems during deduce
    res_loop = run_solver_sync(SOLVERS["loop_games"], copy.deepcopy(SCENARIOS["loop_games"]["5x5"]), {})
    assert res_loop["steps"][-1]["type"] == "solution"
    ded_descs = [s["desc"] for s in res_loop["steps"] if s["type"] == "deduce"]
    assert any("3-3" in d or "Corner" in d or "Vertex-Entry" in d for d in ded_descs)

    # 3. Unruly 6x6 + Palisade 6x6 + Nonogram 6x6 solve cleanly
    for slug, preset_name in (("unruly", "6x6"), ("palisade", "6x6 (K=6)"), ("packing_grids", "6x6")):
        res = run_solver_sync(SOLVERS[slug], copy.deepcopy(SCENARIOS[slug][preset_name]), {})
        assert res["steps"][-1]["type"] == "solution"


def test_peg_solitaire_variants_and_diagnostics():
    entry = SOLVERS["peg_solitaire"]

    # Unsolvable isolated pegs
    bad_board = [
        [2, 0, 2],
        [0, 1, 0],
        [2, 0, 1],
    ]
    res_bad = run_solver_sync(entry, {"board": bad_board}, {"goal_mode": "Any Hole", "movement": "Orthogonal (4-Way)"})
    assert res_bad["ok"] is True
    assert res_bad["steps"][-1]["type"] == "failed"

    # Diagonal-only solvable 3x3
    diag_board = [
        [2, 1, 1],
        [1, 2, 1],
        [1, 1, 1],
    ]
    res_ortho = run_solver_sync(entry, {"board": diag_board}, {"goal_mode": "Any Hole", "movement": "Orthogonal (4-Way)"})
    assert res_ortho["steps"][-1]["type"] == "failed"
    res_diag = run_solver_sync(entry, {"board": diag_board}, {"goal_mode": "Any Hole", "movement": "Orthogonal + Diagonal (8-Way)"})
    assert res_diag["steps"][-1]["type"] == "solution"
    assert res_diag["steps"][-1]["stats"]["pegs_left"] == 1

    # Start Empty Hole(s) constraint on 1x3 board: [2, 2, 1] -> final peg lands at (0, 2), which started empty
    res_goal = run_solver_sync(entry, {"board": [[2, 2, 1]]}, {"goal_mode": "Start Empty Hole(s)", "movement": "Orthogonal (4-Way)"})
    assert res_goal["steps"][-1]["type"] == "solution"

    # Cooperative abort stops after start
    steps = list(entry.solve({"board": [[2, 2, 1]]}, {}, lambda: True))
    assert len(steps) == 1
    assert steps[0]["type"] == "start"


def test_block_escape_zero_indexed_undirected_portals_and_links():
    entry = SOLVERS["block_escape"]

    # Undirected 0-indexed portals (P0 <-> P0, P1 <-> P1) without A/B suffixes
    zero_indexed = {
        "terrain": (
            "o P0 x o\n"
            "P0 P1 x P1\n"
            "o o  x T"
        ),
        "blocks": (
            "t o o o\n"
            "o o o o\n"
            "o o o o"
        ),
        "chains": [],
    }
    res = run_solver_sync(entry, zero_indexed, {"search_mode": "bfs"})
    assert res["ok"] is True
    assert res["steps"][-1]["type"] == "solution"

    # Explicit undirected portal_links between two distinct portal tokens (P0 <-> P1)
    linked_across = {
        "terrain": (
            "o P0 x P1\n"
            "o o  x T"
        ),
        "blocks": (
            "t o o o\n"
            "o o o o"
        ),
        "chains": [],
        "portal_links": [["P0", "P1"]],
    }
    res_link = run_solver_sync(entry, linked_across, {"search_mode": "bfs"})
    assert res_link["ok"] is True
    assert res_link["steps"][-1]["type"] == "solution"

    # Mismatched portal pad shapes (1x1 vs 2x1) must not morph/teleport the block
    mismatched_portal = {
        "terrain": (
            "o P0 x P0 P0\n"
            "o o  x T  T"
        ),
        "blocks": (
            "t o o o o\n"
            "o o o o o"
        ),
        "chains": [],
    }
    res_mismatch = run_solver_sync(entry, mismatched_portal, {"search_mode": "bfs"})
    assert res_mismatch["steps"][-1]["type"] == "failed"


def test_state_density_warning_thresholds():
    from app.runner import evaluate_state_density

    # Below threshold -> no warning
    assert evaluate_state_density({"visited": 10_000, "depth": 4}, 2.0, 0) is None

    # Yellow warning on high visited count
    w1 = evaluate_state_density({"visited": 300_000, "depth": 8}, 4.0, 0)
    assert w1 is not None
    assert w1["level"] == "warn"
    assert w1["level_num"] == 1

    # Already warned at level 1 -> no duplicate yellow warning
    assert evaluate_state_density({"visited": 400_000, "depth": 9}, 5.0, 1) is None

    # Red critical warning on state explosion
    w2 = evaluate_state_density({"visited": 1_600_000, "depth": 11}, 12.0, 1)
    assert w2 is not None
    assert w2["level"] == "critical"
    assert w2["level_num"] == 2

    # Already warned at level 2 -> no duplicate red warning
    assert evaluate_state_density({"visited": 2_000_000, "depth": 12}, 40.0, 2) is None


def test_tower_of_hanoi_edges_and_abort():
    entry = SOLVERS["tower_of_hanoi"]

    # Illegal stack (larger disk 3 resting on smaller disk 1) -> failed
    res_bad = run_solver_sync(entry, {"pegs": [[1, 3, 2], [], []]}, {})
    assert res_bad["steps"][-1]["type"] == "failed"

    # Already solved on target peg -> immediate solution (0 moves)
    res_done = run_solver_sync(entry, {"pegs": [[], [], [3, 2, 1]]}, {"target_peg": "Last Peg"})
    assert res_done["steps"][-1]["type"] == "solution"
    assert res_done["steps"][-1]["stats"]["moves"] == 0


def test_morse_ngram_rescore_and_tl_lexicon(tmp_path, monkeypatch):
    from solvers import morse_decoder

    # Tagalog lexicon loads and deprecated en_tl is retired
    assert "tl" in morse_decoder.LANGUAGE_CONFIGS
    assert "en_tl" not in morse_decoder.LANGUAGE_CONFIGS
    for lang in ("tl", "en_tl"):
        trie, count = morse_decoder._load_trie(lang, "itu", False, 1)
        assert count > 1000
        steps = list(
            morse_decoder.solve(
                {"text": ".... . .-.. .-.. ---"},
                {"language": lang, "mode": "Spaced Morse Decode"},
                lambda: False,
            )
        )
        assert steps[-1]["type"] == "solution"

    # Graceful fallback when n-gram files are missing
    empty_dir = tmp_path / "empty"
    empty_dir.mkdir()
    monkeypatch.setattr(morse_decoder, "DATA_DIR", empty_dir)
    morse_decoder._load_ngrams.cache_clear()
    base = -10.0
    assert morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram+bigram+trigram", base) == base

    # Single-word coherence bonus avoids punishing standalone answers
    assert morse_decoder._rescore_words(["CHOCOLATE"], "en", "unigram+bigram+trigram", base) > base

    # Synthetic bigram/trigram tables boost matching sequences over unigram
    bi_file = tmp_path / "fr_bigrams.txt"
    bi_file.write_text("FILS DE 500\nDE LA 1000\nLA TERRE 400\n", encoding="utf-8")
    tri_file = tmp_path / "fr_trigrams.txt"
    tri_file.write_text("DE LA TERRE 300\n", encoding="utf-8")
    monkeypatch.setattr(morse_decoder, "DATA_DIR", tmp_path)
    morse_decoder._load_ngrams.cache_clear()

    s_uni = morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram", base)
    s_bi = morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram+bigram", base)
    s_tri = morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram+bigram+trigram", base)
    assert s_uni == base
    assert s_bi > s_uni
    assert s_tri > s_bi

    morse_decoder._load_ngrams.cache_clear()

    # Optimal 3-peg 4-disk move count = 2^4 - 1 = 15
    res_opt = run_solver_sync(entry, {"pegs": [[4, 3, 2, 1], [], []]}, {"target_peg": "Last Peg"})
    assert res_opt["steps"][-1]["type"] == "solution"
    assert len(res_opt["steps"]) - 1 == 15

    # Cooperative abort stops cleanly
    steps = list(entry.solve({"pegs": [[5, 4, 3, 2, 1], [], []]}, {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"


def test_numberlink_category_and_pipe_paths():
    entry = SOLVERS["flow"]
    assert entry.meta["category"] == "State"
    assert entry.meta["grid_meta"].get("cell_shape") == "pipe"
    preset = SCENARIOS["flow"]["5x5"]
    res = run_solver_sync(entry, preset, {"mode": "numberlink"})
    final = res["steps"][-1]
    assert final["type"] == "solution"
    assert isinstance(final["state"].get("paths"), dict)
    assert isinstance(final["state"].get("endpoints"), dict)
    assert len(final["state"]["paths"]) == 4


def test_towers_rules_edges_and_abort():
    entry = SOLVERS["towers"]

    def count_vis(seq):
        seen = 0
        best = 0
        for h in seq:
            if h > best:
                best = h
                seen += 1
        return seen

    # Verify all scenarios produce valid Latin squares matching every visibility clue
    for preset_name, preset in SCENARIOS["towers"].items():
        res = run_solver_sync(entry, copy.deepcopy(preset), {})
        assert res["ok"] is True
        final = res["steps"][-1]
        assert final["type"] == "solution", preset_name
        sol = final["state"]["board"]
        n = preset["size"]
        expected_set = set(range(1, n + 1))
        for r in range(n):
            assert set(sol[r]) == expected_set
            if preset["left"][r] > 0:
                assert count_vis(sol[r]) == preset["left"][r]
            if preset["right"][r] > 0:
                assert count_vis(list(reversed(sol[r]))) == preset["right"][r]
        for c in range(n):
            col = [sol[r][c] for r in range(n)]
            assert set(col) == expected_set
            if preset["top"][c] > 0:
                assert count_vis(col) == preset["top"][c]
            if preset["bottom"][c] > 0:
                assert count_vis(list(reversed(col))) == preset["bottom"][c]

    # Contradictory opposite clues (c1 + c2 > N + 1) -> failed
    bad_sum = {
        "size": 4,
        "top": [4, 0, 0, 0],
        "bottom": [3, 0, 0, 0],
        "left": [0, 0, 0, 0],
        "right": [0, 0, 0, 0],
        "board": [[0] * 4 for _ in range(4)],
    }
    res_bad_sum = run_solver_sync(entry, bad_sum, {})
    assert res_bad_sum["steps"][-1]["type"] == "failed"

    # Contradictory opposite 1s -> failed
    bad_ones = {
        "size": 4,
        "top": [1, 0, 0, 0],
        "bottom": [1, 0, 0, 0],
        "left": [0, 0, 0, 0],
        "right": [0, 0, 0, 0],
        "board": [[0] * 4 for _ in range(4)],
    }
    res_bad_ones = run_solver_sync(entry, bad_ones, {})
    assert res_bad_ones["steps"][-1]["type"] == "failed"

    # Cooperative abort stops immediately after start
    steps = list(entry.solve(copy.deepcopy(SCENARIOS["towers"]["4x4 Classic"]), {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"


def test_unequal_rules_edges_and_abort():
    entry = SOLVERS["unequal"]

    # Verify all scenarios produce valid Latin squares matching every h_ineq & v_ineq constraint
    for preset_name, preset in SCENARIOS["unequal"].items():
        res = run_solver_sync(entry, copy.deepcopy(preset), {})
        assert res["ok"] is True
        final = res["steps"][-1]
        assert final["type"] == "solution", preset_name
        sol = final["state"]["board"]
        n = preset["size"]
        expected_set = set(range(1, n + 1))
        for r in range(n):
            assert set(sol[r]) == expected_set
        for c in range(n):
            assert {sol[r][c] for r in range(n)} == expected_set
        for r in range(n):
            for c in range(n - 1):
                sym = preset["h_ineq"][r][c]
                if sym == "<":
                    assert sol[r][c] < sol[r][c + 1]
                elif sym == ">":
                    assert sol[r][c] > sol[r][c + 1]
        for r in range(n - 1):
            for c in range(n):
                sym = preset["v_ineq"][r][c]
                if sym == "<":
                    assert sol[r][c] < sol[r + 1][c]
                elif sym == ">":
                    assert sol[r][c] > sol[r + 1][c]

    # Inequality cycle (0,0) < (0,1) < (1,1) < (1,0) < (0,0) -> failed
    cyc_state = {
        "size": 4,
        "board": [[0] * 4 for _ in range(4)],
        "h_ineq": [["<", "", ""], [">", "", ""], ["", "", ""], ["", "", ""]],
        "v_ineq": [[">", "<", "", ""], ["", "", "", ""], ["", "", "", ""]],
    }
    res_cyc = run_solver_sync(entry, cyc_state, {})
    assert res_cyc["steps"][-1]["type"] == "failed"
    assert "cycle" in res_cyc["steps"][-1]["desc"].lower()

    # Contradictory givens violating inequality -> failed
    bad_given = {
        "size": 4,
        "board": [[4, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        "h_ineq": [["<", "", ""], ["", "", ""], ["", "", ""], ["", "", ""]],
        "v_ineq": [[""] * 4 for _ in range(3)],
    }
    res_bad_given = run_solver_sync(entry, bad_given, {})
    assert res_bad_given["steps"][-1]["type"] == "failed"

    # Cooperative abort stops immediately after start
    steps = list(entry.solve(copy.deepcopy(SCENARIOS["unequal"]["4x4 Classic"]), {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"


def test_sliding_tile_deep_4x4_native():
    entry = SOLVERS["sliding_tile"]
    # 34-move optimal 4x4 scramble
    deep_board = [
        [5, 1, 3, 2],
        [14, 8, 11, 6],
        [9, 13, 0, 4],
        [10, 15, 12, 7],
    ]
    res = run_solver_sync(entry, {"rows": 4, "cols": 4, "board": deep_board}, {})
    assert res["ok"] is True
    final = res["steps"][-1]
    assert final["type"] == "solution"
    assert final["state"]["board"] == [
        [1, 2, 3, 4],
        [5, 6, 7, 8],
        [9, 10, 11, 12],
        [13, 14, 15, 0],
    ]
    assert len(res["steps"]) - 1 == 34

    # Cooperative abort stops cleanly
    steps = list(entry.solve({"rows": 4, "cols": 4, "board": deep_board}, {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"


def test_liquid_sorter_10_tubes_native():
    entry = SOLVERS["liquid_sorter"]
    state_10 = {
        "capacities": [4] * 10,
        "allow_split_colors": False,
        "tubes": [
            [0, 1, 2, 3],
            [4, 5, 6, 7],
            [7, 6, 5, 4],
            [3, 2, 1, 0],
            [0, 2, 4, 6],
            [1, 3, 5, 7],
            [7, 5, 3, 1],
            [6, 4, 2, 0],
            [],
            [],
        ],
    }
    res = run_solver_sync(entry, state_10, {"allow_split_colors": False})
    assert res["ok"] is True
    final = res["steps"][-1]
    assert final["type"] == "solution"
    tubes = final["state"]["tubes"]
    non_empty = [t for t in tubes if t]
    assert len(non_empty) == 8
    for t in non_empty:
        assert len(t) == 4 and len(set(t)) == 1

    # Cooperative abort stops cleanly
    steps = list(entry.solve(state_10, {"allow_split_colors": False}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"


def test_rubiks_cube_cfop_zz_solved_auf():
    from solvers.rubiks_cube import _solved_faces

    entry = SOLVERS["rubiks_cube"]
    solved = _solved_faces()
    for method in ("Thistlethwaite", "CFOP", "ZZ"):
        for preset_name, preset in SCENARIOS["rubiks_cube"].items():
            res = run_solver_sync(entry, copy.deepcopy(preset), {"method": method})
            assert res["ok"] is True
            final = res["steps"][-1]
            assert final["type"] == "solution", f"{method} failed on {preset_name}"
            assert final["state"]["faces"] == solved, f"{method} left unsolved stickers on {preset_name}"


def test_net_pipes_variants_unsolvable_and_abort():
    from solvers.net_pipes import N, E, S, W, _cell

    entry = SOLVERS["net_pipes"]

    # 1. Cooperative abort stops immediately after start
    preset = copy.deepcopy(SCENARIOS["net_pipes"]["5x5 Classic Net"])
    steps = list(entry.solve(preset, {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"

    # 2. Locked tile pointing into a hazard is unsolvable
    bad_hazard = {
        "rows": 2,
        "cols": 2,
        "wrap": False,
        "no_loops": True,
        "cells": [
            [_cell(E, role="source", locked=True), _cell(0, role="hazard", locked=True)],
            [_cell(N, role="bulb", locked=False), _cell(0, role="hole", locked=True)],
        ],
    }
    res_bad = run_solver_sync(entry, bad_hazard, {"wrap": False, "no_loops": True})
    assert res_bad["ok"] is True
    assert res_bad["steps"][-1]["type"] == "failed"

    # 3. 2x2 closed loop fails under no_loops=True, succeeds under no_loops=False
    loop_2x2 = {
        "rows": 2,
        "cols": 2,
        "wrap": False,
        "cells": [
            [_cell(N | E, role="source"), _cell(N | E, role="pipe")],
            [_cell(N | E, role="pipe"), _cell(N | E, role="bulb")],
        ],
    }
    res_tree = run_solver_sync(entry, copy.deepcopy(loop_2x2), {"wrap": False, "no_loops": True})
    assert res_tree["steps"][-1]["type"] == "failed"
    res_loop = run_solver_sync(entry, copy.deepcopy(loop_2x2), {"wrap": False, "no_loops": False})
    assert res_loop["steps"][-1]["type"] == "solution"

    # 4. Multi-color clash (two different-colored sources forced to connect) fails
    color_clash = {
        "rows": 1,
        "cols": 2,
        "wrap": False,
        "cells": [
            [_cell(E, role="source", color=1, locked=True), _cell(W, role="source", color=2, locked=True)],
        ],
    }
    res_clash = run_solver_sync(entry, color_clash, {"wrap": False, "no_loops": True})
    assert res_clash["steps"][-1]["type"] == "failed"


def test_pipe_slide_variants_unsolvable_and_abort():
    from solvers.pipe_slide import parse_pipe_text

    entry = SOLVERS["pipe_slide"]

    # 1. Cooperative abort stops immediately after start
    preset = copy.deepcopy(SCENARIOS["pipe_slide"]["5x5 Start-to-End (Classic)"])
    steps = list(entry.solve(preset, {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"

    # 2. Missing blank in blank-slide mode fails cleanly
    no_blank = parse_pipe_text("(e), ew, [w]\nns, ns, ns", slide_mode="blank")
    res_nb = run_solver_sync(entry, no_blank, {"slide_mode": "blank"})
    assert res_nb["ok"] is True
    assert res_nb["steps"][-1]["type"] == "failed"

    # 3. Hazard touched by active path rejects invalid connection
    haz_blocked = parse_pipe_text("(e), X, [w]\nb, ew, ns", slide_mode="blank")
    res_haz = run_solver_sync(entry, haz_blocked, {"slide_mode": "blank"})
    assert res_haz["ok"] is True
    assert res_haz["steps"][-1]["type"] == "failed"

    # 4. Locked tile prevents sliding and preserves its position across moves
    locked_ok = parse_pipe_text("(e), ew!, sw, b\nns, X, b, nw\nns, ew, [n], ns", slide_mode="blank")
    # Also verify locked preset keeps locked cell at (2, 1) unchanged in final solution
    p2 = copy.deepcopy(SCENARIOS["pipe_slide"]["4x4 Locked & Hazard"])
    res_p2 = run_solver_sync(entry, p2, {"slide_mode": "blank", "no_loops": True})
    assert res_p2["steps"][-1]["type"] == "solution"
    final_cells = res_p2["steps"][-1]["state"]["cells"]
    assert final_cells[2][1]["locked"] is True and final_cells[2][1]["mask"] == 10
    assert final_cells[1][1]["role"] == "hazard"
    assert [1, 1] not in res_p2["steps"][-1]["state"]["lit"]


def test_conduit_slide_edges_and_abort():
    entry = SOLVERS["conduit_slide"]

    # 1. Cooperative abort stops immediately after start
    preset = copy.deepcopy(SCENARIOS["conduit_slide"]["10x4 Default"])
    steps = list(entry.solve(preset, {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"

    # 2. Out-of-bounds block fails cleanly
    oob_state = {
        "width": 10,
        "height": 4,
        "sources": [[0, 1]],
        "outputs": [[3, 0]],
        "blocks": [{"w": 2, "h": 2, "x": 3, "y": 3, "kind": "N"}],
    }
    res_oob = run_solver_sync(entry, oob_state, {})
    assert res_oob["ok"] is True
    assert res_oob["steps"][-1]["type"] == "failed"

    # 3. Unsolvable: insufficient conducting cells for outputs
    unsolvable = {
        "width": 4,
        "height": 2,
        "sources": [[0, 0]],
        "outputs": [[2, 0], [3, 0]],
        "blocks": [{"w": 1, "h": 1, "x": 0, "y": 0, "kind": "P"}],
    }
    res_u = run_solver_sync(entry, unsolvable, {})
    assert res_u["ok"] is True
    assert res_u["steps"][-1]["type"] == "failed"

    # 4. Diagonal D block links opposite corners (top-left <-> bottom-right)
    diag = copy.deepcopy(SCENARIOS["conduit_slide"]["4x3 Diagonal Link"])
    res_d = run_solver_sync(entry, diag, {"search_mode": "bfs"})
    assert res_d["ok"] is True
    assert res_d["steps"][-1]["type"] == "solution"
    assert [3, 2] in res_d["steps"][-1]["state"]["powered_outputs"]

    # 5. Combo move rule counts any orthogonal path on a single block as 1 move
    combo_state = {
        "width": 4,
        "height": 3,
        "sources": [[0, 0]],
        "outputs": [[3, 1]],
        "blocks": [
            {"w": 1, "h": 1, "x": 0, "y": 0, "kind": "P"},
            {"w": 1, "h": 1, "x": 1, "y": 0, "kind": "P"},
            {"w": 1, "h": 1, "x": 2, "y": 0, "kind": "P"},
            {"w": 1, "h": 1, "x": 3, "y": 0, "kind": "P"},
            {"w": 1, "h": 1, "x": 0, "y": 2, "kind": "P"},
        ],
    }
    res_combo = run_solver_sync(entry, combo_state, {"search_mode": "bfs", "move_mode": "combo"})
    assert res_combo["ok"] is True
    assert res_combo["steps"][-1]["type"] == "solution"
    assert len(res_combo["steps"]) - 1 == 1
    assert len(res_combo["steps"][-1]["highlights"]["path"]) >= 3
    res_straight = run_solver_sync(entry, combo_state, {"search_mode": "bfs", "move_mode": "straight"})
    assert len(res_straight["steps"]) - 1 >= 2


def test_track_slide_edges_and_abort():
    entry = SOLVERS["track_slide"]

    # 1. Cooperative abort stops immediately after start
    preset = copy.deepcopy(SCENARIOS["track_slide"]["4x3 Stopper Bank"])
    steps = list(entry.solve(preset, {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"

    # 2. Disconnected track with no path fails cleanly
    disconnected = {
        "width": 3,
        "height": 1,
        "edges": [[0, 0, 1, 0]],  # (1,0)-(2,0) disconnected
        "targets": [{"x": 2, "y": 0, "color": "B"}],
        "pieces": [{"x": 0, "y": 0, "color": "B"}],
    }
    res_d = run_solver_sync(entry, disconnected, {"search_mode": "bfs"})
    assert res_d["ok"] is True
    assert res_d["steps"][-1]["type"] == "failed"

    # 3. Not enough pieces for targets fails cleanly
    short = {
        "width": 3,
        "height": 1,
        "edges": [[0, 0, 1, 0], [1, 0, 2, 0]],
        "targets": [{"x": 1, "y": 0, "color": "B"}, {"x": 2, "y": 0, "color": "B"}],
        "pieces": [{"x": 0, "y": 0, "color": "B"}],
    }
    res_s = run_solver_sync(entry, short, {})
    assert res_s["ok"] is True
    assert res_s["steps"][-1]["type"] == "failed"

    # 4. Gliding stops before another piece (stopper bank)
    res_ok = run_solver_sync(entry, preset, {"search_mode": "bfs"})
    assert res_ok["ok"] is True
    assert res_ok["steps"][-1]["type"] == "solution"
    assert res_ok["steps"][-1]["state"]["matched"] == 2


def test_ring_swap_edge_cases():
    entry = SOLVERS["ring_swap"]

    # 1. Cooperative abort stops immediately after start
    preset = copy.deepcopy(SCENARIOS["ring_swap"]["4-6-4 Animal Rings"])
    steps = list(entry.solve(preset, {}, lambda: True))
    assert len(steps) == 1 and steps[0]["type"] == "start"

    # 2. Odd-parity swap fails cleanly with parity diagnostic
    odd_state = copy.deepcopy(preset)
    odd_state["slots"][0]["piece"], odd_state["slots"][1]["piece"] = (
        odd_state["slots"][1]["piece"],
        odd_state["slots"][0]["piece"],
    )
    res_odd = run_solver_sync(entry, odd_state, {"swap_rule": "non_adjacent", "rotate_dir": "cw"})
    assert res_odd["ok"] is True
    assert res_odd["steps"][-1]["type"] == "failed"
    assert "parity" in res_odd["steps"][-1]["desc"].lower()

    # 3. Mismatched piece/target multiset fails cleanly
    bad_state = copy.deepcopy(preset)
    bad_state["slots"][0]["piece"] = "dolphin"
    res_bad = run_solver_sync(entry, bad_state, {})
    assert res_bad["ok"] is True
    assert res_bad["steps"][-1]["type"] == "failed"

    # 4. Already-solved board completes in 0 moves
    solved_state = copy.deepcopy(preset)
    for slot in solved_state["slots"]:
        slot["piece"] = slot["target"]
    res_done = run_solver_sync(entry, solved_state, {})
    assert res_done["ok"] is True
    assert res_done["steps"][-1]["type"] == "solution"
    assert res_done["steps"][-1]["stats"]["moves"] == 0


def test_morse_ngram_rescore_and_tl_lexicon(tmp_path, monkeypatch):
    from solvers import morse_decoder

    # Tagalog lexicon loads and deprecated en_tl is retired
    assert "tl" in morse_decoder.LANGUAGE_CONFIGS
    assert "en_tl" not in morse_decoder.LANGUAGE_CONFIGS
    for lang in ("tl", "en_tl"):
        trie, count = morse_decoder._load_trie(lang, "itu", False, 1)
        assert count > 1000
        steps = list(
            morse_decoder.solve(
                {"text": ".... . .-.. .-.. ---"},
                {"language": lang, "mode": "Spaced Morse Decode"},
                lambda: False,
            )
        )
        assert steps[-1]["type"] == "solution"

    # Graceful fallback when n-gram files are missing
    empty_dir = tmp_path / "empty"
    empty_dir.mkdir()
    monkeypatch.setattr(morse_decoder, "DATA_DIR", empty_dir)
    morse_decoder._load_ngrams.cache_clear()
    base = -10.0
    assert morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram+bigram+trigram", base) == base

    # Single-word coherence bonus avoids punishing standalone answers
    assert morse_decoder._rescore_words(["CHOCOLATE"], "en", "unigram+bigram+trigram", base) > base

    # Synthetic bigram/trigram tables boost matching sequences over unigram
    bi_file = tmp_path / "fr_bigrams.txt"
    bi_file.write_text("FILS DE 500\nDE LA 1000\nLA TERRE 400\n", encoding="utf-8")
    tri_file = tmp_path / "fr_trigrams.txt"
    tri_file.write_text("DE LA TERRE 300\n", encoding="utf-8")
    monkeypatch.setattr(morse_decoder, "DATA_DIR", tmp_path)
    morse_decoder._load_ngrams.cache_clear()

    s_uni = morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram", base)
    s_bi = morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram+bigram", base)
    s_tri = morse_decoder._rescore_words(["FILS", "DE", "LA", "TERRE"], "fr", "unigram+bigram+trigram", base)
    assert s_uni == base
    assert s_bi > s_uni
    assert s_tri > s_bi

    morse_decoder._load_ngrams.cache_clear()











