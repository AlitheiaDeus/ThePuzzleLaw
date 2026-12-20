// Custom interactive SVG renderer & editor for Ring Swap (touching cyclic rings).
const SVG_NS = "http://www.w3.org/2000/svg";

let mode = "swap"; // "swap" | "edit"
let selectedSlotId = -1;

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
    slots: (s.slots || []).map((slot, i) => ({
      id: slot.id ?? i,
      label: slot.label ?? `S${i}`,
      piece: slot.piece ?? "",
      target: slot.target ?? "",
      bg: slot.bg ?? "",
      matched: Boolean(slot.matched),
    })),
    rings: (s.rings || []).map((r, i) => ({
      name: r.name ?? `R${i}`,
      slots: (r.slots || []).slice(),
    })),
    matched: s.matched ?? 0,
    total: s.total ?? (s.slots ? s.slots.length : 0),
  };
}

function recomputeMatched(state) {
  let matched = 0;
  for (const s of state.slots) {
    s.matched = s.piece === s.target;
    if (s.matched) matched++;
  }
  state.matched = matched;
  state.total = state.slots.length;
}

function computeLayout(state) {
  // Default crisp 4-6-4 touching layout
  const byId = {};
  const is464 =
    state.rings.length === 3 &&
    state.rings[0].slots.length === 4 &&
    state.rings[1].slots.length === 6 &&
    state.rings[2].slots.length === 4;

  const ringCircles = [];
  if (is464) {
    const cxL = 135, cxM = 365, cxR = 595;
    const cy = 205;
    const rL = 95, rM = 135, rR = 95;
    const [L, M, R] = state.rings;

    // L: [L0 top, L1=M0 right, L2 bottom, L3 left]
    const lAngles = [-90, 0, 90, 180];
    L.slots.forEach((id, i) => {
      const a = (lAngles[i] * Math.PI) / 180;
      byId[id] = { x: cxL + rL * Math.cos(a), y: cy + rL * Math.sin(a) };
    });

    // M: [M0=L1 left(180), M1 top-left(-120), M2 top-right(-60), M3=R3 right(0), M4 bot-right(60), M5 bot-left(120)]
    const mAngles = [180, -120, -60, 0, 60, 120];
    M.slots.forEach((id, i) => {
      const a = (mAngles[i] * Math.PI) / 180;
      byId[id] = { x: cxM + rM * Math.cos(a), y: cy + rM * Math.sin(a) };
    });

    // R: [R0 top, R1 right, R2 bottom, R3=M3 left]
    const rAngles = [-90, 0, 90, 180];
    R.slots.forEach((id, i) => {
      const a = (rAngles[i] * Math.PI) / 180;
      byId[id] = { x: cxR + rR * Math.cos(a), y: cy + rR * Math.sin(a) };
    });

    // Place shared slots precisely at midpoints of adjacent ring centers
    byId[L.slots[1]] = { x: (cxL + rL + cxM - rM) / 2, y: cy };
    byId[M.slots[3]] = { x: (cxM + rM + cxR - rR) / 2, y: cy };

    ringCircles.push({ name: L.name, cx: cxL, cy, r: rL });
    ringCircles.push({ name: M.name, cx: cxM, cy, r: rM });
    ringCircles.push({ name: R.name, cx: cxR, cy, r: rR });
    return { width: 730, height: 410, positions: byId, ringCircles };
  }

  // Generic horizontal ring fallback
  const spacing = 220;
  let cx = 130;
  const cy = 200;
  state.rings.forEach((ring) => {
    const r = Math.max(85, ring.slots.length * 20);
    ringCircles.push({ name: ring.name, cx, cy, r });
    ring.slots.forEach((id, i) => {
      if (!byId[id]) {
        const a = (-Math.PI / 2) + (2 * Math.PI * i) / ring.slots.length;
        byId[id] = { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
      }
    });
    cx += spacing;
  });
  return { width: Math.max(460, cx), height: 400, positions: byId, ringCircles };
}

function findSharedSwapRing(rings, a, b) {
  for (const ring of rings) {
    const ia = ring.slots.indexOf(a);
    const ib = ring.slots.indexOf(b);
    if (ia !== -1 && ib !== -1) {
      const k = ring.slots.length;
      const dist = Math.min(Math.abs(ib - ia), k - Math.abs(ib - ia));
      if (dist >= 2) return ring;
    }
  }
  return null;
}

function applySwapThenRotateCW(state, ring, a, b) {
  const byId = new Map(state.slots.map((s) => [s.id, s]));
  const sa = byId.get(a);
  const sb = byId.get(b);
  if (!sa || !sb) return;
  const tmp = sa.piece;
  sa.piece = sb.piece;
  sb.piece = tmp;

  const k = ring.slots.length;
  const vals = ring.slots.map((id) => byId.get(id).piece);
  for (let i = 0; i < k; i++) {
    byId.get(ring.slots[i]).piece = vals[(i - 1 + k) % k];
  }
  recomputeMatched(state);
}

function shortLabel(text, maxLen = 10) {
  const s = String(text || "");
  return s.length > maxLen ? s.slice(0, maxLen - 1) + "…" : s;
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

  const state = cloneState(renderState || solver?.initial_state || { slots: [], rings: [] });
  recomputeMatched(state);
  if (setSolveAllowed) setSolveAllowed(state.slots.length > 0 && state.rings.length > 0);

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

  const solved = state.total > 0 && state.matched === state.total;
  const matchBadge = document.createElement("span");
  matchBadge.textContent = `Matched: ${state.matched} / ${state.total}`;
  matchBadge.style.padding = "4px 10px";
  matchBadge.style.borderRadius = "999px";
  matchBadge.style.fontWeight = "700";
  matchBadge.style.border = "1px solid var(--border-color, rgba(255,255,255,0.2))";
  matchBadge.style.background = solved ? "var(--accent-secondary, #22c55e)" : "var(--bg-panel, #1e293b)";
  matchBadge.style.color = solved ? "#0b1120" : "var(--text-main, #e2e8f0)";
  statusBar.appendChild(matchBadge);

  if (editable) {
    for (const [m, label] of [["swap", "Swap+Rotate"], ["edit", "Edit Slot"]]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.style.padding = "4px 10px";
      btn.style.borderRadius = "999px";
      btn.style.fontSize = "12px";
      btn.style.cursor = "pointer";
      btn.style.border = "1px solid var(--border-color, rgba(255,255,255,0.2))";
      btn.style.background = mode === m ? "var(--accent-primary, #38bdf8)" : "var(--bg-panel, #1e293b)";
      btn.style.color = mode === m ? "#0b1120" : "var(--text-main, #e2e8f0)";
      btn.style.fontWeight = mode === m ? "700" : "500";
      btn.addEventListener("click", () => {
        mode = m;
        selectedSlotId = -1;
        render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      });
      statusBar.appendChild(btn);
    }
  }
  wrapper.appendChild(statusBar);

  // SVG Ring Diagram
  const layout = computeLayout(state);
  const svg = el("svg", {
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: layout.width,
    height: layout.height,
    style: "max-width:100%; height:auto; user-select:none;",
  });

  const activeRingName = highlights?.ring || null;
  const swapPair = Array.isArray(highlights?.swap) ? highlights.swap : null;
  const rotDir = highlights?.rotate_dir || "cw";

  // Draw rings
  for (const rc of layout.ringCircles) {
    const isActive = activeRingName === rc.name;
    el("circle", {
      cx: rc.cx,
      cy: rc.cy,
      r: rc.r,
      fill: "none",
      stroke: isActive ? "var(--accent-primary, #38bdf8)" : "var(--border-color, rgba(148,163,184,0.35))",
      "stroke-width": isActive ? 4 : 2.5,
      "stroke-dasharray": isActive ? "8 4" : "none",
    }, svg);

    const lbl = el("text", {
      x: rc.cx,
      y: rc.cy - 4,
      "text-anchor": "middle",
      "font-size": 16,
      "font-weight": "800",
      fill: isActive ? "var(--accent-primary, #38bdf8)" : "var(--text-muted, #94a3b8)",
    }, svg);
    lbl.textContent = rc.name;

    const dirText = el("text", {
      x: rc.cx,
      y: rc.cy + 14,
      "text-anchor": "middle",
      "font-size": 11,
      fill: isActive ? "var(--accent-hot, #f59e0b)" : "var(--text-muted, #64748b)",
    }, svg);
    dirText.textContent = isActive ? (rotDir === "ccw" ? "↺ CCW" : "↻ CW") : "↻";
  }

  // Draw swap arc highlight
  if (swapPair && swapPair.length === 2) {
    const p1 = layout.positions[swapPair[0]];
    const p2 = layout.positions[swapPair[1]];
    if (p1 && p2) {
      el("line", {
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        stroke: "var(--accent-hot, #f59e0b)",
        "stroke-width": 3,
        "stroke-dasharray": "6 4",
      }, svg);
    }
  }

  // Determine shared/tangent slots
  const ringMembership = {};
  for (const r of state.rings) {
    for (const id of r.slots) ringMembership[id] = (ringMembership[id] || 0) + 1;
  }

  // Draw slots
  for (const slot of state.slots) {
    const pos = layout.positions[slot.id];
    if (!pos) continue;
    const isSel = editable && mode === "swap" && selectedSlotId === slot.id;
    const isSwapped = swapPair && swapPair.includes(slot.id);
    const isTangent = (ringMembership[slot.id] || 0) > 1;
    const r = isTangent ? 36 : 33;

    const g = el("g", { style: editable ? "cursor:pointer;" : "cursor:default;" }, svg);
    el("circle", {
      cx: pos.x,
      cy: pos.y,
      r,
      fill: "var(--bg-panel, #0f172a)",
      stroke: isSel
        ? "var(--accent-primary, #38bdf8)"
        : isSwapped
          ? "var(--accent-hot, #f59e0b)"
          : slot.matched
            ? "var(--accent-secondary, #22c55e)"
            : isTangent
              ? "var(--accent-primary, #38bdf8)"
              : "var(--border-color, rgba(148,163,184,0.45))",
      "stroke-width": isSel || isSwapped || slot.matched ? 3.5 : 2,
    }, g);

    // Slot label (top tiny)
    const idLbl = el("text", {
      x: pos.x,
      y: pos.y - 14,
      "text-anchor": "middle",
      "font-size": 9,
      fill: "var(--text-muted, #94a3b8)",
      "pointer-events": "none",
    }, g);
    idLbl.textContent = slot.label;

    // Animal piece (center bold)
    const pLbl = el("text", {
      x: pos.x,
      y: pos.y + 3,
      "text-anchor": "middle",
      "font-size": 11,
      "font-weight": "700",
      fill: slot.matched ? "var(--accent-secondary, #22c55e)" : "var(--text-main, #f1f5f9)",
      "pointer-events": "none",
    }, g);
    pLbl.textContent = shortLabel(slot.piece, 10);

    // Target / background (bottom small)
    const tLbl = el("text", {
      x: pos.x,
      y: pos.y + 17,
      "text-anchor": "middle",
      "font-size": 9,
      fill: "var(--text-muted, #94a3b8)",
      "pointer-events": "none",
    }, g);
    tLbl.textContent = `→ ${shortLabel(slot.target, 9)}`;

    const title = el("title", {}, g);
    title.textContent = `${slot.label}: piece=${slot.piece}, target=${slot.target}${slot.bg ? ` (${slot.bg})` : ""}`;

    if (editable) {
      g.addEventListener("click", () => {
        if (mode === "edit") {
          const nextPiece = window.prompt(`Piece at ${slot.label}:`, slot.piece);
          if (nextPiece === null) return;
          const nextTarget = window.prompt(`Target animal at ${slot.label}:`, slot.target);
          if (nextTarget === null) return;
          slot.piece = nextPiece.trim();
          slot.target = nextTarget.trim();
          recomputeMatched(state);
          if (onEdit) onEdit(state);
          return;
        }
        // Swap+Rotate mode
        if (selectedSlotId === -1) {
          selectedSlotId = slot.id;
          render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
          return;
        }
        if (selectedSlotId === slot.id) {
          selectedSlotId = -1;
          render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
          return;
        }
        const sharedRing = findSharedSwapRing(state.rings, selectedSlotId, slot.id);
        if (!sharedRing) {
          selectedSlotId = slot.id;
          render(stage, solver, state, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
          return;
        }
        applySwapThenRotateCW(state, sharedRing, selectedSlotId, slot.id);
        selectedSlotId = -1;
        if (onEdit) onEdit(state);
      });
    }
  }

  wrapper.appendChild(svg);

  if (editable) {
    const hint = document.createElement("div");
    hint.style.fontSize = "11px";
    hint.style.opacity = "0.75";
    hint.textContent = mode === "swap"
      ? "Click two non-adjacent slots on the same ring to swap them and rotate that ring CW."
      : "Click any slot to edit its current piece and target animal.";
    wrapper.appendChild(hint);
  }

  stage.appendChild(wrapper);
}
