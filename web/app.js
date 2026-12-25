import { renderGrid } from "/renderers/grid.js";
import { renderText } from "/renderers/text.js";
import { renderStack } from "/renderers/stack.js";
import { createHubThumbnail } from "/renderers/hub_thumbs.js";

const state = {
  solvers: [],
  activeSolver: null,
  editState: null,
  params: {},
  steps: [],
  stepIdx: 0,
  playing: false,
  playTimer: null,
  activeJobId: null,
  abortController: null,
  customRendererCache: new Map(),
  undoStacks: new Map(),
  redoStacks: new Map(),
  pointerDown: false,
  dragUndoCaptured: false,
  favorites: new Set(),
  hubCategory: "all",
  lastRenderedStepIdx: null,
  lastStepTrigger: "none",
  hasParams: false,
};

const MAX_UNDO_HISTORY = 100;

const els = {
  hubView: document.getElementById("hub-view"),
  workspaceView: document.getElementById("workspace-view"),
  solverFilter: document.getElementById("solver-filter"),
  solverGrid: document.getElementById("solver-grid"),
  hubFilterPills: document.getElementById("hub-filter-pills"),
  btnThemeHub: document.getElementById("btn-theme-hub"),
  btnBackMenu: document.getElementById("btn-back-menu"),
  btnStarActive: document.getElementById("btn-star-active"),
  solverTitle: document.getElementById("solver-title"),
  dynamicParams: document.getElementById("dynamic-params"),
  editDock: document.getElementById("edit-dock"),
  playbackDock: document.getElementById("playback-dock"),
  btnExitPlayback: document.getElementById("btn-exit-playback"),
  stage: document.getElementById("stage"),
  modePill: document.getElementById("mode-pill"),
  scrubTrack: document.getElementById("scrub-track"),
  scrubSlider: document.getElementById("scrub-slider"),
  stepCounter: document.getElementById("step-counter"),
  speedSlider: document.getElementById("speed-slider"),
  btnFirst: document.getElementById("btn-first"),
  btnPrev: document.getElementById("btn-prev"),
  btnPlay: document.getElementById("btn-play"),
  btnNext: document.getElementById("btn-next"),
  btnLast: document.getElementById("btn-last"),
  btnSolve: document.getElementById("btn-solve"),
  btnAbort: document.getElementById("btn-abort"),
  btnClear: document.getElementById("btn-clear"),
  btnTheme: document.getElementById("btn-theme"),
  btnLogs: document.getElementById("btn-logs"),
  logDrawer: document.getElementById("log-drawer"),
  logEntries: document.getElementById("log-entries"),
  densityBadge: document.getElementById("density-badge"),
  stepDescLive: document.getElementById("step-desc-live"),
  stepStatsLive: document.getElementById("step-stats-live"),
  btnJson: document.getElementById("btn-json"),
  jsonModal: document.getElementById("json-modal"),
  jsonTextarea: document.getElementById("json-textarea"),
  btnJsonApply: document.getElementById("btn-json-apply"),
  btnJsonClose: document.getElementById("btn-json-close"),
  toolPalette: document.getElementById("tool-palette"),
  panelTools: document.getElementById("panel-tools"),
  rulesDrawer: document.getElementById("rules-drawer"),
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function getUndoStack(slug) {
  if (!state.undoStacks.has(slug)) state.undoStacks.set(slug, []);
  return state.undoStacks.get(slug);
}

function getRedoStack(slug) {
  if (!state.redoStacks.has(slug)) state.redoStacks.set(slug, []);
  return state.redoStacks.get(slug);
}

function pushUndoSnapshot(prevState) {
  if (!state.activeSolver || prevState == null) return;
  const slug = state.activeSolver.slug;
  const stack = getUndoStack(slug);
  stack.push(deepClone(prevState));
  if (stack.length > MAX_UNDO_HISTORY) stack.shift();
  getRedoStack(slug).length = 0;
}

function performUndo() {
  if (!state.activeSolver || state.abortController) return;
  const slug = state.activeSolver.slug;
  const undoStack = getUndoStack(slug);
  if (undoStack.length === 0) return;
  clearPlayback();
  getRedoStack(slug).push(deepClone(state.editState));
  state.editState = undoStack.pop();
  saveDraft();
  renderStage().then(() => {
    els.stepDescLive.textContent = `Undo (${undoStack.length} left)`;
  });
}

function performRedo() {
  if (!state.activeSolver || state.abortController) return;
  const slug = state.activeSolver.slug;
  const redoStack = getRedoStack(slug);
  if (redoStack.length === 0) return;
  clearPlayback();
  getUndoStack(slug).push(deepClone(state.editState));
  state.editState = redoStack.pop();
  saveDraft();
  renderStage().then(() => {
    els.stepDescLive.textContent = `Redo (${redoStack.length} left)`;
  });
}

function setDensityBadge(level, label, tooltip = "") {
  if (!els.densityBadge) return;
  if (!level) {
    els.densityBadge.className = "density-badge hidden";
    els.densityBadge.textContent = "";
    els.densityBadge.title = "";
    return;
  }
  els.densityBadge.className = `density-badge ${level}`;
  els.densityBadge.textContent = label || (level === "critical" ? "STATE EXPLOSION" : "HIGH DENSITY");
  els.densityBadge.title = tooltip;
}

window.addEventListener("pointerdown", () => {
  state.pointerDown = true;
  state.dragUndoCaptured = false;
}, true);

window.addEventListener("pointerup", () => {
  state.pointerDown = false;
  state.dragUndoCaptured = false;
}, true);

window.addEventListener("pointercancel", () => {
  state.pointerDown = false;
  state.dragUndoCaptured = false;
}, true);

window.addEventListener("keydown", (e) => {
  const workspaceOpen = els.workspaceView && !els.workspaceView.classList.contains("hidden");
  const jsonOpen = els.jsonModal && !els.jsonModal.classList.contains("hidden");

  if (e.key === "Escape") {
    if (jsonOpen) {
      e.preventDefault();
      els.jsonModal.classList.add("hidden");
      return;
    }
    if (state.abortController) {
      e.preventDefault();
      els.btnAbort?.click();
      return;
    }
    if (workspaceOpen && isPlaybackMode()) {
      e.preventDefault();
      clearPlayback();
      renderStage();
      return;
    }
  }

  // Ctrl+Enter / Cmd+Enter triggers Solve even when focused inside textareas/inputs
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter") {
    if (workspaceOpen && !jsonOpen && !state.abortController && !isPlaybackMode()) {
      e.preventDefault();
      runSolve();
      return;
    }
  }

  const ae = document.activeElement;
  if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)) {
    return;
  }

  // Undo / Redo (Ctrl/Cmd + Z / Y)
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey) {
      e.preventDefault();
      performUndo();
    } else if (key === "y" || (key === "z" && e.shiftKey)) {
      e.preventDefault();
      performRedo();
    }
    return;
  }

  // Playback keyboard navigation: Left/Right or A/D to step, Space to Play/Pause, Home/End to jump
  if (!e.ctrlKey && !e.metaKey && !e.altKey && isPlaybackMode()) {
    const key = e.key;
    if (key === "ArrowRight" || key === "d" || key === "D") {
      e.preventDefault();
      stopPlayback();
      state.stepIdx = Math.min(state.steps.length - 1, state.stepIdx + 1);
      state.lastStepTrigger = "step";
      renderStage();
    } else if (key === "ArrowLeft" || key === "a" || key === "A") {
      e.preventDefault();
      stopPlayback();
      state.stepIdx = Math.max(0, state.stepIdx - 1);
      state.lastStepTrigger = "step";
      renderStage();
    } else if (key === " ") {
      e.preventDefault();
      els.btnPlay.click();
    } else if (key === "Home") {
      e.preventDefault();
      stopPlayback();
      state.stepIdx = 0;
      state.lastStepTrigger = "jump";
      renderStage();
    } else if (key === "End") {
      e.preventDefault();
      stopPlayback();
      state.stepIdx = Math.max(0, state.steps.length - 1);
      state.lastStepTrigger = "jump";
      renderStage();
    }
  }
});

