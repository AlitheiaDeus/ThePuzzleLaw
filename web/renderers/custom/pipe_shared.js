// Shared pipe geometry, theme-aware SVG rendering, and compact text parser
// Used by both net_board.js (TKT-06) and pipe_slide_board.js (TKT-07).

export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;

const DIR_CHAR_TO_BIT = { n: N, e: E, s: S, w: W };

export function rotateMaskCW(mask, times = 1) {
  let m = Number(mask || 0) & 15;
  const steps = ((times % 4) + 4) % 4;
  for (let i = 0; i < steps; i++) {
    let nxt = 0;
    if (m & N) nxt |= E;
    if (m & E) nxt |= S;
    if (m & S) nxt |= W;
    if (m & W) nxt |= N;
    m = nxt;
  }
  return m;
}

export function maskToStr(mask) {
  const m = Number(mask || 0) & 15;
  let out = "";
  if (m & N) out += "n";
  if (m & E) out += "e";
  if (m & S) out += "s";
  if (m & W) out += "w";
  return out;
}

export function strToMask(s) {
  let m = 0;
  for (const ch of String(s || "").toLowerCase()) {
    m |= DIR_CHAR_TO_BIT[ch] || 0;
  }
  return m;
}

export function channelColor(ch) {
  switch (Number(ch || 0)) {
    case 1:
      return "var(--accent-primary)";
    case 2:
      return "var(--accent-hot)";
    case 3:
      return "var(--accent-secondary)";
    case 4:
      return "var(--pal-green, #22c55e)";
    default:
      return "var(--accent-primary)";
  }
}

export function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

/**
 * Render an SVG string (viewBox="0 0 64 64") for a single pipe/obstacle/blank cell.
 * @param {object} cell - { mask, role, color?, locked? }
 * @param {object} opts - { litColor?: number, isLit?: boolean, wrapEdges?: {n,e,s,w} }
 */
