// Custom interactive renderer & editor for Track Slide.
const SVG_NS = "http://www.w3.org/2000/svg";

const COLOR_INFO = {
  B: { label: "Blue", fill: "#3b82f6", ring: "#93c5fd" },
  G: { label: "Green", fill: "#22c55e", ring: "#86efac" },
  P: { label: "Purple", fill: "#a855f7", ring: "#d8b4fe" },
  O: { label: "Orange", fill: "#f97316", ring: "#fdba74" },
};
const COLOR_ORDER = ["B", "G", "P", "O"];

let editMode = "track"; // "track" | "piece" | "target" | "glide"
let activeColor = "B";
let selectedPieceIdx = -1;

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

function normEdge(x1, y1, x2, y2) {
  if (y1 < y2 || (y1 === y2 && x1 <= x2)) return [x1, y1, x2, y2];
  return [x2, y2, x1, y1];
}

function edgeKey(x1, y1, x2, y2) {
  const [ax, ay, bx, by] = normEdge(x1, y1, x2, y2);
  return `${ax},${ay}-${bx},${by}`;
}

function cloneState(s) {
  return {
    width: s.width || 8,
    height: s.height || 6,
    edges: (s.edges || []).map((e) => normEdge(e[0], e[1], e[2], e[3])),
    targets: (s.targets || []).map((t) => ({ x: t.x, y: t.y, color: t.color })),
    pieces: (s.pieces || []).map((p) => ({ x: p.x, y: p.y, color: p.color })),
    matched: s.matched || 0,
    total_targets: s.total_targets || (s.targets || []).length,
  };
}

function computeMatched(state) {
  const tmap = new Map(state.targets.map((t) => [`${t.x},${t.y}`, t.color]));
  let m = 0;
  for (const p of state.pieces) {
    if (tmap.get(`${p.x},${p.y}`) === p.color) m++;
  }
  state.matched = m;
  state.total_targets = state.targets.length;
}

function glidePiece(state, idx, dx, dy) {
  const edgeSet = new Set(state.edges.map((e) => edgeKey(e[0], e[1], e[2], e[3])));
  const occ = new Set();
  state.pieces.forEach((p, i) => {
    if (i !== idx) occ.add(`${p.x},${p.y}`);
  });
  let cx = state.pieces[idx].x;
  let cy = state.pieces[idx].y;
  let moved = false;
  while (true) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= state.width || ny >= state.height) break;
    if (!edgeSet.has(edgeKey(cx, cy, nx, ny))) break;
    if (occ.has(`${nx},${ny}`)) break;
    cx = nx;
    cy = ny;
    moved = true;
  }
  if (moved) {
    state.pieces[idx].x = cx;
    state.pieces[idx].y = cy;
    computeMatched(state);
  }
  return moved;
}

