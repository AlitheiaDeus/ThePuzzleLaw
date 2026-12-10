// Custom interactive renderer & editor for Sliding Pipe (TKT-07)
import { animateSlide, drawMoveArrow } from "/renderers/motion.js";
import {
  N, E, S, W,
  rotateMaskCW,
  renderPipeCellSvg,
  cloneState,
  parsePipeGridText,
  formatPipeGridText,
} from "/renderers/custom/pipe_shared.js";

const SLIDE_BRUSHES = [
  { id: "rotate_tile", label: "↻ Turn Tile", kind: "action" },
  { id: "lock", label: "🔒 Lock", kind: "action" },
  { id: "blank", label: "□ Blank (b)", mask: 0, role: "blank" },
  { id: "ns", label: "┃ ns", mask: N | S, role: "pipe" },
  { id: "ew", label: "━ ew", mask: E | W, role: "pipe" },
  { id: "ne", label: "┗ ne", mask: N | E, role: "pipe" },
  { id: "se", label: "┏ se", mask: S | E, role: "pipe" },
  { id: "sw", label: "┓ sw", mask: S | W, role: "pipe" },
  { id: "nw", label: "┛ nw", mask: N | W, role: "pipe" },
  { id: "tee", label: "┣ Tee", mask: N | E | S, role: "pipe" },
  { id: "start", label: "(s) Start", mask: S, role: "start" },
  { id: "end", label: "[w] End", mask: W, role: "end" },
  { id: "hazard", label: "⚠ Hazard (X)", mask: 0, role: "hazard" },
  { id: "wall", label: "✕ Wall (#)", mask: 0, role: "wall" },
];

let activeBrush = "blank";
let showTextDrawer = false;

function makeEmptySlide(rows, cols, base) {
  return {
    rows,
    cols,
    slide_mode: base?.slide_mode || "blank",
    no_loops: Boolean(base?.no_loops ?? true),
    use_all_pipes: Boolean(base?.use_all_pipes ?? false),
    wrap_pipes: Boolean(base?.wrap_pipes ?? false),
    cells: Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => ({ mask: 0, role: "blank", locked: false }))
    ),
    lit: [],
  };
}

function resizeSlide(state, newRows, newCols) {
  const next = makeEmptySlide(newRows, newCols, state);
  const oldCells = state?.cells || [];
  for (let r = 0; r < Math.min(oldCells.length, newRows); r++) {
    for (let c = 0; c < Math.min(oldCells[r].length, newCols); c++) {
      next.cells[r][c] = cloneState(oldCells[r][c]);
    }
  }
  return next;
}