const DRAFT_PREFIX = "tpl_draft_";
const ACTIVE_SOLVER_KEY = "tpl_active_solver";

function saveDraft() {
  if (!state.activeSolver || !state.editState) return;
  try {
    localStorage.setItem(
      DRAFT_PREFIX + state.activeSolver.slug,
      JSON.stringify({
        editState: state.editState,
        params: state.params,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadDraft(slug) {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + slug);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearDraft(slug) {
  try {
    localStorage.removeItem(DRAFT_PREFIX + slug);
  } catch {
    // Ignore
  }
}

function isPlaybackMode() {
  return state.steps.length > 0;
}

function stopPlayback() {
  state.playing = false;
  if (state.playTimer) {
    clearTimeout(state.playTimer);
    state.playTimer = null;
  }
  els.btnPlay.textContent = "Play";
}

function clearPlayback() {
  stopPlayback();
  state.steps = [];
  state.stepIdx = 0;
  state.lastRenderedStepIdx = null;
  state.lastStepTrigger = "none";
  setDensityBadge(null);
  updateTransport();
}

function stepTypeColor(type) {
  if (type === "backtrack" || type === "failed") return "var(--accent-hot)";
  if (type === "explore") return "var(--accent-secondary)";
  if (type === "solution") return "var(--accent-warm)";
  if (type === "deduce") return "var(--accent-primary)";
  return "var(--border)";
}

function updateScrubTrack() {
  const total = state.steps.length;
  if (total <= 1) {
    els.scrubTrack.style.background = "";
    return;
  }
  const maxIdx = total - 1;
  const stops = [];
  let startIdx = 0;
  let curColor = stepTypeColor(state.steps[0].type);
  for (let i = 1; i <= total; i++) {
    const nextColor = i < total ? stepTypeColor(state.steps[i].type) : null;
    if (nextColor !== curColor) {
      const p0 = startIdx === 0 ? "0.00" : (((startIdx - 0.5) / maxIdx) * 100).toFixed(2);
      const p1 = i === total ? "100.00" : (((i - 0.5) / maxIdx) * 100).toFixed(2);
      stops.push(`${curColor} ${p0}%`, `${curColor} ${p1}%`);
      startIdx = i;
      curColor = nextColor;
    }
  }
  els.scrubTrack.style.background = `linear-gradient(to right, ${stops.join(", ")})`;
}

function renderStats(stats) {
  const statsEntries = Object.entries(stats || {});
  els.stepStatsLive.innerHTML = statsEntries
    .map(([k, v]) => `<span>${k}: <b>${v}</b></span>`)
    .join(" ");
}

function updateTransport() {
  const total = state.steps.length;
  els.scrubSlider.max = Math.max(0, total - 1);
  els.scrubSlider.value = total ? state.stepIdx : 0;
  els.scrubSlider.disabled = total <= 1;
  els.stepCounter.textContent = total ? `${state.stepIdx} / ${total - 1}` : "0 / 0";
  updateScrubTrack();

  const hasSteps = total > 0;
  els.btnFirst.disabled = !hasSteps || state.stepIdx === 0;
  els.btnPrev.disabled = !hasSteps || state.stepIdx === 0;
  els.btnNext.disabled = !hasSteps || state.stepIdx >= total - 1;
  els.btnLast.disabled = !hasSteps || state.stepIdx >= total - 1;
  els.btnPlay.disabled = total <= 1;

  els.editDock?.classList.toggle("hidden", hasSteps);
  els.playbackDock?.classList.toggle("hidden", !hasSteps);
  els.btnSolve?.classList.toggle("hidden", hasSteps || Boolean(state.abortController));
  els.toolPalette?.classList.toggle(
    "hidden",
    hasSteps || !els.panelTools || els.panelTools.childElementCount === 0
  );
  els.rulesDrawer?.classList.toggle("hidden", hasSteps || !state.hasParams);

  if (hasSteps) {
    els.modePill.textContent = "PLAYBACK · Edit";
    els.modePill.className = "mode-tag playback";
    els.modePill.style.cursor = "pointer";
    els.modePill.title = "Click to exit playback and edit your board";
    const step = state.steps[state.stepIdx];
    els.stepDescLive.textContent = step.desc || "";
    renderStats(step.stats);
  } else {
    els.modePill.textContent = "EDIT";
    els.modePill.className = "mode-tag edit";
    els.modePill.style.cursor = "default";
    els.modePill.title = "";
    els.stepDescLive.textContent = "Ready.";
    els.stepStatsLive.innerHTML = "";
  }
}

function appendLog(text, type = "info") {
  const line = document.createElement("div");
  line.className = `log-line ${type}`;
  line.textContent = text;
  els.logEntries.appendChild(line);
  els.logEntries.scrollTop = els.logEntries.scrollHeight;
}

async function renderStage() {
  if (!state.activeSolver) return;
  const solver = state.activeSolver;
  const currentStep = isPlaybackMode() ? state.steps[state.stepIdx] : null;
  const renderState = currentStep ? currentStep.state : state.editState;
  const highlights = currentStep ? currentStep.highlights || {} : {};
  const editable = !isPlaybackMode();

  const prevIdx = state.lastRenderedStepIdx;
  const delay = Math.max(30, 830 - Number(els.speedSlider.value));
  const delta = prevIdx !== null ? state.stepIdx - prevIdx : 0;
  const isAdjacent = Math.abs(delta) === 1;
  const isInteractiveTrigger = state.lastStepTrigger === "play" || state.lastStepTrigger === "step" || state.lastStepTrigger === "scrub";
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  const transition = {
    enabled: isPlaybackMode() && isAdjacent && isInteractiveTrigger && !reducedMotion,
    prevStep: isPlaybackMode() && state.stepIdx > 0 ? state.steps[state.stepIdx - 1] : null,
    fromStep: isPlaybackMode() && prevIdx !== null ? state.steps[prevIdx] : null,
    stepType: currentStep?.type || null,
    direction: delta > 0 ? 1 : delta < 0 ? -1 : 0,
    durationMs: state.lastStepTrigger === "play"
      ? Math.round(Math.min(300, Math.max(85, delay * 0.72)))
      : state.lastStepTrigger === "scrub"
        ? 160
        : 220,
    reducedMotion,
  };

  const onEdit = (newState) => {
    if (!state.pointerDown || !state.dragUndoCaptured) {
      pushUndoSnapshot(state.editState);
      if (state.pointerDown) state.dragUndoCaptured = true;
    }
    if (isPlaybackMode()) clearPlayback();
    state.editState = newState;
    saveDraft();
    renderStage();
  };

  const setSolveAllowed = (valid, reason = "") => {
    if (!editable) {
      els.btnSolve.disabled = false;
      els.btnSolve.title = "Solve (Ctrl+Enter)";
      return;
    }
    els.btnSolve.disabled = !valid;
    els.btnSolve.title = valid ? "Solve (Ctrl+Enter)" : reason;
  };

  const prevPaletteScroll = els.toolPalette ? els.toolPalette.scrollTop : 0;

  let customMod = null;
  if (solver.renderer === "custom" && solver.custom_view) {
    customMod = state.customRendererCache.get(solver.custom_view);
    if (!customMod) {
      customMod = await import(solver.custom_view);
      state.customRendererCache.set(solver.custom_view, customMod);
    }
  }

  // Default to enabled before renderer runs; custom renderers can restrict via setSolveAllowed.
  els.btnSolve.disabled = false;
  els.btnSolve.title = "Solve (Ctrl+Enter)";
  if (els.panelTools) els.panelTools.innerHTML = "";

  if (solver.renderer === "text") {
    renderText(els.stage, solver, renderState, editable, onEdit);
  } else if (solver.renderer === "stack") {
    renderStack(els.stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, els.panelTools);
  } else if (customMod) {
    customMod.render(els.stage, solver, renderState, highlights, editable, onEdit, setSolveAllowed, transition, els.panelTools);
  } else {
    renderGrid(els.stage, solver, renderState, highlights, editable, onEdit, transition, els.panelTools);
  }
  state.lastRenderedStepIdx = isPlaybackMode() ? state.stepIdx : null;
  state.lastStepTrigger = "none";
  updateTransport();
  if (els.toolPalette) {
    els.toolPalette.scrollTop = prevPaletteScroll;
  }
}

const FAVORITES_KEY = "tpl_favorites";

function loadFavorites() {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}

function saveFavorites() {
  const list = [...state.favorites];
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
  } catch {
    // Ignore
  }
  fetch("/api/favorites", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ favorites: list }),
  }).catch(() => {
    // Ignore offline/network errors; localStorage cache remains
  });
}

async function fetchFavorites() {
  const local = loadFavorites();
  try {
    const resp = await fetch("/api/favorites");
    if (!resp.ok) return local;
    const data = await resp.json();
    const remote = Array.isArray(data.favorites) ? data.favorites : [];
    if (remote.length > 0) {
      const merged = new Set(remote);
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify([...merged]));
      } catch {
        // Ignore
      }
      return merged;
    }
    return local;
  } catch {
    return local;
  }
}

