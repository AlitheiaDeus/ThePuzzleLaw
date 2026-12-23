// Custom interactive renderer & editor for Net / Rotating Pipe Network (TKT-06)
import { animateStatePlace, animateStatePulse } from "/renderers/motion.js";
import { createSizeDrawer } from "/renderers/size_drawer.js";
import {
  N, E, S, W,
  rotateMaskCW,
  renderPipeCellSvg,
  cloneState,
  parsePipeGridText,
  formatPipeGridText,
} from "/renderers/custom/pipe_shared.js";

const SHAPE_TOOLS = [
  { id: "rotate", label: "↻ Rotate", kind: "action" },
  { id: "lock", label: "🔒 Lock", kind: "action" },
  { id: "term", label: "╹ End", mask: N, role: "pipe" },
  { id: "line", label: "┃ Line", mask: N | S, role: "pipe" },
  { id: "corner", label: "┗ Corner", mask: N | E, role: "pipe" },
  { id: "tee", label: "┣ Tee", mask: N | E | S, role: "pipe" },
  { id: "cross", label: "╋ Cross", mask: N | E | S | W, role: "pipe" },
  { id: "bridge", label: "╉ Bridge", mask: N | E | S | W, role: "bridge" },
  { id: "source", label: "◉ Source", mask: null, role: "source" },
  { id: "bulb", label: "◎ Bulb", mask: null, role: "bulb" },
  { id: "hazard", label: "⚠ Hazard", mask: null, role: "hazard" },
  { id: "wall", label: "✕ Wall", mask: 0, role: "wall" },
];

let activeTool = "line";
let activeColor = 0; // 0 = neutral, 1..4 = color channel
let showTextDrawer = false;

function isSameRotationFamily(a, b) {
  const m1 = (a || 0) & 15;
  const m2 = (b || 0) & 15;
  if (!m1 || !m2) return false;
  let cur = m1;
  for (let i = 0; i < 4; i++) {
    if (cur === m2) return true;
    cur = rotateMaskCW(cur, 1);
  }
  return false;
}

function makeEmptyNet(rows, cols, base) {
  return {
    rows,
    cols,
    wrap: Boolean(base?.wrap ?? false),
    no_loops: Boolean(base?.no_loops ?? true),
    require_all_lit: Boolean(base?.require_all_lit ?? true),
    cells: Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => ({ mask: 0, role: "hole", color: 0, locked: false }))
    ),
    lit: [],
    cell_colors: Array.from({ length: rows }, () => Array(cols).fill(0)),
  };
}