export function renderPipeCellSvg(cell, opts = {}) {
  const mask = Number(cell?.mask || 0) & 15;
  const role = String(cell?.role || "pipe");
  const locked = Boolean(cell?.locked);
  const cellColor = Number(cell?.color || 0);
  const litColor = Number(opts.litColor || 0);
  const isLit = Boolean(opts.isLit || litColor > 0);
  const wrapEdges = opts.wrapEdges || {};

  if (role === "blank") {
    return `
      <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
        <rect x="8" y="8" width="48" height="48" rx="8" fill="none" stroke="var(--border)" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.45"/>
      </svg>`;
  }

  if (role === "wall" || role === "hole") {
    const fill = role === "hole" ? "var(--bg-main)" : "var(--border)";
    return `
      <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
        <rect x="6" y="6" width="52" height="52" rx="7" fill="${fill}" opacity="${role === "hole" ? "0.85" : "0.55"}" stroke="var(--border)" stroke-width="1.5"/>
        ${role === "wall" ? `<path d="M16 16 L48 48 M48 16 L16 48" stroke="var(--text-muted)" stroke-width="2" opacity="0.35" stroke-linecap="round"/>` : ""}
      </svg>`;
  }

  if (role === "hazard" && mask === 0) {
    return `
      <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
        <rect x="6" y="6" width="52" height="52" rx="7" fill="var(--accent-hot)" opacity="0.18" stroke="var(--accent-hot)" stroke-width="2"/>
        <path d="M32 17 L48 45 L16 45 Z" fill="none" stroke="var(--accent-hot)" stroke-width="2.6" stroke-linejoin="round"/>
        <line x1="32" y1="27" x2="32" y2="36" stroke="var(--accent-hot)" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="32" cy="40.5" r="1.7" fill="var(--accent-hot)"/>
      </svg>`;
  }

  if (role === "bridge") {
    const col = isLit ? channelColor(litColor || cellColor || 1) : "var(--text-muted)";
    const op = isLit ? "1" : "0.62";
    return `
      <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
        <line x1="0" y1="32" x2="64" y2="32" stroke="${col}" stroke-width="10" stroke-linecap="butt" opacity="${op}"/>
        <rect x="23" y="0" width="18" height="64" fill="var(--bg-main)" opacity="0.9"/>
        <line x1="32" y1="0" x2="32" y2="64" stroke="${col}" stroke-width="10" stroke-linecap="butt" opacity="${op}"/>
      </svg>`;
  }

  const activeStroke = isLit
    ? channelColor(litColor || cellColor || 1)
    : cellColor > 0
      ? channelColor(cellColor)
      : "var(--text-muted)";
  const pipeOpacity = isLit ? "1" : cellColor > 0 ? "0.62" : "0.55";
  const glowFilter = isLit ? `opacity="0.28"` : `opacity="0"`;

  // Pipe arms from center (32, 32) to edge midpoints
  const arms = [];
  if (mask & N) arms.push(`<line x1="32" y1="32" x2="32" y2="0"/>`);
  if (mask & E) arms.push(`<line x1="32" y1="32" x2="64" y2="32"/>`);
  if (mask & S) arms.push(`<line x1="32" y1="32" x2="32" y2="64"/>`);
  if (mask & W) arms.push(`<line x1="32" y1="32" x2="0" y2="32"/>`);

  // Wrap edge ticks on border-crossing ports
  const wrapTicks = [];
  if (wrapEdges.n && (mask & N)) wrapTicks.push(`<circle cx="32" cy="3.5" r="2.6" fill="var(--accent-secondary)"/>`);
  if (wrapEdges.e && (mask & E)) wrapTicks.push(`<circle cx="60.5" cy="32" r="2.6" fill="var(--accent-secondary)"/>`);
  if (wrapEdges.s && (mask & S)) wrapTicks.push(`<circle cx="32" cy="60.5" r="2.6" fill="var(--accent-secondary)"/>`);
  if (wrapEdges.w && (mask & W)) wrapTicks.push(`<circle cx="3.5" cy="32" r="2.6" fill="var(--accent-secondary)"/>`);

  // Center node decoration by role
  let hubSvg = "";
  if (role === "source" || role === "start") {
    const ringCol = channelColor(cellColor || litColor || 1);
    hubSvg = `
      <circle cx="32" cy="32" r="13" fill="var(--bg-panel)" stroke="${ringCol}" stroke-width="3.2"/>
      <circle cx="32" cy="32" r="6" fill="${ringCol}"/>
      ${role === "start" ? `<text x="32" y="35.5" text-anchor="middle" font-size="10" font-weight="800" fill="var(--bg-main)">S</text>` : ""}`;
  } else if (role === "end") {
    const endCol = isLit ? channelColor(litColor || 1) : "var(--accent-hot)";
    hubSvg = `
      <rect x="19" y="19" width="26" height="26" rx="5" fill="var(--bg-panel)" stroke="${endCol}" stroke-width="3"/>
      <text x="32" y="36" text-anchor="middle" font-size="11" font-weight="800" fill="${endCol}">E</text>`;
  } else if (role === "bulb") {
    const bulbCol = channelColor(cellColor || litColor || 1);
    hubSvg = `
      <circle cx="32" cy="32" r="10.5" fill="${isLit ? bulbCol : "var(--bg-panel)"}" stroke="${bulbCol}" stroke-width="2.6"/>
      <circle cx="32" cy="32" r="4" fill="${isLit ? "var(--bg-main)" : bulbCol}" opacity="${isLit ? "0.85" : "0.4"}"/>`;
  } else if (role === "hazard") {
    hubSvg = `
      <path d="M32 18 L47 44 L17 44 Z" fill="var(--bg-panel)" stroke="var(--accent-hot)" stroke-width="2.8" stroke-linejoin="round"/>
      <line x1="32" y1="27" x2="32" y2="35.5" stroke="var(--accent-hot)" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="32" cy="40" r="1.6" fill="var(--accent-hot)"/>`;
  } else if (mask !== 0) {
    hubSvg = `<circle cx="32" cy="32" r="6" fill="${activeStroke}" opacity="${pipeOpacity}"/>`;
  }

  // Locked badge in top-right corner
  const lockBadge = locked
    ? `<g transform="translate(47, 5)">
         <rect x="0" y="5" width="11" height="8" rx="2" fill="var(--bg-panel)" stroke="var(--text-muted)" stroke-width="1.4"/>
         <path d="M2.5 5 V3.2 A3 3 0 0 1 8.5 3.2 V5" fill="none" stroke="var(--text-muted)" stroke-width="1.4"/>
       </g>`
    : "";

  return `
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <g stroke="${activeStroke}" stroke-width="18" stroke-linecap="round" ${glowFilter}>
        ${arms.join("")}
      </g>
      <g stroke="${activeStroke}" stroke-width="10" stroke-linecap="round" opacity="${pipeOpacity}">
        ${arms.join("")}
      </g>
      ${hubSvg}
      ${wrapTicks.join("")}
      ${lockBadge}
    </svg>`;
}