function updateActiveStarButton() {
  if (!els.btnStarActive || !state.activeSolver) return;
  const starred = state.favorites.has(state.activeSolver.slug);
  els.btnStarActive.textContent = starred ? "★" : "☆";
  els.btnStarActive.classList.toggle("starred", starred);
  els.btnStarActive.title = starred ? "Unstar puzzle" : "Star / Pin puzzle";
}

function toggleFavorite(slug) {
  if (state.favorites.has(slug)) {
    state.favorites.delete(slug);
  } else {
    state.favorites.add(slug);
  }
  saveFavorites();
  updateActiveStarButton();
  renderHubGrid();
}

function renderHubGrid() {
  if (!els.solverGrid) return;
  const q = (els.solverFilter?.value || "").trim().toLowerCase();
  const cat = state.hubCategory || "all";

  const filtered = state.solvers.filter((s) => {
    if (cat === "starred" && !state.favorites.has(s.slug)) return false;
    if (cat !== "all" && cat !== "starred" && s.category !== cat) return false;
    if (q) {
      const hay = `${s.name} ${s.category} ${s.description || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const catOrder = { Path: 0, State: 1, Cipher: 2 };
  filtered.sort((a, b) => {
    const aFav = state.favorites.has(a.slug) ? 0 : 1;
    const bFav = state.favorites.has(b.slug) ? 0 : 1;
    if (aFav !== bFav) return aFav - bFav;
    const aCat = catOrder[a.category] ?? 99;
    const bCat = catOrder[b.category] ?? 99;
    if (aCat !== bCat) return aCat - bCat;
    return a.name.localeCompare(b.name);
  });

  els.solverGrid.innerHTML = "";
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hub-empty";
    empty.textContent = cat === "starred"
      ? "No starred puzzles yet. Click ☆ on any puzzle card to pin it here."
      : "No matching puzzles found.";
    els.solverGrid.appendChild(empty);
    return;
  }

  for (const s of filtered) {
    const starred = state.favorites.has(s.slug);
    const card = document.createElement("article");
    card.className = "solver-card" + (starred ? " is-starred" : "");
    card.tabIndex = 0;

    const top = document.createElement("div");
    top.className = "card-top";

    const badges = document.createElement("div");
    badges.className = "card-badges";
    const catBadge = document.createElement("span");
    catBadge.className = "card-badge";
    catBadge.textContent = s.category || "Puzzle";
    const renBadge = document.createElement("span");
    renBadge.className = "card-badge subtle";
    renBadge.textContent = (s.renderer || "grid").toUpperCase();
    badges.append(catBadge, renBadge);

    const starBtn = document.createElement("button");
    starBtn.className = "star-btn" + (starred ? " starred" : "");
    starBtn.textContent = starred ? "★" : "☆";
    starBtn.title = starred ? "Unstar puzzle" : "Star / Pin puzzle";
    starBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorite(s.slug);
    });

    top.append(badges, starBtn);

    const thumb = createHubThumbnail(s);

    const title = document.createElement("h3");
    title.className = "card-title";
    title.textContent = s.name;

    const desc = document.createElement("p");
    desc.className = "card-desc";
    desc.textContent = s.description || "";

    card.append(top, thumb, title, desc);
    card.addEventListener("click", () => selectSolver(s.slug));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectSolver(s.slug);
      }
    });
    els.solverGrid.appendChild(card);
  }
}

function renderParams(solver, savedParams = null) {
  els.dynamicParams.innerHTML = "";
  state.params = {};
  let visibleCount = 0;

  for (const p of solver.params || []) {
    if (p.type === "textarea") continue; // Handled inside JSON/custom
    visibleCount += 1;
    const initVal = savedParams && p.key in savedParams ? savedParams[p.key] : p.default;
    state.params[p.key] = initVal;

    if (p.type === "select") {
      const wrap = document.createElement("label");
      wrap.className = "param-field";
      const lbl = document.createElement("span");
      lbl.textContent = p.label;
      wrap.appendChild(lbl);

      const sel = document.createElement("select");
      for (const opt of p.options || []) {
        const val = typeof opt === "object" && opt !== null ? String(opt.value) : String(opt);
        const text = typeof opt === "object" && opt !== null ? String(opt.label ?? opt.value) : String(opt);
        const o = document.createElement("option");
        o.value = val;
        o.textContent = text;
        if (val === String(initVal)) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener("change", () => {
        state.params[p.key] = sel.value;
        if (state.editState && typeof state.editState === "object") {
          state.editState[p.key] = sel.value;
        }
        if (p.presets && typeof p.presets === "object" && p.presets[sel.value]) {
          for (const [k, v] of Object.entries(p.presets[sel.value])) {
            state.params[k] = v;
            if (state.editState && typeof state.editState === "object") {
              state.editState[k] = v;
            }
            const targetWrap = els.dynamicParams.querySelector(`[data-param-key="${k}"]`);
            if (!targetWrap) continue;
            const cb = targetWrap.querySelector('input[type="checkbox"]');
            if (cb) {
              cb.checked = Boolean(v);
              continue;
            }
            const otherSel = targetWrap.querySelector("select");
            if (otherSel) {
              otherSel.value = String(v);
              continue;
            }
            const inp = targetWrap.querySelector("input");
            if (inp) inp.value = String(v);
          }
        }
        if (state.editState && typeof state.editState === "object") {
          if (p.key === "maze_type") {
            const b = state.editState.board;
            const rows = Array.isArray(b) ? b.length : 0;
            const cols = rows > 0 && Array.isArray(b[0]) ? b[0].length : 0;
            if (sel.value === "Edge Walls" && rows > 0 && cols > 0) {
              if (!Array.isArray(state.editState.h_walls)) {
                state.editState.h_walls = Array.from({ length: rows + 1 }, () => Array(cols).fill(0));
              }
              if (!Array.isArray(state.editState.v_walls)) {
                state.editState.v_walls = Array.from({ length: rows }, () => Array(cols + 1).fill(0));
              }
            } else if (sel.value === "Tile Walls") {
              delete state.editState.h_walls;
              delete state.editState.v_walls;
            }
          } else if (p.key === "geometry") {
            const movWrap = els.dynamicParams.querySelector('[data-param-key="movement"]');
            if (movWrap) {
              movWrap.style.display = sel.value === "Hexagonal (6-Way)" ? "none" : "";
            }
          }
        }
        saveDraft();
        if (!isPlaybackMode()) renderStage();
      });
      wrap.appendChild(sel);
      wrap.dataset.paramKey = p.key;
      if (solver.slug === "maze_navigator" && p.key === "movement" && state.params.geometry === "Hexagonal (6-Way)") {
        wrap.style.display = "none";
      }
      els.dynamicParams.appendChild(wrap);
    } else if (p.type === "bool") {
      const row = document.createElement("label");
      row.className = "param-row";
      row.dataset.paramKey = p.key;
      const lbl = document.createElement("span");
      lbl.textContent = p.label;

      const sw = document.createElement("span");
      sw.className = "param-switch";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = Boolean(initVal);
      const track = document.createElement("span");
      track.className = "param-switch-track";
      cb.addEventListener("change", () => {
        state.params[p.key] = cb.checked;
        if (state.editState && typeof state.editState === "object") {
          state.editState[p.key] = cb.checked;
        }
        saveDraft();
        if (!isPlaybackMode()) renderStage();
      });
      sw.append(cb, track);
      row.append(lbl, sw);
      els.dynamicParams.appendChild(row);
    } else {
      const wrap = document.createElement("label");
      wrap.className = "param-field";
      wrap.dataset.paramKey = p.key;
      const lbl = document.createElement("span");
      lbl.textContent = p.label;
      const inp = document.createElement("input");
      inp.type = "text";
      inp.value = initVal ?? "";
      inp.addEventListener("input", () => {
        state.params[p.key] = inp.value;
        saveDraft();
      });
      wrap.append(lbl, inp);
      els.dynamicParams.appendChild(wrap);
    }
  }
  state.hasParams = visibleCount > 0;
}

function showHub(pushUrl = true) {
  if (state.activeSolver) {
    saveDraft();
  }
  if (state.abortController) {
    state.abortController.abort();
  }
  clearPlayback();
  els.hubView?.classList.remove("hidden");
  els.workspaceView?.classList.add("hidden");
  if (pushUrl) {
    const url = new URL(window.location.href);
    url.searchParams.delete("solver");
    window.history.pushState({}, "", url);
  }
  renderHubGrid();
}

function selectSolver(slug, pushUrl = true) {
  const solver = state.solvers.find((s) => s.slug === slug);
  if (!solver) return;

  if (state.activeSolver) {
    saveDraft();
  }

  if (state.abortController) {
    state.abortController.abort();
  }
  clearPlayback();
  els.logEntries.innerHTML = "";

  state.activeSolver = solver;
  els.hubView?.classList.add("hidden");
  els.workspaceView?.classList.remove("hidden");
  updateActiveStarButton();
  if (pushUrl) {
    const url = new URL(window.location.href);
    url.searchParams.set("solver", slug);
    window.history.pushState({ solver: slug }, "", url);
  }
  try {
    localStorage.setItem(ACTIVE_SOLVER_KEY, slug);
  } catch {
    // Ignore
  }
  els.solverTitle.textContent = solver.name;
  els.solverTitle.title = solver.description || "";

  const draft = loadDraft(slug);
  if (draft && draft.editState) {
    state.editState = draft.editState;
    renderParams(solver, draft.params || null);
  } else {
    state.editState = deepClone(solver.initial_state || {});
    renderParams(solver, null);
  }
  updateActiveStarButton();
  renderStage();
}

async function runSolve() {
  if (!state.activeSolver || els.btnSolve.disabled) return;
  if (state.activeSolver.renderer === "text") {
    const liveInput = els.stage.querySelector("textarea");
    if (liveInput && state.editState && typeof state.editState === "object") {
      state.editState.text = liveInput.value;
      saveDraft();
    }
  }
  clearPlayback();
  els.logEntries.innerHTML = "";
  els.btnSolve.classList.add("hidden");
  els.btnAbort.classList.remove("hidden");

  const controller = new AbortController();
  state.abortController = controller;

  try {
    const resp = await fetch(`/api/solve/${state.activeSolver.slug}/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: state.editState, params: state.params }),
      signal: controller.signal,
    });

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() || "";

      for (const block of blocks) {
        let evName = "message";
        let dataStr = "";
        for (const line of block.split("\n")) {
          if (line.startsWith("event: ")) evName = line.slice(7).trim();
          else if (line.startsWith("data: ")) dataStr += line.slice(6);
        }
        if (!dataStr) continue;
        const payload = JSON.parse(dataStr);

        if (evName === "job") {
          state.activeJobId = payload.job_id;
        } else if (evName === "progress") {
          els.stepDescLive.textContent = payload.desc || "Searching...";
          renderStats(payload.stats);
        } else if (evName === "warning") {
          const level = payload.level === "critical" ? "critical" : "warn";
          const label = payload.label || (level === "critical" ? "STATE EXPLOSION" : "HIGH DENSITY");
          setDensityBadge(level, label, payload.message || "");
          appendLog(`[${label}] ${payload.message}`, level);
        } else if (evName === "step") {
          state.steps.push(payload);
          appendLog(`[${payload.type.toUpperCase()}] ${payload.desc}`, payload.type);
        } else if (evName === "error") {
          appendLog(`[ERROR] ${payload.error}`, "failed");
        } else if (evName === "done") {
          appendLog(`Finished in ${payload.elapsed_ms} ms (${payload.steps} steps).`, "solution");
        }
      }
    }

    if (state.steps.length > 0) {
      // Path puzzles start at step 0 (unsolved) so user can step/play forward immediately
      state.stepIdx = state.activeSolver?.category === "Path" ? 0 : state.steps.length - 1;
      state.lastStepTrigger = "jump";
      await renderStage();
    }
  } catch (err) {
    if (err.name !== "AbortError") {
      appendLog(`Request failed: ${err.message}`, "failed");
    }
  } finally {
    state.activeJobId = null;
    state.abortController = null;
    els.btnAbort.classList.add("hidden");
    updateTransport();
  }
}

