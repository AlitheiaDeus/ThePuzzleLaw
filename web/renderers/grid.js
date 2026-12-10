import { resolveColor, zoneTint } from "/renderers/palette.js";
import { beginDragPaint, continueDragPaint } from "/renderers/drag_paint.js";
import {
  animateSlide,
  animatePegJump,
  animatePop,
  animateGhostFade,
  drawMoveArrow,
  animateStrokeDraw,
  createTopDownTurtleSvg,
  animateStatePlace,
  animateStateBacktrack,
  animateStatePulse,
} from "/renderers/motion.js";

const BLOCK_TOKEN_BRUSHES = [
  { token: "x", label: "Wall (#)", kind: "terrain" },
  { token: "T", label: "Goal (★)", kind: "terrain" },
  { token: "t", label: "t", kind: "block" },
  { token: "t'", label: "t'", kind: "block" },
  { token: "g", label: "g", kind: "block" },
  { token: "r", label: "r", kind: "block" },
  { token: "b", label: "b", kind: "block" },
  { token: "A", label: "A", kind: "terrain" },
  { token: "B", label: "B", kind: "terrain" },
];

let activeBrush = 1;
let lastGridSolverSlug = null;
let paletteDragActive = false;
let paletteDragVal = null;
let paletteDragVisited = new Set();
let activeTokenBrush = "x";
let editSubMode = "value"; // "value" | "zone" | "clue"
let activeZoneBrush = 0;
let permInputMode = "swap"; // "swap" | "type"
let permSelected = null;
let permCursor = [0, 0];
let permBuffer = "";
let permFocusAfterRender = false;

function makePermutationBoard(rows, cols, emptyVal = 0) {
  const board = [];
  let n = 1;
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      row.push(r === rows - 1 && c === cols - 1 ? emptyVal : n++);
    }
    board.push(row);
  }
  return board;
}

function swapBoardCells(board, r1, c1, r2, c2) {
  const next = board.map((row) => row.slice());
  const tmp = next[r1][c1];
  next[r1][c1] = next[r2][c2];
  next[r2][c2] = tmp;
  return next;
}

function placePermBySwap(board, tr, tc, val) {
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[0].length; c++) {
      if (board[r][c] === val) {
        return swapBoardCells(board, tr, tc, r, c);
      }
    }
  }
  const next = board.map((row) => row.slice());
  next[tr][tc] = val;
  return next;
}

function parseTokenMatrix(str, rows, cols) {
  const lines = String(str || "")
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => l.trim().split(/\s+/));
  const mat = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      row.push(lines[r]?.[c] ?? "o");
    }
    mat.push(row);
  }
  return mat;
}

function serializeTokenMatrix(mat) {
  return mat.map((row) => row.join(" ")).join("\n");
}

function rebuildTokenBoard(tMat, bMat) {
  const rows = tMat.length;
  const cols = tMat[0]?.length || 0;
  const board = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const t = tMat[r][c] || "o";
      const b = bMat[r][c] || "o";
      if (b !== "o") {
        row.push(b.toUpperCase());
      } else if (t === "x") {
        row.push("#");
      } else if (t === "T") {
        row.push("★");
      } else if (t !== "o") {
        row.push(t);
      } else {
        row.push("");
      }
    }
    board.push(row);
  }
  return board;
}

function resizeMatrix(mat, rows, cols, fillVal) {
  const out = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const v = mat?.[r]?.[c];
      row.push(v === undefined ? fillVal : v);
    }
    out.push(row);
  }
  return out;
}

