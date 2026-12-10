// Custom merged-block renderer & quick-setup editor for Block Escape
import { resolveColor, colorTint } from "/renderers/palette.js";
import { animateSlide, animatePop, drawMoveArrow } from "/renderers/motion.js";

const BRUSHES = [
  { token: "o", label: "Erase", kind: "erase", color: "transparent" },
  { token: "x", label: "Wall (#)", kind: "terrain", color: resolveColor("wall") },
  { token: "T", label: "Goal (★)", kind: "terrain", color: colorTint("green", 35) },
  { token: "t", label: "Target (Yellow)", kind: "block", color: resolveColor("yellow") },
  { token: "g", label: "Omni (Green)", kind: "block", color: resolveColor("green") },
  { token: "r", label: "Horiz ↔ (Red)", kind: "block", color: resolveColor("red") },
  { token: "b", label: "Vert ↕ (Blue)", kind: "block", color: resolveColor("blue") },
  { token: "__oneway__", label: "1-Way (Purple)", kind: "block", color: resolveColor("purple") },
  { token: "__portal__", label: "Portal", kind: "terrain", color: resolveColor("purple") },
  { token: "__portal_link__", label: "Portal Link ↔", kind: "tool", color: resolveColor("pink") },
  { token: "__ice__", label: "Ice Toggle ❄️", kind: "tool", color: resolveColor("cyan") },
  { token: "__chain_same__", label: "Chain Same 🔗", kind: "tool", color: resolveColor("cyan") },
  { token: "__chain_invert__", label: "Chain Opp ⇄", kind: "tool", color: resolveColor("orange") },
];

const ONEWAY_DIRS = [
  { token: "n", label: "Up ↑" },
  { token: "s", label: "Down ↓" },
  { token: "e", label: "Right →" },
  { token: "w", label: "Left ←" },
];

const PORTAL_COLORS = [
  ["rgba(168, 85, 247, 0.25)", "#a855f7", "#d8b4fe"],
  ["rgba(236, 72, 153, 0.25)", "#ec4899", "#f9a8d4"],
  ["rgba(99, 102, 241, 0.25)", "#6366f1", "#a5b4fc"],
  ["rgba(14, 165, 233, 0.25)", "#0ea5e9", "#7dd3fc"],
  ["rgba(245, 158, 11, 0.25)", "#f59e0b", "#fde68a"],
  ["rgba(20, 184, 166, 0.25)", "#14b8a6", "#99f6e4"],
  ["rgba(244, 63, 94, 0.25)", "#f43f5e", "#fda4af"],
  ["rgba(192, 132, 252, 0.25)", "#c084fc", "#e9d5ff"],
];

function isPortalToken(tok) {
  return /^([ABCD]|[AB]\d+|P\d+|\d+)$/.test(String(tok || ""));
}

function portalStyle(tok) {
  const s = String(tok || "");
  let idx = 0;
  const mp = s.match(/^P(\d+)$/);
  const md = s.match(/^(\d+)$/);
  const mab = s.match(/^[AB](\d+)$/);
  if (mp) {
    idx = parseInt(mp[1], 10) % PORTAL_COLORS.length;
  } else if (md) {
    idx = parseInt(md[1], 10) % PORTAL_COLORS.length;
  } else if (mab) {
    idx = Math.max(0, parseInt(mab[1], 10) - 1) % PORTAL_COLORS.length;
  } else {
    idx = Math.max(0, "ABCD".indexOf(s)) % PORTAL_COLORS.length;
  }
  return PORTAL_COLORS[idx];
}

const TARGET_DIRS = [
  { token: "t", label: "Omni ✥" },
  { token: "tr", label: "Horiz ↔" },
  { token: "tb", label: "Vert ↕" },
  { token: "tn", label: "Up ↑" },
  { token: "ts", label: "Down ↓" },
  { token: "te", label: "Right →" },
  { token: "tw", label: "Left ←" },
];

const GREEN_SHADES = [
  resolveColor("green"),
  "color-mix(in srgb, var(--pal-green) 84%, var(--pal-teal))",
  resolveColor("teal"),
  "color-mix(in srgb, var(--pal-green) 78%, var(--pal-lime))",
  resolveColor("lime"),
  "color-mix(in srgb, var(--pal-green) 82%, var(--pal-ink-dark))",
];

const DIR_GLYPH = {
  t: "★",
  g: "✥",
  r: "↔",
  b: "↕",
  n: "↑",
  s: "↓",
  e: "→",
  w: "←",
};

let activeBrush = "g";
let targetDirToken = "t";
let oneWayDirToken = "n";
let portalPairNum = 0;
let autoNewPiece = true;
let iceModifier = false;
let lastPieceToken = "g1";
let showTextDrawer = false;
let chainSourceToken = null;
let portalLinkSource = null; // { token: string, cells: [r, c][] }
let lastRenderedTerrainMat = null;
let pendingPortalAutoAdvance = false;
let lastRenderCtx = null;

// Drag-painting state (persists across re-renders triggered by onEdit)
let dragActive = false;
let dragErase = false;
let dragToken = null;
let dragVisited = new Set();

function countPortalComponents(tMat, tok) {
  if (!tMat || !tok) return 0;
  const rows = tMat.length;
  const cols = tMat[0]?.length || 0;
  const seen = new Set();
  let comps = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = `${r},${c}`;
      if (tMat[r][c] !== tok || seen.has(k)) continue;
      comps++;
      seen.add(k);
      const q = [[r, c]];
      while (q.length > 0) {
        const [cr, cc] = q.shift();
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = cr + dr;
          const nc = cc + dc;
          const nk = `${nr},${nc}`;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !seen.has(nk) && tMat[nr][nc] === tok) {
            seen.add(nk);
            q.push([nr, nc]);
          }
        }
      }
    }
  }
  return comps;
}

function nextAvailablePortalNum(tMat, startFrom = 0) {
  for (let n = startFrom; n <= 20; n++) {
    if (countPortalComponents(tMat, `P${n}`) < 2) return n;
  }
  for (let n = 0; n < startFrom; n++) {
    if (countPortalComponents(tMat, `P${n}`) < 2) return n;
  }
  return Math.min(20, startFrom);
}

function cellsAreAdjacent(cellsA, cellsB) {
  const setB = new Set(cellsB.map(([r, c]) => `${r},${c}`));
  for (const [r, c] of cellsA) {
    if (
      setB.has(`${r - 1},${c}`) ||
      setB.has(`${r + 1},${c}`) ||
      setB.has(`${r},${c - 1}`) ||
      setB.has(`${r},${c + 1}`)
    ) {
      return true;
    }
  }
  return false;
}

function parseTokenMatrix(str, rows, cols) {
  const lines = String(str || "")
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const mat = [];
  for (let r = 0; r < rows; r++) {
    const tokens = lines[r] ? lines[r].trim().split(/\s+/) : [];
    const row = [];
    for (let c = 0; c < cols; c++) {
      row.push(tokens[c] || "o");
    }
    mat.push(row);
  }
  return mat;
}

function serializeTokenMatrix(mat) {
  return mat.map((row) => row.join(" ")).join("\n");
}