function scheduleNextFrame() {
  if (!state.playing) return;
  if (state.stepIdx >= state.steps.length - 1) {
    stopPlayback();
    return;
  }
  const delay = Math.max(30, 830 - Number(els.speedSlider.value));
  state.playTimer = setTimeout(async () => {
    state.stepIdx += 1;
    state.lastStepTrigger = "play";
    await renderStage();
    scheduleNextFrame();
  }, delay);
}

// Event bindings
els.solverFilter.addEventListener("input", () => renderHubGrid());
els.hubFilterPills?.addEventListener("click", (e) => {
  const pill = e.target.closest(".filter-pill");
  if (!pill) return;
  state.hubCategory = pill.dataset.cat || "all";
  for (const el of els.hubFilterPills.querySelectorAll(".filter-pill")) {
    el.classList.toggle("active", el === pill);
  }
  renderHubGrid();
});
els.btnBackMenu?.addEventListener("click", () => showHub(true));
els.btnStarActive?.addEventListener("click", () => {
  if (state.activeSolver) toggleFavorite(state.activeSolver.slug);
});
window.addEventListener("popstate", () => {
  const slug = new URLSearchParams(window.location.search).get("solver");
  if (slug && state.solvers.some((s) => s.slug === slug)) {
    selectSolver(slug, false);
  } else {
    showHub(false);
  }
});

