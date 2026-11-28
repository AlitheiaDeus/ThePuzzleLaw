"""Generator execution engine with cooperative cancellation and step capping."""

from __future__ import annotations

import sys
import threading
import time
import uuid
from typing import Any, Dict, Iterator, List, Optional

from .registry import SolverEntry

MAX_BUFFERED_STEPS = 2000

# State-density warning thresholds (non-clamping; warns user of diverging open-world searches)
WARN_VISITED_THRESHOLD = 250_000
WARN_ELAPSED_SECONDS = 10.0
WARN_ELAPSED_MIN_VISITED = 25_000

CRITICAL_VISITED_THRESHOLD = 1_500_000
CRITICAL_ELAPSED_SECONDS = 30.0
CRITICAL_ELAPSED_MIN_VISITED = 100_000


def evaluate_state_density(
    stats: Optional[Dict[str, Any]],
    elapsed_s: float,
    warned_level: int,
) -> Optional[Dict[str, Any]]:
    """Return a warning payload if search state density crosses yellow (1) or red (2) thresholds."""
    if not isinstance(stats, dict):
        return None
    visited = int(stats.get("visited") or stats.get("nodes") or 0)
    depth = int(stats.get("depth") or 0)
    if visited <= 0:
        return None

    next_level = 0
    if visited >= CRITICAL_VISITED_THRESHOLD or (
        elapsed_s >= CRITICAL_ELAPSED_SECONDS and visited >= CRITICAL_ELAPSED_MIN_VISITED
    ):
        next_level = 2
    elif visited >= WARN_VISITED_THRESHOLD or (
        elapsed_s >= WARN_ELAPSED_SECONDS and visited >= WARN_ELAPSED_MIN_VISITED
    ):
        next_level = 1

    if next_level <= warned_level:
        return None

    rate = int(visited / elapsed_s) if elapsed_s > 0.1 else visited
    depth_part = f", depth {depth}" if depth > 0 else ""
    bf_part = ""
    if depth >= 2 and visited > 1:
        b_eff = visited ** (1.0 / depth)
        bf_part = f", b≈{b_eff:.1f}"

    if next_level == 2:
        level = "critical"
        label = "STATE EXPLOSION"
        advice = "Search is heavily diverging. You can Abort anytime or let it keep running."
    else:
        level = "warn"
        label = "HIGH STATE DENSITY"
        advice = "Open search space is growing fast. Consider W-A* / Greedy if it keeps diverging."

    message = f"{label}: {visited:,} states ({rate:,}/s{depth_part}{bf_part}) — {advice}"
    return {
        "level_num": next_level,
        "level": level,
        "label": label,
        "message": message,
        "visited": visited,
        "depth": depth,
        "rate": rate,
        "elapsed_s": round(elapsed_s, 1),
    }


class JobRegistry:
    """Tracks active solver jobs so the frontend can request cooperative abort."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: Dict[str, threading.Event] = {}

    def create(self) -> tuple[str, threading.Event]:
        job_id = uuid.uuid4().hex[:12]
        ev = threading.Event()
        with self._lock:
            self._events[job_id] = ev
        return job_id, ev

    def abort(self, job_id: str) -> bool:
        with self._lock:
            ev = self._events.get(job_id)
        if ev is None:
            return False
        ev.set()
        return True

    def remove(self, job_id: str) -> None:
        with self._lock:
            self._events.pop(job_id, None)


JOBS = JobRegistry()


def run_solver_sync(
    entry: SolverEntry,
    state: Dict[str, Any],
    params: Optional[Dict[str, Any]] = None,
    max_steps: int = MAX_BUFFERED_STEPS,
) -> Dict[str, Any]:
    """Execute a solver generator synchronously and return all yielded steps."""
    params = params or {}
    t0 = time.perf_counter()
    steps: List[Dict[str, Any]] = []
    aborted = False

    def should_abort() -> bool:
        return aborted

    try:
        for step in entry.solve(state, params, should_abort):
            if step.get("type") == "progress":
                continue
            steps.append(step)
            if len(steps) >= max_steps:
                aborted = True
                break
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "ok": True,
            "slug": entry.slug,
            "steps": steps,
            "elapsed_ms": elapsed_ms,
            "truncated": aborted,
        }
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        return {
            "ok": False,
            "slug": entry.slug,
            "error": str(exc),
            "steps": steps,
            "elapsed_ms": elapsed_ms,
        }


def iter_solver_events(
    entry: SolverEntry,
    state: Dict[str, Any],
    params: Optional[Dict[str, Any]] = None,
    max_steps: int = MAX_BUFFERED_STEPS,
) -> Iterator[Dict[str, Any]]:
    """Yield SSE-ready event dicts for a solver job with cooperative cancellation."""
    params = params or {}
    job_id, abort_event = JOBS.create()
    t0 = time.perf_counter()
    yield {"event": "job", "data": {"job_id": job_id, "slug": entry.slug}}

    try:
        count = 0
        warned_level = 0
        for step in entry.solve(state, params, abort_event.is_set):
            if abort_event.is_set():
                yield {"event": "aborted", "data": {"job_id": job_id, "steps": count}}
                return
            if step.get("type") == "progress":
                yield {"event": "progress", "data": step}
                elapsed_s = time.perf_counter() - t0
                warn = evaluate_state_density(step.get("stats"), elapsed_s, warned_level)
                if warn is not None:
                    warned_level = warn["level_num"]
                    ansi = "\033[91m" if warn["level"] == "critical" else "\033[93m"
                    reset = "\033[0m"
                    print(f"{ansi}[{warn['label']}] ({entry.slug}) {warn['message']}{reset}", file=sys.stderr, flush=True)
                    yield {
                        "event": "warning",
                        "data": {k: v for k, v in warn.items() if k != "level_num"},
                    }
                continue
            yield {"event": "step", "data": step}
            count += 1
            if count >= max_steps:
                abort_event.set()
                yield {
                    "event": "warning",
                    "data": {"level": "warn", "label": "STEP LIMIT", "message": f"Step limit ({max_steps}) reached."},
                }
                break
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
        yield {"event": "done", "data": {"job_id": job_id, "steps": count, "elapsed_ms": elapsed_ms}}
    except Exception as exc:
        yield {"event": "error", "data": {"job_id": job_id, "error": str(exc)}}
    finally:
        JOBS.remove(job_id)