/**
 * Parse compact text notation (e.g. "b, ns, ew, se, [w]" / "(s)" / "ns!" / "X" / "#")
 * into a normalized cells matrix.
 */
export function parsePipeGridText(text, mode = "slide") {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter(Boolean);
  const cells = [];
  for (const ln of lines) {
    const tokens = ln
      .replace(/,/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const row = [];
    for (let tok of tokens) {
      let locked = false;
      if (tok.endsWith("!")) {
        locked = true;
        tok = tok.slice(0, -1);
      }
      const low = tok.toLowerCase();
      if (low === "b" || low === "." || low === "_") {
        row.push(
          mode === "net"
            ? { mask: 0, role: "hole", color: 0, locked: true }
            : { mask: 0, role: "blank", locked: false }
        );
      } else if (low === "x" || low === "h" || low === "hazard") {
        row.push(
          mode === "net"
            ? { mask: 0, role: "hazard", color: 0, locked: true }
            : { mask: 0, role: "hazard", locked: true }
        );
      } else if (low === "#" || low === "wall") {
        row.push(
          mode === "net"
            ? { mask: 0, role: "wall", color: 0, locked: true }
            : { mask: 0, role: "wall", locked: true }
        );
      } else if (tok.startsWith("(") && tok.endsWith(")")) {
        const m = strToMask(tok.slice(1, -1));
        row.push(
          mode === "net"
            ? { mask: m, role: "source", color: 0, locked }
            : { mask: m, role: "start", locked: true }
        );
      } else if (tok.startsWith("[") && tok.endsWith("]")) {
        const m = strToMask(tok.slice(1, -1));
        row.push(
          mode === "net"
            ? { mask: m, role: "bulb", color: 0, locked }
            : { mask: m, role: "end", locked: true }
        );
      } else {
        const m = strToMask(low);
        const role = m > 0 ? "pipe" : mode === "net" ? "hole" : "blank";
        row.push(
          mode === "net"
            ? { mask: m, role, color: 0, locked }
            : { mask: m, role, locked }
        );
      }
    }
    if (row.length > 0) cells.push(row);
  }

  const rows = cells.length;
  const cols = cells.reduce((acc, r) => Math.max(acc, r.length), 0);
  for (const r of cells) {
    while (r.length < cols) {
      r.push(
        mode === "net"
          ? { mask: 0, role: "hole", color: 0, locked: true }
          : { mask: 0, role: "blank", locked: false }
      );
    }
  }
  return { rows, cols, cells };
}

export function formatPipeGridText(state) {
  const cells = state?.cells || [];
  return cells
    .map((row) =>
      row
        .map((cell) => {
          const role = cell?.role || "blank";
          const m = maskToStr(cell?.mask || 0);
          const lockSuffix = cell?.locked && role === "pipe" ? "!" : "";
          if (role === "blank" || role === "hole") return "b";
          if (role === "hazard") return m ? `X(${m})` : "X";
          if (role === "wall") return "#";
          if (role === "start" || role === "source") return `(${m || "s"})${cell?.locked && role === "source" ? "!" : ""}`;
          if (role === "end" || role === "bulb") return `[${m || "w"}]${cell?.locked && role === "bulb" ? "!" : ""}`;
          return `${m || "b"}${lockSuffix}`;
        })
        .join(", ")
    )
    .join("\n");
}