function clearBoardState(solver, curState) {
  if (solver?.slug === "sliding_tile") {
    const rows = Array.isArray(curState?.board) ? curState.board.length : 3;
    const cols = Array.isArray(curState?.board?.[0]) ? curState.board[0].length : 3;
    const board = [];
    let n = 1;
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        row.push(r === rows - 1 && c === cols - 1 ? 0 : n++);
      }
      board.push(row);
    }
    return { rows, cols, board };
  }
  const next = deepClone(curState || {});
  const gm = solver?.grid_meta || {};
  const emptyVal = gm.empty_val ?? 0;

  if (Array.isArray(next.board)) {
    next.board = next.board.map((row) =>
      Array.isArray(row) ? row.map((v) => (typeof v === "string" ? "" : emptyVal)) : row
    );
  }
  if (Array.isArray(next.clues)) {
    next.clues = next.clues.map((row) => row.map(() => null));
  }
  if (Array.isArray(next.cell_clues)) {
    next.cell_clues = next.cell_clues.map((row) => row.map(() => null));
  }
  if (Array.isArray(next.h_edges)) {
    next.h_edges = next.h_edges.map((row) => row.map(() => 0));
  }
  if (Array.isArray(next.v_edges)) {
    next.v_edges = next.v_edges.map((row) => row.map(() => 0));
  }
  if (Array.isArray(next.h_walls)) {
    next.h_walls = next.h_walls.map((row) => row.map(() => 0));
  }
  if (Array.isArray(next.v_walls)) {
    next.v_walls = next.v_walls.map((row) => row.map(() => 0));
  }
  if (Array.isArray(next.hex_walls)) {
    next.hex_walls = [];
  }
  if (Array.isArray(next.faces)) {
    next.faces = next.faces.map((f) => ({ ...f, clue: null }));
  }
  if (Array.isArray(next.edge_values)) {
    next.edge_values = next.edge_values.map(() => 0);
  }
  if (typeof next.terrain === "string" && typeof next.blocks === "string") {
    const rows = Array.isArray(next.board) ? next.board.length : 6;
    const cols = Array.isArray(next.board) && Array.isArray(next.board[0]) ? next.board[0].length : 6;
    const emptyGrid = Array.from({ length: rows }, () => Array(cols).fill("o").join(" ")).join("\n");
    next.terrain = emptyGrid;
    next.blocks = emptyGrid;
    next.chains = [];
    delete next.portal_links;
    delete next.pieces;
  }
  if (Array.isArray(next.top)) next.top = next.top.map(() => 0);
  if (Array.isArray(next.bottom)) next.bottom = next.bottom.map(() => 0);
  if (Array.isArray(next.left)) next.left = next.left.map(() => 0);
  if (Array.isArray(next.right)) next.right = next.right.map(() => 0);
  if (Array.isArray(next.h_ineq)) {
    next.h_ineq = next.h_ineq.map((row) => row.map(() => ""));
  }
  if (Array.isArray(next.v_ineq)) {
    next.v_ineq = next.v_ineq.map((row) => row.map(() => ""));
  }
  if (Array.isArray(next.zones)) {
    next.zones = next.zones.map((row, r) => row.map(() => r));
  }
  if (Array.isArray(next.pegs)) {
    const allDisks = next.pegs.flat().filter((d) => typeof d === "number");
    const nDisks = allDisks.length > 0 ? Math.max(...allDisks) : 3;
    next.pegs = next.pegs.map((_, idx) =>
      idx === 0 ? Array.from({ length: nDisks }, (_, k) => nDisks - k) : []
    );
  }
  if (Array.isArray(next.tubes)) {
    next.tubes = next.tubes.map(() => []);
  }
  if (next.faces && typeof next.faces === "object") {
    const defaults = { U: "W", R: "R", F: "G", D: "Y", L: "O", B: "B" };
    for (const f of Object.keys(defaults)) {
      if (Array.isArray(next.faces[f])) {
        next.faces[f] = next.faces[f].map((row) => row.map(() => defaults[f]));
      }
    }
  }
  if (Array.isArray(next.row_clues)) {
    next.row_clues = next.row_clues.map(() => []);
  }
  if (Array.isArray(next.col_clues)) {
    next.col_clues = next.col_clues.map(() => []);
  }
  if (Array.isArray(next.cells)) {
    const isNet = solver?.slug === "net_pipes";
    next.cells = next.cells.map((row) =>
      row.map(() =>
        isNet
          ? { mask: 0, role: "hole", color: 0, locked: false }
          : { mask: 0, role: "blank", locked: false }
      )
    );
    next.lit = [];
    if (isNet) {
      next.cell_colors = next.cells.map((row) => row.map(() => 0));
    }
  }
  for (const key of ["text", "ciphertext", "morse", "input"]) {
    if (typeof next[key] === "string") next[key] = "";
  }
  return next;
}

