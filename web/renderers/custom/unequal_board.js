import { animateStatePlace, animateStateBacktrack, animateStatePulse } from "/renderers/motion.js";

let focusedCell = null;

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function makeEmptyState(n) {
  return {
    size: n,
    board: Array.from({ length: n }, () => Array(n).fill(0)),
    h_ineq: Array.from({ length: n }, () => Array(Math.max(0, n - 1)).fill("")),
    v_ineq: Array.from({ length: Math.max(0, n - 1) }, () => Array(n).fill("")),
  };
}

function resizeState(state, n) {
  const next = makeEmptyState(n);
  const oldN = state?.size || state?.board?.length || 4;
  const copyN = Math.min(oldN, n);
  for (let r = 0; r < copyN; r++) {
    for (let c = 0; c < copyN; c++) {
      const v = state?.board?.[r]?.[c] ?? 0;
      next.board[r][c] = v <= n ? v : 0;
    }
  }
  for (let r = 0; r < copyN; r++) {
    for (let c = 0; c < Math.min(oldN - 1, n - 1); c++) {
      next.h_ineq[r][c] = state?.h_ineq?.[r]?.[c] || "";
    }
  }
  for (let r = 0; r < Math.min(oldN - 1, n - 1); r++) {
    for (let c = 0; c < copyN; c++) {
      next.v_ineq[r][c] = state?.v_ineq?.[r]?.[c] || "";
    }
  }
  return next;
}

function cycleIneq(cur) {
  if (cur === "") return "<";
  if (cur === "<") return ">";
  return "";
}

