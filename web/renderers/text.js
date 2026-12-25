export function renderText(stage, solver, renderState, editable, onEdit) {
  stage.innerHTML = "";
  const root = document.createElement("div");
  root.className = "text-workbench";

  const panes = document.createElement("div");
  panes.className = "text-panes";

  const inPane = document.createElement("div");
  inPane.className = "text-pane";
  const inLbl = document.createElement("label");
  inLbl.textContent = "Input / Ciphertext";
  const inArea = document.createElement("textarea");
  inArea.value = renderState?.text || "";
  inArea.readOnly = !editable;
  if (editable) {
    inArea.addEventListener("input", () => {
      if (renderState && typeof renderState === "object") {
        renderState.text = inArea.value;
      }
    });
    inArea.addEventListener("change", () => {
      onEdit({ ...renderState, text: inArea.value });
    });
  }
  inPane.appendChild(inLbl);
  inPane.appendChild(inArea);

  const outPane = document.createElement("div");
  outPane.className = "text-pane";
  const outLbl = document.createElement("label");
  outLbl.textContent = "Decoded Output";
  const outArea = document.createElement("textarea");
  outArea.readOnly = true;
  outArea.value = renderState?.output || "";
  outPane.appendChild(outLbl);
  outPane.appendChild(outArea);

  panes.appendChild(inPane);
  panes.appendChild(outPane);
  root.appendChild(panes);

  const cands = renderState?.candidates || [];
  if (cands.length > 0) {
    const box = document.createElement("div");
    box.className = "candidates-box";
    const hasLang = cands.some((c) => c.lang);
    const hasScore = cands.some((c) => c.score !== undefined && c.score !== null);
    const hasDelta = cands.some((c) => c.delta_med !== undefined && c.delta_med !== null);

    const header = document.createElement("div");
    header.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;";
    const titleEl = document.createElement("span");
    titleEl.style.cssText =
      "font-size:11px;text-transform:uppercase;letter-spacing:.8px;color:var(--text-muted);font-weight:700;";
    titleEl.textContent = `Candidates (${cands.length})`;

    const copyBtn = document.createElement("button");
    copyBtn.className = "btn";
    copyBtn.style.cssText = "font-size:10px;padding:2px 8px;";
    copyBtn.textContent = "Copy MD";
    copyBtn.title = "Copy candidates table as Markdown";
    copyBtn.addEventListener("click", () => {
      const cols = ["#", "Output"];
      if (hasLang) cols.push("Lang");
      cols.push("Transform / Source");
      if (hasScore) cols.push("Score");
      if (hasDelta) cols.push("Δmed");
      const lines = [
        `| ${cols.join(" | ")} |`,
        `| ${cols.map((c) => (c === "Score" || c === "Δmed" ? "---:" : "---")).join(" | ")} |`,
      ];
      const currentList = typeof currentSorted !== "undefined" ? currentSorted : cands;
      currentList.forEach((c, idx) => {
        const row = [String(idx + 1), c.gloss ? `${c.text || ""} (${c.gloss})` : c.text || ""];
        if (hasLang) row.push(c.lang || "");
        row.push(c.transform || c.label || "");
        if (hasScore) row.push(c.score !== undefined && c.score !== null ? Number(c.score).toFixed(2) : "");
        if (hasDelta) {
          row.push(
            c.delta_med !== undefined && c.delta_med !== null
              ? `${c.delta_med >= 0 ? "+" : ""}${Number(c.delta_med).toFixed(2)}`
              : ""
          );
        }
        lines.push(`| ${row.join(" | ")} |`);
      });
      navigator.clipboard?.writeText(lines.join("\n")).then(() => {
        copyBtn.textContent = "Copied!";
        setTimeout(() => (copyBtn.textContent = "Copy MD"), 1200);
      });
    });

    header.append(titleEl, copyBtn);
    box.appendChild(header);

    const wrap = document.createElement("div");
    wrap.style.cssText = "overflow-x:auto;max-height:360px;overflow-y:auto;";
    const table = document.createElement("table");
    table.style.cssText =
      "width:100%;border-collapse:collapse;font-size:12px;text-align:left;";

    const thStyle =
      "padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text-muted);font-size:10px;text-transform:uppercase;letter-spacing:.6px;position:sticky;top:0;background:var(--panel-bg);user-select:none;";
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");

    const addTh = (label, align = "left", width = "", sortKey = null) => {
      const th = document.createElement("th");
      th.style.cssText = `${thStyle}${width ? `width:${width};` : ""}text-align:${align};${sortKey ? "cursor:pointer;" : ""}`;
      th.textContent = label;
      if (sortKey) {
        th.dataset.sortKey = sortKey;
        th.dataset.baseLabel = label;
        th.title = `Click to sort by ${label}`;
      }
      headerRow.appendChild(th);
      return th;
    };

    addTh("#", "left", "36px");
    addTh("Output");
    if (hasLang) addTh("Lang", "left", "64px");
    addTh("Transform / Source");
    if (hasScore) addTh("Score", "right", "78px", "score");
    if (hasDelta) addTh("Δmed", "right", "84px", "delta_med");
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    const tdStyle = "padding:6px 10px;border-bottom:1px solid var(--grid-line-faint);";
    let activeSortKey = null;
    let sortDesc = true;
    let currentSorted = cands;

    const renderRows = (rows) => {
      tbody.innerHTML = "";
      rows.forEach((c, idx) => {
        const tr = document.createElement("tr");
        if (idx === 0) {
          tr.style.cssText = "background:color-mix(in srgb, var(--accent-primary) 10%, transparent);";
        }
        const rankTd = document.createElement("td");
        rankTd.style.cssText = `${tdStyle}color:var(--text-muted);`;
        rankTd.textContent = String(idx + 1);

        const textTd = document.createElement("td");
        textTd.style.cssText = `${tdStyle}font-weight:${idx === 0 ? "700" : "500"};color:var(--text-main);`;
        if (c.gloss) {
          const span = document.createElement("span");
          span.textContent = c.text || "";
          span.title = c.gloss;
          span.style.cssText =
            "border-bottom:1px dotted var(--accent-primary);color:var(--accent-primary);cursor:help;";
          textTd.appendChild(span);
        } else {
          textTd.textContent = c.text || "";
        }

        tr.appendChild(rankTd);
        tr.appendChild(textTd);

        if (hasLang) {
          const langTd = document.createElement("td");
          langTd.style.cssText = `${tdStyle}color:var(--accent-primary);font-family:monospace;`;
          langTd.textContent = c.lang || "";
          tr.appendChild(langTd);
        }

        const srcTd = document.createElement("td");
        srcTd.style.cssText = `${tdStyle}color:var(--accent-secondary);`;
        srcTd.textContent = c.transform || c.label || "";
        tr.appendChild(srcTd);

        if (hasScore) {
          const scTd = document.createElement("td");
          scTd.style.cssText = `${tdStyle}text-align:right;font-family:monospace;color:var(--text-main);`;
          scTd.textContent = c.score !== undefined && c.score !== null ? Number(c.score).toFixed(2) : "";
          tr.appendChild(scTd);
        }

        if (hasDelta) {
          const dTd = document.createElement("td");
          dTd.style.cssText = `${tdStyle}text-align:right;font-family:monospace;color:var(--text-muted);`;
          dTd.textContent =
            c.delta_med !== undefined && c.delta_med !== null
              ? `${c.delta_med >= 0 ? "+" : ""}${Number(c.delta_med).toFixed(2)}`
              : "";
          tr.appendChild(dTd);
        }

        tbody.appendChild(tr);
      });
    };

    headerRow.querySelectorAll("th[data-sort-key]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sortKey;
        if (activeSortKey === key) {
          sortDesc = !sortDesc;
        } else {
          activeSortKey = key;
          sortDesc = true;
        }
        const sorted = [...cands].sort((a, b) => {
          const av = Number(a[key] ?? -Infinity);
          const bv = Number(b[key] ?? -Infinity);
          return sortDesc ? bv - av : av - bv;
        });
        currentSorted = sorted;
        headerRow.querySelectorAll("th[data-sort-key]").forEach((h) => {
          h.textContent = h.dataset.baseLabel + (h.dataset.sortKey === key ? (sortDesc ? " ▼" : " ▲") : "");
        });
        renderRows(sorted);
      });
    });

    renderRows(cands);
    table.appendChild(tbody);
    wrap.appendChild(table);
    box.appendChild(wrap);
    root.appendChild(box);
  }

  const freqs = renderState?.frequencies || [];
  if (freqs.length > 0) {
    const fbox = document.createElement("div");
    fbox.className = "freq-box";
    fbox.innerHTML = `<div style="font-size:11px;text-transform:uppercase;letter-spacing:.8px;color:var(--text-muted);font-weight:700;">Character Frequency</div>`;
    const bars = document.createElement("div");
    bars.className = "freq-bars";
    const maxPct = Math.max(...freqs.map((f) => f.pct), 1);
    for (const f of freqs) {
      const col = document.createElement("div");
      col.className = "freq-col";
      const h = Math.max(6, Math.round((f.pct / maxPct) * 60));
      col.innerHTML = `<span class="freq-label">${f.count}</span><div class="freq-bar" style="height:${h}px"></div><span class="freq-label">${f.char}</span>`;
      bars.appendChild(col);
    }
    fbox.appendChild(bars);
    root.appendChild(fbox);
  }

  stage.appendChild(root);
}
