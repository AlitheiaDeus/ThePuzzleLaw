// Custom interactive renderer & editor for Conduit Slide.
const SVG_NS = "http://www.w3.org/2000/svg";

let editTool = "slide"; // "slide" | "kind" | "source" | "output"
let selectedBlockIdx = -1;

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

function cloneState(s) {
  return {
    width: s.width || 10,
    height: s.height || 4,
    sources: (s.sources || []).map((c) => [c[0], c[1]]),
    outputs: (s.outputs || []).map((c) => [c[0], c[1]]),
    blocks: (s.blocks || []).map((b) => ({
      w: b.w,
      h: b.h,
      x: b.x,
      y: b.y,
      kind: b.kind || "N",
    })),
    powered: (s.powered || []).map((c) => [c[0], c[1]]),
    powered_outputs: (s.powered_outputs || []).map((c) => [c[0], c[1]]),
  };
}

function computePowered(state) {
  const w = state.width;
  const h = state.height;
  const cond = new Set();
  const diag = new Map();

  for (const b of state.blocks) {
    if (b.kind === "N") continue;
    if (b.kind === "P") {
      for (let dy = 0; dy < b.h; dy++) {
        for (let dx = 0; dx < b.w; dx++) {
          cond.add(`${b.x + dx},${b.y + dy}`);
        }
      }
    } else if (b.kind === "D") {
      const k1 = `${b.x},${b.y}`;
      const k2 = `${b.x + b.w - 1},${b.y + b.h - 1}`;
      cond.add(k1);
      cond.add(k2);
      if (k1 !== k2) {
        if (!diag.has(k1)) diag.set(k1, []);
        if (!diag.has(k2)) diag.set(k2, []);
        diag.get(k1).push(k2);
        diag.get(k2).push(k1);
      }
    }
  }

  const powered = new Set();
  const queue = [];
  for (const [sx, sy] of state.sources) {
    const k = `${sx},${sy}`;
    if (cond.has(k) && !powered.has(k)) {
      powered.add(k);
      queue.push([sx, sy]);
    }
  }
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (queue.length > 0) {
    const [cx, cy] = queue.shift();
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nk = `${nx},${ny}`;
      if (cond.has(nk) && !powered.has(nk)) {
        powered.add(nk);
        queue.push([nx, ny]);
      }
    }
    const links = diag.get(`${cx},${cy}`) || [];
    for (const lk of links) {
      if (!powered.has(lk)) {
        powered.add(lk);
        const [lx, ly] = lk.split(",").map(Number);
        queue.push([lx, ly]);
      }
    }
  }
  state.powered = Array.from(powered).map((k) => k.split(",").map(Number));
  state.powered_outputs = state.outputs.filter(([ox, oy]) => powered.has(`${ox},${oy}`));
}