els.btnClear.addEventListener("click", () => {
  if (!state.activeSolver) return;
  pushUndoSnapshot(state.editState);
  clearPlayback();
  state.editState = clearBoardState(state.activeSolver, state.editState);
  saveDraft();
  renderStage();
  els.stepDescLive.textContent = "Cleared board for manual setup.";
});

els.stage?.addEventListener("contextmenu", (e) => {
  if (isPlaybackMode()) return;
  if (e.target.closest("input, textarea")) return;
  e.preventDefault();
});

const THEMES = [
  { id: "chalk", label: "Theme: Chalk" },
  { id: "plum", label: "Theme: Plum" },
  { id: "slate", label: "Theme: Slate" },
  { id: "forge", label: "Theme: Forge" },
  { id: "ramapillar", label: "Theme: Ramapillar" },
];

function updateThemeFavicon() {
  const link = document.querySelector('link[rel="icon"]');
  if (!link) return;
  const cs = getComputedStyle(document.documentElement);
  const bg = cs.getPropertyValue("--bg-main").trim() || "#0F1412";
  const border = cs.getPropertyValue("--border").trim() || "#3A4D45";
  const c1 = cs.getPropertyValue("--accent-primary").trim() || "#00F5D4";
  const c2 = cs.getPropertyValue("--accent-secondary").trim() || "#B5FF4D";
  const c3 = cs.getPropertyValue("--accent-hot").trim() || "#FF4D80";
  const c4 = cs.getPropertyValue("--accent-warm").trim() || "#FFB800";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">`
    + `<rect x="1" y="1" width="30" height="30" rx="6" fill="${bg}" stroke="${border}" stroke-width="1.5"/>`
    + `<path d="M 4 4 H 16 V 8 A 2.4 2.4 0 1 1 16 12.8 V 16 H 12.8 A 2.4 2.4 0 1 0 8 16 H 4 Z" fill="${c1}" stroke="${bg}" stroke-width="1.2" stroke-linejoin="round"/>`
    + `<path d="M 16 4 H 28 V 16 H 24 A 2.4 2.4 0 1 1 19.2 16 H 16 V 12.8 A 2.4 2.4 0 1 0 16 8 Z" fill="${c2}" stroke="${bg}" stroke-width="1.2" stroke-linejoin="round"/>`
    + `<path d="M 4 16 H 8 A 2.4 2.4 0 1 1 12.8 16 H 16 V 19.2 A 2.4 2.4 0 1 0 16 24 V 28 H 4 Z" fill="${c3}" stroke="${bg}" stroke-width="1.2" stroke-linejoin="round"/>`
    + `<path d="M 16 16 H 19.2 A 2.4 2.4 0 1 0 24 16 H 28 V 28 H 16 V 24 A 2.4 2.4 0 1 1 16 19.2 Z" fill="${c4}" stroke="${bg}" stroke-width="1.2" stroke-linejoin="round"/>`
    + `</svg>`;
  link.href = "data:image/svg+xml," + encodeURIComponent(svg);
}

