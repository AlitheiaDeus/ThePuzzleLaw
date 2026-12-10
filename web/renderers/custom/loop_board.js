import { zoneTint } from "/renderers/palette.js";
import { animateStrokeDraw, animateStateBacktrack } from "/renderers/motion.js";
import { beginDragPaint, continueDragPaint } from "/renderers/drag_paint.js";

const PALISADE_ZONE_COLORS = Array.from({ length: 12 }, (_, i) => zoneTint(i, 18));

function validDivisors(total) {
  const out = [];
  for (let k = 2; k <= total; k++) {
    if (total % k === 0) out.push(k);
  }
  return out;
}

export function render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed = null, transition = null, panelTools = null) {
  stage.innerHTML = "";
  if (panelTools) panelTools.innerHTML = "";
  const toolsHost = panelTools || stage;
  const clues = renderState?.cell_clues || [];
  const rows = renderState?.rows || renderState?.size || clues.length || 4;
  const cols = renderState?.cols || renderState?.size || clues[0]?.length || 4;
  const hEdges = renderState?.h_edges || [];
  const vEdges = renderState?.v_edges || [];
  const prevRef = !editable && transition?.enabled ? (transition?.fromStep?.state || transition?.prevStep?.state) : null;
  const prevH = prevRef?.h_edges || null;
  const prevV = prevRef?.v_edges || null;
  const zones = renderState?.zones || null;
  const cellRegions = renderState?.cell_regions || null;
  const REGION_COLORS = [
    "rgba(56, 189, 248, 0.16)",  // 0: Sea (Outside)
    "rgba(74, 222, 128, 0.24)",  // 1: Isle (Inside)
    "rgba(251, 191, 36, 0.20)",  // 2: Cluster A
    "rgba(192, 132, 252, 0.20)", // 3: Cluster B
    "rgba(251, 113, 133, 0.20)", // 4: Cluster A2
    "rgba(45, 212, 191, 0.20)",  // 5: Cluster B2
  ];
  const hasRegionSize = renderState?.region_size !== undefined;

  if (editable) {
    const bar = document.createElement("div");
    bar.className = "grid-toolbar";

    const makeNum = (labelText, curVal, onPick) => {
      const wrap = document.createElement("label");
      wrap.style.display = "inline-flex";
      wrap.style.alignItems = "center";
      wrap.style.gap = "5px";
      wrap.style.fontSize = "12px";
      wrap.style.color = "var(--text-muted)";
      wrap.textContent = labelText;
      const sel = document.createElement("select");
      for (let d = 2; d <= 9; d++) {
        const o = document.createElement("option");
        o.value = String(d);
        o.textContent = String(d);
        if (d === curVal) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener("change", () => onPick(Number(sel.value)));
      wrap.appendChild(sel);
      return wrap;
    };

    const applyResize = (nr, nc, newK = null) => {
      const next = JSON.parse(JSON.stringify(renderState));
      next.rows = nr;
      next.cols = nc;
      if ("size" in next) next.size = nr === nc ? nr : Math.max(nr, nc);
      next.cell_clues = Array.from({ length: nr }, () => Array(nc).fill(null));
      next.h_edges = Array.from({ length: nr + 1 }, () => Array(nc).fill(0));
      next.v_edges = Array.from({ length: nr }, () => Array(nc + 1).fill(0));
      delete next.zones;
      if (hasRegionSize) {
        const divs = validDivisors(nr * nc);
        const curK = newK ?? renderState.region_size;
        next.region_size = divs.includes(curK)
          ? curK
          : divs.reduce((a, b) => (Math.abs(b - curK) < Math.abs(a - curK) ? b : a), divs[0] || nr);
      }
      onEdit(next);
    };

    bar.appendChild(makeNum("Rows", rows, (nr) => applyResize(nr, cols)));
    bar.appendChild(makeNum("Columns", cols, (nc) => applyResize(rows, nc)));

    if (hasRegionSize) {
      const kWrap = document.createElement("label");
      kWrap.style.display = "inline-flex";
      kWrap.style.alignItems = "center";
      kWrap.style.gap = "5px";
      kWrap.style.fontSize = "12px";
      kWrap.style.color = "var(--text-muted)";
      kWrap.textContent = "Region Size (K)";
      const kSel = document.createElement("select");
      const divs = validDivisors(rows * cols);
      const curK = renderState.region_size;
      const opts = divs.includes(curK) ? divs : [curK, ...divs];
      for (const k of opts) {
        const o = document.createElement("option");
        o.value = String(k);
        o.textContent = String(k);
        if (k === curK) o.selected = true;
        kSel.appendChild(o);
      }
      kSel.addEventListener("change", () => applyResize(rows, cols, Number(kSel.value)));
      kWrap.appendChild(kSel);
      bar.appendChild(kWrap);
    }

    toolsHost.appendChild(bar);
  }

  const maxSpan = Math.max(rows, cols);
  const cell = Math.max(40, Math.min(72, Math.floor(380 / maxSpan)));
  const pad = 28;
  const width = cols * cell + pad * 2;
  const height = rows * cell + pad * 2;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "puzzle-svg-board");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  if (editable) {
    svg.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  const ns = "http://www.w3.org/2000/svg";
  const fillLayer = document.createElementNS(ns, "g");
  fillLayer.setAttribute("class", "theme-fill-layer");
  const strokeLayer = document.createElementNS(ns, "g");
  strokeLayer.setAttribute("class", "theme-stroke-layer");
  const textLayer = document.createElementNS(ns, "g");
  textLayer.setAttribute("class", "theme-text-layer");
  const hitLayer = document.createElementNS(ns, "g");
  hitLayer.setAttribute("class", "theme-hit-layer");
  svg.append(fillLayer, strokeLayer, textLayer, hitLayer);

  // Cell zone tint (Palisade regions) + clickable clues (0-3)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (zones && zones[r] && zones[r][c] !== undefined && zones[r][c] >= 0) {
        const rect = document.createElementNS(ns, "rect");
        rect.setAttribute("x", String(pad + c * cell));
        rect.setAttribute("y", String(pad + r * cell));
        rect.setAttribute("width", String(cell));
        rect.setAttribute("height", String(cell));
        rect.setAttribute("fill", PALISADE_ZONE_COLORS[zones[r][c] % PALISADE_ZONE_COLORS.length]);
        fillLayer.appendChild(rect);
      } else if (cellRegions && cellRegions[r] && cellRegions[r][c] !== null && cellRegions[r][c] !== undefined) {
        const reg = cellRegions[r][c];
        const fillCol = reg < 2 ? REGION_COLORS[reg] : REGION_COLORS[2 + ((reg - 2) % 4)];
        const rect = document.createElementNS(ns, "rect");
        rect.setAttribute("x", String(pad + c * cell));
        rect.setAttribute("y", String(pad + r * cell));
        rect.setAttribute("width", String(cell));
        rect.setAttribute("height", String(cell));
        rect.setAttribute("fill", fillCol);
        fillLayer.appendChild(rect);
      }

      const val = clues[r]?.[c];
      const txt = document.createElementNS(ns, "text");
      txt.setAttribute("x", String(pad + c * cell + cell / 2));
      txt.setAttribute("y", String(pad + r * cell + cell / 2 + 7));
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("fill", val === null || val === undefined ? "transparent" : "var(--text-main)");
      txt.setAttribute("font-size", String(Math.max(15, Math.floor(cell * 0.34))));
      txt.setAttribute("font-weight", "700");
      txt.textContent = val === null || val === undefined ? "·" : String(val);
      if (editable) {
        txt.style.cursor = "pointer";
        txt.addEventListener("click", () => {
          const next = JSON.parse(JSON.stringify(renderState));
          const cur = next.cell_clues[r][c];
          next.cell_clues[r][c] = cur === null || cur === undefined ? 0 : cur >= 3 ? null : cur + 1;
          onEdit(next);
        });
        txt.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          if (renderState.cell_clues?.[r]?.[c] !== null && renderState.cell_clues?.[r]?.[c] !== undefined) {
            const next = JSON.parse(JSON.stringify(renderState));
            next.cell_clues[r][c] = null;
            onEdit(next);
          }
        });
      }
      textLayer.appendChild(txt);
    }
  }

  const hlList = Array.isArray(highlights.edges) ? highlights.edges : (highlights.edge ? [highlights.edge] : []);
  const isEdgeHl = (k, r, c) => hlList.some((e) => e[0] === k && e[1] === r && e[2] === c);

  // Horizontal edges
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c < cols; c++) {
      const st = hEdges[r]?.[c] || 0;
      const isHl = isEdgeHl("h", r, c);
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", String(pad + c * cell));
      line.setAttribute("y1", String(pad + r * cell));
      line.setAttribute("x2", String(pad + (c + 1) * cell));
      line.setAttribute("y2", String(pad + r * cell));
      line.setAttribute(
        "stroke",
        st === 1
          ? (isHl ? "var(--accent-secondary)" : "var(--accent-primary)")
          : st === -1
            ? (isHl ? "var(--accent-hot)" : "color-mix(in srgb, var(--accent-hot) 45%, transparent)")
            : (isHl ? "var(--accent-warm)" : "var(--grid-line, rgba(255,255,255,0.22))"),
      );
      line.setAttribute("stroke-width", st === 1 ? "5" : st === -1 ? (isHl ? "3" : "2") : isHl ? "3" : "1.5");
      if (st === -1) line.setAttribute("stroke-dasharray", "3 5");
      line.setAttribute("stroke-linecap", "round");
      strokeLayer.appendChild(line);
      if (prevH) {
        const pst = prevH[r]?.[c] || 0;
        if (pst !== 1 && st === 1) {
          animateStrokeDraw(line, Math.min(160, transition.durationMs));
        } else if (pst !== st) {
          animateStateBacktrack(line, Math.min(150, transition.durationMs));
        }
      }

      if (editable) {
        const hit = document.createElementNS(ns, "line");
        hit.setAttribute("x1", String(pad + c * cell + 5));
        hit.setAttribute("y1", String(pad + r * cell));
        hit.setAttribute("x2", String(pad + (c + 1) * cell - 5));
        hit.setAttribute("y2", String(pad + r * cell));
        hit.setAttribute("stroke", "transparent");
        hit.setAttribute("stroke-width", "12");
        hit.style.cursor = "pointer";
        const applyHEdge = (targetVal) => {
          if ((renderState.h_edges?.[r]?.[c] || 0) === targetVal) return;
          const next = JSON.parse(JSON.stringify(renderState));
          next.h_edges[r][c] = targetVal;
          onEdit(next);
        };
        hit.addEventListener("contextmenu", (e) => e.preventDefault());
        hit.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          const cur = renderState.h_edges?.[r]?.[c] || 0;
          const targetVal = e.button === 2 ? 0 : (cur === 0 ? 1 : cur === 1 ? -1 : 0);
          beginDragPaint(`lh:${r},${c}`, targetVal);
          applyHEdge(targetVal);
        });
        hit.addEventListener("pointerenter", () => {
          const targetVal = continueDragPaint(`lh:${r},${c}`);
          if (targetVal !== null) applyHEdge(targetVal);
        });
        hitLayer.appendChild(hit);
      }
    }
  }

  // Vertical edges
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const st = vEdges[r]?.[c] || 0;
      const isHl = isEdgeHl("v", r, c);
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", String(pad + c * cell));
      line.setAttribute("y1", String(pad + r * cell));
      line.setAttribute("x2", String(pad + c * cell));
      line.setAttribute("y2", String(pad + (r + 1) * cell));
      line.setAttribute(
        "stroke",
        st === 1
          ? (isHl ? "var(--accent-secondary)" : "var(--accent-primary)")
          : st === -1
            ? (isHl ? "var(--accent-hot)" : "color-mix(in srgb, var(--accent-hot) 45%, transparent)")
            : (isHl ? "var(--accent-warm)" : "var(--grid-line, rgba(255,255,255,0.22))"),
      );
      line.setAttribute("stroke-width", st === 1 ? "5" : st === -1 ? (isHl ? "3" : "2") : isHl ? "3" : "1.5");
      if (st === -1) line.setAttribute("stroke-dasharray", "3 5");
      line.setAttribute("stroke-linecap", "round");
      strokeLayer.appendChild(line);
      if (prevV) {
        const pst = prevV[r]?.[c] || 0;
        if (pst !== 1 && st === 1) {
          animateStrokeDraw(line, Math.min(160, transition.durationMs));
        } else if (pst !== st) {
          animateStateBacktrack(line, Math.min(150, transition.durationMs));
        }
      }

      if (editable) {
        const hit = document.createElementNS(ns, "line");
        hit.setAttribute("x1", String(pad + c * cell));
        hit.setAttribute("y1", String(pad + r * cell + 5));
        hit.setAttribute("x2", String(pad + c * cell));
        hit.setAttribute("y2", String(pad + (r + 1) * cell - 5));
        hit.setAttribute("stroke", "transparent");
        hit.setAttribute("stroke-width", "12");
        hit.style.cursor = "pointer";
        const applyVEdge = (targetVal) => {
          if ((renderState.v_edges?.[r]?.[c] || 0) === targetVal) return;
          const next = JSON.parse(JSON.stringify(renderState));
          next.v_edges[r][c] = targetVal;
          onEdit(next);
        };
        hit.addEventListener("contextmenu", (e) => e.preventDefault());
        hit.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          const cur = renderState.v_edges?.[r]?.[c] || 0;
          const targetVal = e.button === 2 ? 0 : (cur === 0 ? 1 : cur === 1 ? -1 : 0);
          beginDragPaint(`lv:${r},${c}`, targetVal);
          applyVEdge(targetVal);
        });
        hit.addEventListener("pointerenter", () => {
          const targetVal = continueDragPaint(`lv:${r},${c}`);
          if (targetVal !== null) applyVEdge(targetVal);
        });
        hitLayer.appendChild(hit);
      }
    }
  }

  // Lattice vertices
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const dot = document.createElementNS(ns, "circle");
      dot.setAttribute("cx", String(pad + c * cell));
      dot.setAttribute("cy", String(pad + r * cell));
      dot.setAttribute("r", "4");
      dot.setAttribute("fill", "var(--text-muted)");
      strokeLayer.appendChild(dot);
    }
  }

  stage.appendChild(svg);
}