export function renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition = null, panelTools = null) {
  stage.innerHTML = "";
  if (panelTools) panelTools.innerHTML = "";
  const toolsHost = panelTools || stage;
  const board = renderState?.board;
  if (!Array.isArray(board) || board.length === 0) {
    stage.innerHTML = `<p style="color:var(--text-muted)">No board matrix in state.</p>`;
    return;
  }

  const rows = board.length;
  const cols = board[0].length;
  const gm = solver.grid_meta || {};
  const mode = gm.mode || "number";
  const colors = gm.colors || {};
  const labels = gm.labels || {};
  const canEdit = editable && gm.editable !== false;

  if (solver.slug !== lastGridSolverSlug) {
    lastGridSolverSlug = solver.slug;
    if (gm.default_brush !== undefined) {
      activeBrush = gm.default_brush;
    }
  }

  if (canEdit && mode === "palette" && !window.__gridPalettePointerBound) {
    window.__gridPalettePointerBound = true;
    window.addEventListener("pointerup", () => {
      paletteDragActive = false;
      paletteDragVal = null;
      paletteDragVisited.clear();
    });
  }

  if (editSubMode === "zone" && (!gm.zone_editable || !renderState.zones)) {
    editSubMode = "value";
  }
  if (editSubMode === "clue" && !renderState.clues) {
    editSubMode = "value";
  }

  // Optional resize / layout bar
  if (canEdit && (gm.resizable || Array.isArray(gm.size_layouts))) {
    const dimBar = document.createElement("div");
    dimBar.className = "grid-toolbar";

    if (Array.isArray(gm.size_layouts)) {
      const lbl = document.createElement("label");
      lbl.style.display = "inline-flex";
      lbl.style.alignItems = "center";
      lbl.style.gap = "6px";
      lbl.style.fontSize = "12px";
      lbl.style.color = "var(--text-muted)";
      lbl.textContent = "Grid Layout";

      const sel = document.createElement("select");
      const curBoxW = renderState.box_w || gm.box_w || 0;
      const curBoxH = renderState.box_h || gm.box_h || 0;
      gm.size_layouts.forEach((lay, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx);
        opt.textContent = lay.label;
        if (lay.dim === rows && lay.box_w === curBoxW && lay.box_h === curBoxH) {
          opt.selected = true;
        }
        sel.appendChild(opt);
      });
      sel.addEventListener("change", () => {
        const lay = gm.size_layouts[Number(sel.value)];
        if (!lay) return;
        const next = JSON.parse(JSON.stringify(renderState));
        const d = lay.dim;
        next.grid_dim = d;
        next.box_w = lay.box_w;
        next.box_h = lay.box_h;
        next.board = Array.from({ length: d }, () => Array(d).fill(gm.empty_val ?? 0));
        onEdit(next);
      });
      lbl.appendChild(sel);
      dimBar.appendChild(lbl);
    }

    if (gm.resizable) {
      const isSquare = gm.resizable === "square";
      const minD = gm.min_dim ?? 2;
      const maxD = gm.max_dim ?? 9;
      const step = gm.dim_step ?? 1;
      const fillVal = gm.empty_val ?? 0;

      const snapDim = (val) => {
        const clamped = Math.max(minD, Math.min(maxD, val));
        return minD + Math.round((clamped - minD) / step) * step;
      };

      const makeDimInput = (labelText, curVal, onPick) => {
        const wrap = document.createElement("label");
        wrap.style.position = "relative";
        wrap.style.display = "inline-flex";
        wrap.style.alignItems = "center";
        wrap.style.gap = "5px";
        wrap.style.fontSize = "12px";
        wrap.style.color = "var(--text-muted)";
        wrap.textContent = labelText;

        const inp = document.createElement("input");
        inp.type = "text";
        inp.inputMode = "numeric";
        inp.maxLength = String(maxD).length + 1;
        inp.value = String(curVal);
        inp.style.width = "36px";
        inp.style.textAlign = "center";

        const pad = document.createElement("div");
        pad.style.position = "absolute";
        pad.style.top = "100%";
        pad.style.bottom = "auto";
        pad.style.left = "0";
        pad.style.marginTop = "4px";
        pad.style.display = "none";
        pad.style.gridTemplateColumns = "repeat(4, 30px)";
        pad.style.gap = "3px";
        pad.style.padding = "5px";
        pad.style.background = "var(--bg-panel)";
        pad.style.border = "1px solid var(--border)";
        pad.style.borderRadius = "4px";
        pad.style.zIndex = "30";
        pad.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.35)";

        for (let d = minD; d <= Math.min(12, maxD); d += step) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn" + (d === curVal ? " btn-solve" : "");
          btn.style.padding = "3px 0";
          btn.style.fontSize = "12px";
          btn.textContent = String(d);
          btn.addEventListener("mousedown", (e) => {
            e.preventDefault();
            inp.value = String(d);
            pad.style.display = "none";
            onPick();
          });
          pad.appendChild(btn);
        }

        inp.addEventListener("focus", () => { pad.style.display = "grid"; });
        inp.addEventListener("click", () => { inp.select(); pad.style.display = "grid"; });
        inp.addEventListener("blur", () => { pad.style.display = "none"; });

        wrap.appendChild(inp);
        wrap.appendChild(pad);
        return { wrap, inp };
      };

      let rowsCtrl;
      let colsCtrl;
      const applyDims = () => {
        const rawR = parseInt(rowsCtrl.inp.value, 10);
        const rawC = isSquare ? rawR : parseInt(colsCtrl.inp.value, 10);
        if (!Number.isInteger(rawR) || !Number.isInteger(rawC)) return;
        const cr = snapDim(rawR);
        const cc = isSquare ? cr : snapDim(rawC);
        if (cr === rows && cc === cols) {
          rowsCtrl.inp.value = String(cr);
          if (colsCtrl) colsCtrl.inp.value = String(cc);
          return;
        }
        const next = JSON.parse(JSON.stringify(renderState));
        if (mode === "permutation") {
          permSelected = null;
          permCursor = [0, 0];
          permBuffer = "";
          next.board = makePermutationBoard(cr, cc, fillVal);
        } else if (mode === "token") {
          const nextT = Array.from({ length: cr }, () => Array(cc).fill("o"));
          const nextB = Array.from({ length: cr }, () => Array(cc).fill("o"));
          next.terrain = serializeTokenMatrix(nextT);
          next.blocks = serializeTokenMatrix(nextB);
          next.board = rebuildTokenBoard(nextT, nextB);
        } else {
          next.board = Array.from({ length: cr }, () => Array(cc).fill(fillVal));
        }
        if ("rows" in next) next.rows = cr;
        if ("cols" in next) next.cols = cc;
        if (Array.isArray(next.zones)) {
          next.zones = Array.from({ length: cr }, (_, r) => Array(cc).fill(r));
          if (activeZoneBrush >= cr) activeZoneBrush = 0;
        }
        if (Array.isArray(next.clues)) {
          next.clues = Array.from({ length: cr }, () => Array(cc).fill(null));
        }
        if (Array.isArray(next.row_clues) && Array.isArray(next.col_clues)) {
          next.row_clues = Array.from({ length: cr }, () => []);
          next.col_clues = Array.from({ length: cc }, () => []);
          next.board = Array.from({ length: cr }, () => Array(cc).fill(0));
        }
        if (Array.isArray(next.h_walls) && Array.isArray(next.v_walls)) {
          next.h_walls = Array.from({ length: cr + 1 }, () => Array(cc).fill(0));
          next.v_walls = Array.from({ length: cr }, () => Array(cc + 1).fill(0));
        }
        onEdit(next);
      };

      if (isSquare) {
        rowsCtrl = makeDimInput("Size (N×N)", rows, applyDims);
        rowsCtrl.inp.addEventListener("change", applyDims);
        rowsCtrl.inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { applyDims(); rowsCtrl.inp.blur(); }
        });
        dimBar.appendChild(rowsCtrl.wrap);
      } else {
        rowsCtrl = makeDimInput("Rows", rows, applyDims);
        colsCtrl = makeDimInput("Columns", cols, applyDims);
        for (const inp of [rowsCtrl.inp, colsCtrl.inp]) {
          inp.addEventListener("change", applyDims);
          inp.addEventListener("keydown", (e) => {
            if (e.key === "Enter") { applyDims(); inp.blur(); }
          });
        }
        dimBar.appendChild(rowsCtrl.wrap);
        dimBar.appendChild(colsCtrl.wrap);
      }
      toolsHost.appendChild(dimBar);
    } else if (Array.isArray(gm.size_layouts)) {
      toolsHost.appendChild(dimBar);
    }
  }

  // Zone Editing Toolbar (Chess Attack)
  if (canEdit && gm.zone_editable && Array.isArray(renderState.zones)) {
    const zBar = document.createElement("div");
    zBar.className = "grid-toolbar";

    const btnPieces = document.createElement("button");
    btnPieces.className = "btn" + (editSubMode === "value" ? " btn-solve" : "");
    btnPieces.textContent = "Edit Pieces";
    btnPieces.addEventListener("click", () => {
      editSubMode = "value";
      renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
    });

    const btnZones = document.createElement("button");
    btnZones.className = "btn" + (editSubMode === "zone" ? " btn-solve" : "");
    btnZones.textContent = "Paint Zones";
    btnZones.addEventListener("click", () => {
      editSubMode = "zone";
      renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
    });

    zBar.appendChild(btnPieces);
    zBar.appendChild(btnZones);

    if (editSubMode === "zone") {
      if (activeZoneBrush >= rows) activeZoneBrush = 0;
      for (let z = 0; z < rows; z++) {
        const sw = document.createElement("button");
        sw.className = "palette-swatch" + (activeZoneBrush === z ? " selected" : "");
        sw.style.background = ZONE_COLORS[z % ZONE_COLORS.length];
        sw.style.color = "var(--text-main)";
        sw.style.fontSize = "11px";
        sw.style.fontWeight = "700";
        sw.textContent = String(z + 1);
        sw.title = `Zone ${z + 1}`;
        sw.addEventListener("click", () => {
          activeZoneBrush = z;
          renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
        });
        zBar.appendChild(sw);
      }
    }
    toolsHost.appendChild(zBar);
  }

  // Clue Editing Toggle (Urjo)
  if (canEdit && Array.isArray(renderState.clues)) {
    const cBar = document.createElement("div");
    cBar.className = "grid-toolbar";

    const btnVal = document.createElement("button");
    btnVal.className = "btn" + (editSubMode === "value" ? " btn-solve" : "");
    btnVal.textContent = "Edit Colors";
    btnVal.addEventListener("click", () => {
      editSubMode = "value";
      renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
    });

    const btnClue = document.createElement("button");
    btnClue.className = "btn" + (editSubMode === "clue" ? " btn-solve" : "");
    btnClue.textContent = "Edit Clues (0-8)";
    btnClue.addEventListener("click", () => {
      editSubMode = "clue";
      renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
    });

    cBar.appendChild(btnVal);
    cBar.appendChild(btnClue);
    toolsHost.appendChild(cBar);
  }

  // Token Brush Bar (Block Escape)
  if (canEdit && mode === "token") {
    const tBar = document.createElement("div");
    tBar.className = "grid-toolbar";
    const lbl = document.createElement("span");
    lbl.style.fontSize = "12px";
    lbl.style.color = "var(--text-muted)";
    lbl.textContent = "Brush:";
    tBar.appendChild(lbl);

    for (const item of BLOCK_TOKEN_BRUSHES) {
      const btn = document.createElement("button");
      btn.className = "btn" + (activeTokenBrush === item.token ? " btn-solve" : "");
      btn.style.padding = "3px 7px";
      btn.style.fontSize = "11px";
      btn.textContent = item.label;
      btn.addEventListener("click", () => {
        activeTokenBrush = item.token;
        renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
      });
      tBar.appendChild(btn);
    }
    toolsHost.appendChild(tBar);
  }

  // Optional permutation toolbar (Swap Mode, Type Entry, Reset Order)
  if (mode === "permutation" && canEdit) {
    const maxPerm = rows * cols - 1;
    if (permCursor[0] >= rows || permCursor[1] >= cols) {
      permCursor = [0, 0];
      permBuffer = "";
    }
    if (permSelected && (permSelected[0] >= rows || permSelected[1] >= cols)) {
      permSelected = null;
    }

    const pBar = document.createElement("div");
    pBar.className = "grid-toolbar";

    const btnSwap = document.createElement("button");
    btnSwap.className = "btn" + (permInputMode === "swap" ? " btn-solve" : "");
    btnSwap.textContent = "Swap Mode";
    btnSwap.addEventListener("click", () => {
      permInputMode = "swap";
      permBuffer = "";
      renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
    });

    const btnType = document.createElement("button");
    btnType.className = "btn" + (permInputMode === "type" ? " btn-solve" : "");
    btnType.textContent = "Type Entry";
    btnType.addEventListener("click", () => {
      permInputMode = "type";
      permSelected = null;
      permCursor = [0, 0];
      permBuffer = "";
      permFocusAfterRender = true;
      renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
    });

    const btnResetOrder = document.createElement("button");
    btnResetOrder.className = "btn";
    btnResetOrder.textContent = "Reset Order";
    btnResetOrder.addEventListener("click", () => {
      permSelected = null;
      permCursor = [0, 0];
      permBuffer = "";
      const next = JSON.parse(JSON.stringify(renderState));
      next.board = makePermutationBoard(rows, cols, gm.empty_val ?? 0);
      onEdit(next);
    });

    pBar.appendChild(btnSwap);
    pBar.appendChild(btnType);
    pBar.appendChild(btnResetOrder);
    if (permInputMode === "type" && permBuffer) {
      const hint = document.createElement("span");
      hint.style.fontSize = "12px";
      hint.style.color = "var(--text-muted)";
      hint.style.marginLeft = "6px";
      hint.textContent = `typing: ${permBuffer}_`;
      pBar.appendChild(hint);
    }
    toolsHost.appendChild(pBar);
  }

  // Setup toggle for Maze Navigator Edge Borders (Tile + Edge walls can coexist)
  if (canEdit && solver.slug === "maze_navigator") {
    const mBar = document.createElement("div");
    mBar.className = "grid-toolbar";
    const hasEdges = Array.isArray(renderState.h_walls) && Array.isArray(renderState.v_walls);
    const btnEdges = document.createElement("button");
    btnEdges.className = "btn" + (hasEdges ? " btn-solve" : "");
    btnEdges.textContent = hasEdges ? "Edge Borders: ON" : "Edge Borders: OFF";
    btnEdges.title = "Toggle clickable border walls between cells (works alongside tile walls)";
    btnEdges.addEventListener("click", () => {
      const next = JSON.parse(JSON.stringify(renderState));
      if (hasEdges) {
        delete next.h_walls;
        delete next.v_walls;
        next.maze_type = "Tile Walls";
      } else {
        next.h_walls = Array.from({ length: rows + 1 }, () => Array(cols).fill(0));
        next.v_walls = Array.from({ length: rows }, () => Array(cols + 1).fill(0));
        next.maze_type = "Edge Walls";
      }
      onEdit(next);
    });
    mBar.appendChild(btnEdges);
    toolsHost.appendChild(mBar);
  }

  // Optional brush toolbar for palette mode (Flood, Flow, Peg Solitaire)
  if (mode === "palette" && canEdit) {
    const bar = document.createElement("div");
    bar.className = "grid-toolbar";
    const maxVal = renderState.num_colors ? renderState.num_colors - 1 : (gm.max_val ?? 5);
    const minVal = gm.min_val ?? 0;
    const emptyVal = gm.empty_val ?? 0;
    const hideEmpty =
      Boolean(gm.hide_empty_brush) ||
      colors[String(emptyVal)] === "empty" ||
      colors[String(emptyVal)] === "transparent";
    const brushLabels = gm.brush_labels || null;
    const validVals = [];
    for (let v = minVal; v <= maxVal; v++) {
      if (hideEmpty && v === emptyVal) continue;
      validVals.push(v);
    }
    if (!validVals.includes(activeBrush)) {
      activeBrush = gm.default_brush !== undefined && validVals.includes(gm.default_brush)
        ? gm.default_brush
        : (validVals[0] ?? minVal);
    }

    const lbl = document.createElement("span");
    lbl.style.fontSize = "12px";
    lbl.style.color = "var(--text-muted)";
    lbl.textContent = "Brush:";
    bar.appendChild(lbl);

    for (const v of validVals) {
      if (brushLabels && brushLabels[String(v)]) {
        const btn = document.createElement("button");
        btn.className = "btn" + (activeBrush === v ? " btn-solve" : "");
        btn.style.padding = "4px 9px";
        btn.style.fontSize = "12px";
        btn.style.display = "inline-flex";
        btn.style.alignItems = "center";
        btn.style.gap = "5px";
        if (colors[String(v)] && colors[String(v)] !== "transparent") {
          const dot = document.createElement("span");
          dot.style.width = "10px";
          dot.style.height = "10px";
          dot.style.borderRadius = "50%";
          dot.style.background = resolveColor(colors[String(v)]);
          dot.style.border = "1px solid var(--border)";
          dot.style.display = "inline-block";
          btn.appendChild(dot);
        }
        btn.appendChild(document.createTextNode(brushLabels[String(v)]));
        btn.addEventListener("click", () => {
          activeBrush = v;
          renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
        });
        bar.appendChild(btn);
      } else {
        const sw = document.createElement("button");
        sw.className = "palette-swatch" + (activeBrush === v ? " selected" : "");
        sw.style.background = resolveColor(colors[String(v)]) || "#555";
        sw.title = `Value ${v}`;
        sw.addEventListener("click", () => {
          activeBrush = v;
          renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
        });
        bar.appendChild(sw);
      }
    }

    if (gm.toggle_empty) {
      const hint = document.createElement("span");
      hint.style.fontSize = "11px";
      hint.style.color = "var(--text-muted)";
      hint.style.marginLeft = "6px";
      hint.textContent = "(Blank = dead space · click again or right-click to clear)";
      bar.appendChild(hint);
    }

    if (typeof renderState.num_colors === "number") {
      const colWrap = document.createElement("label");
      colWrap.style.display = "inline-flex";
      colWrap.style.alignItems = "center";
      colWrap.style.gap = "5px";
      colWrap.style.marginLeft = "8px";
      colWrap.style.fontSize = "12px";
      colWrap.style.color = "var(--text-muted)";
      colWrap.textContent = "Colors";
      const colSel = document.createElement("select");
      for (let k = 3; k <= 8; k++) {
        const o = document.createElement("option");
        o.value = String(k);
        o.textContent = String(k);
        if (k === renderState.num_colors) o.selected = true;
        colSel.appendChild(o);
      }
      colSel.addEventListener("change", () => {
        const nk = Number(colSel.value);
        const next = JSON.parse(JSON.stringify(renderState));
        next.num_colors = nk;
        next.board = board.map((row) => row.map((v) => v % nk));
        onEdit(next);
      });
      colWrap.appendChild(colSel);
      bar.appendChild(colWrap);
    }

    toolsHost.appendChild(bar);
  }

  const hlSet = new Set((highlights.cells || []).map(([r, c]) => `${r},${c}`));
  const hlClass = `hl-${highlights.color || "primary"}`;

  const availW = Math.max(320, (stage.clientWidth || 640) - 80);
  const availH = Math.max(320, (stage.clientHeight || 540) - 90);
  const cellSize = Math.max(28, Math.min(96, Math.floor(Math.min(availW / cols, availH / rows)) - 4));
  const boardEl = document.createElement("div");
  boardEl.className = "board-frame";
  boardEl.style.gridTemplateColumns = `repeat(${cols}, ${cellSize}px)`;
  if (canEdit) {
    boardEl.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  if (mode === "permutation" && canEdit && permInputMode === "type") {
    const maxPerm = rows * cols - 1;
    boardEl.tabIndex = 0;
    boardEl.style.outline = "none";

    const advancePermCursor = (delta) => {
      const idx = permCursor[0] * cols + permCursor[1] + delta;
      if (idx >= rows * cols) {
        permInputMode = "swap";
        permCursor = [0, 0];
        permBuffer = "";
        permFocusAfterRender = false;
        return false;
      }
      const clamped = Math.max(0, idx);
      permCursor = [Math.floor(clamped / cols), clamped % cols];
      return true;
    };

    const commitPermValue = (val) => {
      if (val < 0 || val > maxPerm) return;
      const [cr, cc] = permCursor;
      const next = JSON.parse(JSON.stringify(renderState));
      next.board = placePermBySwap(board, cr, cc, val);
      permBuffer = "";
      permFocusAfterRender = advancePermCursor(1);
      onEdit(next);
    };

    boardEl.addEventListener("keydown", (e) => {
      if (e.key >= "0" && e.key <= "9") {
        e.preventDefault();
        if (maxPerm < 10) {
          const num = Number(e.key);
          if (num <= maxPerm) commitPermValue(num);
          return;
        }
        const candidate = permBuffer === "0" ? e.key : permBuffer + e.key;
        const num = Number(candidate);
        if (num <= maxPerm) {
          permBuffer = candidate;
          permFocusAfterRender = true;
          renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
        }
      } else if (e.key === "Enter" || e.key === " " || e.key === "Tab") {
        e.preventDefault();
        if (permBuffer !== "") {
          commitPermValue(Number(permBuffer));
        } else if (e.key === " ") {
          commitPermValue(gm.empty_val ?? 0);
        } else {
          permFocusAfterRender = advancePermCursor(1);
          renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
        }
      } else if (e.key === "Backspace") {
        e.preventDefault();
        if (permBuffer.length > 0) permBuffer = permBuffer.slice(0, -1);
        else advancePermCursor(-1);
        permFocusAfterRender = true;
        renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
      } else if (e.key === "ArrowRight") {
        e.preventDefault(); permBuffer = ""; advancePermCursor(1); permFocusAfterRender = true;
        renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault(); permBuffer = ""; advancePermCursor(-1); permFocusAfterRender = true;
        renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
      } else if (e.key === "ArrowDown") {
        e.preventDefault(); permBuffer = ""; permCursor = [Math.min(rows - 1, permCursor[0] + 1), permCursor[1]]; permFocusAfterRender = true;
        renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
      } else if (e.key === "ArrowUp") {
        e.preventDefault(); permBuffer = ""; permCursor = [Math.max(0, permCursor[0] - 1), permCursor[1]]; permFocusAfterRender = true;
        renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
      }
    });
  }

  const cellShape = gm.cell_shape || "square";
  const boxW = renderState.box_w || gm.box_w || 0;
  const boxH = renderState.box_h || gm.box_h || 0;
  const zones = renderState.zones || null;
  const clues = renderState.clues || null;
  const cellEls = Array.from({ length: rows }, () => Array(cols).fill(null));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const val = board[r][c];
      const cell = document.createElement("div");
      cellEls[r][c] = cell;
      cell.className = "grid-cell";
      if (cellShape === "peg") cell.classList.add("shape-peg");
      else if (cellShape === "circle" && val !== (gm.empty_val ?? 0)) cell.classList.add("shape-circle");
      else if (cellShape === "pipe") cell.classList.add("shape-pipe");
      cell.style.width = `${cellSize}px`;
      cell.style.height = `${cellSize}px`;
      cell.style.fontSize = `${Math.max(12, Math.floor(cellSize * 0.42))}px`;

      if (hlSet.has(`${r},${c}`)) {
        cell.classList.add(hlClass);
      }
      if (boxW > 0 && (c + 1) % boxW === 0 && c < cols - 1) {
        cell.classList.add("box-right");
      }
      if (boxH > 0 && (r + 1) % boxH === 0 && r < rows - 1) {
        cell.classList.add("box-bottom");
      }

      // Color & shape styling
      if (cellShape === "peg") {
        if (val === (gm.empty_val ?? 0)) {
          cell.classList.add("peg-void");
          if (canEdit) {
            cell.style.border = "1px dashed var(--grid-line-faint)";
          }
        } else if (val === 1) {
          const hole = document.createElement("div");
          hole.className = "peg-hole";
          cell.appendChild(hole);
        } else {
          const peg = document.createElement("div");
          peg.className = "peg-piece";
          peg.style.background = resolveColor(colors[String(val)] || "yellow");
          cell.appendChild(peg);
        }
      } else if (cellShape === "pipe") {
        // Pipes & endpoint nodes are drawn cleanly on the SVG overlay below.
      } else if (zones && zones[r] && zones[r][c] !== undefined) {
        cell.style.background = zoneTint(zones[r][c], 22);
      } else if (gm.empty_is_void && val === (gm.empty_val ?? 0)) {
        cell.style.background = "transparent";
        cell.style.borderStyle = "dashed";
        cell.style.opacity = canEdit ? "0.35" : "0.12";
      } else if (colors[String(val)]) {
        cell.style.background = resolveColor(colors[String(val)]);
        if (val !== 0 && mode !== "binary" && mode !== "cycle" && !(gm.empty_is_void && val === 1)) {
          cell.style.color = "var(--pal-ink-dark)";
        }
      }

      // Token mode styling (Block Escape fallback)
      if (cellShape === "peg" || cellShape === "pipe") {
        // Visuals handled by peg DOM elements or pipe SVG overlay
      } else if (mode === "token") {
        if (val === "#") {
          cell.style.background = "#474d56";
          cell.textContent = "▓";
        } else if (val === "★") {
          cell.style.background = "rgba(1, 202, 107, 0.22)";
          cell.style.color = "var(--accent-primary)";
          cell.textContent = "★";
        } else if (val) {
          cell.textContent = String(val);
          if (String(val).startsWith("T")) {
            cell.style.background = "var(--accent-primary)";
            cell.style.color = "#111";
          } else if (["A", "B", "C", "D"].includes(String(val))) {
            cell.style.background = "rgba(185, 167, 227, 0.25)";
            cell.style.color = "var(--accent-secondary)";
          } else {
            cell.style.background = "var(--accent-hot)";
            cell.style.color = "#fff";
          }
        }
      } else {
        const key = String(val);
        if (key in labels) {
          cell.textContent = labels[key];
        } else {
          cell.textContent = val === 0 ? "" : String(val);
        }
      }

      // Urjo corner clue
      if (clues && clues[r] && clues[r][c] !== null && clues[r][c] !== undefined) {
        const sub = document.createElement("span");
        sub.className = "cell-subclue";
        sub.textContent = String(clues[r][c]);
        cell.appendChild(sub);
      }

      if (mode === "permutation" && val === (gm.empty_val ?? 0)) {
        cell.style.background = "transparent";
        cell.style.borderStyle = "dashed";
        cell.style.opacity = "0.55";
      }

      if (mode === "permutation" && canEdit && permInputMode === "swap" && permSelected && permSelected[0] === r && permSelected[1] === c) {
        cell.style.outline = "3px solid var(--accent-primary)";
        cell.style.outlineOffset = "-3px";
      }

      if (mode === "permutation" && canEdit && permInputMode === "type" && permCursor[0] === r && permCursor[1] === c) {
        cell.style.outline = "3px solid var(--accent-secondary)";
        cell.style.outlineOffset = "-3px";
        if (permBuffer) {
          cell.textContent = permBuffer + "_";
          cell.style.opacity = "1";
          cell.style.color = "var(--accent-secondary)";
        }
      }

      if (canEdit) {
        if (editSubMode === "zone" && gm.zone_editable && Array.isArray(renderState.zones)) {
          const applyZone = (targetZone) => {
            if (renderState.zones[r][c] === targetZone) return;
            const next = JSON.parse(JSON.stringify(renderState));
            next.zones[r][c] = targetZone;
            onEdit(next);
          };
          cell.addEventListener("contextmenu", (e) => e.preventDefault());
          cell.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            const targetZone = e.button === 2 ? 0 : activeZoneBrush;
            beginDragPaint(`zone:${r},${c}`, targetZone);
            applyZone(targetZone);
          });
          cell.addEventListener("pointerenter", () => {
            const target = continueDragPaint(`zone:${r},${c}`);
            if (target !== null) applyZone(target);
          });
        } else if (editSubMode === "clue" && Array.isArray(renderState.clues)) {
          cell.tabIndex = 0;
          cell.addEventListener("contextmenu", (e) => e.preventDefault());
          cell.addEventListener("pointerdown", (e) => {
            if (e.button === 2) {
              e.preventDefault();
              if (renderState.clues[r][c] !== null && renderState.clues[r][c] !== undefined) {
                const next = JSON.parse(JSON.stringify(renderState));
                next.clues[r][c] = null;
                onEdit(next);
              }
            }
          });
          cell.addEventListener("click", () => {
            const next = JSON.parse(JSON.stringify(renderState));
            const cur = next.clues[r][c];
            next.clues[r][c] = cur === null || cur === undefined ? 0 : cur >= 8 ? null : cur + 1;
            onEdit(next);
          });
          cell.addEventListener("keydown", (e) => {
            if (/^[0-8]$/.test(e.key)) {
              const next = JSON.parse(JSON.stringify(renderState));
              next.clues[r][c] = Number(e.key);
              onEdit(next);
            } else if (e.key === "Backspace" || e.key === "Delete") {
              const next = JSON.parse(JSON.stringify(renderState));
              next.clues[r][c] = null;
              onEdit(next);
            }
          });
        } else if (mode === "token") {
          const applyToken = (brushToken) => {
            const next = JSON.parse(JSON.stringify(renderState));
            const tMat = parseTokenMatrix(next.terrain, rows, cols);
            const bMat = parseTokenMatrix(next.blocks, rows, cols);
            const brushDef = BLOCK_TOKEN_BRUSHES.find((b) => b.token === brushToken) || { token: "o", kind: "erase" };
            if (brushDef.kind === "erase") {
              tMat[r][c] = "o";
              bMat[r][c] = "o";
            } else if (brushDef.kind === "terrain") {
              tMat[r][c] = brushDef.token;
              if (brushDef.token === "x") bMat[r][c] = "o";
            } else {
              bMat[r][c] = brushDef.token;
              if (tMat[r][c] === "x") tMat[r][c] = "o";
            }
            next.terrain = serializeTokenMatrix(tMat);
            next.blocks = serializeTokenMatrix(bMat);
            next.board = rebuildTokenBoard(tMat, bMat);
            onEdit(next);
          };
          cell.addEventListener("contextmenu", (e) => e.preventDefault());
          cell.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            const brush = e.button === 2 ? "o" : activeTokenBrush;
            beginDragPaint(`tok:${r},${c}`, brush);
            applyToken(brush);
          });
          cell.addEventListener("pointerenter", () => {
            const target = continueDragPaint(`tok:${r},${c}`);
            if (target !== null) applyToken(target);
          });
        } else if (mode === "permutation") {
          cell.addEventListener("contextmenu", (e) => e.preventDefault());
          if (permInputMode === "swap") {
            cell.draggable = true;
            cell.addEventListener("dragstart", (e) => {
              e.dataTransfer.setData("text/plain", `${r},${c}`);
              permSelected = [r, c];
            });
            cell.addEventListener("dragover", (e) => e.preventDefault());
            cell.addEventListener("drop", (e) => {
              e.preventDefault();
              const [sr, sc] = e.dataTransfer.getData("text/plain").split(",").map(Number);
              if (Number.isInteger(sr) && Number.isInteger(sc) && (sr !== r || sc !== c)) {
                permSelected = null;
                const next = JSON.parse(JSON.stringify(renderState));
                next.board = swapBoardCells(board, sr, sc, r, c);
                onEdit(next);
              }
            });
            cell.addEventListener("click", () => {
              if (!permSelected) {
                permSelected = [r, c];
                renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
              } else if (permSelected[0] === r && permSelected[1] === c) {
                permSelected = null;
                renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
              } else {
                const [sr, sc] = permSelected;
                permSelected = null;
                const next = JSON.parse(JSON.stringify(renderState));
                next.board = swapBoardCells(board, sr, sc, r, c);
                onEdit(next);
              }
            });
          } else {
            cell.addEventListener("click", () => {
              permCursor = [r, c];
              permBuffer = "";
              permFocusAfterRender = true;
              renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
            });
          }
        } else if (mode === "palette") {
          cell.addEventListener("contextmenu", (e) => e.preventDefault());
          cell.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            const emptyVal = gm.empty_val ?? 0;
            const targetVal =
              e.button === 2
                ? emptyVal
                : gm.toggle_empty && val === activeBrush
                  ? emptyVal
                  : activeBrush;
            beginDragPaint(`pal:${r},${c}`, targetVal);
            if (val !== targetVal) {
              const next = JSON.parse(JSON.stringify(renderState));
              next.board[r][c] = targetVal;
              onEdit(next);
            }
          });
          cell.addEventListener("pointerenter", () => {
            const targetVal = continueDragPaint(`pal:${r},${c}`);
            if (targetVal === null) return;
            if (val !== targetVal) {
              const next = JSON.parse(JSON.stringify(renderState));
              next.board[r][c] = targetVal;
              onEdit(next);
            }
          });
        } else if (mode === "cycle" || mode === "binary") {
          cell.tabIndex = 0;
          cell.addEventListener("contextmenu", (e) => e.preventDefault());
          cell.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            const minV = gm.min_val ?? 0;
            const maxV = gm.max_val ?? 1;
            const eraseVal = gm.empty_val ?? (minV < 0 ? 0 : minV);
            const targetVal = e.button === 2 ? eraseVal : (val >= maxV ? minV : val + 1);
            beginDragPaint(`cyc:${r},${c}`, targetVal);
            if (val !== targetVal) {
              const next = JSON.parse(JSON.stringify(renderState));
              next.board[r][c] = targetVal;
              onEdit(next);
            }
          });
          cell.addEventListener("pointerenter", () => {
            const targetVal = continueDragPaint(`cyc:${r},${c}`);
            if (targetVal === null) return;
            if (val !== targetVal) {
              const next = JSON.parse(JSON.stringify(renderState));
              next.board[r][c] = targetVal;
              onEdit(next);
            }
          });
        } else {
          cell.tabIndex = 0;
          cell.addEventListener("contextmenu", (e) => e.preventDefault());
          cell.addEventListener("pointerdown", (e) => {
            if (e.button === 2) {
              e.preventDefault();
              const emptyVal = gm.empty_val ?? 0;
              if (val !== emptyVal) {
                const next = JSON.parse(JSON.stringify(renderState));
                next.board[r][c] = emptyVal;
                onEdit(next);
              }
            }
          });
          cell.addEventListener("click", () => {
            const next = JSON.parse(JSON.stringify(renderState));
            if (mode === "cycle" || mode === "binary") {
              const minV = gm.min_val ?? 0;
              const maxV = gm.max_val ?? 1;
              next.board[r][c] = val >= maxV ? minV : val + 1;
            } else if (mode === "number") {
              const maxV = renderState.grid_dim ?? gm.max_val ?? (rows * cols - 1);
              next.board[r][c] = val >= maxV ? 0 : val + 1;
            }
            onEdit(next);
          });
          cell.addEventListener("keydown", (e) => {
            if (mode !== "number") return;
            if (/^[0-9]$/.test(e.key)) {
              const d = Number(e.key);
              const maxV = renderState.grid_dim ?? gm.max_val ?? (rows * cols - 1);
              if (d <= maxV) {
                const next = JSON.parse(JSON.stringify(renderState));
                next.board[r][c] = d;
                onEdit(next);
              }
            } else if (e.key === "Backspace" || e.key === "Delete") {
              const next = JSON.parse(JSON.stringify(renderState));
              next.board[r][c] = 0;
              onEdit(next);
            }
          });
        }
      }

      boardEl.appendChild(cell);
    }
  }

  // Optional SVG overlay for Maze Edge Walls + Path / Quarter-Arc curves + Numberlink Pipes
  const isPathSolver = !canEdit && solver.category === "Path";
  const hasEdgeWalls = Array.isArray(renderState.h_walls) && Array.isArray(renderState.v_walls);
  const hasSvgPath = Array.isArray(highlights.path_svg) && highlights.path_svg.length > 0;
  const hasPath = Array.isArray(highlights.path) && highlights.path.length > 1 && solver.slug !== "peg_solitaire";
  const isPipeMode = cellShape === "pipe";

  if (hasEdgeWalls || hasSvgPath || hasPath || isPipeMode) {
    const totalW = cols * cellSize + (cols - 1) * 3 + 20;
    const totalH = rows * cellSize + (rows - 1) * 3 + 20;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", String(totalW));
    svg.setAttribute("height", String(totalH));
    svg.style.position = "absolute";
    svg.style.inset = "0";
    svg.style.pointerEvents = hasEdgeWalls && canEdit ? "auto" : "none";

    const gx = (u) => 10 + u * (cellSize + 3) - 1.5;
    const gy = (u) => 10 + u * (cellSize + 3) - 1.5;

    // 0. Numberlink / Flow Pipe layer (lines instead of solid tile fills)
    if (isPipeMode) {
      const pipeW = Math.max(6, Math.round(cellSize * 0.24));
      const nodeR = Math.max(10, Math.round(cellSize * 0.34));
      const pathsObj = renderState.paths && typeof renderState.paths === "object" ? renderState.paths : null;
      const endpointsObj = renderState.endpoints && typeof renderState.endpoints === "object" ? renderState.endpoints : null;

      if (pathsObj) {
        for (const [colKey, ptsArr] of Object.entries(pathsObj)) {
          if (!Array.isArray(ptsArr) || ptsArr.length < 2) continue;
          const strokeCol = resolveColor(colors[String(colKey)] || Number(colKey));
          const pts = ptsArr.map(([pr, pc]) => `${gx(pc + 0.5)},${gy(pr + 0.5)}`).join(" ");
          const poly = document.createElementNS(ns, "polyline");
          poly.setAttribute("points", pts);
          poly.setAttribute("fill", "none");
          poly.setAttribute("stroke", strokeCol);
          poly.setAttribute("stroke-width", String(pipeW));
          poly.setAttribute("stroke-linecap", "round");
          poly.setAttribute("stroke-linejoin", "round");
          poly.style.pointerEvents = "none";
          svg.appendChild(poly);
        }
      }

      const drawNode = (r, c, colVal) => {
        const cx = gx(c + 0.5);
        const cy = gy(r + 0.5);
        const fillCol = resolveColor(colors[String(colVal)] || Number(colVal));
        const circ = document.createElementNS(ns, "circle");
        circ.setAttribute("cx", String(cx));
        circ.setAttribute("cy", String(cy));
        circ.setAttribute("r", String(nodeR));
        circ.setAttribute("fill", fillCol);
        circ.setAttribute("stroke", "var(--be-tile-edge, rgba(0,0,0,0.65))");
        circ.setAttribute("stroke-width", "2");
        circ.style.pointerEvents = "none";
        svg.appendChild(circ);

        const txt = document.createElementNS(ns, "text");
        txt.setAttribute("x", String(cx));
        txt.setAttribute("y", String(cy + 1));
        txt.setAttribute("text-anchor", "middle");
        txt.setAttribute("dominant-baseline", "central");
        txt.setAttribute("fill", "var(--pal-ink-dark)");
        txt.setAttribute("font-size", String(Math.max(10, Math.round(cellSize * 0.32))));
        txt.setAttribute("font-weight", "800");
        txt.textContent = String(colVal);
        txt.style.pointerEvents = "none";
        svg.appendChild(txt);
      };

      if (endpointsObj) {
        for (const [colKey, ptsArr] of Object.entries(endpointsObj)) {
          if (!Array.isArray(ptsArr)) continue;
          for (const [er, ec] of ptsArr) {
            drawNode(er, ec, colKey);
          }
        }
      } else {
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const v = board[r][c];
            if (v > 0) drawNode(r, c, v);
          }
        }
      }
    }

    // 1. Edge Walls layer (Maze Navigator)
    if (hasEdgeWalls) {
      const hw = renderState.h_walls;
      const vw = renderState.v_walls;

      for (let r = 1; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const isOn = hw[r]?.[c] === 1;
          const x1 = gx(c) + 2;
          const x2 = gx(c + 1) - 2;
          const y = gy(r);
          const line = document.createElementNS(ns, "line");
          line.setAttribute("x1", String(x1));
          line.setAttribute("y1", String(y));
          line.setAttribute("x2", String(x2));
          line.setAttribute("y2", String(y));
          line.setAttribute("stroke", isOn ? "var(--accent-hot)" : "transparent");
          line.setAttribute("stroke-width", "5");
          line.setAttribute("stroke-linecap", "round");
          line.style.pointerEvents = "none";
          svg.appendChild(line);

          if (canEdit) {
            const hit = document.createElementNS(ns, "line");
            hit.setAttribute("x1", String(x1));
            hit.setAttribute("y1", String(y));
            hit.setAttribute("x2", String(x2));
            hit.setAttribute("y2", String(y));
            hit.setAttribute("stroke", "transparent");
            hit.setAttribute("stroke-width", "11");
            hit.style.cursor = "pointer";
            hit.addEventListener("mouseenter", () => { if (!isOn) line.setAttribute("stroke", "rgba(255,0,127,0.35)"); });
            hit.addEventListener("mouseleave", () => { if (!isOn) line.setAttribute("stroke", "transparent"); });
            hit.addEventListener("contextmenu", (e) => e.preventDefault());
            hit.addEventListener("pointerdown", (e) => {
              if (e.button === 2) {
                e.preventDefault();
                e.stopPropagation();
                if (isOn) {
                  const next = JSON.parse(JSON.stringify(renderState));
                  next.h_walls[r][c] = 0;
                  onEdit(next);
                }
              }
            });
            hit.addEventListener("click", (e) => {
              e.stopPropagation();
              const next = JSON.parse(JSON.stringify(renderState));
              next.h_walls[r][c] = isOn ? 0 : 1;
              onEdit(next);
            });
            svg.appendChild(hit);
          }
        }
      }

      for (let r = 0; r < rows; r++) {
        for (let c = 1; c < cols; c++) {
          const isOn = vw[r]?.[c] === 1;
          const x = gx(c);
          const y1 = gy(r) + 2;
          const y2 = gy(r + 1) - 2;
          const line = document.createElementNS(ns, "line");
          line.setAttribute("x1", String(x));
          line.setAttribute("y1", String(y1));
          line.setAttribute("x2", String(x));
          line.setAttribute("y2", String(y2));
          line.setAttribute("stroke", isOn ? "var(--accent-hot)" : "transparent");
          line.setAttribute("stroke-width", "5");
          line.setAttribute("stroke-linecap", "round");
          line.style.pointerEvents = "none";
          svg.appendChild(line);

          if (canEdit) {
            const hit = document.createElementNS(ns, "line");
            hit.setAttribute("x1", String(x));
            hit.setAttribute("y1", String(y1));
            hit.setAttribute("x2", String(x));
            hit.setAttribute("y2", String(y2));
            hit.setAttribute("stroke", "transparent");
            hit.setAttribute("stroke-width", "11");
            hit.style.cursor = "pointer";
            hit.addEventListener("mouseenter", () => { if (!isOn) line.setAttribute("stroke", "rgba(255,0,127,0.35)"); });
            hit.addEventListener("mouseleave", () => { if (!isOn) line.setAttribute("stroke", "transparent"); });
            hit.addEventListener("contextmenu", (e) => e.preventDefault());
            hit.addEventListener("pointerdown", (e) => {
              if (e.button === 2) {
                e.preventDefault();
                e.stopPropagation();
                if (isOn) {
                  const next = JSON.parse(JSON.stringify(renderState));
                  next.v_walls[r][c] = 0;
                  onEdit(next);
                }
              }
            });
            hit.addEventListener("click", (e) => {
              e.stopPropagation();
              const next = JSON.parse(JSON.stringify(renderState));
              next.v_walls[r][c] = isOn ? 0 : 1;
              onEdit(next);
            });
            svg.appendChild(hit);
          }
        }
      }
    }

    // 1.5 Tied equal-cost paths (dimmed behind the winning path)
    if (Array.isArray(highlights.tied_paths_svg) && highlights.tied_paths_svg.length > 0) {
      for (const ops of highlights.tied_paths_svg) {
        const dParts = [];
        for (const op of ops) {
          if (op.op === "M") {
            dParts.push(`M ${gx(op.x).toFixed(2)} ${gy(op.y).toFixed(2)}`);
          } else if (op.op === "L") {
            dParts.push(`L ${gx(op.x).toFixed(2)} ${gy(op.y).toFixed(2)}`);
          } else if (op.op === "A") {
            const rad = (op.rx * (cellSize + 3)).toFixed(2);
            dParts.push(`A ${rad} ${rad} 0 0 ${op.sweep} ${gx(op.x).toFixed(2)} ${gy(op.y).toFixed(2)}`);
          }
        }
        const tEl = document.createElementNS(ns, "path");
        tEl.setAttribute("d", dParts.join(" "));
        tEl.setAttribute("fill", "none");
        tEl.setAttribute("stroke", "var(--accent-secondary)");
        tEl.setAttribute("stroke-opacity", "0.45");
        tEl.setAttribute("stroke-dasharray", "5 4");
        tEl.setAttribute("stroke-width", "2.5");
        tEl.setAttribute("stroke-linecap", "round");
        tEl.setAttribute("stroke-linejoin", "round");
        tEl.style.pointerEvents = "none";
        svg.appendChild(tEl);
      }
    }

    // 2. Path layer (supports curved Quarter-Arc SVG A commands or straight polyline)
    if (hasSvgPath) {
      const dParts = [];
      for (const op of highlights.path_svg) {
        if (op.op === "M") {
          dParts.push(`M ${gx(op.x).toFixed(2)} ${gy(op.y).toFixed(2)}`);
        } else if (op.op === "L") {
          dParts.push(`L ${gx(op.x).toFixed(2)} ${gy(op.y).toFixed(2)}`);
        } else if (op.op === "A") {
          const rad = (op.rx * (cellSize + 3)).toFixed(2);
          dParts.push(`A ${rad} ${rad} 0 0 ${op.sweep} ${gx(op.x).toFixed(2)} ${gy(op.y).toFixed(2)}`);
        }
      }
      const pathEl = document.createElementNS(ns, "path");
      pathEl.setAttribute("d", dParts.join(" "));
      pathEl.setAttribute("fill", "none");
      pathEl.setAttribute("stroke", "var(--accent-primary)");
      pathEl.setAttribute("stroke-width", "5");
      pathEl.setAttribute("stroke-linecap", "round");
      pathEl.setAttribute("stroke-linejoin", "round");
      pathEl.style.pointerEvents = "none";
      svg.appendChild(pathEl);
      if (isPathSolver && transition?.enabled && !Array.isArray(highlights.turtle)) {
        animateStrokeDraw(pathEl, Math.min(360, transition.durationMs * 1.4));
      }
    } else if (hasPath) {
      const pathStroke =
        highlights.color === "hot"
          ? "var(--accent-hot)"
          : highlights.color === "secondary"
            ? "var(--accent-secondary)"
            : "var(--accent-primary)";
      const pts = highlights.path
        .map(([pr, pc]) => `${gx(pc + 0.5)},${gy(pr + 0.5)}`)
        .join(" ");
      const poly = document.createElementNS(ns, "polyline");
      poly.setAttribute("points", pts);
      poly.setAttribute("fill", "none");
      poly.setAttribute("stroke", pathStroke);
      poly.setAttribute("stroke-width", "5");
      poly.setAttribute("stroke-linecap", "round");
      poly.setAttribute("stroke-linejoin", "round");
      poly.style.pointerEvents = "none";
      svg.appendChild(poly);
      if (isPathSolver && transition?.enabled && !Array.isArray(highlights.turtle)) {
        animateStrokeDraw(poly, Math.min(360, transition.durationMs * 1.4));
      }
    }

    boardEl.appendChild(svg);
  }

  // Unified visual cues & motion for Path grid solvers
  if (isPathSolver) {
    const pitch = cellSize + 3;
    const cellCenter = (r, c) => [10 + c * pitch + cellSize / 2, 10 + r * pitch + cellSize / 2];

    if (solver.slug === "sliding_tile") {
      const refBoard = transition?.prevStep?.state?.board;
      if (Array.isArray(refBoard) && refBoard.length === rows) {
        const emptyVal = gm.empty_val ?? 0;
        let fromPos = null;
        let toPos = null;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (refBoard[r][c] !== emptyVal && board[r][c] === emptyVal) fromPos = [r, c];
            if (refBoard[r][c] === emptyVal && board[r][c] !== emptyVal) toPos = [r, c];
          }
        }
        if (fromPos && toPos && refBoard[fromPos[0]][fromPos[1]] === board[toPos[0]][toPos[1]]) {
          const [r0, c0] = fromPos;
          const [r1, c1] = toPos;
          const origEl = cellEls[r0]?.[c0];
          const destEl = cellEls[r1]?.[c1];
          if (origEl) {
            origEl.classList.remove("hl-primary", "hl-secondary", "hl-hot");
            origEl.classList.add("cue-origin");
          }
          if (destEl) {
            destEl.classList.remove("hl-primary", "hl-secondary", "hl-hot");
            destEl.classList.add("cue-dest");
            if (transition?.enabled) {
              animateSlide(destEl, (c0 - c1) * pitch, (r0 - r1) * pitch, transition.durationMs);
            }
          }
          drawMoveArrow(boardEl, cellCenter(r0, c0), cellCenter(r1, c1), {
            color: "var(--accent-primary)",
            strokeWidth: 2.25,
            durationMs: transition?.enabled ? transition.durationMs : 0,
          });
        }
      }
    } else if (solver.slug === "peg_solitaire") {
      if (Array.isArray(highlights.path) && highlights.path.length === 2) {
        const fromPos = highlights.path[0];
        const toPos = highlights.path[1];
        const midPos = [Math.round((fromPos[0] + toPos[0]) / 2), Math.round((fromPos[1] + toPos[1]) / 2)];
        const [r0, c0] = fromPos;
        const [r1, c1] = toPos;
        const [mr, mc] = midPos;
        const origEl = cellEls[r0]?.[c0];
        const destEl = cellEls[r1]?.[c1];
        const midEl = cellEls[mr]?.[mc];

        for (const el of [origEl, destEl, midEl]) {
          if (el) el.classList.remove("hl-primary", "hl-secondary", "hl-hot");
        }
        if (origEl) origEl.classList.add("cue-origin");
        if (destEl) destEl.classList.add("cue-dest");
        if (midEl) midEl.classList.add("cue-removed");

        if (transition?.enabled) {
          const pegEl = destEl?.querySelector(".peg-piece");
          if (pegEl && transition.direction >= 0) {
            animatePegJump(pegEl, (c0 - c1) * pitch, (r0 - r1) * pitch, Math.round(cellSize * 0.42), transition.durationMs);
          } else if (origEl?.querySelector(".peg-piece") && transition.direction < 0) {
            const backPeg = origEl.querySelector(".peg-piece");
            animatePegJump(backPeg, (c1 - c0) * pitch, (r1 - r0) * pitch, Math.round(cellSize * 0.42), transition.durationMs);
          }
          if (midEl && transition.direction >= 0) {
            const pegSz = Math.round(cellSize * 0.72);
            const off = Math.round((cellSize - pegSz) / 2);
            animateGhostFade(
              midEl,
              {
                left: off,
                top: off,
                width: pegSz,
                height: pegSz,
                borderRadius: "50%",
                background: "var(--accent-hot)",
              },
              Math.round(transition.durationMs * 0.35),
              Math.round(transition.durationMs * 0.35)
            );
          }
        }

        drawMoveArrow(boardEl, cellCenter(r0, c0), cellCenter(r1, c1), {
          curved: true,
          lift: Math.max(14, Math.round(cellSize * 0.38)),
          color: "var(--accent-primary)",
          strokeWidth: 2.5,
          durationMs: transition?.enabled ? transition.durationMs : 0,
        });
      }
    } else if (solver.slug === "flood") {
      const refBoard = transition?.prevStep?.state?.board;
      if (Array.isArray(refBoard) && refBoard.length === rows) {
        const changed = [];
        const changedSet = new Set();
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (refBoard[r][c] !== board[r][c]) {
              changed.push([r, c]);
              changedSet.add(`${r},${c}`);
            }
          }
        }
        // BFS distance from previous flood component for a smooth outward wave
        const distMap = new Map();
        if (changed.length > 0) {
          const oldColor = refBoard[0][0];
          const prevSeen = new Set(["0,0"]);
          const q = [[0, 0]];
          while (q.length > 0) {
            const [cr, cc] = q.shift();
            distMap.set(`${cr},${cc}`, 0);
            for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const nr = cr + dr;
              const nc = cc + dc;
              const nk = `${nr},${nc}`;
              if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !prevSeen.has(nk) && refBoard[nr][nc] === oldColor) {
                prevSeen.add(nk);
                q.push([nr, nc]);
              }
            }
          }
          const waveQ = Array.from(prevSeen).map((k) => k.split(",").map(Number));
          while (waveQ.length > 0) {
            const [cr, cc] = waveQ.shift();
            const d = distMap.get(`${cr},${cc}`) ?? 0;
            for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const nr = cr + dr;
              const nc = cc + dc;
              const nk = `${nr},${nc}`;
              if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && changedSet.has(nk) && !distMap.has(nk)) {
                distMap.set(nk, d + 1);
                waveQ.push([nr, nc]);
              }
            }
          }
        }
        changed.forEach(([r, c]) => {
          const el = cellEls[r]?.[c];
          if (!el) return;
          el.classList.remove("hl-primary", "hl-secondary", "hl-hot");
          el.classList.add("cue-dest");
          if (transition?.enabled) {
            const dist = distMap.get(`${r},${c}`) ?? 1;
            const stagger = Math.min(180, dist * 32);
            animatePop(el, transition.durationMs, stagger);
          }
        });
      }
    } else if (solver.slug === "maze_navigator") {
      if (Array.isArray(highlights.turtle) && highlights.turtle.length === 2) {
        const [tr, tc] = highlights.turtle;
        const [cx, cy] = cellCenter(tr, tc);
        let angleDeg = 0;
        const pathArr = Array.isArray(highlights.path) ? highlights.path : [];
        if (pathArr.length >= 2) {
          const [pr, pc] = pathArr[pathArr.length - 2];
          if (pr !== tr || pc !== tc) {
            angleDeg = (Math.atan2(tr - pr, tc - pc) * 180) / Math.PI;
          }
        }
        const turtleEl = document.createElement("div");
        turtleEl.className = "maze-turtle";
        turtleEl.style.left = `${cx - cellSize / 2}px`;
        turtleEl.style.top = `${cy - cellSize / 2}px`;
        turtleEl.style.width = `${cellSize}px`;
        turtleEl.style.height = `${cellSize}px`;
        turtleEl.appendChild(createTopDownTurtleSvg(Math.max(18, Math.round(cellSize * 0.76)), angleDeg));
        boardEl.appendChild(turtleEl);

        if (transition?.enabled) {
          const fromTurtle = transition?.fromStep?.highlights?.turtle || transition?.prevStep?.highlights?.turtle;
          if (Array.isArray(fromTurtle) && fromTurtle.length === 2) {
            const [fr, fc] = fromTurtle;
            if (fr !== tr || fc !== tc) {
              animateSlide(turtleEl, (fc - tc) * pitch, (fr - tr) * pitch, transition.durationMs);
            }
          }
        }
      } else if (transition?.enabled) {
        const prevSet = new Set((transition?.prevStep?.highlights?.cells || []).map(([r, c]) => `${r},${c}`));
        for (const [r, c] of highlights.cells || []) {
          if (!prevSet.has(`${r},${c}`)) {
            const el = cellEls[r]?.[c];
            if (el) animatePop(el, Math.min(180, transition.durationMs), 0);
          }
        }
      }
    }
  }

  // Subtle micro-animations for State grid solvers (flip on place, flicker on backtrack, pulse on change)
  if (!canEdit && solver.category === "State" && transition?.enabled) {
    const refBoard = transition?.fromStep?.state?.board || transition?.prevStep?.state?.board;
    if (Array.isArray(refBoard) && refBoard.length === rows) {
      const emptyVal = gm.empty_val ?? 0;
      const isEmpty = (v) => v === emptyVal || v === 0 || v === "" || v === null || v === undefined;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const prevV = refBoard[r]?.[c];
          const curV = board[r]?.[c];
          if (prevV === curV) continue;
          const el = cellEls[r]?.[c];
          if (!el) continue;
          if (transition.stepType === "backtrack" || (!isEmpty(prevV) && isEmpty(curV))) {
            animateStateBacktrack(el, transition.durationMs);
          } else if (isEmpty(prevV) && !isEmpty(curV)) {
            animateStatePlace(el, transition.durationMs);
          } else {
            animateStatePulse(el, transition.durationMs);
          }
        }
      }
    }
  }

  // Nonogram outer clues wrapper (with clickable clue editing in Edit mode)
  if (renderState.row_clues && renderState.col_clues) {
    const wrap = document.createElement("div");
    wrap.className = "board-with-clues";
    wrap.style.gridTemplateColumns = "auto auto";

    const corner = document.createElement("div");
    wrap.appendChild(corner);

    const makeEditableClueChip = (clueList, isCol, idx) => {
      const chip = document.createElement("div");
      chip.className = "clue-chip";
      if (isCol) {
        chip.style.flexDirection = "column";
        chip.innerHTML = (clueList.length ? clueList : [0]).map((n) => `<span>${n}</span>`).join("");
      } else {
        chip.textContent = (clueList.length ? clueList : [0]).join(" ");
      }
      if (canEdit) {
        chip.style.cursor = "pointer";
        chip.title = "Click to edit clue numbers (right-click to clear)";
        chip.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          if (clueList.length > 0) {
            const next = JSON.parse(JSON.stringify(renderState));
            if (isCol) next.col_clues[idx] = [];
            else next.row_clues[idx] = [];
            onEdit(next);
          }
        });
        chip.addEventListener("click", () => {
          if (chip.querySelector("input")) return;
          const inp = document.createElement("input");
          inp.type = "text";
          inp.value = clueList.join(" ");
          inp.style.width = isCol ? "44px" : "68px";
          inp.style.textAlign = "center";
          const commit = () => {
            const parsed = inp.value
              .trim()
              .split(/[\s,]+/)
              .map((s) => parseInt(s, 10))
              .filter((n) => Number.isInteger(n) && n > 0);
            const next = JSON.parse(JSON.stringify(renderState));
            if (isCol) next.col_clues[idx] = parsed;
            else next.row_clues[idx] = parsed;
            onEdit(next);
          };
          inp.addEventListener("keydown", (e) => {
            if (e.key === "Enter") commit();
            else if (e.key === "Escape") renderGrid(stage, solver, renderState, highlights, editable, onEdit, transition, panelTools);
          });
          inp.addEventListener("blur", commit);
          chip.innerHTML = "";
          chip.appendChild(inp);
          inp.focus();
          inp.select();
        });
      }
      return chip;
    };

    const colStrip = document.createElement("div");
    colStrip.className = "clue-col-strip";
    colStrip.style.gridTemplateColumns = `repeat(${cols}, ${cellSize}px)`;
    renderState.col_clues.forEach((cc, cIdx) => {
      colStrip.appendChild(makeEditableClueChip(cc, true, cIdx));
    });
    wrap.appendChild(colStrip);

    const rowStrip = document.createElement("div");
    rowStrip.className = "clue-row-strip";
    rowStrip.style.gridTemplateRows = `repeat(${rows}, ${cellSize}px)`;
    renderState.row_clues.forEach((rc, rIdx) => {
      rowStrip.appendChild(makeEditableClueChip(rc, false, rIdx));
    });
    wrap.appendChild(rowStrip);
    wrap.appendChild(boardEl);
    stage.appendChild(wrap);
  } else {
    stage.appendChild(boardEl);
  }

  if (mode === "permutation" && canEdit && permInputMode === "type" && permFocusAfterRender) {
    permFocusAfterRender = false;
    boardEl.focus();
  }
}