function canSlideTo(state, blockIdx, nx, ny) {
  const b = state.blocks[blockIdx];
  if (nx < 0 || ny < 0 || nx + b.w > state.width || ny + b.h > state.height) return false;
  // Must move straight orthogonally without crossing other blocks.
  const dx = nx - b.x;
  const dy = ny - b.y;
  if (dx !== 0 && dy !== 0) return false;
  if (dx === 0 && dy === 0) return false;

  const occ = new Set();
  for (let i = 0; i < state.blocks.length; i++) {
    if (i === blockIdx) continue;
    const o = state.blocks[i];
    for (let oy = 0; oy < o.h; oy++) {
      for (let ox = 0; ox < o.w; ox++) {
        occ.add(`${o.x + ox},${o.y + oy}`);
      }
    }
  }
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  for (let s = 1; s <= steps; s++) {
    const cx = b.x + sx * s;
    const cy = b.y + sy * s;
    for (let by = 0; by < b.h; by++) {
      for (let bx = 0; bx < b.w; bx++) {
        if (occ.has(`${cx + bx},${cy + by}`)) return false;
      }
    }
  }
  return true;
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
    width: 10,
    height: 4,
    sources: [[0, 1], [0, 2]],
    outputs: [[3, 0], [9, 1], [6, 3]],
    blocks: [],
  });
  computePowered(state);
  if (setSolveAllowed) setSolveAllowed(state.blocks.length > 0 && state.outputs.length > 0 && state.sources.length > 0);

  const w = state.width;
  const h = state.height;
  const poweredSet = new Set(state.powered.map(([x, y]) => `${x},${y}`));
  const sourceSet = new Set(state.sources.map(([x, y]) => `${x},${y}`));
  const outputSet = new Set(state.outputs.map(([x, y]) => `${x},${y}`));
  const movedIdx = highlights?.moved_block ?? -1;

  const wrapper = document.createElement("div");
  wrapper.style.display = "flex";
  wrapper.style.flexDirection = "column";
  wrapper.style.alignItems = "center";
  wrapper.style.gap = "10px";
  wrapper.style.width = "100%";

  // Status + edit toolbar
  const bar = document.createElement("div");
  bar.style.display = "flex";
  bar.style.flexWrap = "wrap";
  bar.style.alignItems = "center";
  bar.style.justifyContent = "center";
  bar.style.gap = "8px";
  bar.style.fontSize = "13px";

  const badge = document.createElement("span");
  badge.textContent = `Powered Outputs: ${state.powered_outputs.length} / ${state.outputs.length}`;
  badge.style.padding = "4px 10px";
  badge.style.borderRadius = "999px";
  badge.style.fontWeight = "600";
  badge.style.border = "1px solid var(--border-color, rgba(255,255,255,0.2))";
  badge.style.background = state.powered_outputs.length === state.outputs.length
    ? "var(--accent-secondary, #22c55e)"
    : "var(--bg-panel, #1e293b)";
  badge.style.color = state.powered_outputs.length === state.outputs.length
    ? "#0b1120"
    : "var(--text-main, #e2e8f0)";
  bar.appendChild(badge);

  if (editable) {
    const tools = [
      { id: "slide", label: "Slide" },
      { id: "kind", label: "Cycle N/P/D" },
      { id: "source", label: "Toggle Source" },
      { id: "output", label: "Toggle Output" },
    ];
    for (const t of tools) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = t.label;
      btn.className = editTool === t.id ? "btn active" : "btn";
      btn.style.padding = "4px 10px";
      btn.style.fontSize = "12px";
      btn.addEventListener("click", () => {
        editTool = t.id;
        selectedBlockIdx = -1;
        render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, null, panelTools);
      });
      bar.appendChild(btn);
    }
  }
  wrapper.appendChild(bar);

  // Legend
  const legend = document.createElement("div");
  legend.style.display = "flex";
  legend.style.gap = "14px";
  legend.style.fontSize = "11px";
  legend.style.opacity = "0.85";
  legend.innerHTML = [
    `<span><strong>N</strong> solid</span>`,
    `<span><strong>P</strong> full conduit</span>`,
    `<span><strong>D</strong> diagonal corners</span>`,
    `<span><strong>S</strong> source</span>`,
    `<span><strong>O</strong> output</span>`,
  ].join("");
  wrapper.appendChild(legend);

  // SVG sizing
  const cellSize = Math.max(44, Math.min(72, Math.floor(740 / Math.max(w, 1))));
  const padL = 28;
  const padT = 26;
  const padR = 16;
  const padB = 16;
  const svgW = padL + w * cellSize + padR;
  const svgH = padT + h * cellSize + padB;

  const svg = el("svg", {
    viewBox: `0 0 ${svgW} ${svgH}`,
    width: svgW,
    height: svgH,
    style: "max-width:100%; height:auto; user-select:none;",
  });

  // Coordinate labels
  for (let x = 0; x < w; x++) {
    const t = el("text", {
      x: padL + x * cellSize + cellSize / 2,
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
      y: padT + y * cellSize + cellSize / 2 + 4,
      "text-anchor": "end",
      "font-size": 11,
      fill: "var(--text-muted, #94a3b8)",
    }, svg);
    t.textContent = String(y);
  }

  // Board frame
  el("rect", {
    x: padL - 2,
    y: padT - 2,
    width: w * cellSize + 4,
    height: h * cellSize + 4,
    rx: 8,
    fill: "var(--bg-main, #0f172a)",
    stroke: "var(--border-color, #334155)",
    "stroke-width": 2,
  }, svg);

  // Empty grid cells (also click targets for slide/source/output)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = `${x},${y}`;
      const r = el("rect", {
        x: padL + x * cellSize + 2,
        y: padT + y * cellSize + 2,
        width: cellSize - 4,
        height: cellSize - 4,
        rx: 5,
        fill: "var(--bg-panel, #1e293b)",
        "fill-opacity": "0.55",
        stroke: sourceSet.has(k)
          ? "var(--accent-hot, #f59e0b)"
          : outputSet.has(k)
            ? (poweredSet.has(k) ? "var(--accent-secondary, #22c55e)" : "var(--accent-primary, #38bdf8)")
            : "var(--border-color, rgba(148,163,184,0.2))",
        "stroke-width": sourceSet.has(k) || outputSet.has(k) ? 2 : 1,
        style: editable ? "cursor:pointer;" : "",
      }, svg);

      if (editable) {
        r.addEventListener("click", () => {
          if (editTool === "source") {
            const idx = state.sources.findIndex(([sx, sy]) => sx === x && sy === y);
            if (idx >= 0) state.sources.splice(idx, 1);
            else state.sources.push([x, y]);
            computePowered(state);
            if (onEdit) onEdit(state);
          } else if (editTool === "output") {
            const idx = state.outputs.findIndex(([ox, oy]) => ox === x && oy === y);
            if (idx >= 0) state.outputs.splice(idx, 1);
            else state.outputs.push([x, y]);
            computePowered(state);
            if (onEdit) onEdit(state);
          } else if (editTool === "slide" && selectedBlockIdx >= 0) {
            const b = state.blocks[selectedBlockIdx];
            const candidates = [
              [x, y],
              [x - b.w + 1, y],
              [x, y - b.h + 1],
              [x - b.w + 1, y - b.h + 1],
            ];
            for (const [nx, ny] of candidates) {
              if (canSlideTo(state, selectedBlockIdx, nx, ny)) {
                b.x = nx;
                b.y = ny;
                selectedBlockIdx = -1;
                computePowered(state);
                if (onEdit) onEdit(state);
                return;
              }
            }
          }
        });
      }
    }
  }

  // Blocks
  state.blocks.forEach((b, idx) => {
    const gx = padL + b.x * cellSize + 3;
    const gy = padT + b.y * cellSize + 3;
    const gw = b.w * cellSize - 6;
    const gh = b.h * cellSize - 6;
    const isMoved = idx === movedIdx;
    const isSel = editable && idx === selectedBlockIdx;

    const g = el("g", {
      style: editable ? "cursor:pointer;" : "",
    }, svg);

    const anyPowered = (() => {
      if (b.kind === "N") return false;
      if (b.kind === "P") {
        for (let dy = 0; dy < b.h; dy++) {
          for (let dx = 0; dx < b.w; dx++) {
            if (poweredSet.has(`${b.x + dx},${b.y + dy}`)) return true;
          }
        }
        return false;
      }
      return poweredSet.has(`${b.x},${b.y}`) || poweredSet.has(`${b.x + b.w - 1},${b.y + b.h - 1}`);
    })();

    const baseFill = b.kind === "N"
      ? "#334155"
      : b.kind === "P"
        ? (anyPowered ? "#0f766e" : "#1e3a5f")
        : "#2b3548";
    const strokeCol = isSel
      ? "var(--accent-hot, #f59e0b)"
      : isMoved
        ? "var(--accent-primary, #38bdf8)"
        : (anyPowered ? "var(--accent-secondary, #22c55e)" : "rgba(226,232,240,0.35)");

    el("rect", {
      x: gx,
      y: gy,
      width: gw,
      height: gh,
      rx: 7,
      fill: baseFill,
      stroke: strokeCol,
      "stroke-width": isSel || isMoved ? 3 : 1.5,
    }, g);

    if (b.kind === "P") {
      // Full conduit sheen
      el("rect", {
        x: gx + 5,
        y: gy + 5,
        width: gw - 10,
        height: gh - 10,
        rx: 4,
        fill: anyPowered ? "var(--accent-secondary, #22c55e)" : "var(--accent-primary, #38bdf8)",
        "fill-opacity": anyPowered ? "0.42" : "0.18",
        stroke: anyPowered ? "#4ade80" : "rgba(125,211,252,0.55)",
        "stroke-width": 1.2,
      }, g);
    } else if (b.kind === "D") {
      // Diagonal corner conduit pads + internal wire
      const c1x = padL + b.x * cellSize + cellSize / 2;
      const c1y = padT + b.y * cellSize + cellSize / 2;
      const c2x = padL + (b.x + b.w - 1) * cellSize + cellSize / 2;
      const c2y = padT + (b.y + b.h - 1) * cellSize + cellSize / 2;
      const wireCol = anyPowered ? "#4ade80" : "#38bdf8";
      el("line", {
        x1: c1x,
        y1: c1y,
        x2: c2x,
        y2: c2y,
        stroke: wireCol,
        "stroke-width": anyPowered ? 5 : 3.5,
        "stroke-linecap": "round",
        "stroke-opacity": anyPowered ? "0.95" : "0.65",
      }, g);
      for (const [px, py] of [[c1x, c1y], [c2x, c2y]]) {
        el("circle", {
          cx: px,
          cy: py,
          r: Math.max(8, cellSize * 0.2),
          fill: wireCol,
          "fill-opacity": anyPowered ? "0.85" : "0.35",
          stroke: wireCol,
          "stroke-width": 1.5,
        }, g);
      }
    }

    // Kind label in center
    const label = el("text", {
      x: gx + gw / 2,
      y: gy + gh / 2 + 4,
      "text-anchor": "middle",
      "font-size": 12,
      "font-weight": "700",
      fill: anyPowered ? "#ecfdf5" : "#e2e8f0",
      "pointer-events": "none",
    }, g);
    label.textContent = b.kind;

    if (editable) {
      g.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (editTool === "kind") {
          const order = ["N", "P", "D"];
          b.kind = order[(order.indexOf(b.kind) + 1) % order.length];
          computePowered(state);
          if (onEdit) onEdit(state);
        } else if (editTool === "slide") {
          selectedBlockIdx = selectedBlockIdx === idx ? -1 : idx;
          render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, null, panelTools);
        }
      });
    }
  });

  // Overlay Source & Output badges so they stay visible above blocks
  for (const [sx, sy] of state.sources) {
    const cx = padL + sx * cellSize + 12;
    const cy = padT + sy * cellSize + 12;
    el("circle", {
      cx,
      cy,
      r: 8,
      fill: "var(--accent-hot, #f59e0b)",
      stroke: "#0f172a",
      "stroke-width": 1.5,
      "pointer-events": "none",
    }, svg);
    const t = el("text", {
      x: cx,
      y: cy + 3.5,
      "text-anchor": "middle",
      "font-size": 9,
      "font-weight": "800",
      fill: "#0f172a",
      "pointer-events": "none",
    }, svg);
    t.textContent = "S";
  }

  for (const [ox, oy] of state.outputs) {
    const on = poweredSet.has(`${ox},${oy}`);
    const cx = padL + (ox + 1) * cellSize - 12;
    const cy = padT + oy * cellSize + 12;
    el("circle", {
      cx,
      cy,
      r: 8.5,
      fill: on ? "var(--accent-secondary, #22c55e)" : "var(--accent-primary, #38bdf8)",
      stroke: "#0f172a",
      "stroke-width": 1.5,
      "pointer-events": "none",
    }, svg);
    const t = el("text", {
      x: cx,
      y: cy + 3.5,
      "text-anchor": "middle",
      "font-size": 9,
      "font-weight": "800",
      fill: "#0f172a",
      "pointer-events": "none",
    }, svg);
    t.textContent = "O";
  }

  // Move path overlay during playback (supports straight and corner-turning combo paths)
  if (highlights?.moved_block >= 0) {
    const mb = state.blocks[highlights.moved_block];
    if (mb) {
      if (Array.isArray(highlights.path) && highlights.path.length >= 2) {
        const pts = highlights.path
          .map(([px, py]) => `${padL + (px + mb.w / 2) * cellSize},${padT + (py + mb.h / 2) * cellSize}`)
          .join(" ");
        el("polyline", {
          points: pts,
          fill: "none",
          stroke: "var(--accent-hot, #f59e0b)",
          "stroke-width": 3,
          "stroke-dasharray": "5 4",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "pointer-events": "none",
        }, svg);
      } else if (highlights.from && highlights.to) {
        const fx = padL + (highlights.from[0] + mb.w / 2) * cellSize;
        const fy = padT + (highlights.from[1] + mb.h / 2) * cellSize;
        const tx = padL + (highlights.to[0] + mb.w / 2) * cellSize;
        const ty = padT + (highlights.to[1] + mb.h / 2) * cellSize;
        el("line", {
          x1: fx,
          y1: fy,
          x2: tx,
          y2: ty,
          stroke: "var(--accent-hot, #f59e0b)",
          "stroke-width": 3,
          "stroke-dasharray": "5 4",
          "stroke-linecap": "round",
          "pointer-events": "none",
        }, svg);
      }
    }
  }

  wrapper.appendChild(svg);
  stage.appendChild(wrapper);
}