export function render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed = null, transition = null, panelTools = null) {
  stage.innerHTML = "";
  if (panelTools) panelTools.innerHTML = "";
  const toolsHost = panelTools || stage;
  const cells = renderState?.cells || [];
  const rows = renderState?.rows || cells.length || 5;
  const cols = renderState?.cols || (cells[0]?.length || 5);
  const wrap = Boolean(renderState?.wrap);
  const cellColors = renderState?.cell_colors || [];
  const litSet = new Set((renderState?.lit || []).map(([r, c]) => `${r},${c}`));
  const placedSet = new Set((highlights?.placed || []).map(([r, c]) => `${r},${c}`));
  const activeSet = new Set((highlights?.active || []).map(([r, c]) => `${r},${c}`));

  const prevCells = !editable && transition?.enabled
    ? (transition?.fromStep?.state?.cells || transition?.prevStep?.state?.cells)
    : null;

  const wrapper = document.createElement("div");
  wrapper.style.display = "flex";
  wrapper.style.flexDirection = "column";
  wrapper.style.alignItems = "center";
  wrapper.style.gap = "10px";
  wrapper.style.width = "100%";

  if (editable) {
    // Row 1: Size + actions toolbar
    const bar = document.createElement("div");
    bar.className = "grid-toolbar";
    bar.style.display = "flex";
    bar.style.flexWrap = "wrap";
    bar.style.gap = "6px";
    bar.style.justifyContent = "center";
    bar.style.alignItems = "center";

    bar.appendChild(
      createSizeDrawer({
        rows,
        cols,
        minDim: 3,
        maxDim: 9,
        isSquare: true,
        onApply: (d) => onEdit(makeEmptyNet(d, d, renderState)),
      })
    );

    const colorSel = document.createElement("select");
    colorSel.title = "Color channel for Source / Bulb";
    [
      { v: 0, label: "Color: Neutral" },
      { v: 1, label: "Color 1 (Primary)" },
      { v: 2, label: "Color 2 (Hot)" },
      { v: 3, label: "Color 3 (Secondary)" },
      { v: 4, label: "Color 4 (Green)" },
    ].forEach((o) => {
      const opt = document.createElement("option");
      opt.value = String(o.v);
      opt.textContent = o.label;
      if (o.v === activeColor) opt.selected = true;
      colorSel.appendChild(opt);
    });
    colorSel.addEventListener("change", () => {
      activeColor = Number(colorSel.value);
    });
    bar.appendChild(colorSel);

    const btnText = document.createElement("button");
    btnText.type = "button";
    btnText.className = "btn";
    btnText.textContent = showTextDrawer ? "Hide Text" : "Text Import";
    btnText.addEventListener("click", () => {
      showTextDrawer = !showTextDrawer;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
    });
    bar.appendChild(btnText);
    toolsHost.appendChild(bar);

    // Row 2: Tool palette
    const palette = document.createElement("div");
    palette.style.display = "flex";
    palette.style.flexWrap = "wrap";
    palette.style.gap = "5px";
    palette.style.justifyContent = "center";
    palette.style.maxWidth = "100%";

    for (const tool of SHAPE_TOOLS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn";
      btn.textContent = tool.label;
      btn.style.fontSize = "12px";
      btn.style.padding = "4px 8px";
      if (activeTool === tool.id) {
        btn.style.borderColor = "var(--accent-primary)";
        btn.style.background = "color-mix(in srgb, var(--accent-primary) 18%, var(--bg-panel))";
        btn.style.color = "var(--text-main)";
      }
      btn.addEventListener("click", () => {
        activeTool = tool.id;
        render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      });
      palette.appendChild(btn);
    }
    toolsHost.appendChild(palette);

    // Optional Text Import/Export drawer
    if (showTextDrawer) {
      const drawer = document.createElement("div");
      drawer.style.display = "flex";
      drawer.style.flexDirection = "column";
      drawer.style.gap = "6px";
      drawer.style.width = "100%";
      const ta = document.createElement("textarea");
      ta.rows = Math.max(4, rows);
      ta.value = formatPipeGridText(renderState);
      ta.style.fontFamily = "var(--font-mono)";
      ta.style.fontSize = "12px";
      ta.style.background = "var(--bg-panel)";
      ta.style.color = "var(--text-main)";
      ta.style.border = "1px solid var(--border)";
      ta.style.borderRadius = "6px";
      ta.style.padding = "8px";
      drawer.appendChild(ta);

      const applyBtn = document.createElement("button");
      applyBtn.type = "button";
      applyBtn.className = "btn primary";
      applyBtn.textContent = "Apply Grid Text";
      applyBtn.addEventListener("click", () => {
        const parsed = parsePipeGridText(ta.value, "net");
        if (parsed.rows >= 2 && parsed.cols >= 2) {
          onEdit({
            ...cloneState(renderState),
            rows: parsed.rows,
            cols: parsed.cols,
            cells: parsed.cells,
            lit: [],
            cell_colors: Array.from({ length: parsed.rows }, () => Array(parsed.cols).fill(0)),
          });
        }
      });
      drawer.appendChild(applyBtn);
      toolsHost.appendChild(drawer);
    }
  }

  // Board Grid
  const cellPx = Math.max(40, Math.min(68, Math.floor(460 / Math.max(rows, cols))));
  const grid = document.createElement("div");
  grid.style.display = "grid";
  grid.style.gridTemplateColumns = `repeat(${cols}, ${cellPx}px)`;
  grid.style.gridTemplateRows = `repeat(${rows}, ${cellPx}px)`;
  grid.style.gap = "2px";
  grid.style.padding = "6px";
  grid.style.borderRadius = "10px";
  grid.style.background = "var(--bg-panel)";
  grid.style.border = wrap ? "2px dashed var(--accent-secondary)" : "2px solid var(--border)";
  grid.style.boxShadow = "0 6px 22px rgba(0,0,0,0.18)";
  if (editable) {
    grid.addEventListener("contextmenu", (ev) => ev.preventDefault());
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r]?.[c] || { mask: 0, role: "hole", color: 0, locked: false };
      const key = `${r},${c}`;
      const litCol = Number(cellColors?.[r]?.[c] || 0);
      const isLit = litCol > 0 || litSet.has(key);

      const tile = document.createElement("div");
      tile.style.width = `${cellPx}px`;
      tile.style.height = `${cellPx}px`;
      tile.style.borderRadius = "6px";
      tile.style.background = "var(--bg-surface)";
      tile.style.border = placedSet.has(key)
        ? "2px solid var(--accent-primary)"
        : activeSet.has(key)
          ? "2px solid var(--accent-hot)"
          : "1px solid var(--border)";
      tile.style.cursor = editable ? "pointer" : "default";
      tile.style.userSelect = "none";
      tile.style.position = "relative";
      tile.style.overflow = "hidden";

      const wrapEdges = wrap
        ? { n: r === 0, s: r === rows - 1, w: c === 0, e: c === cols - 1 }
        : {};
      const lockByRule =
        cell.role === "bridge" ||
        (Boolean(renderState?.lock_terminals) &&
          ["source", "bulb", "hazard"].includes(cell.role));
      const displayCell = lockByRule ? { ...cell, locked: true } : cell;
      tile.innerHTML = renderPipeCellSvg(displayCell, { litColor: litCol, isLit, wrapEdges });

      if (editable) {
        tile.title = "Click to apply (click again to rotate) · Wheel to rotate · Right-click to erase · Shift+Click to lock";
        tile.addEventListener("wheel", (ev) => {
          ev.preventDefault();
          const next = cloneState(renderState);
          const target = next.cells[r][c];
          if (!["wall", "hole", "bridge"].includes(target.role) && target.mask) {
            target.mask = rotateMaskCW(target.mask, ev.deltaY > 0 ? 1 : 3);
            next.lit = [];
            next.cell_colors = Array.from({ length: rows }, () => Array(cols).fill(0));
            onEdit(next);
          }
        }, { passive: false });
        tile.addEventListener("click", (ev) => {
          const next = cloneState(renderState);
          const target = next.cells[r][c];
          if (ev.shiftKey) {
            target.locked = !target.locked;
            onEdit(next);
            return;
          }
          const tool = SHAPE_TOOLS.find((t) => t.id === activeTool);
          if (!tool) return;
          if (tool.id === "rotate") {
            if (!["wall", "hole", "bridge"].includes(target.role) && target.mask) {
              target.mask = rotateMaskCW(target.mask, 1);
            }
          } else if (tool.id === "lock") {
            target.locked = !target.locked;
          } else if (tool.id === "source" || tool.id === "bulb" || tool.id === "hazard") {
            if (target.role === tool.role && target.mask) {
              target.mask = rotateMaskCW(target.mask, 1);
            } else {
              target.role = tool.role;
              target.color = tool.role === "hazard" ? 0 : activeColor;
              if (!target.mask) target.mask = N;
            }
            target.locked = false;
          } else if (
            tool.mask &&
            !["wall", "hole", "bridge"].includes(tool.role) &&
            target.role === tool.role &&
            isSameRotationFamily(target.mask, tool.mask)
          ) {
            target.mask = rotateMaskCW(target.mask, 1);
          } else {
            target.role = tool.role;
            target.mask = tool.mask;
            target.color = 0;
            target.locked = ["wall", "hole", "hazard", "bridge"].includes(tool.role);
          }
          next.lit = [];
          next.cell_colors = Array.from({ length: rows }, () => Array(cols).fill(0));
          onEdit(next);
        });
        tile.addEventListener("contextmenu", (ev) => {
          ev.preventDefault();
          const next = cloneState(renderState);
          next.cells[r][c] = { mask: 0, role: "hole", color: 0, locked: false };
          next.lit = [];
          next.cell_colors = Array.from({ length: rows }, () => Array(cols).fill(0));
          onEdit(next);
        });
      } else if (prevCells && prevCells[r]?.[c]?.mask !== cell.mask) {
        animateStatePlace(tile, transition.durationMs || 180);
      } else if (placedSet.has(key) || activeSet.has(key)) {
        animateStatePulse(tile, transition?.durationMs || 180);
      }

      grid.appendChild(tile);
    }
  }

  wrapper.appendChild(grid);

  if (editable) {
    const hint = document.createElement("div");
    hint.style.fontSize = "12px";
    hint.style.color = "var(--text-muted)";
    hint.textContent = "Click to rotate/paint · Right-click to erase · Shift+Click or 🔒 to lock";
    toolsHost.appendChild(hint);
  }

  stage.appendChild(wrapper);
}