function rebuildBoard(tMat, bMat) {
  return tMat.map((tRow, r) =>
    tRow.map((tTok, c) => {
      const bTok = bMat[r][c];
      if (bTok && bTok !== "o") return bTok.toUpperCase();
      if (tTok === "x") return "#";
      if (tTok === "T") return "★";
      if (tTok && tTok !== "o") return tTok;
      return "";
    })
  );
}

function getDimensions(renderState) {
  const board = Array.isArray(renderState.board) ? renderState.board : [];
  if (board.length > 0 && Array.isArray(board[0])) {
    return [board.length, board[0].length];
  }
  const tLines = String(renderState.terrain || "").trim().split(/\r?\n/).filter((l) => l.trim());
  const rows = Math.max(3, tLines.length || 6);
  const cols = Math.max(3, tLines[0] ? tLines[0].trim().split(/\s+/).length : 6);
  return [rows, cols];
}

function nextFreeToken(bMat, baseChar, withIce) {
  const used = new Set();
  for (const row of bMat) {
    for (const cell of row) {
      if (cell && cell !== "o") {
        used.add(cell.replace("'", "").toLowerCase());
      }
    }
  }
  let idx = 1;
  while (used.has(`${baseChar}${idx}`)) {
    idx++;
  }
  return `${baseChar}${idx}${withIce ? "'" : ""}`;
}

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function pieceColor(baseChar, tokenStr, pieceId) {
  if (baseChar === "t") return resolveColor("yellow");
  if (baseChar === "g") {
    const idx = pieceId >= 0 ? pieceId : hashStr(tokenStr || "g");
    return GREEN_SHADES[idx % GREEN_SHADES.length];
  }
  if (baseChar === "r") return resolveColor("red");
  if (baseChar === "b") return resolveColor("blue");
  if ("nsew".includes(baseChar)) return resolveColor("purple");
  return "var(--accent-hot)";
}

function addIceDogEar(el, corner) {
  const ear = document.createElement("span");
  ear.style.position = "absolute";
  ear.style.width = "0";
  ear.style.height = "0";
  ear.style.pointerEvents = "none";
  const size = "10px";
  const color = "rgba(224, 242, 254, 0.94)";
  if (corner === "tr") {
    ear.style.top = "0";
    ear.style.right = "0";
    ear.style.borderTop = `${size} solid ${color}`;
    ear.style.borderLeft = `${size} solid transparent`;
  } else if (corner === "tl") {
    ear.style.top = "0";
    ear.style.left = "0";
    ear.style.borderTop = `${size} solid ${color}`;
    ear.style.borderRight = `${size} solid transparent`;
  } else if (corner === "br") {
    ear.style.bottom = "0";
    ear.style.right = "0";
    ear.style.borderBottom = `${size} solid ${color}`;
    ear.style.borderLeft = `${size} solid transparent`;
  } else if (corner === "bl") {
    ear.style.bottom = "0";
    ear.style.left = "0";
    ear.style.borderBottom = `${size} solid ${color}`;
    ear.style.borderRight = `${size} solid transparent`;
  }
  el.appendChild(ear);
}

function computeAnchorCells(rows, cols, getKey) {
  const visited = new Set();
  const anchors = new Set();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const startKey = `${r},${c}`;
      if (visited.has(startKey)) continue;
      const k = getKey(r, c);
      if (k === null) continue;
      anchors.add(startKey);
      visited.add(startKey);
      const q = [[r, c]];
      while (q.length > 0) {
        const [cr, cc] = q.shift();
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = cr + dr;
          const nc = cc + dc;
          const nk = `${nr},${nc}`;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited.has(nk) && getKey(nr, nc) === k) {
            visited.add(nk);
            q.push([nr, nc]);
          }
        }
      }
    }
  }
  return anchors;
}

function getConnectedCells(bMat, startR, startC) {
  const rows = bMat.length;
  const cols = bMat[0].length;
  const target = bMat[startR][startC];
  if (!target || target === "o") return [];
  const visited = new Set([`${startR},${startC}`]);
  const q = [[startR, startC]];
  const out = [];
  while (q.length > 0) {
    const [r, c] = q.shift();
    out.push([r, c]);
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr;
      const nc = c + dc;
      const key = `${nr},${nc}`;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited.has(key) && bMat[nr][nc] === target) {
        visited.add(key);
        q.push([nr, nc]);
      }
    }
  }
  return out;
}