export function render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed = null, transition = null) {
  stage.innerHTML = "";
  const cells = renderState?.cells || [];
  const rows = renderState?.rows || cells.length || 5;
  const cols = renderState?.cols || (cells[0]?.length || 5);
  const slideMode = renderState?.slide_mode || "blank";
  const wrapPipes = Boolean(renderState?.wrap_pipes);
  const litSet = new Set((renderState?.lit || []).map(([r, c]) => `${r},${c}`));
  const movedCoords = highlights?.moved || [];
  const movedSet = new Set(movedCoords.map(([r, c]) => `${r},${c}`));

  const wrapper = document.createElement("div");
  wrapper.style.display = "flex";
  wrapper.style.flexDirection = "column";
  wrapper.style.alignItems = "center";
  wrapper.style.gap = "10px";
  wrapper.style.width = "100%";

  if (editable) {
    const bar = document.createElement("div");
    bar.className = "grid-toolbar";
    bar.style.display = "flex";
    bar.style.flexWrap = "wrap";
    bar.style.gap = "6px";
    bar.style.justifyContent = "center";
    bar.style.alignItems = "center";

    const sizeSel = document.createElement("select");
    for (let d = 3; d <= 7; d++) {
      const opt = document.createElement("option");
      opt.value = String(d);
      opt.textContent = `${d}×${d}`;
      if (d === rows && d === cols) opt.selected = true;
      sizeSel.appendChild(opt);
    }
    sizeSel.addEventListener("change", () => {
      const d = Number(sizeSel.value);
      onEdit(resizeSlide(renderState, d, d));
    });
    bar.appendChild(sizeSel);

    const btnText = document.createElement("button");
    btnText.type = "button";
    btnText.className = "btn";
    btnText.textContent = showTextDrawer ? "Hide Text Import" : "Text Import (b, ns, (s), [w])";
    btnText.addEventListener("click", () => {
      showTextDrawer = !showTextDrawer;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition);
    });
    bar.appendChild(btnText);

    const btnClear = document.createElement("button");
    btnClear.type = "button";
    btnClear.className = "btn";
    btnClear.textContent = "Clear";
    btnClear.addEventListener("click", () => onEdit(makeEmptySlide(rows, cols, renderState)));
    bar.appendChild(btnClear);
    wrapper.appendChild(bar);

    const palette = document.createElement("div");
    palette.style.display = "flex";
    palette.style.flexWrap = "wrap";
    palette.style.gap = "5px";
    palette.style.justifyContent = "center";
    palette.style.maxWidth = "660px";

    for (const brush of SLIDE_BRUSHES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn";
      btn.textContent = brush.label;
      btn.style.fontSize = "12px";
      btn.style.padding = "4px 8px";
      if (activeBrush === brush.id) {
        btn.style.borderColor = "var(--accent-primary)";
        btn.style.background = "color-mix(in srgb, var(--accent-primary) 18%, var(--bg-panel))";
        btn.style.color = "var(--text-main)";
      }
      btn.addEventListener("click", () => {
        activeBrush = brush.id;
        render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition);
      });
      palette.appendChild(btn);
    }
    wrapper.appendChild(palette);

    if (showTextDrawer) {
      const drawer = document.createElement("div");
      drawer.style.display = "flex";
      drawer.style.flexDirection = "column";
      drawer.style.gap = "6px";
      drawer.style.width = "min(520px, 95%)";

      const ta = document.createElement("textarea");
      ta.rows = Math.max(5, rows);
      ta.value = formatPipeGridText(renderState);
      ta.placeholder = "b, ns, ew, se, [w]\nne, se, ns, ew, (s)\n...";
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
        const parsed = parsePipeGridText(ta.value, "slide");
        if (parsed.rows >= 2 && parsed.cols >= 2) {
          onEdit({
            ...cloneState(renderState),
            rows: parsed.rows,
            cols: parsed.cols,
            cells: parsed.cells,
            lit: [],
          });
        }
      });
      drawer.appendChild(applyBtn);
      wrapper.appendChild(drawer);
    }
  }

  // Board container (position: relative for move-arrow SVG overlay)
  const cellPx = Math.max(46, Math.min(72, Math.floor(460 / Math.max(rows, cols))));
  const gapPx = 3;
  const boardWrap = document.createElement("div");
  boardWrap.style.position = "relative";
  boardWrap.style.display = "inline-block";

  const isWrappedMode = slideMode === "wrap_blank" || slideMode === "torus_shift" || wrapPipes;
  const grid = document.createElement("div");
  grid.style.display = "grid";
  grid.style.gridTemplateColumns = `repeat(${cols}, ${cellPx}px)`;
  grid.style.gridTemplateRows = `repeat(${rows}, ${cellPx}px)`;
  grid.style.gap = `${gapPx}px`;
  grid.style.padding = "7px";
  grid.style.borderRadius = "10px";
  grid.style.background = "var(--bg-panel)";
  grid.style.border = isWrappedMode ? "2px dashed var(--accent-secondary)" : "2px solid var(--border)";
  grid.style.boxShadow = "0 6px 22px rgba(0,0,0,0.18)";

  const tileEls = new Map();

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r]?.[c] || { mask: 0, role: "blank", locked: false };
      const key = `${r},${c}`;
      const isLit = litSet.has(key);

      const tile = document.createElement("div");
      tile.style.width = `${cellPx}px`;
      tile.style.height = `${cellPx}px`;
      tile.style.borderRadius = "7px";
      tile.style.background = cell.role === "blank" ? "var(--bg-main)" : "var(--bg-surface)";
      tile.style.border = movedSet.has(key)
        ? "2px solid var(--accent-primary)"
        : cell.locked && cell.role === "pipe"
          ? "1.5px solid var(--accent-secondary)"
          : "1px solid var(--border)";
      tile.style.cursor = editable ? "pointer" : "default";
      tile.style.userSelect = "none";
      tile.style.position = "relative";
      tile.style.overflow = "hidden";

      const wrapEdges = wrapPipes
        ? { n: r === 0, s: r === rows - 1, w: c === 0, e: c === cols - 1 }
        : {};
      tile.innerHTML = renderPipeCellSvg(cell, { isLit, litColor: isLit ? 1 : 0, wrapEdges });

      if (editable) {
        tile.title = "Click to paint · Right-click to toggle lock";
        tile.addEventListener("click", () => {
          const next = cloneState(renderState);
          const target = next.cells[r][c];
          const brush = SLIDE_BRUSHES.find((b) => b.id === activeBrush);
          if (!brush) return;
          if (brush.id === "rotate_tile") {
            if (!["blank", "hazard", "wall"].includes(target.role) && target.mask) {
              target.mask = rotateMaskCW(target.mask, 1);
            }
          } else if (brush.id === "lock") {
            if (target.role === "pipe") target.locked = !target.locked;
          } else {
            target.role = brush.role;
            target.mask = brush.mask;
            target.locked = ["start", "end", "hazard", "wall"].includes(brush.role);
          }
          next.lit = [];
          onEdit(next);
        });
        tile.addEventListener("contextmenu", (ev) => {
          ev.preventDefault();
          const next = cloneState(renderState);
          if (next.cells[r][c].role === "pipe") {
            next.cells[r][c].locked = !next.cells[r][c].locked;
            onEdit(next);
          }
        });
      }

      tileEls.set(key, tile);
      grid.appendChild(tile);
    }
  }

  boardWrap.appendChild(grid);
  wrapper.appendChild(boardWrap);

  // Playback slide animation for blank-slide moves (moved = [[fromR, fromC], [toR, toC]])
  if (!editable && transition?.enabled && movedCoords.length === 2) {
    const [[fromR, fromC], [toR, toC]] = movedCoords;
    const destEl = tileEls.get(`${toR},${toC}`);
    const dr = fromR - toR;
    const dc = fromC - toC;
    const stepPx = cellPx + gapPx;
    if (destEl && Math.abs(dr) <= 1 && Math.abs(dc) <= 1) {
      animateSlide(destEl, dc * stepPx, dr * stepPx, transition.durationMs || 200);
      drawMoveArrow(
        boardWrap,
        7 + fromC * stepPx + cellPx / 2,
        7 + fromR * stepPx + cellPx / 2,
        7 + toC * stepPx + cellPx / 2,
        7 + toR * stepPx + cellPx / 2,
        transition.durationMs || 220
      );
    }
  }

  if (editable) {
    const hint = document.createElement("div");
    hint.style.fontSize = "12px";
    hint.style.color = "var(--text-muted)";
    hint.textContent = "Paint tiles or paste compact grid text · Right-click a pipe to lock it (no slide)";
    wrapper.appendChild(hint);
  }

  stage.appendChild(wrapper);
}
