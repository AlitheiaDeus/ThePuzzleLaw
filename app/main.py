"""Local FastAPI server for The Puzzle Law v2."""

from __future__ import annotations

import argparse
import json
import socket
import threading
import webbrowser
from pathlib import Path
from typing import Any, Dict

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .registry import discover_solvers, list_solver_metadata
from .runner import JOBS, iter_solver_events, run_solver_sync

WEB_DIR = Path(__file__).resolve().parent.parent / "web"
FAVORITES_FILE = Path(__file__).resolve().parent.parent / ".favorites.json"
PREFS_FILE = Path(__file__).resolve().parent.parent / ".prefs.json"

app = FastAPI(title="The Puzzle Law", version="2.0.0")


class SolveRequest(BaseModel):
    state: Dict[str, Any] = Field(default_factory=dict)
    params: Dict[str, Any] = Field(default_factory=dict)


class FavoritesRequest(BaseModel):
    favorites: list[str] = Field(default_factory=list)


class PrefsRequest(BaseModel):
    theme: str = "chalk"


def _read_favorites() -> list[str]:
    try:
        if not FAVORITES_FILE.exists():
            return []
        data = json.loads(FAVORITES_FILE.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return sorted({str(x) for x in data if isinstance(x, str)})
    except Exception:
        pass
    return []


def _write_favorites(items: list[str]) -> list[str]:
    cleaned = sorted({str(x) for x in items if isinstance(x, str)})
    FAVORITES_FILE.write_text(json.dumps(cleaned, indent=2), encoding="utf-8")
    return cleaned


def _read_prefs() -> Dict[str, Any]:
    try:
        if not PREFS_FILE.exists():
            return {"theme": "chalk"}
        data = json.loads(PREFS_FILE.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {"theme": str(data.get("theme") or "chalk")}
    except Exception:
        pass
    return {"theme": "chalk"}


def _write_prefs(theme: str) -> Dict[str, Any]:
    cleaned = {"theme": str(theme or "chalk").strip() or "chalk"}
    PREFS_FILE.write_text(json.dumps(cleaned, indent=2), encoding="utf-8")
    return cleaned


APP_LAUNCH_THEME = "chalk"


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "version": "2.0.0", "solvers": len(discover_solvers()), "theme": APP_LAUNCH_THEME}


@app.get("/api/solvers")
def get_solvers() -> Dict[str, Any]:
    return {"solvers": list_solver_metadata()}


@app.get("/api/favorites")
def get_favorites() -> Dict[str, Any]:
    return {"favorites": _read_favorites()}


@app.put("/api/favorites")
def put_favorites(req: FavoritesRequest) -> Dict[str, Any]:
    return {"favorites": _write_favorites(req.favorites)}


@app.get("/api/prefs")
def get_prefs() -> Dict[str, Any]:
    return _read_prefs()


@app.put("/api/prefs")
def put_prefs(req: PrefsRequest) -> Dict[str, Any]:
    return _write_prefs(req.theme)


@app.post("/api/solve/{slug}")
def solve_sync(slug: str, req: SolveRequest) -> Dict[str, Any]:
    solvers = discover_solvers()
    entry = solvers.get(slug)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"Unknown solver '{slug}'")
    return run_solver_sync(entry, req.state, req.params)


@app.post("/api/solve/{slug}/stream")
def solve_stream(slug: str, req: SolveRequest) -> StreamingResponse:
    solvers = discover_solvers()
    entry = solvers.get(slug)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"Unknown solver '{slug}'")

    def event_generator():
        for item in iter_solver_events(entry, req.state, req.params):
            payload = json.dumps(item["data"])
            yield f"event: {item['event']}\ndata: {payload}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.post("/api/abort/{job_id}")
def abort_job(job_id: str) -> Dict[str, Any]:
    aborted = JOBS.abort(job_id)
    return {"job_id": job_id, "aborted": aborted}


@app.get("/")
def serve_index() -> FileResponse:
    index_path = WEB_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="web/index.html not found")
    return FileResponse(index_path)


@app.get("/favicon.ico", include_in_schema=False)
def serve_favicon() -> FileResponse:
    icon_path = WEB_DIR / "favicon.svg"
    if not icon_path.exists():
        raise HTTPException(status_code=404, detail="web/favicon.svg not found")
    return FileResponse(icon_path, media_type="image/svg+xml")


@app.middleware("http")
async def disable_static_cache(request, call_next):
    response = await call_next(request)
    path = request.url.path.lower()
    if path == "/" or path.endswith((".js", ".css", ".html")):
        response.headers["Cache-Control"] = "no-store, max-age=0"
    return response


if WEB_DIR.exists():
    app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="web")


def main() -> None:
    global APP_LAUNCH_THEME
    parser = argparse.ArgumentParser(description="Launch The Puzzle Law local web hub.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=0, help="Bind port (default: 0, auto-assign free port)")
    parser.add_argument(
        "--theme",
        default=None,
        choices=["chalk", "plum", "slate", "forge", "ramapillar"],
        help="Optional UI theme override (defaults to saved .prefs.json theme)",
    )
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open browser")
    args = parser.parse_args()

    port = args.port
    if port == 0:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind((args.host, 0))
            port = s.getsockname()[1]

    APP_LAUNCH_THEME = args.theme or _read_prefs().get("theme", "chalk")
    url = f"http://{args.host}:{port}/?theme={args.theme}" if args.theme else f"http://{args.host}:{port}/"
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    uvicorn.run(app, host=args.host, port=port, log_level="info")


if __name__ == "__main__":
    main()
