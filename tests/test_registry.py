"""Verify dynamic solver discovery and metadata contract across solvers/*.py."""

from app.registry import discover_solvers, list_solver_metadata


def test_all_solvers_discovered_and_valid():
    solvers = discover_solvers()
    expected = {
        "block_escape",
        "chess_attack",
        "cipher_suite",
        "flip",
        "flood",
        "flow",
        "liquid_sorter",
        "loop_games",
        "maze_navigator",
        "morse_decoder",
        "net_pipes",
        "packing_grids",
        "palisade",
        "peg_solitaire",
        "pipe_slide",
        "sliding_tile",
        "sudoku",
        "tower_of_hanoi",
        "towers",
        "unequal",
        "unruly",
        "urjo",
    }
    assert expected.issubset(set(solvers.keys()))

    meta_list = list_solver_metadata()
    assert len(meta_list) == len(solvers)
    categories = {m["category"] for m in meta_list}
    assert categories == {"Cipher", "Path", "State"}
    for meta in meta_list:
        assert meta["slug"]
        assert meta["name"]
        assert meta["category"] in {"Cipher", "Path", "State"}
        assert meta["renderer"] in ("grid", "text", "stack", "custom")
        assert isinstance(meta["presets"], dict) and len(meta["presets"]) >= 1
