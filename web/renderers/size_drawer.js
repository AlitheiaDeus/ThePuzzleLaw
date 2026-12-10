/**
 * Shared grid size selector drawer (hover-grid + custom fallback).
 */

export function createSizeDrawer({
  rows,
  cols,
  minDim = 2,
  maxDim = 9,
  step = 1,
  isSquare = false,
  onApply,
}) {
  const snapDim = (val) => {
    const clamped = Math.max(minDim, Math.min(maxDim, val));
    return minDim + Math.round((clamped - minDim) / step) * step;
  };

  const wrap = document.createElement("div");
  wrap.className = "size-drawer-wrap";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "btn size-drawer-trigger";
  trigger.textContent = isSquare ? `Size: ${rows} × ${rows} ▾` : `Size: ${cols} × ${rows} ▾`;

  const popover = document.createElement("div");
  popover.className = "size-drawer-popover";

  const gridCap = Math.min(9, maxDim);
  const gridEl = document.createElement("div");
  gridEl.className = "size-drawer-grid";
  gridEl.style.gridTemplateColumns = `repeat(${gridCap}, 18px)`;

  const readout = document.createElement("div");
  readout.className = "size-drawer-readout";

  const formatReadout = (r, c) =>
    isSquare ? `Size: ${r} × ${r}` : `Columns: ${c}  Rows: ${r}`;
  readout.textContent = formatReadout(rows, cols);

  const cells = [];
  const updateHighlight = (hoverR, hoverC) => {
    const targetR = isSquare ? snapDim(Math.max(hoverR, hoverC)) : snapDim(hoverR);
    const targetC = isSquare ? targetR : snapDim(hoverC);
    for (const item of cells) {
      item.el.classList.toggle("active", item.r <= targetR && item.c <= targetC);
    }
    readout.textContent = formatReadout(targetR, targetC);
  };

  const closeDrawer = () => {
    popover.classList.remove("open");
  };

  for (let r = 1; r <= gridCap; r++) {
    for (let c = 1; c <= gridCap; c++) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "size-drawer-cell";
      const isValid =
        r >= minDim && c >= minDim && (r - minDim) % step === 0 && (c - minDim) % step === 0;
      if (!isValid) cell.classList.add("disabled");
      cell.title = isSquare ? `${Math.max(r, c)}×${Math.max(r, c)}` : `${c}×${r}`;
      cell.addEventListener("mouseenter", () => updateHighlight(r, c));
      cell.addEventListener("click", (e) => {
        e.stopPropagation();
        const pickedR = isSquare ? snapDim(Math.max(r, c)) : snapDim(r);
        const pickedC = isSquare ? pickedR : snapDim(c);
        closeDrawer();
        if (pickedR !== rows || pickedC !== cols) {
          onApply(pickedR, pickedC);
        }
      });
      gridEl.appendChild(cell);
      cells.push({ r, c, el: cell });
    }
  }

  gridEl.addEventListener("mouseleave", () => updateHighlight(rows, cols));
  updateHighlight(rows, cols);

  // Custom size fallback for > 9x9 or exact dimensions
  const customRow = document.createElement("div");
  customRow.className = "size-drawer-custom";

  const colsInp = document.createElement("input");
  colsInp.type = "number";
  colsInp.min = String(minDim);
  colsInp.max = String(maxDim);
  colsInp.step = String(step);
  colsInp.value = String(cols);
  colsInp.title = isSquare ? "Size (N)" : "Columns";

  const rowsInp = document.createElement("input");
  rowsInp.type = "number";
  rowsInp.min = String(minDim);
  rowsInp.max = String(maxDim);
  rowsInp.step = String(step);
  rowsInp.value = String(rows);
  rowsInp.title = "Rows";

  const applyBtn = document.createElement("button");
  applyBtn.type = "button";
  applyBtn.className = "btn btn-solve";
  applyBtn.textContent = "Apply";

  const submitCustom = () => {
    const rawC = parseInt(colsInp.value, 10);
    const rawR = isSquare ? rawC : parseInt(rowsInp.value, 10);
    if (!Number.isInteger(rawR) || !Number.isInteger(rawC)) return;
    const nr = snapDim(rawR);
    const nc = isSquare ? nr : snapDim(rawC);
    closeDrawer();
    if (nr !== rows || nc !== cols) {
      onApply(nr, nc);
    }
  };

  applyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    submitCustom();
  });

  for (const inp of [colsInp, rowsInp]) {
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submitCustom();
      } else if (e.key === "Escape") {
        closeDrawer();
      }
    });
  }

  if (isSquare) {
    const lbl = document.createElement("span");
    lbl.textContent = "Custom:";
    const suffix = document.createElement("span");
    suffix.textContent = `× ${colsInp.value}`;
    colsInp.addEventListener("input", () => {
      suffix.textContent = `× ${colsInp.value || "?"}`;
    });
    customRow.append(lbl, colsInp, suffix, applyBtn);
  } else {
    const xSpan = document.createElement("span");
    xSpan.textContent = "×";
    customRow.append(colsInp, xSpan, rowsInp, applyBtn);
  }

  popover.append(gridEl, readout, customRow);
  wrap.append(trigger, popover);

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = !popover.classList.contains("open");
    if (willOpen) {
      updateHighlight(rows, cols);
      popover.classList.add("open");
    } else {
      closeDrawer();
    }
  });

  const onDocClick = (e) => {
    if (!wrap.isConnected) {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onDocKey);
      return;
    }
    if (!wrap.contains(e.target)) closeDrawer();
  };
  const onDocKey = (e) => {
    if (!wrap.isConnected) {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onDocKey);
      return;
    }
    if (e.key === "Escape") closeDrawer();
  };
  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onDocKey);

  return wrap;
}
