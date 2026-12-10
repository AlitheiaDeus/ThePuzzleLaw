import { animateStatePlace, animateStateBacktrack, animateStatePulse } from "/renderers/motion.js";

let focusedTarget = null;

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function makeEmptyState(n) {
  return {
    size: n,
    top: Array(n).fill(0),
    bottom: Array(n).fill(0),
    left: Array(n).fill(0),
    right: Array(n).fill(0),
    board: Array.from({ length: n }, () => Array(n).fill(0)),
  };
}

function resizeState(state, n) {
  const next = makeEmptyState(n);
  const oldN = state?.size || state?.board?.length || 4;
  const copyLen = Math.min(oldN, n);
  for (let i = 0; i < copyLen; i++) {
    const t = state?.top?.[i] ?? 0;
    const b = state?.bottom?.[i] ?? 0;
    const l = state?.left?.[i] ?? 0;
    const r = state?.right?.[i] ?? 0;
    next.top[i] = t <= n ? t : 0;
    next.bottom[i] = b <= n ? b : 0;
    next.left[i] = l <= n ? l : 0;
    next.right[i] = r <= n ? r : 0;
  }
  for (let r = 0; r < copyLen; r++) {
    for (let c = 0; c < copyLen; c++) {
      const v = state?.board?.[r]?.[c] ?? 0;
      next.board[r][c] = v <= n ? v : 0;
    }
  }
  return next;
}

export function render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed = null, transition = null, panelTools = null) {
  stage.innerHTML = "";
  if (panelTools) panelTools.innerHTML = "";
  const toolsHost = panelTools || stage;
  const board = renderState?.board || [];
  const prevBoard = !editable && transition?.enabled ? (transition?.fromStep?.state?.board || transition?.prevStep?.state?.board) : null;
  const n = renderState?.size || board.length || 4;
  const top = renderState?.top || Array(n).fill(0);
  const bottom = renderState?.bottom || Array(n).fill(0);
  const left = renderState?.left || Array(n).fill(0);
  const right = renderState?.right || Array(n).fill(0);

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
      focusedTarget = null;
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
      focusedTarget = null;
      onEdit(makeEmptyState(n));
    });
    bar.appendChild(btnClearAll);

    toolsHost.appendChild(bar);
  }

  const hlSet = new Set((highlights?.cells || []).map(([r, c]) => `${r},${c}`));
  const hlClass = `hl-${highlights?.color || "primary"}`;

  const totalSpan = n + 2;
  const availW = Math.max(300, (stage.clientWidth || 620) - 80);
  const availH = Math.max(300, (stage.clientHeight || 520) - 100);
  const cellSize = Math.max(32, Math.min(68, Math.floor(Math.min(availW, availH) / totalSpan) - 4));

  const frame = document.createElement("div");
  frame.className = "board-frame";
  frame.style.gridTemplateColumns = `repeat(${totalSpan}, ${cellSize}px)`;
  frame.style.gap = "4px";
  frame.style.alignItems = "center";
  frame.style.justifyItems = "center";

  const makeClueCell = (side, idx, val, arrowLabel) => {
    const el = document.createElement("div");
    el.style.width = `${cellSize}px`;
    el.style.height = `${cellSize}px`;
    el.style.display = "flex";
    el.style.alignItems = "center";
    el.style.justifyContent = "center";
    el.style.borderRadius = "var(--radius-sm)";
    el.style.fontWeight = "700";
    el.style.fontSize = `${Math.max(13, Math.floor(cellSize * 0.42))}px`;
    el.style.userSelect = "none";
    el.style.background = val > 0 ? "var(--bg-panel)" : "transparent";
    el.style.border = val > 0 ? "1px solid var(--accent-secondary)" : "1px dashed var(--border)";
    el.style.color = val > 0 ? "var(--accent-secondary)" : "var(--text-muted)";
    el.textContent = val > 0 ? String(val) : (editable ? "·" : "");
    el.title = `${side} clue ${idx + 1} (${arrowLabel})`;

    if (editable) {
      el.tabIndex = 0;
      el.style.cursor = "pointer";
      if (focusedTarget === `${side}:${idx}`) {
        el.style.outline = "2px solid var(--accent-primary)";
        el.style.outlineOffset = "-2px";
      }
      const setClue = (nv) => {
        const next = cloneState(renderState);
        next[side][idx] = nv;
        onEdit(next);
      };
      el.addEventListener("click", () => {
        focusedTarget = `${side}:${idx}`;
        setClue((val + 1) % (n + 1));
      });
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        focusedTarget = `${side}:${idx}`;
        setClue(0);
      });
      el.addEventListener("keydown", (e) => {
        if (e.key >= "0" && e.key <= String(n)) {
          e.preventDefault();
          focusedTarget = `${side}:${idx}`;
          setClue(Number(e.key));
        } else if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault();
          focusedTarget = `${side}:${idx}`;
          setClue(0);
        }
      });
    }
    return el;
  };

  for (let gr = 0; gr < totalSpan; gr++) {
    for (let gc = 0; gc < totalSpan; gc++) {
      const isTopEdge = gr === 0;
      const isBottomEdge = gr === totalSpan - 1;
      const isLeftEdge = gc === 0;
      const isRightEdge = gc === totalSpan - 1;

      if ((isTopEdge || isBottomEdge) && (isLeftEdge || isRightEdge)) {
        const corner = document.createElement("div");
        corner.style.width = `${cellSize}px`;
        corner.style.height = `${cellSize}px`;
        frame.appendChild(corner);
      } else if (isTopEdge) {
        frame.appendChild(makeClueCell("top", gc - 1, top[gc - 1] ?? 0, "looking down"));
      } else if (isBottomEdge) {
        frame.appendChild(makeClueCell("bottom", gc - 1, bottom[gc - 1] ?? 0, "looking up"));
      } else if (isLeftEdge) {
        frame.appendChild(makeClueCell("left", gr - 1, left[gr - 1] ?? 0, "looking right"));
      } else if (isRightEdge) {
        frame.appendChild(makeClueCell("right", gr - 1, right[gr - 1] ?? 0, "looking left"));
      } else {
        const r = gr - 1;
        const c = gc - 1;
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
          if (focusedTarget === `cell:${r},${c}`) {
            cell.style.outline = "2px solid var(--accent-primary)";
            cell.style.outlineOffset = "-2px";
          }
          const setCell = (nv) => {
            const next = cloneState(renderState);
            next.board[r][c] = nv;
            onEdit(next);
          };
          cell.addEventListener("click", () => {
            focusedTarget = `cell:${r},${c}`;
            setCell((val + 1) % (n + 1));
          });
          cell.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            focusedTarget = `cell:${r},${c}`;
            setCell(0);
          });
          cell.addEventListener("keydown", (e) => {
            if (e.key >= "0" && e.key <= String(n)) {
              e.preventDefault();
              focusedTarget = `cell:${r},${c}`;
              setCell(Number(e.key));
            } else if (e.key === "Backspace" || e.key === "Delete") {
              e.preventDefault();
              focusedTarget = `cell:${r},${c}`;
              setCell(0);
            }
          });
        }
        frame.appendChild(cell);
      }
    }
  }

  stage.appendChild(frame);
}