export function render(
  stage,
  solver,
  renderState,
  highlights,
  editable,
  onEdit,
  setSolveAllowed = null,
  transition = null,
  panelTools = null
) {
  stage.innerHTML = "";
  if (panelTools) panelTools.innerHTML = "";

  const state = cloneState(renderState || solver?.initial_state || {
    width: 8,
    height: 6,
    edges: [],
    targets: [],
    pieces: [],
  });
  computeMatched(state);

  const w = state.width;
  const h = state.height;
  const edgeSet = new Set(state.edges.map((e) => edgeKey(e[0], e[1], e[2], e[3])));
  const targetMap = new Map(state.targets.map((t) => [`${t.x},${t.y}`, t]));
  const pieceMap = new Map();
  state.pieces.forEach((p, i) => pieceMap.set(`${p.x},${p.y}`, { piece: p, idx: i }));

  // Piece/target counts
  const counts = {};
  for (const c of COLOR_ORDER) counts[c] = { p: 0, t: 0 };
  for (const p of state.pieces) counts[p.color].p++;
  for (const t of state.targets) counts[t.color].t++;
  const enoughPieces = COLOR_ORDER.every((c) => counts[c].p >= counts[c].t);
  if (setSolveAllowed) setSolveAllowed(state.targets.length > 0 && state.pieces.length > 0 && enoughPieces);

  const wrapper = document.createElement("div");
  wrapper.style.display = "flex";
  wrapper.style.flexDirection = "column";
  wrapper.style.alignItems = "center";
  wrapper.style.gap = "10px";
  wrapper.style.width = "100%";

  // Top status bar
  const statusBar = document.createElement("div");
  statusBar.style.display = "flex";
  statusBar.style.flexWrap = "wrap";
  statusBar.style.alignItems = "center";
  statusBar.style.justifyContent = "center";
  statusBar.style.gap = "8px";
  statusBar.style.fontSize = "12px";

  const matchBadge = document.createElement("span");
  matchBadge.textContent = `Matched: ${state.matched} / ${state.total_targets}`;
  matchBadge.style.padding = "4px 10px";
  matchBadge.style.borderRadius = "999px";
  matchBadge.style.fontWeight = "700";
  matchBadge.style.border = "1px solid var(--border-color, rgba(255,255,255,0.2))";
  matchBadge.style.background = state.total_targets > 0 && state.matched === state.total_targets
    ? "var(--accent-secondary, #22c55e)"
    : "var(--bg-panel, #1e293b)";
  matchBadge.style.color = state.total_targets > 0 && state.matched === state.total_targets
    ? "#0b1120"
    : "var(--text-main, #e2e8f0)";
  statusBar.appendChild(matchBadge);

  for (const c of COLOR_ORDER) {
    const chip = document.createElement("span");
    chip.style.display = "inline-flex";
    chip.style.alignItems = "center";
    chip.style.gap = "4px";
    chip.style.padding = "2px 8px";
    chip.style.borderRadius = "999px";
    chip.style.background = "var(--bg-panel, #1e293b)";
    chip.style.border = counts[c].p < counts[c].t
      ? "1px solid var(--accent-hot, #f59e0b)"
      : "1px solid var(--border-color, rgba(255,255,255,0.12))";
    chip.innerHTML = `<span style="width:9px;height:9px;border-radius:50%;background:${COLOR_INFO[c].fill};display:inline-block;"></span>${counts[c].p}/${counts[c].t}`;
    chip.title = `${COLOR_INFO[c].label}: ${counts[c].p} pieces / ${counts[c].t} targets`;
    statusBar.appendChild(chip);
  }
  wrapper.appendChild(statusBar);

  // Interactive edit toolbar
  if (editable) {
    const bar = document.createElement("div");
    bar.style.display = "flex";
    bar.style.flexWrap = "wrap";
    bar.style.alignItems = "center";
    bar.style.justifyContent = "center";
    bar.style.gap = "6px";

    const rerender = () => render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, null, panelTools);

    for (const m of [
      { id: "track", label: "Tracks" },
      { id: "piece", label: "Piece" },
      { id: "target", label: "Target" },
      { id: "glide", label: "Test Glide" },
    ]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = m.label;
      btn.className = editMode === m.id ? "btn active" : "btn";
      btn.style.padding = "4px 10px";
      btn.style.fontSize = "12px";
      btn.addEventListener("click", () => {
        editMode = m.id;
        selectedPieceIdx = -1;
        rerender();
      });
      bar.appendChild(btn);
    }

    if (editMode === "piece" || editMode === "target") {
      for (const c of COLOR_ORDER) {
        const cb = document.createElement("button");
        cb.type = "button";
        cb.textContent = COLOR_INFO[c].label;
        cb.style.padding = "4px 8px";
        cb.style.fontSize = "11px";
        cb.style.borderRadius = "6px";
        cb.style.cursor = "pointer";
        cb.style.background = COLOR_INFO[c].fill;
        cb.style.color = "#0b1120";
        cb.style.fontWeight = "700";
        cb.style.border = activeColor === c ? "2px solid #fff" : "2px solid transparent";
        cb.addEventListener("click", () => {
          activeColor = c;
          rerender();
        });
        bar.appendChild(cb);
      }
    }

    // Quick utility buttons
    const utilBar = document.createElement("div");
    utilBar.style.display = "flex";
    utilBar.style.flexWrap = "wrap";
    utilBar.style.gap = "6px";
    utilBar.style.justifyContent = "center";

    const addUtil = (label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn";
      b.textContent = label;
      b.style.padding = "3px 9px";
      b.style.fontSize = "11px";
      b.addEventListener("click", fn);
      utilBar.appendChild(b);
    };

    addUtil("Connect All", () => {
      const all = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (x + 1 < w) all.push([x, y, x + 1, y]);
          if (y + 1 < h) all.push([x, y, x, y + 1]);
        }
      }
      state.edges = all;
      if (onEdit) onEdit(state);
    });
    addUtil("Clear Tracks", () => {
      state.edges = [];
      if (onEdit) onEdit(state);
    });
    addUtil("Clear Pieces/Targets", () => {
      state.pieces = [];
      state.targets = [];
      selectedPieceIdx = -1;
      computeMatched(state);
      if (onEdit) onEdit(state);
    });
    addUtil("Copy JSON", async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify({
          width: state.width,
          height: state.height,
          edges: state.edges,
          targets: state.targets,
          pieces: state.pieces,
        }));
      } catch {
        // Fallback prompt
        window.prompt("Copy Track Slide JSON:", JSON.stringify({
          width: state.width,
          height: state.height,
          edges: state.edges,
          targets: state.targets,
          pieces: state.pieces,
        }));
      }
    });

    wrapper.appendChild(bar);
    wrapper.appendChild(utilBar);
  }

  // Geometry
  const cellSize = Math.max(46, Math.min(72, Math.floor(680 / Math.max(w, h, 1))));
  const padL = 28;
  const padT = 26;
  const padR = 18;
  const padB = 18;
  const svgW = padL + w * cellSize + padR;
  const svgH = padT + h * cellSize + padB;
  const centerX = (x) => padL + x * cellSize + cellSize / 2;
  const centerY = (y) => padT + y * cellSize + cellSize / 2;

  const svg = el("svg", {
    viewBox: `0 0 ${svgW} ${svgH}`,
    width: svgW,
    height: svgH,
    style: "max-width:100%; height:auto; user-select:none;",
  });

  // Coordinate labels
  for (let x = 0; x < w; x++) {
    const t = el("text", {
      x: centerX(x),
      y: padT - 9,
      "text-anchor": "middle",
      "font-size": 11,
      fill: "var(--text-muted, #94a3b8)",
    }, svg);
    t.textContent = String(x);
  }
  for (let y = 0; y < h; y++) {
    const t = el("text", {
      x: padL - 10,
      y: centerY(y) + 4,
      "text-anchor": "end",
      "font-size": 11,
      fill: "var(--text-muted, #94a3b8)",
    }, svg);
    t.textContent = String(y);
  }

  // Board frame
  el("rect", {
    x: padL - 4,
    y: padT - 4,
    width: w * cellSize + 8,
    height: h * cellSize + 8,
    rx: 10,
    fill: "var(--bg-main, #0f172a)",
    stroke: "var(--border-color, #334155)",
    "stroke-width": 2,
  }, svg);

  // Draw active track grooves FIRST (under cells/pieces)
  for (const [x1, y1, x2, y2] of state.edges) {
    el("line", {
      x1: centerX(x1),
      y1: centerY(y1),
      x2: centerX(x2),
      y2: centerY(y2),
      stroke: "var(--accent-primary, #38bdf8)",
      "stroke-width": 12,
      "stroke-linecap": "round",
      "stroke-opacity": "0.28",
    }, svg);
    el("line", {
      x1: centerX(x1),
      y1: centerY(y1),
      x2: centerX(x2),
      y2: centerY(y2),
      stroke: "#0b1120",
      "stroke-width": 6,
      "stroke-linecap": "round",
    }, svg);
  }

  // Draw clickable edge toggles (especially clear in "track" mode)
  const toggleEdge = (x1, y1, x2, y2) => {
    const k = edgeKey(x1, y1, x2, y2);
    const idx = state.edges.findIndex((e) => edgeKey(e[0], e[1], e[2], e[3]) === k);
    if (idx >= 0) state.edges.splice(idx, 1);
    else state.edges.push(normEdge(x1, y1, x2, y2));
    if (onEdit) onEdit(state);
  };

  if (editable && editMode === "track") {
    const addEdgeHit = (x1, y1, x2, y2) => {
      const active = edgeSet.has(edgeKey(x1, y1, x2, y2));
      const mx = (centerX(x1) + centerX(x2)) / 2;
      const my = (centerY(y1) + centerY(y2)) / 2;
      const isHoriz = y1 === y2;
      const hit = el("rect", {
        x: mx - (isHoriz ? 10 : cellSize * 0.24),
        y: my - (isHoriz ? cellSize * 0.24 : 10),
        width: isHoriz ? 20 : cellSize * 0.48,
        height: isHoriz ? cellSize * 0.48 : 20,
        rx: 4,
        fill: active ? "var(--accent-primary, #38bdf8)" : "rgba(148,163,184,0.16)",
        "fill-opacity": active ? "0.45" : "0.6",
        stroke: active ? "var(--accent-primary, #38bdf8)" : "rgba(148,163,184,0.35)",
        "stroke-dasharray": active ? "" : "2 2",
        "stroke-width": 1,
        style: "cursor:pointer;",
      }, svg);
      hit.addEventListener("click", (ev) => {
        ev.stopPropagation();
        toggleEdge(x1, y1, x2, y2);
      });
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x + 1 < w) addEdgeHit(x, y, x + 1, y);
        if (y + 1 < h) addEdgeHit(x, y, x, y + 1);
      }
    }
  }

  // Cell hubs & target rings
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = `${x},${y}`;
      const cx = centerX(x);
      const cy = centerY(y);
      const target = targetMap.get(k);
      const hasAnyEdge =
        edgeSet.has(edgeKey(x, y, x + 1, y)) ||
        edgeSet.has(edgeKey(x, y, x - 1, y)) ||
        edgeSet.has(edgeKey(x, y, x, y + 1)) ||
        edgeSet.has(edgeKey(x, y, x, y - 1));

      const hub = el("circle", {
        cx,
        cy,
        r: target ? cellSize * 0.34 : (hasAnyEdge ? 9 : 6),
        fill: target
          ? COLOR_INFO[target.color].fill
          : (hasAnyEdge ? "#0b1120" : "var(--bg-panel, #1e293b)"),
        "fill-opacity": target ? "0.22" : "1",
        stroke: target
          ? COLOR_INFO[target.color].ring
          : (hasAnyEdge ? "rgba(56,189,248,0.45)" : "rgba(148,163,184,0.25)"),
        "stroke-width": target ? 2.5 : 1.5,
        "stroke-dasharray": target ? "4 2" : "",
        style: editable && editMode !== "track" ? "cursor:pointer;" : "",
      }, svg);

      if (editable && editMode !== "track") {
        // Larger invisible click target for easy editing
        const hit = el("rect", {
          x: padL + x * cellSize + 4,
          y: padT + y * cellSize + 4,
          width: cellSize - 8,
          height: cellSize - 8,
          fill: "transparent",
          style: "cursor:pointer;",
        }, svg);
        hit.addEventListener("click", () => {
          if (editMode === "target") {
            const idx = state.targets.findIndex((t) => t.x === x && t.y === y);
            if (idx >= 0) {
              if (state.targets[idx].color === activeColor) state.targets.splice(idx, 1);
              else state.targets[idx].color = activeColor;
            } else {
              state.targets.push({ x, y, color: activeColor });
            }
            computeMatched(state);
            if (onEdit) onEdit(state);
          } else if (editMode === "piece") {
            const idx = state.pieces.findIndex((p) => p.x === x && p.y === y);
            if (idx >= 0) {
              if (state.pieces[idx].color === activeColor) state.pieces.splice(idx, 1);
              else state.pieces[idx].color = activeColor;
            } else {
              state.pieces.push({ x, y, color: activeColor });
            }
            computeMatched(state);
            if (onEdit) onEdit(state);
          } else if (editMode === "glide" && selectedPieceIdx >= 0) {
            const sp = state.pieces[selectedPieceIdx];
            const dx = x - sp.x;
            const dy = y - sp.y;
            if (Math.abs(dx) > Math.abs(dy) && dx !== 0) {
              if (glidePiece(state, selectedPieceIdx, Math.sign(dx), 0) && onEdit) onEdit(state);
            } else if (dy !== 0) {
              if (glidePiece(state, selectedPieceIdx, 0, Math.sign(dy)) && onEdit) onEdit(state);
            }
          }
        });
      }
    }
  }

  // Playback move trail arrow
  if (highlights?.from && highlights?.to) {
    el("line", {
      x1: centerX(highlights.from[0]),
      y1: centerY(highlights.from[1]),
      x2: centerX(highlights.to[0]),
      y2: centerY(highlights.to[1]),
      stroke: "var(--accent-hot, #f59e0b)",
      "stroke-width": 4,
      "stroke-dasharray": "5 4",
      "stroke-linecap": "round",
      "pointer-events": "none",
    }, svg);
  }

  // Pieces
  const movedIdx = highlights?.moved_piece ?? -1;
  state.pieces.forEach((p, idx) => {
    const cx = centerX(p.x);
    const cy = centerY(p.y);
    const info = COLOR_INFO[p.color];
    const t = targetMap.get(`${p.x},${p.y}`);
    const isMatched = t && t.color === p.color;
    const isSel = editable && editMode === "glide" && idx === selectedPieceIdx;
    const isMoved = idx === movedIdx;

    const g = el("g", {
      style: editable && (editMode === "piece" || editMode === "glide") ? "cursor:pointer;" : "",
    }, svg);

    el("circle", {
      cx,
      cy,
      r: cellSize * 0.25,
      fill: info.fill,
      stroke: isSel
        ? "var(--accent-hot, #f59e0b)"
        : isMoved
          ? "#ffffff"
          : (isMatched ? "#ffffff" : info.ring),
      "stroke-width": isSel || isMoved || isMatched ? 3 : 1.5,
    }, g);

    const lbl = el("text", {
      x: cx,
      y: cy + 4,
      "text-anchor": "middle",
      "font-size": 12,
      "font-weight": "800",
      fill: "#0b1120",
      "pointer-events": "none",
    }, g);
    lbl.textContent = p.color;

    if (editable && editMode === "glide") {
      g.addEventListener("click", (ev) => {
        ev.stopPropagation();
        selectedPieceIdx = selectedPieceIdx === idx ? -1 : idx;
        render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, null, panelTools);
      });
    } else if (editable && editMode === "piece") {
      g.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (p.color === activeColor) state.pieces.splice(idx, 1);
        else p.color = activeColor;
        computeMatched(state);
        if (onEdit) onEdit(state);
      });
    }
  });

  wrapper.appendChild(svg);

  if (editable && editMode === "track") {
    const hint = document.createElement("div");
    hint.style.fontSize = "11px";
    hint.style.opacity = "0.75";
    hint.textContent = "Click any gap between cells to connect/disconnect a slot track. Switch to Piece or Target to place colored tokens.";
    wrapper.appendChild(hint);
  } else if (editable && editMode === "glide") {
    const hint = document.createElement("div");
    hint.style.fontSize = "11px";
    hint.style.opacity = "0.75";
    hint.textContent = "Click a piece to select it, then click a direction on the board to glide it along the tracks.";
    wrapper.appendChild(hint);
  }

  stage.appendChild(wrapper);
}