export function render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed = null, transition = null, panelTools = null) {
  stage.innerHTML = "";
  if (panelTools) panelTools.innerHTML = "";
  const toolsHost = panelTools || stage;
  const board = renderState?.board || [];
  const prevBoard = !editable && transition?.enabled ? (transition?.fromStep?.state?.board || transition?.prevStep?.state?.board) : null;
  const n = renderState?.size || board.length || 4;
  const hIneq = renderState?.h_ineq || Array.from({ length: n }, () => Array(Math.max(0, n - 1)).fill(""));
  const vIneq = renderState?.v_ineq || Array.from({ length: Math.max(0, n - 1) }, () => Array(n).fill(""));

  if (editable) {
    const bar = document.createElement("div");
    bar.className = "grid-toolbar";

    const sizeWrap = document.createElement("label");
    sizeWrap.style.display = "inline-flex";
    sizeWrap.style.alignItems = "center";
    sizeWrap.style.gap = "6px";
    sizeWrap.style.fontSize = "12px";
    sizeWrap.style.color = "var(--text-muted)";
    sizeWrap.textContent = "Size (N×N)";

    const sel = document.createElement("select");
    for (let d = 4; d <= 7; d++) {
      const opt = document.createElement("option");
      opt.value = String(d);
      opt.textContent = `${d}×${d}`;
      if (d === n) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener("change", () => {
      focusedCell = null;
      onEdit(resizeState(renderState, Number(sel.value)));
    });
    sizeWrap.appendChild(sel);
    bar.appendChild(sizeWrap);

    const btnClearNums = document.createElement("button");
    btnClearNums.type = "button";
    btnClearNums.className = "btn";
    btnClearNums.textContent = "Clear Numbers";
    btnClearNums.addEventListener("click", () => {
      const next = cloneState(renderState);
      next.board = Array.from({ length: n }, () => Array(n).fill(0));
      onEdit(next);
    });
    bar.appendChild(btnClearNums);

    const btnClearAll = document.createElement("button");
    btnClearAll.type = "button";
    btnClearAll.className = "btn";
    btnClearAll.textContent = "Clear All";
    btnClearAll.addEventListener("click", () => {
      focusedCell = null;
      onEdit(makeEmptyState(n));
    });
    bar.appendChild(btnClearAll);

    toolsHost.appendChild(bar);
  }

  const hlSet = new Set((highlights?.cells || []).map(([r, c]) => `${r},${c}`));
  const hlClass = `hl-${highlights?.color || "primary"}`;

  const availW = Math.max(300, (stage.clientWidth || 620) - 80);
  const availH = Math.max(300, (stage.clientHeight || 520) - 100);
  const gapSize = 22;
  const maxCellW = Math.floor((availW - (n - 1) * gapSize) / n);
  const maxCellH = Math.floor((availH - (n - 1) * gapSize) / n);
  const cellSize = Math.max(34, Math.min(68, Math.min(maxCellW, maxCellH)));

  const colTracks = [];
  const rowTracks = [];
  for (let i = 0; i < n; i++) {
    colTracks.push(`${cellSize}px`);
    rowTracks.push(`${cellSize}px`);
    if (i < n - 1) {
      colTracks.push(`${gapSize}px`);
      rowTracks.push(`${gapSize}px`);
    }
  }

  const frame = document.createElement("div");
  frame.className = "board-frame";
  frame.style.gridTemplateColumns = colTracks.join(" ");
  frame.style.gridTemplateRows = rowTracks.join(" ");
  frame.style.gap = "2px";
  frame.style.alignItems = "center";
  frame.style.justifyItems = "center";

  const makeIneqToggle = (sym, isVertical, onToggle, onClear) => {
    const slot = document.createElement("div");
    slot.style.width = `${gapSize}px`;
    slot.style.height = `${gapSize}px`;
    slot.style.display = "flex";
    slot.style.alignItems = "center";
    slot.style.justifyContent = "center";
    slot.style.borderRadius = "var(--radius-sm)";
    slot.style.fontWeight = "800";
    slot.style.fontSize = "15px";
    slot.style.lineHeight = "1";
    slot.style.userSelect = "none";

    const displayChar = isVertical
      ? (sym === "<" ? "∧" : sym === ">" ? "∨" : "")
      : sym;

    if (sym) {
      slot.style.color = "var(--accent-secondary)";
      slot.style.background = "var(--bg-panel)";
      slot.style.border = "1px solid var(--border)";
      slot.textContent = displayChar;
    } else {
      slot.style.color = "var(--text-muted)";
      slot.style.border = editable ? "1px dashed var(--border)" : "1px solid transparent";
      slot.textContent = editable ? "·" : "";
    }

    if (editable) {
      slot.style.cursor = "pointer";
      slot.title = "Click to cycle inequality (<, >, empty)";
      slot.addEventListener("click", onToggle);
      slot.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        onClear();
      });
    }
    return slot;
  };

  const gridSpan = 2 * n - 1;
  for (let gr = 0; gr < gridSpan; gr++) {
    for (let gc = 0; gc < gridSpan; gc++) {
      const rEven = gr % 2 === 0;
      const cEven = gc % 2 === 0;

      if (rEven && cEven) {
        const r = gr / 2;
        const c = gc / 2;
        const val = board[r]?.[c] ?? 0;
        const cell = document.createElement("div");
        cell.className = "grid-cell";
        cell.style.width = `${cellSize}px`;
        cell.style.height = `${cellSize}px`;
        cell.style.fontSize = `${Math.max(14, Math.floor(cellSize * 0.45))}px`;
        cell.style.fontWeight = "700";

        if (hlSet.has(`${r},${c}`)) {
          cell.classList.add(hlClass);
        }
        cell.textContent = val > 0 ? String(val) : "";
        if (val > 0) {
          cell.style.color = "var(--text-main)";
        }
        if (prevBoard) {
          const prevV = prevBoard[r]?.[c] ?? 0;
          if (prevV !== val) {
            if (transition.stepType === "backtrack" || (prevV > 0 && val === 0)) {
              animateStateBacktrack(cell, transition.durationMs);
            } else if (prevV === 0 && val > 0) {
              animateStatePlace(cell, transition.durationMs);
            } else {
              animateStatePulse(cell, transition.durationMs);
            }
          }
        }

        if (editable) {
          cell.tabIndex = 0;
          cell.style.cursor = "pointer";
          if (focusedCell === `${r},${c}`) {
            cell.style.outline = "2px solid var(--accent-primary)";
            cell.style.outlineOffset = "-2px";
          }
          const setCell = (nv) => {
            const next = cloneState(renderState);
            next.board[r][c] = nv;
            onEdit(next);
          };
          cell.addEventListener("click", () => {
            focusedCell = `${r},${c}`;
            setCell((val + 1) % (n + 1));
          });
          cell.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            focusedCell = `${r},${c}`;
            setCell(0);
          });
          cell.addEventListener("keydown", (e) => {
            if (e.key >= "0" && e.key <= String(n)) {
              e.preventDefault();
              focusedCell = `${r},${c}`;
              setCell(Number(e.key));
            } else if (e.key === "Backspace" || e.key === "Delete") {
              e.preventDefault();
              focusedCell = `${r},${c}`;
              setCell(0);
            }
          });
        }
        frame.appendChild(cell);
      } else if (rEven && !cEven) {
        const r = gr / 2;
        const c = (gc - 1) / 2;
        const sym = hIneq[r]?.[c] || "";
        frame.appendChild(
          makeIneqToggle(
            sym,
            false,
            () => {
              const next = cloneState(renderState);
              next.h_ineq[r][c] = cycleIneq(sym);
              onEdit(next);
            },
            () => {
              const next = cloneState(renderState);
              next.h_ineq[r][c] = "";
              onEdit(next);
            },
          ),
        );
      } else if (!rEven && cEven) {
        const r = (gr - 1) / 2;
        const c = gc / 2;
        const sym = vIneq[r]?.[c] || "";
        frame.appendChild(
          makeIneqToggle(
            sym,
            true,
            () => {
              const next = cloneState(renderState);
              next.v_ineq[r][c] = cycleIneq(sym);
              onEdit(next);
            },
            () => {
              const next = cloneState(renderState);
              next.v_ineq[r][c] = "";
              onEdit(next);
            },
          ),
        );
      } else {
        const spacer = document.createElement("div");
        spacer.style.width = `${gapSize}px`;
        spacer.style.height = `${gapSize}px`;
        frame.appendChild(spacer);
      }
    }
  }

  stage.appendChild(frame);
}
