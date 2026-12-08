/**
 * Shared drag-to-paint state helper for grid and custom board renderers.
 * Ensures a single pointerup/pointercancel listener resets active drag state
 * and prevents re-visiting the same cell/edge within a single stroke.
 */

const dragState = {
  active: false,
  targetVal: null,
  visited: new Set(),
};

let boundGlobal = false;

function ensureGlobalReset() {
  if (boundGlobal || typeof window === "undefined") return;
  boundGlobal = true;
  const reset = () => {
    dragState.active = false;
    dragState.targetVal = null;
    dragState.visited.clear();
  };
  window.addEventListener("pointerup", reset);
  window.addEventListener("pointercancel", reset);
}

export function beginDragPaint(key, targetVal) {
  ensureGlobalReset();
  dragState.active = true;
  dragState.targetVal = targetVal;
  dragState.visited = new Set([key]);
}

export function continueDragPaint(key) {
  if (!dragState.active) return null;
  if (dragState.visited.has(key)) return null;
  dragState.visited.add(key);
  return dragState.targetVal;
}

export function isDragPaintActive() {
  return dragState.active;
}