function applyTheme(theme, persist = false) {
  const found = THEMES.find((t) => t.id === theme) || THEMES[0];
  document.documentElement.setAttribute("data-theme", found.id);
  localStorage.setItem("tpl_theme", found.id);
  els.btnTheme.textContent = found.label;
  if (els.btnThemeHub) els.btnThemeHub.textContent = found.label;
  const url = new URL(window.location.href);
  if (url.searchParams.has("theme")) {
    url.searchParams.set("theme", found.id);
    window.history.replaceState(null, "", url.toString());
  }
  updateThemeFavicon();
  if (persist) {
    fetch("/api/prefs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme: found.id }),
    }).catch(() => {});
  }
}

async function syncThemeFromServer(urlTheme) {
  if (urlTheme) return;
  try {
    const res = await fetch("/api/prefs");
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.theme) {
      applyTheme(data.theme, false);
    }
  } catch {
    // Ignore offline/network errors; localStorage fallback remains
  }
}

function cycleTheme() {
  const cur = document.documentElement.getAttribute("data-theme");
  const idx = THEMES.findIndex((t) => t.id === cur);
  const next = THEMES[(idx + 1) % THEMES.length];
  applyTheme(next.id, true);
}

els.btnTheme.addEventListener("click", cycleTheme);
els.btnThemeHub?.addEventListener("click", cycleTheme);