export function render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed = null, transition = null, panelTools = null) {
  stage.innerHTML = "";
  if (panelTools) panelTools.innerHTML = "";
  const toolsHost = panelTools || stage;

  const [rows, cols] = getDimensions(renderState);
  const tMat = parseTokenMatrix(renderState.terrain, rows, cols);
  const bMat = parseTokenMatrix(renderState.blocks, rows, cols);
  const board = Array.isArray(renderState.board) && renderState.board.length === rows
    ? renderState.board
    : rebuildBoard(tMat, bMat);
  const pieces = Array.isArray(renderState.pieces) && renderState.pieces.length === rows
    ? renderState.pieces
    : null;
  const chains = Array.isArray(renderState.chains) ? renderState.chains : [];
  const portalLinks = Array.isArray(renderState.portal_links) ? renderState.portal_links : [];
  lastRenderedTerrainMat = tMat;
  lastRenderCtx = { stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools };

  const canEdit = editable && typeof onEdit === "function";

  const applyCell = (r, c, overrideToken = null) => {
    const next = JSON.parse(JSON.stringify(renderState));
    const nt = parseTokenMatrix(next.terrain, rows, cols);
    const nb = parseTokenMatrix(next.blocks, rows, cols);

    if (dragErase || overrideToken === "o") {
      // If both block and zone exist, erase block first; otherwise erase terrain
      if (nb[r][c] !== "o") {
        nb[r][c] = "o";
      } else {
        nt[r][c] = "o";
      }
    } else {
      const tok = overrideToken || activeBrush;
      if (isPortalToken(tok)) {
        nt[r][c] = tok;
      } else {
        const brushDef =
          BRUSHES.find(
            (b) =>
              b.token === tok ||
              b.token === tok[0] ||
              (b.token === "__oneway__" && "nsew".includes(tok[0]?.toLowerCase()))
          ) || BRUSHES[0];
        if (brushDef.kind === "erase") {
          nt[r][c] = "o";
          nb[r][c] = "o";
        } else if (brushDef.kind === "terrain") {
          nt[r][c] = tok;
          if (tok === "x") nb[r][c] = "o";
        } else {
          nb[r][c] = tok;
          if (nt[r][c] === "x") nt[r][c] = "o";
        }
      }
    }

    next.terrain = serializeTokenMatrix(nt);
    next.blocks = serializeTokenMatrix(nb);
    next.board = rebuildBoard(nt, nb);
    delete next.pieces;
    onEdit(next);
  };

  const handlePortalLinkClick = (r, c) => {
    const curTok = tMat[r]?.[c];
    if (!isPortalToken(curTok)) {
      portalLinkSource = null;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      return;
    }
    const padCells = getConnectedCells(tMat, r, c);
    if (!portalLinkSource) {
      portalLinkSource = { token: curTok, cells: padCells };
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      return;
    }
    const samePad =
      portalLinkSource.cells.length === padCells.length &&
      portalLinkSource.cells.some(([sr, sc]) => sr === r && sc === c);
    if (samePad) {
      portalLinkSource = null;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      return;
    }

    const next = JSON.parse(JSON.stringify(renderState));
    const nt = parseTokenMatrix(next.terrain, rows, cols);
    const nb = parseTokenMatrix(next.blocks, rows, cols);
    const nextLinks = Array.isArray(next.portal_links) ? next.portal_links.slice() : [];

    if (!cellsAreAdjacent(portalLinkSource.cells, padCells)) {
      // Relabel target pad to match source portal token (undirected pair with same number)
      for (const [pr, pc] of padCells) {
        nt[pr][pc] = portalLinkSource.token;
      }
      // Remove any stale explicit link for these tokens
      next.portal_links = nextLinks.filter(
        (pair) => !(Array.isArray(pair) && (pair.includes(portalLinkSource.token) || pair.includes(curTok)))
      );
      if (next.portal_links.length === 0) delete next.portal_links;
      next.terrain = serializeTokenMatrix(nt);
      next.board = rebuildBoard(nt, nb);
      delete next.pieces;
    } else {
      // Adjacent pads: bind via undirected portal_links pair so they don't merge
      const pairKey = [portalLinkSource.token, curTok].sort().join("|");
      const existingIdx = nextLinks.findIndex(
        (pair) => Array.isArray(pair) && pair.length === 2 && [pair[0], pair[1]].sort().join("|") === pairKey
      );
      if (existingIdx >= 0) {
        nextLinks.splice(existingIdx, 1);
      } else {
        nextLinks.push([portalLinkSource.token, curTok]);
      }
      next.portal_links = nextLinks;
    }
    portalLinkSource = null;
    onEdit(next);
  };

  const toggleIceOnPiece = (r, c) => {
    const curTok = bMat[r]?.[c];
    if (!curTok || curTok === "o") return;
    const next = JSON.parse(JSON.stringify(renderState));
    const nt = parseTokenMatrix(next.terrain, rows, cols);
    const nb = parseTokenMatrix(next.blocks, rows, cols);
    const cells = getConnectedCells(nb, r, c);
    const isIced = curTok.includes("'");
    const newTok = isIced ? curTok.replace("'", "") : `${curTok}'`;
    for (const [cr, cc] of cells) {
      nb[cr][cc] = newTok;
    }
    next.blocks = serializeTokenMatrix(nb);
    next.board = rebuildBoard(nt, nb);
    delete next.pieces;
    onEdit(next);
  };

  const handleChainClick = (r, c, mode) => {
    const curTok = bMat[r]?.[c];
    if (!curTok || curTok === "o") {
      chainSourceToken = null;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      return;
    }
    const cleanTok = curTok.replace("'", "").toLowerCase();
    if (!chainSourceToken) {
      chainSourceToken = cleanTok;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      return;
    }
    if (chainSourceToken === cleanTok) {
      chainSourceToken = null;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      return;
    }

    const next = JSON.parse(JSON.stringify(renderState));
    const nextChains = Array.isArray(next.chains) ? next.chains.slice() : [];
    const pairKey = [chainSourceToken, cleanTok].sort().join("|");
    const existingIdx = nextChains.findIndex(([pair]) => {
      if (!Array.isArray(pair) || pair.length !== 2) return false;
      return [pair[0].toLowerCase(), pair[1].toLowerCase()].sort().join("|") === pairKey;
    });

    if (existingIdx >= 0) {
      if (nextChains[existingIdx][1] === mode) {
        nextChains.splice(existingIdx, 1); // Toggle off
      } else {
        nextChains[existingIdx] = [[chainSourceToken, cleanTok], mode]; // Switch mode
      }
    } else {
      nextChains.push([[chainSourceToken, cleanTok], mode]);
    }
    chainSourceToken = null;
    next.chains = nextChains;
    onEdit(next);
  };

  if (canEdit && !window.__blockEscapePointerBound) {
    window.__blockEscapePointerBound = true;
    window.addEventListener("pointerup", () => {
      const wasPortalStroke = pendingPortalAutoAdvance;
      pendingPortalAutoAdvance = false;
      dragActive = false;
      dragErase = false;
      dragToken = null;
      dragVisited.clear();
      if (wasPortalStroke && lastRenderedTerrainMat) {
        const curTok = `P${portalPairNum}`;
        if (countPortalComponents(lastRenderedTerrainMat, curTok) >= 2) {
          portalPairNum = nextAvailablePortalNum(lastRenderedTerrainMat, portalPairNum + 1);
          if (lastRenderCtx) {
            const c = lastRenderCtx;
            render(c.stage, c.solver, c.renderState, c.highlights, c.editable, c.onEdit, c.setSolveAllowed, c.transition, c.panelTools);
          }
        }
      }
    });
  }

  // 1. Toolbar: Quick-Pick Size Selector + Quick Actions
  if (canEdit) {
    const topBar = document.createElement("div");
    topBar.className = "grid-toolbar";
    topBar.style.flexWrap = "wrap";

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
      inp.maxLength = 2;
      inp.value = String(curVal);
      inp.style.width = "36px";
      inp.style.textAlign = "center";

      const pad = document.createElement("div");
      pad.style.position = "absolute";
      pad.style.top = "100%";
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

      for (let d = 3; d <= 15; d++) {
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
      const rawC = parseInt(colsCtrl.inp.value, 10);
      if (!Number.isInteger(rawR) || !Number.isInteger(rawC)) return;
      const nr = Math.max(3, Math.min(15, rawR));
      const nc = Math.max(3, Math.min(15, rawC));
      if (nr === rows && nc === cols) {
        rowsCtrl.inp.value = String(nr);
        colsCtrl.inp.value = String(nc);
        return;
      }
      const nt = parseTokenMatrix(renderState.terrain, nr, nc);
      const nb = parseTokenMatrix(renderState.blocks, nr, nc);
      const next = JSON.parse(JSON.stringify(renderState));
      next.terrain = serializeTokenMatrix(nt);
      next.blocks = serializeTokenMatrix(nb);
      next.board = rebuildBoard(nt, nb);
      delete next.pieces;
      onEdit(next);
    };

    rowsCtrl = makeDimInput("Rows", rows, applyDims);
    colsCtrl = makeDimInput("Cols", cols, applyDims);
    for (const inp of [rowsCtrl.inp, colsCtrl.inp]) {
      inp.addEventListener("change", applyDims);
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { applyDims(); inp.blur(); }
      });
    }

    const btnClear = document.createElement("button");
    btnClear.className = "btn";
    btnClear.textContent = "Clear";
    btnClear.addEventListener("click", () => {
      const nt = Array.from({ length: rows }, () => Array(cols).fill("o"));
      const nb = Array.from({ length: rows }, () => Array(cols).fill("o"));
      const next = JSON.parse(JSON.stringify(renderState));
      next.terrain = serializeTokenMatrix(nt);
      next.blocks = serializeTokenMatrix(nb);
      next.board = rebuildBoard(nt, nb);
      next.chains = [];
      delete next.portal_links;
      chainSourceToken = null;
      portalLinkSource = null;
      portalPairNum = 0;
      delete next.pieces;
      onEdit(next);
    });

    const btnNewPiece = document.createElement("button");
    btnNewPiece.className = "btn" + (autoNewPiece ? " btn-solve" : "");
    btnNewPiece.textContent = autoNewPiece ? "Auto-New Piece: ON" : "Auto-New Piece: OFF";
    btnNewPiece.title = "When ON, each drag stroke creates a separate block ID. Hold Shift to extend the last piece.";
    btnNewPiece.addEventListener("click", () => {
      autoNewPiece = !autoNewPiece;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
    });

    const btnIceMod = document.createElement("button");
    btnIceMod.className = "btn" + (iceModifier ? " btn-solve" : "");
    btnIceMod.textContent = iceModifier ? "Paint Iced: ON" : "Paint Iced: OFF";
    btnIceMod.addEventListener("click", () => {
      iceModifier = !iceModifier;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
    });

    const btnText = document.createElement("button");
    btnText.className = "btn" + (showTextDrawer ? " btn-solve" : "");
    btnText.textContent = "Text Import";
    btnText.addEventListener("click", () => {
      showTextDrawer = !showTextDrawer;
      render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
    });

    topBar.append(rowsCtrl.wrap, colsCtrl.wrap, btnClear, btnNewPiece, btnIceMod, btnText);
    toolsHost.appendChild(topBar);

    // 2. Brush Bar
    const brushBar = document.createElement("div");
    brushBar.className = "grid-toolbar";
    brushBar.style.flexWrap = "wrap";

    for (const item of BRUSHES) {
      const btn = document.createElement("button");
      const isSelected = activeBrush === item.token;
      btn.className = "btn" + (isSelected ? " btn-solve" : "");
      btn.style.padding = "4px 8px";
      btn.style.fontSize = "11px";
      btn.style.display = "inline-flex";
      btn.style.alignItems = "center";
      btn.style.gap = "5px";

      if (item.color !== "transparent") {
        const dot = document.createElement("span");
        dot.style.width = "10px";
        dot.style.height = "10px";
        dot.style.borderRadius = "2px";
        dot.style.background =
          item.token === "__portal__"
            ? portalStyle(`P${portalPairNum}`)[1]
            : item.color;
        dot.style.display = "inline-block";
        btn.appendChild(dot);
      }
      const btnLabel =
        item.token === "__portal__"
          ? `Portal P${portalPairNum}`
          : item.token === "__oneway__"
          ? `1-Way ${DIR_GLYPH[oneWayDirToken]} (Purple)`
          : item.label;
      btn.appendChild(document.createTextNode(btnLabel));
      btn.addEventListener("click", () => {
        activeBrush = item.token;
        chainSourceToken = null;
        portalLinkSource = null;
        render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      });
      brushBar.appendChild(btn);
    }
    toolsHost.appendChild(brushBar);

    if (activeBrush === "__portal__") {
      const pBar = document.createElement("div");
      pBar.className = "grid-toolbar";
      const padCount = countPortalComponents(tMat, `P${portalPairNum}`);
      const pLbl = document.createElement("span");
      pLbl.textContent = `Portal #${portalPairNum} (P${portalPairNum} ↔ P${portalPairNum}${padCount === 1 ? " · place partner pad" : ""}):`;
      pLbl.style.fontSize = "11px";
      pLbl.style.color = "var(--text-muted)";
      const btnPrev = document.createElement("button");
      btnPrev.className = "btn";
      btnPrev.textContent = "− #";
      btnPrev.style.padding = "2px 7px";
      btnPrev.style.fontSize = "11px";
      btnPrev.addEventListener("click", () => {
        portalPairNum = Math.max(0, portalPairNum - 1);
        render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      });
      const btnNext = document.createElement("button");
      btnNext.className = "btn";
      btnNext.textContent = "+ #";
      btnNext.style.padding = "2px 7px";
      btnNext.style.fontSize = "11px";
      btnNext.addEventListener("click", () => {
        portalPairNum = Math.min(20, portalPairNum + 1);
        render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
      });
      pBar.append(pLbl, btnPrev, btnNext);
      toolsHost.appendChild(pBar);
    }

    if (activeBrush === "__portal_link__") {
      const tip = document.createElement("div");
      tip.style.fontSize = "11px";
      tip.style.color = "var(--text-muted)";
      tip.style.marginBottom = "4px";
      tip.textContent = portalLinkSource
        ? `Portal link: ${portalLinkSource.token} — click partner portal pad (undirected)`
        : "Click a portal pad, then click another portal pad to link them (undirected)";
      toolsHost.appendChild(tip);
    }

    if (activeBrush === "__oneway__") {
      const owBar = document.createElement("div");
      owBar.className = "grid-toolbar";
      owBar.style.flexWrap = "wrap";
      const owLbl = document.createElement("span");
      owLbl.textContent = "1-Way Dir:";
      owLbl.style.fontSize = "11px";
      owLbl.style.color = "var(--text-muted)";
      owBar.appendChild(owLbl);
      for (const od of ONEWAY_DIRS) {
        const b = document.createElement("button");
        b.className = "btn" + (oneWayDirToken === od.token ? " btn-solve" : "");
        b.style.padding = "3px 7px";
        b.style.fontSize = "11px";
        b.textContent = od.label;
        b.addEventListener("click", () => {
          oneWayDirToken = od.token;
          render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
        });
        owBar.appendChild(b);
      }
      toolsHost.appendChild(owBar);
    }

    if (activeBrush === "t") {
      const tdBar = document.createElement("div");
      tdBar.className = "grid-toolbar";
      tdBar.style.flexWrap = "wrap";
      const tdLbl = document.createElement("span");
      tdLbl.textContent = "Target Dir:";
      tdLbl.style.fontSize = "11px";
      tdLbl.style.color = "var(--text-muted)";
      tdBar.appendChild(tdLbl);
      for (const td of TARGET_DIRS) {
        const b = document.createElement("button");
        b.className = "btn" + (targetDirToken === td.token ? " btn-solve" : "");
        b.style.padding = "3px 7px";
        b.style.fontSize = "11px";
        b.textContent = td.label;
        b.addEventListener("click", () => {
          targetDirToken = td.token;
          render(stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, panelTools);
        });
        tdBar.appendChild(b);
      }
      toolsHost.appendChild(tdBar);
    }

    if ((activeBrush === "__chain_same__" || activeBrush === "__chain_invert__") && chainSourceToken) {
      const tip = document.createElement("div");
      tip.style.fontSize = "11px";
      tip.style.color = "var(--text-muted)";
      tip.style.marginBottom = "6px";
      tip.textContent = `Chain source: ${chainSourceToken.toUpperCase()} — click target piece`;
      toolsHost.appendChild(tip);
    }

    if (showTextDrawer) {
      const drawer = document.createElement("div");
      drawer.style.display = "grid";
      drawer.style.gridTemplateColumns = panelTools ? "1fr" : "1fr 1fr";
      drawer.style.gap = "8px";
      drawer.style.marginBottom = "10px";
      drawer.style.width = "100%";
      drawer.style.maxWidth = "680px";

      const mkArea = (labelText, val) => {
        const wrap = document.createElement("div");
        const lbl = document.createElement("div");
        lbl.textContent = labelText;
        lbl.style.fontSize = "11px";
        lbl.style.color = "var(--text-muted)";
        lbl.style.marginBottom = "3px";
        const ta = document.createElement("textarea");
        ta.value = val;
        ta.rows = Math.min(10, Math.max(4, rows));
        ta.style.width = "100%";
        ta.style.fontFamily = "monospace";
        ta.style.fontSize = "11px";
        ta.style.background = "var(--bg-surface)";
        ta.style.color = "var(--text-main)";
        ta.style.border = "1px solid var(--border)";
        ta.style.borderRadius = "4px";
        ta.style.padding = "6px";
        wrap.append(lbl, ta);
        return { wrap, ta };
      };

      const tBox = mkArea("Terrain (o=empty, x=wall, T=goal, A/B=portal)", renderState.terrain || serializeTokenMatrix(tMat));
      const bBox = mkArea("Blocks (o=empty, t/tr/tb=target, g1/g2=greens, r/b/n/s/e/w)", renderState.blocks || serializeTokenMatrix(bMat));
      drawer.append(tBox.wrap, bBox.wrap);

      const applyBtn = document.createElement("button");
      applyBtn.className = "btn btn-solve";
      applyBtn.textContent = "Apply Text to Board";
      applyBtn.style.gridColumn = "1 / -1";
      applyBtn.addEventListener("click", () => {
        const tLines = tBox.ta.value.trim().split(/\r?\n/).filter((l) => l.trim());
        const bLines = bBox.ta.value.trim().split(/\r?\n/).filter((l) => l.trim());
        const nr = Math.max(3, tLines.length, bLines.length);
        const nc = Math.max(
          3,
          ...tLines.map((l) => l.trim().split(/\s+/).length),
          ...bLines.map((l) => l.trim().split(/\s+/).length)
        );
        const nt = parseTokenMatrix(tBox.ta.value, nr, nc);
        const nb = parseTokenMatrix(bBox.ta.value, nr, nc);
        const next = JSON.parse(JSON.stringify(renderState));
        next.terrain = serializeTokenMatrix(nt);
        next.blocks = serializeTokenMatrix(nb);
        next.board = rebuildBoard(nt, nb);
        delete next.pieces;
        onEdit(next);
      });
      drawer.appendChild(applyBtn);
      toolsHost.appendChild(drawer);
    }
  }

  // 3. Merged-Block Grid (with inset tiles so underlying Goal/Portal zones remain visible)
  const maxDim = Math.max(rows, cols);
  const cellSize = Math.max(30, Math.min(56, Math.floor(560 / maxDim)));

  const gridEl = document.createElement("div");
  gridEl.className = "board-frame be-board";
  gridEl.style.display = "grid";
  gridEl.style.gridTemplateColumns = `repeat(${cols}, ${cellSize}px)`;
  gridEl.style.gridTemplateRows = `repeat(${rows}, ${cellSize}px)`;
  gridEl.style.gap = "0px";
  gridEl.style.userSelect = "none";
  gridEl.style.touchAction = "none";
  gridEl.addEventListener("contextmenu", (e) => e.preventDefault());

  const hlSet = new Set((highlights?.cells || []).map(([r, c]) => `${r},${c}`));
  const cellEls = Array.from({ length: rows }, () => Array(cols).fill(null));
  const tileElsByPiece = new Map();

  const getPieceKey = (r, c) => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return null;
    if (pieces) {
      const pid = pieces[r][c];
      return pid >= 0 ? `p:${pid}` : null;
    }
    const bTok = bMat[r]?.[c];
    if (bTok && bTok !== "o") return `b:${bTok}`;
    const val = String(board[r]?.[c] || "");
    if (val && val !== "#" && val !== "★" && !isPortalToken(val)) {
      return `v:${val}`;
    }
    return null;
  };

  const anchors = computeAnchorCells(rows, cols, getPieceKey);
  const getZoneKey = (r, c) => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return null;
    const t = tMat[r]?.[c] || "o";
    if (t === "T") return "T";
    if (isPortalToken(t)) return `P:${t}`;
    const v = String(board[r]?.[c] || "");
    if (v === "★") return "T";
    if (getPieceKey(r, c) === null && isPortalToken(v)) return `P:${v}`;
    return null;
  };
  const zoneAnchors = computeAnchorCells(rows, cols, getZoneKey);

  // Map chained tokens for quick badge lookup
  const chainBadgeMap = new Map();
  chains.forEach(([pair, mode], idx) => {
    if (!Array.isArray(pair)) return;
    const sym = mode === "invert" ? `⇄${idx + 1}` : `🔗${idx + 1}`;
    for (const tok of pair) {
      const k = String(tok).replace("'", "").toLowerCase();
      chainBadgeMap.set(k, (chainBadgeMap.get(k) ? chainBadgeMap.get(k) + " " : "") + sym);
    }
  });

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const val = String(board[r]?.[c] || "");
      const tTok = tMat[r]?.[c] || "o";
      const pk = getPieceKey(r, c);
      const pid = pieces ? pieces[r][c] : -1;

      const cell = document.createElement("div");
      cellEls[r][c] = cell;
      cell.className = "be-cell";
      cell.style.width = `${cellSize}px`;
      cell.style.height = `${cellSize}px`;
      cell.style.boxSizing = "border-box";
      cell.style.position = "relative";
      cell.style.display = "flex";
      cell.style.alignItems = "center";
      cell.style.justifyContent = "center";
      cell.style.cursor = canEdit ? "crosshair" : "default";

      // Base terrain / zone layer (drawn UNDER tiles)
      const zk = getZoneKey(r, c);
      const zSameTop = zk !== null && getZoneKey(r - 1, c) === zk;
      const zSameBottom = zk !== null && getZoneKey(r + 1, c) === zk;
      const zSameLeft = zk !== null && getZoneKey(r, c - 1) === zk;
      const zSameRight = zk !== null && getZoneKey(r, c + 1) === zk;
      const zRad = (cond) => (cond ? "4px" : "0px");
      const zBorderRadius = `${zRad(!zSameTop && !zSameLeft)} ${zRad(!zSameTop && !zSameRight)} ${zRad(!zSameBottom && !zSameRight)} ${zRad(!zSameBottom && !zSameLeft)}`;

      if (tTok === "x" || val === "#") {
        cell.classList.add("be-wall");
      } else if (zk === "T") {
        cell.classList.add("be-goal");
        cell.style.background = "rgba(34, 197, 94, 0.22)";
        cell.style.borderTop = zSameTop ? "none" : "1.5px dashed #22c55e";
        cell.style.borderBottom = zSameBottom ? "none" : "1.5px dashed #22c55e";
        cell.style.borderLeft = zSameLeft ? "none" : "1.5px dashed #22c55e";
        cell.style.borderRight = zSameRight ? "none" : "1.5px dashed #22c55e";
        cell.style.borderRadius = zBorderRadius;
        if (zoneAnchors.has(`${r},${c}`)) {
          const zLbl = document.createElement("span");
          zLbl.textContent = "★";
          zLbl.style.color = "#22c55e";
          zLbl.style.fontWeight = "700";
          zLbl.style.fontSize = pk !== null ? "10px" : `${Math.max(12, Math.floor(cellSize * 0.4))}px`;
          if (pk !== null) {
            zLbl.style.position = "absolute";
            zLbl.style.top = "1px";
            zLbl.style.left = "2px";
            zLbl.style.zIndex = "1";
          }
          cell.appendChild(zLbl);
        }
      } else if (zk && zk.startsWith("P:")) {
        const pName = zk.slice(2);
        const [pBg, pBorder, pCol] = portalStyle(pName);
        cell.style.background = pBg;
        cell.style.borderTop = zSameTop ? "none" : `1.5px solid ${pBorder}`;
        cell.style.borderBottom = zSameBottom ? "none" : `1.5px solid ${pBorder}`;
        cell.style.borderLeft = zSameLeft ? "none" : `1.5px solid ${pBorder}`;
        cell.style.borderRight = zSameRight ? "none" : `1.5px solid ${pBorder}`;
        cell.style.borderRadius = zBorderRadius;
        if (zoneAnchors.has(`${r},${c}`)) {
          const pLbl = document.createElement("span");
          pLbl.textContent = pName;
          pLbl.style.color = pCol;
          pLbl.style.fontWeight = "700";
          pLbl.style.fontSize = pk !== null ? "9px" : `${Math.max(11, Math.floor(cellSize * 0.34))}px`;
          if (pk !== null) {
            pLbl.style.position = "absolute";
            pLbl.style.top = "1px";
            pLbl.style.left = "2px";
            pLbl.style.zIndex = "1";
          }
          cell.appendChild(pLbl);
        }
        if (portalLinkSource && portalLinkSource.cells.some(([pr, pc]) => pr === r && pc === c)) {
          cell.style.boxShadow = "inset 0 0 0 2px #ec4899";
        }
      } else {
        cell.style.background = "var(--bg-cell)";
      }

      if (hlSet.has(`${r},${c}`) && pk === null) {
        cell.style.boxShadow = "inset 0 0 0 2px #22c55e";
      }

      // Inset merged block tile layer (so Goal/Portal zones peek out underneath)
      if (pk !== null) {
        const cleanTok = (pieces ? val : (bMat[r]?.[c] || val)).replace("'", "").toLowerCase();
        const baseChar = cleanTok[0] || "g";
        const isIce = val.includes("'") || (bMat[r]?.[c] || "").includes("'");
        const bg = pieceColor(baseChar, cleanTok, pid);

        const sameTop = getPieceKey(r - 1, c) === pk;
        const sameBottom = getPieceKey(r + 1, c) === pk;
        const sameLeft = getPieceKey(r, c - 1) === pk;
        const sameRight = getPieceKey(r, c + 1) === pk;

        const insetPx = 5;
        const tile = document.createElement("div");
        tile.className = "be-tile";
        tile.style.position = "absolute";
        tile.style.top = sameTop ? "0px" : `${insetPx}px`;
        tile.style.bottom = sameBottom ? "0px" : `${insetPx}px`;
        tile.style.left = sameLeft ? "0px" : `${insetPx}px`;
        tile.style.right = sameRight ? "0px" : `${insetPx}px`;
        tile.style.zIndex = "2";
        tile.style.display = "flex";
        tile.style.alignItems = "center";
        tile.style.justifyContent = "center";
        tile.style.fontWeight = "700";
        tile.style.fontSize = `${Math.max(10, Math.floor(cellSize * 0.32))}px`;
        tile.style.background = bg;
        tile.style.color = "#0b1116";
        tile.style.pointerEvents = "none";

        tile.style.borderTop = sameTop ? "none" : "2px solid var(--be-tile-edge, rgba(0, 0, 0, 0.72))";
        tile.style.borderBottom = sameBottom ? "none" : "2px solid var(--be-tile-edge, rgba(0, 0, 0, 0.72))";
        tile.style.borderLeft = sameLeft ? "none" : "2px solid var(--be-tile-edge, rgba(0, 0, 0, 0.72))";
        tile.style.borderRight = sameRight ? "none" : "2px solid var(--be-tile-edge, rgba(0, 0, 0, 0.72))";

        const rCorner = "var(--radius-sm, 5px)";
        const rTL = !sameTop && !sameLeft ? rCorner : "0px";
        const rTR = !sameTop && !sameRight ? rCorner : "0px";
        const rBR = !sameBottom && !sameRight ? rCorner : "0px";
        const rBL = !sameBottom && !sameLeft ? rCorner : "0px";
        tile.style.borderRadius = `${rTL} ${rTR} ${rBR} ${rBL}`;

        if (chainSourceToken && cleanTok === chainSourceToken) {
          tile.style.boxShadow = "0 0 0 2px #38bdf8";
        }

        if (isIce) {
          if (!sameTop && !sameRight) addIceDogEar(tile, "tr");
          if (!sameTop && !sameLeft) addIceDogEar(tile, "tl");
          if (!sameBottom && !sameRight) addIceDogEar(tile, "br");
          if (!sameBottom && !sameLeft) addIceDogEar(tile, "bl");
        }

        if (anchors.has(`${r},${c}`)) {
          let glyph = DIR_GLYPH[baseChar] || baseChar.toUpperCase();
          if (baseChar === "t" && cleanTok.length >= 2 && DIR_GLYPH[cleanTok[1]]) {
            glyph = `★${DIR_GLYPH[cleanTok[1]]}`;
          }
          tile.appendChild(document.createTextNode(glyph));

          const badge = chainBadgeMap.get(cleanTok) || chainBadgeMap.get(baseChar);
          if (badge) {
            const cb = document.createElement("span");
            cb.textContent = badge;
            cb.style.position = "absolute";
            cb.style.bottom = "1px";
            cb.style.left = "2px";
            cb.style.fontSize = "8px";
            tile.appendChild(cb);
          }

          if (cleanTok.length > 1 && !(baseChar === "t" && cleanTok.length === 2 && DIR_GLYPH[cleanTok[1]])) {
            const sub = document.createElement("span");
            sub.textContent = cleanTok.toUpperCase();
            sub.style.position = "absolute";
            sub.style.bottom = "1px";
            sub.style.right = "2px";
            sub.style.fontSize = "8px";
            sub.style.opacity = "0.75";
            tile.appendChild(sub);
          }
        }
        cell.appendChild(tile);
        if (!tileElsByPiece.has(pk)) tileElsByPiece.set(pk, []);
        tileElsByPiece.get(pk).push(tile);
      }

      if (canEdit) {
        cell.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          if (e.button !== 2 && activeBrush === "__ice__") {
            toggleIceOnPiece(r, c);
            return;
          }
          if (e.button !== 2 && activeBrush === "__portal_link__") {
            handlePortalLinkClick(r, c);
            return;
          }
          if (e.button !== 2 && (activeBrush === "__chain_same__" || activeBrush === "__chain_invert__")) {
            handleChainClick(r, c, activeBrush === "__chain_invert__" ? "invert" : "same");
            return;
          }

          dragActive = true;
          dragVisited = new Set([`${r},${c}`]);
          dragErase = e.button === 2 || activeBrush === "o";

          if (dragErase) {
            dragToken = "o";
          } else {
            const brushDef = BRUSHES.find((b) => b.token === activeBrush) || BRUSHES[0];
            if (activeBrush === "__portal__") {
              dragToken = `P${portalPairNum}`;
              pendingPortalAutoAdvance = true;
            } else if (brushDef.kind === "terrain") {
              dragToken = activeBrush;
            } else if (activeBrush === "t") {
              dragToken = `${targetDirToken}${iceModifier ? "'" : ""}`;
              lastPieceToken = dragToken;
            } else {
              const effectiveBase = activeBrush === "__oneway__" ? oneWayDirToken : activeBrush;
              if (e.shiftKey || !autoNewPiece) {
                const lastBase = lastPieceToken.replace("'", "")[0];
                dragToken = lastBase === effectiveBase ? lastPieceToken : nextFreeToken(bMat, effectiveBase, iceModifier);
              } else {
                dragToken = nextFreeToken(bMat, effectiveBase, iceModifier);
              }
              lastPieceToken = dragToken;
            }
          }
          applyCell(r, c, dragToken);
        });

        cell.addEventListener("pointerenter", () => {
          if (!dragActive) return;
          const key = `${r},${c}`;
          if (dragVisited.has(key)) return;
          dragVisited.add(key);
          applyCell(r, c, dragToken);
        });
      }

      gridEl.appendChild(cell);
    }
  }

  stage.appendChild(gridEl);

  // Unified visual cues & motion for Block Escape playback (always forward-solve orientation)
  const refState = !canEdit ? transition?.prevStep?.state : null;
  if (refState) {
    const extractPieceCells = (st) => {
      const map = new Map();
      const stT = parseTokenMatrix(st.terrain, rows, cols);
      const stB = parseTokenMatrix(st.blocks, rows, cols);
      const stBoard = Array.isArray(st.board) && st.board.length === rows ? st.board : rebuildBoard(stT, stB);
      const stPieces = Array.isArray(st.pieces) && st.pieces.length === rows ? st.pieces : null;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          let k = null;
          if (stPieces) {
            const pid = stPieces[r][c];
            if (pid >= 0) k = `p:${pid}`;
          } else {
            const bt = stB[r]?.[c];
            if (bt && bt !== "o") k = `b:${bt}`;
            else {
              const v = String(stBoard[r]?.[c] || "");
              if (v && v !== "#" && v !== "★" && !isPortalToken(v)) k = `v:${v}`;
            }
          }
          if (k) {
            if (!map.has(k)) map.set(k, []);
            map.get(k).push([r, c]);
          }
        }
      }
      return map;
    };

    const prevMap = extractPieceCells(refState);
    const curMap = extractPieceCells(renderState);
    const prevTMat = parseTokenMatrix(refState.terrain, rows, cols);

    for (const [pk, curCells] of curMap.entries()) {
      const prevCells = prevMap.get(pk);
      if (!prevCells || prevCells.length === 0) continue;
      const prevKeys = new Set(prevCells.map(([r, c]) => `${r},${c}`));
      const curKeys = new Set(curCells.map(([r, c]) => `${r},${c}`));
      const sameSet = prevKeys.size === curKeys.size && [...curKeys].every((k) => prevKeys.has(k));
      if (sameSet) continue;

      for (const [pr, pc] of prevCells) {
        if (!curKeys.has(`${pr},${pc}`)) {
          cellEls[pr]?.[pc]?.classList.add("cue-origin");
        }
      }

      const tiles = tileElsByPiece.get(pk) || [];
      for (const t of tiles) {
        t.classList.add("cue-dest");
      }

      const sortCells = (arr) => arr.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const pSorted = sortCells(prevCells);
      const cSorted = sortCells(curCells);
      const dr = cSorted[0][0] - pSorted[0][0];
      const dc = cSorted[0][1] - pSorted[0][1];
      const rigidMatch =
        pSorted.length === cSorted.length &&
        pSorted.every(([r, c], idx) => r + dr === cSorted[idx][0] && c + dc === cSorted[idx][1]);
      const touchesPortal =
        prevCells.some(([r, c]) => isPortalToken(prevTMat[r]?.[c])) &&
        curCells.some(([r, c]) => isPortalToken(tMat[r]?.[c]));
      const isIcePiece = curCells.some(([r, c]) => {
        const v = String(board[r]?.[c] || "");
        const b = bMat[r]?.[c] || "";
        return v.includes("'") || b.includes("'");
      });
      const isLinearSlide = rigidMatch && (dr === 0 || dc === 0) && !(touchesPortal && !isIcePiece && Math.abs(dr) + Math.abs(dc) > 1);

      const centroid = (cells) => {
        const sr = cells.reduce((acc, [r]) => acc + r, 0) / cells.length;
        const sc = cells.reduce((acc, [, c]) => acc + c, 0) / cells.length;
        return [6 + sc * cellSize + cellSize / 2, 6 + sr * cellSize + cellSize / 2];
      };
      const fromPt = centroid(prevCells);
      const toPt = centroid(curCells);

      if (isLinearSlide) {
        if (transition?.enabled) {
          for (const t of tiles) {
            animateSlide(t, -dc * cellSize, -dr * cellSize, transition.durationMs);
          }
        }
        drawMoveArrow(gridEl, fromPt, toPt, {
          color: "var(--accent-primary)",
          strokeWidth: 2.25,
          durationMs: transition?.enabled ? transition.durationMs : 0,
        });
      } else {
        // Portal teleport: resolve entry portal for 2-step slide -> warp animation & arrows
        const exitPortalToks = new Set(
          curCells.map(([r, c]) => tMat[r]?.[c]).filter((t) => isPortalToken(t))
        );
        const linkedToks = new Set(exitPortalToks);
        for (const pair of portalLinks) {
          if (Array.isArray(pair) && pair.length === 2) {
            if (exitPortalToks.has(pair[0])) linkedToks.add(pair[1]);
            if (exitPortalToks.has(pair[1])) linkedToks.add(pair[0]);
          }
        }
        const candEntry = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const tok = tMat[r]?.[c];
            if (linkedToks.has(tok) && !curKeys.has(`${r},${c}`)) {
              candEntry.push([r, c]);
            }
          }
        }
        let entryPt = null;
        if (candEntry.length > 0) {
          // Prefer portal cells aligned with prevCells along a single axis, else closest to prevCells
          const aligned = candEntry.filter(([r, c]) =>
            prevCells.some(([pr, pc]) => pr === r || pc === c)
          );
          const pool = aligned.length > 0 ? aligned : candEntry;
          let best = pool[0];
          let bestDist = Infinity;
          for (const [er, ec] of pool) {
            const px = 6 + ec * cellSize + cellSize / 2;
            const py = 6 + er * cellSize + cellSize / 2;
            const dist = Math.hypot(px - fromPt[0], py - fromPt[1]);
            if (dist < bestDist) {
              bestDist = dist;
              best = [er, ec];
            }
          }
          const comp = getConnectedCells(tMat, best[0], best[1]);
          entryPt = centroid(comp);
        }

        if (entryPt && (Math.abs(entryPt[0] - fromPt[0]) > 2 || Math.abs(entryPt[1] - fromPt[1]) > 2)) {
          const halfDur = Math.max(60, Math.round((transition?.durationMs || 200) * 0.45));
          drawMoveArrow(gridEl, fromPt, entryPt, {
            color: "var(--accent-primary)",
            strokeWidth: 2.25,
            durationMs: transition?.enabled ? halfDur : 0,
          });
          drawMoveArrow(gridEl, entryPt, toPt, {
            curved: true,
            lift: 20,
            dashed: true,
            color: "var(--accent-secondary)",
            strokeWidth: 2,
          });
          if (transition?.enabled) {
            const minR = Math.min(...prevCells.map(([r]) => r));
            const maxR = Math.max(...prevCells.map(([r]) => r));
            const minC = Math.min(...prevCells.map(([, c]) => c));
            const maxC = Math.max(...prevCells.map(([, c]) => c));
            const gLeft = 6 + minC * cellSize + 5;
            const gTop = 6 + minR * cellSize + 5;
            const gW = (maxC - minC + 1) * cellSize - 10;
            const gH = (maxR - minR + 1) * cellSize - 10;
            const ghost = document.createElement("div");
            ghost.style.cssText = `
              position: absolute;
              left: ${gLeft}px;
              top: ${gTop}px;
              width: ${gW}px;
              height: ${gH}px;
              border-radius: var(--radius-sm, 5px);
              background: ${tiles[0]?.style.background || "var(--accent-primary)"};
              border: 2px solid var(--be-tile-edge, rgba(0, 0, 0, 0.72));
              pointer-events: none;
              z-index: 4;
            `;
            gridEl.appendChild(ghost);
            const gAnim = ghost.animate(
              [
                { transform: "translate(0px, 0px) scale(1)", opacity: 0.9 },
                {
                  transform: `translate(${(entryPt[0] - fromPt[0]).toFixed(1)}px, ${(entryPt[1] - fromPt[1]).toFixed(1)}px) scale(0.75)`,
                  opacity: 0.15,
                },
              ],
              { duration: halfDur, easing: "ease-in", fill: "forwards" }
            );
            const rmGhost = () => {
              if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
            };
            gAnim.onfinish = rmGhost;
            gAnim.oncancel = rmGhost;

            for (const t of tiles) {
              animatePop(t, Math.max(80, transition.durationMs - halfDur), halfDur);
            }
          }
        } else {
          if (transition?.enabled) {
            for (const t of tiles) {
              animatePop(t, transition.durationMs);
            }
          }
          drawMoveArrow(gridEl, fromPt, toPt, {
            curved: true,
            lift: 20,
            dashed: true,
            color: "var(--accent-secondary)",
            strokeWidth: 2,
          });
        }
      }
    }
  }

  // Copy Terrain + Blocks button (handy for waypoint chaining from playback steps)
  const copyBar = document.createElement("div");
  copyBar.className = "grid-toolbar";
  copyBar.style.marginTop = "6px";
  const btnCopy = document.createElement("button");
  btnCopy.className = "btn";
  btnCopy.style.fontSize = "11px";
  btnCopy.style.padding = "3px 8px";
  btnCopy.textContent = "Copy Terrain & Blocks";
  btnCopy.addEventListener("click", async () => {
    const curBlocks = Array.isArray(board)
      ? serializeTokenMatrix(
          board.map((row, rr) =>
            row.map((cellVal, cc) => {
              const s = String(cellVal || "");
              const hasPiece = pieces ? pieces[rr][cc] >= 0 : (bMat[rr]?.[cc] && bMat[rr][cc] !== "o");
              if (!s || s === "#" || s === "★" || (!hasPiece && isPortalToken(s))) return "o";
              return s.toLowerCase();
            })
          )
        )
      : serializeTokenMatrix(bMat);
    const payload = `TERRAIN:\n${serializeTokenMatrix(tMat)}\n\nBLOCKS:\n${curBlocks}`;
    try {
      await navigator.clipboard.writeText(payload);
      btnCopy.textContent = "Copied!";
      setTimeout(() => (btnCopy.textContent = "Copy Terrain & Blocks"), 1200);
    } catch {
      btnCopy.textContent = "Copy failed";
    }
  });
  copyBar.appendChild(btnCopy);
  toolsHost.appendChild(copyBar);

  // 4. Active Chains & Portal Links summary (with click-to-remove when editing)
  if (portalLinks.length > 0) {
    const pLinkBar = document.createElement("div");
    pLinkBar.className = "grid-toolbar";
    pLinkBar.style.marginTop = "8px";
    pLinkBar.style.flexWrap = "wrap";
    const lbl = document.createElement("span");
    lbl.textContent = "Portal Links:";
    lbl.style.fontSize = "11px";
    lbl.style.color = "var(--text-muted)";
    pLinkBar.appendChild(lbl);

    portalLinks.forEach((pair, idx) => {
      const chip = document.createElement("button");
      chip.className = "btn";
      chip.style.fontSize = "11px";
      chip.style.padding = "2px 7px";
      chip.textContent = `${pair.join(" ↔ ")}${canEdit ? " ×" : ""}`;
      if (canEdit) {
        chip.addEventListener("click", () => {
          const next = JSON.parse(JSON.stringify(renderState));
          next.portal_links = portalLinks.filter((_, i) => i !== idx);
          if (next.portal_links.length === 0) delete next.portal_links;
          onEdit(next);
        });
      }
      pLinkBar.appendChild(chip);
    });
    toolsHost.appendChild(pLinkBar);
  }

  if (chains.length > 0) {
    const cBar = document.createElement("div");
    cBar.className = "grid-toolbar";
    cBar.style.marginTop = "8px";
    cBar.style.flexWrap = "wrap";
    const lbl = document.createElement("span");
    lbl.textContent = "Chains:";
    lbl.style.fontSize = "11px";
    lbl.style.color = "var(--text-muted)";
    cBar.appendChild(lbl);

    chains.forEach(([pair, mode], idx) => {
      const chip = document.createElement("button");
      chip.className = "btn";
      chip.style.fontSize = "11px";
      chip.style.padding = "2px 7px";
      chip.textContent = `${pair.join(mode === "invert" ? " ⇄ " : " 🔗 ")} (${mode})${canEdit ? " ×" : ""}`;
      if (canEdit) {
        chip.addEventListener("click", () => {
          const next = JSON.parse(JSON.stringify(renderState));
          next.chains = chains.filter((_, i) => i !== idx);
          onEdit(next);
        });
      }
      cBar.appendChild(chip);
    });
    toolsHost.appendChild(cBar);
  }
}