els.btnLogs.addEventListener("click", () => {
  els.logDrawer.classList.toggle("collapsed");
});

const exitPlayback = () => {
  if (isPlaybackMode()) {
    clearPlayback();
    renderStage();
  }
};

els.modePill.addEventListener("click", exitPlayback);
els.btnExitPlayback?.addEventListener("click", exitPlayback);

els.btnSolve.addEventListener("click", runSolve);

els.btnAbort.addEventListener("click", async () => {
  if (state.activeJobId) {
    await fetch(`/api/abort/${state.activeJobId}`, { method: "POST" });
  }
  if (state.abortController) state.abortController.abort();
});

els.btnFirst.addEventListener("click", () => {
  stopPlayback();
  state.stepIdx = 0;
  state.lastStepTrigger = "jump";
  renderStage();
});
els.btnPrev.addEventListener("click", () => {
  stopPlayback();
  state.stepIdx = Math.max(0, state.stepIdx - 1);
  state.lastStepTrigger = "step";
  renderStage();
});
els.btnNext.addEventListener("click", () => {
  stopPlayback();
  state.stepIdx = Math.min(state.steps.length - 1, state.stepIdx + 1);
  state.lastStepTrigger = "step";
  renderStage();
});
els.btnLast.addEventListener("click", () => {
  stopPlayback();
  state.stepIdx = Math.max(0, state.steps.length - 1);
  state.lastStepTrigger = "jump";
  renderStage();
});
els.btnPlay.addEventListener("click", () => {
  if (state.playing) {
    stopPlayback();
  } else if (state.steps.length > 1) {
    if (state.stepIdx >= state.steps.length - 1) state.stepIdx = 0;
    state.playing = true;
    els.btnPlay.textContent = "Pause";
    state.lastStepTrigger = "play";
    renderStage().then(scheduleNextFrame);
  }
});
els.scrubSlider.addEventListener("input", () => {
  stopPlayback();
  state.stepIdx = Number(els.scrubSlider.value);
  state.lastStepTrigger = "scrub";
  renderStage();
});

// JSON Modal
els.btnJson.addEventListener("click", () => {
  const current = isPlaybackMode() ? state.steps[state.stepIdx].state : state.editState;
  els.jsonTextarea.value = JSON.stringify(current, null, 2);
  els.jsonModal.classList.remove("hidden");
});
els.btnJsonClose.addEventListener("click", () => els.jsonModal.classList.add("hidden"));
els.btnJsonApply.addEventListener("click", () => {
  try {
    const parsed = JSON.parse(els.jsonTextarea.value);
    pushUndoSnapshot(state.editState);
    clearPlayback();
    state.editState = parsed;
    saveDraft();
    els.jsonModal.classList.add("hidden");
    renderStage();
  } catch (e) {
    alert("Invalid JSON: " + e.message);
  }
});

async function init() {
  const urlTheme = new URLSearchParams(window.location.search).get("theme");
  const savedTheme = localStorage.getItem("tpl_theme");
  applyTheme(urlTheme || savedTheme || "chalk", false);
  await syncThemeFromServer(urlTheme);

  state.favorites = await fetchFavorites();
  const resp = await fetch("/api/solvers");
  const data = await resp.json();
  state.solvers = data.solvers || [];
  const urlSolver = new URLSearchParams(window.location.search).get("solver");
  const target = urlSolver ? state.solvers.find((s) => s.slug === urlSolver) : null;
  if (target) {
    selectSolver(target.slug, false);
  } else {
    showHub(false);
  }
}

init();
