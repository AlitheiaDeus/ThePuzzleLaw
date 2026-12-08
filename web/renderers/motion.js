// Pure-JS motion primitives & SVG cue overlays using Web Animations API

let arrowUid = 0;

function canAnimate(el, durationMs) {
  if (!el || typeof el.animate !== "function" || !durationMs || durationMs <= 0) {
    return false;
  }
  return !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

export function animateSlide(el, dxPx, dyPx, durationMs) {
  if (!canAnimate(el, durationMs) || (dxPx === 0 && dyPx === 0)) return null;
  const prevZ = el.style.zIndex;
  el.style.zIndex = "5";
  const anim = el.animate(
    [
      { transform: `translate(${dxPx}px, ${dyPx}px)` },
      { transform: "translate(0px, 0px)" },
    ],
    {
      duration: durationMs,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    }
  );
  const restore = () => {
    el.style.zIndex = prevZ;
  };
  anim.onfinish = restore;
  anim.oncancel = restore;
  return anim;
}

export function animateArc(el, dxPx, dyPx, liftPx, durationMs) {
  if (!canAnimate(el, durationMs)) return null;
  const prevZ = el.style.zIndex;
  el.style.zIndex = "8";
  const anim = el.animate(
    [
      { transform: `translate(${dxPx}px, ${dyPx}px) scale(1)` },
      {
        transform: `translate(${(dxPx * 0.5).toFixed(1)}px, ${(dyPx * 0.5 - liftPx).toFixed(1)}px) scale(1.06)`,
        offset: 0.5,
      },
      { transform: "translate(0px, 0px) scale(1)" },
    ],
    {
      duration: durationMs,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    }
  );
  const restore = () => {
    el.style.zIndex = prevZ;
  };
  anim.onfinish = restore;
  anim.oncancel = restore;
  return anim;
}

export function animatePegJump(el, dxPx, dyPx, liftPx, durationMs) {
  if (!canAnimate(el, durationMs)) return null;
  const prevZ = el.style.zIndex;
  el.style.zIndex = "9";
  const anim = el.animate(
    [
      { transform: `translate(${dxPx}px, ${dyPx}px) scale(1)`, easing: "ease-out" },
      {
        transform: `translate(${(dxPx * 0.85).toFixed(1)}px, ${(dyPx * 0.85 - liftPx * 0.85).toFixed(1)}px) scale(1.18)`,
        offset: 0.25,
      },
      {
        transform: `translate(${(dxPx * 0.15).toFixed(1)}px, ${(dyPx * 0.15 - liftPx * 0.85).toFixed(1)}px) scale(1.18)`,
        offset: 0.75,
        easing: "ease-in",
      },
      { transform: "translate(0px, 0px) scale(1)" },
    ],
    {
      duration: durationMs,
    }
  );
  const restore = () => {
    el.style.zIndex = prevZ;
  };
  anim.onfinish = restore;
  anim.oncancel = restore;
  return anim;
}

export function animateStackTransfer(el, dxPx, dyPx, clearanceY, durationMs) {
  if (!canAnimate(el, durationMs)) return null;
  const prevZ = el.style.zIndex;
  el.style.zIndex = "9";
  const anim = el.animate(
    [
      { transform: `translate(${dxPx}px, ${dyPx}px)`, easing: "ease-out" },
      { transform: `translate(${dxPx}px, ${clearanceY}px)`, offset: 0.3, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      { transform: `translate(0px, ${clearanceY}px)`, offset: 0.7, easing: "ease-in" },
      { transform: "translate(0px, 0px)" },
    ],
    {
      duration: durationMs,
    }
  );
  const restore = () => {
    el.style.zIndex = prevZ;
  };
  anim.onfinish = restore;
  anim.oncancel = restore;
  return anim;
}

export function animatePop(el, durationMs, delayMs = 0) {
  if (!canAnimate(el, durationMs)) return null;
  return el.animate(
    [
      { transform: "scale(0.84)", opacity: 0.7 },
      { transform: "scale(1.05)", opacity: 1, offset: 0.65 },
      { transform: "scale(1)", opacity: 1 },
    ],
    {
      duration: durationMs,
      delay: Math.max(0, delayMs),
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "backwards",
    }
  );
}

export function animateDropIn(el, dropPx, durationMs, delayMs = 0) {
  if (!canAnimate(el, durationMs)) return null;
  return el.animate(
    [
      { transform: `translateY(${-dropPx}px) scaleY(0.45)`, opacity: 0.35 },
      { transform: "translateY(0px) scaleY(1)", opacity: 1 },
    ],
    {
      duration: durationMs,
      delay: Math.max(0, delayMs),
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "backwards",
    }
  );
}

export function animateGhostFade(
  parentEl,
  { left = 0, top = 0, width = 24, height = 24, borderRadius = "50%", background = "var(--accent-hot)" },
  durationMs,
  delayMs = 0
) {
  if (!parentEl || !canAnimate(parentEl, durationMs) || width <= 0 || height <= 0) return null;
  if (getComputedStyle(parentEl).position === "static") {
    parentEl.style.position = "relative";
  }
  const ghost = document.createElement("div");
  ghost.style.cssText = `
    position: absolute;
    left: ${left}px;
    top: ${top}px;
    width: ${width}px;
    height: ${height}px;
    border-radius: ${borderRadius};
    background: ${background};
    pointer-events: none;
    z-index: 4;
  `;
  parentEl.appendChild(ghost);
  const anim = ghost.animate(
    [
      { transform: "scale(1)", opacity: 0.9 },
      { transform: "scale(0.25)", opacity: 0 },
    ],
    {
      duration: durationMs,
      delay: Math.max(0, delayMs),
      easing: "ease-out",
      fill: "both",
    }
  );
  const cleanup = () => {
    if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
  };
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
  return anim;
}

export function animateStrokeDraw(svgPathEl, durationMs) {
  if (!svgPathEl || !canAnimate(svgPathEl, durationMs)) return null;
  let len = 0;
  try {
    len = typeof svgPathEl.getTotalLength === "function" ? svgPathEl.getTotalLength() : 0;
  } catch {
    len = 0;
  }
  if (!len || !Number.isFinite(len)) return null;
  svgPathEl.style.strokeDasharray = `${len}`;
  svgPathEl.style.strokeDashoffset = `${len}`;
  const anim = svgPathEl.animate(
    [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
    {
      duration: durationMs,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    }
  );
  const cleanup = () => {
    svgPathEl.style.strokeDasharray = "";
    svgPathEl.style.strokeDashoffset = "";
  };
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
  return anim;
}

export function drawMoveArrow(
  containerEl,
  fromPt,
  toPt,
  { curved = false, lift = 22, color = "var(--accent-primary)", strokeWidth = 2.5, dashed = false, durationMs = 0 } = {}
) {
  if (!containerEl || !fromPt || !toPt) return null;
  const [x1, y1] = fromPt;
  const [x2, y2] = toPt;
  if (![x1, y1, x2, y2].every(Number.isFinite) || (x1 === x2 && y1 === y2)) return null;

  if (getComputedStyle(containerEl).position === "static") {
    containerEl.style.position = "relative";
  }

  let svg = containerEl.querySelector(":scope > svg.cue-arrow-overlay");
  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "cue-arrow-overlay");
    containerEl.appendChild(svg);
  }

  const ns = "http://www.w3.org/2000/svg";
  const markerId = `cue-arr-${++arrowUid}`;
  let defs = svg.querySelector("defs");
  if (!defs) {
    defs = document.createElementNS(ns, "defs");
    svg.appendChild(defs);
  }

  const marker = document.createElementNS(ns, "marker");
  marker.setAttribute("id", markerId);
  marker.setAttribute("viewBox", "0 0 10 10");
  marker.setAttribute("refX", "7.5");
  marker.setAttribute("refY", "5");
  marker.setAttribute("markerWidth", "5.5");
  marker.setAttribute("markerHeight", "5.5");
  marker.setAttribute("orient", "auto-start-reverse");

  const arrowHead = document.createElementNS(ns, "path");
  arrowHead.setAttribute("d", "M 0 1.5 L 9 5 L 0 8.5 z");
  arrowHead.setAttribute("fill", color);
  marker.appendChild(arrowHead);
  defs.appendChild(marker);

  let d;
  if (curved) {
    if (Math.abs(x2 - x1) < 6) {
      const mx = x1 + lift;
      const my = (y1 + y2) / 2;
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    } else {
      const mx = (x1 + x2) / 2;
      const my = Math.min(y1, y2) - lift;
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    }
  } else {
    d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }

  const pathEl = document.createElementNS(ns, "path");
  pathEl.setAttribute("d", d);
  pathEl.setAttribute("fill", "none");
  pathEl.setAttribute("stroke", color);
  pathEl.setAttribute("stroke-width", String(strokeWidth));
  pathEl.setAttribute("stroke-linecap", "round");
  pathEl.setAttribute("stroke-opacity", "0.85");
  pathEl.setAttribute("marker-end", `url(#${markerId})`);
  if (dashed) {
    pathEl.setAttribute("stroke-dasharray", "5 4");
  }
  svg.appendChild(pathEl);

  if (durationMs > 0 && !dashed) {
    animateStrokeDraw(pathEl, durationMs);
  }
  return pathEl;
}

export function animateStatePlace(el, durationMs = 150) {
  if (!canAnimate(el, durationMs)) return null;
  return el.animate(
    [
      { transform: "perspective(240px) rotateX(22deg) scale(0.9)", opacity: 0.55 },
      { transform: "perspective(240px) rotateX(-4deg) scale(1.03)", opacity: 1, offset: 0.7 },
      { transform: "perspective(240px) rotateX(0deg) scale(1)", opacity: 1 },
    ],
    {
      duration: Math.min(180, durationMs),
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    }
  );
}

export function animateStateBacktrack(el, durationMs = 160) {
  if (!canAnimate(el, durationMs)) return null;
  return el.animate(
    [
      { opacity: 0.35, filter: "brightness(1.35)" },
      { opacity: 1, filter: "brightness(1)", offset: 0.45 },
      { opacity: 0.65, filter: "brightness(1.15)", offset: 0.72 },
      { opacity: 1, filter: "brightness(1)" },
    ],
    {
      duration: Math.min(190, durationMs),
      easing: "ease-out",
    }
  );
}

export function animateStatePulse(el, durationMs = 150) {
  if (!canAnimate(el, durationMs)) return null;
  return el.animate(
    [
      { transform: "scale(1)", opacity: 0.82 },
      { transform: "scale(1.06)", opacity: 1, offset: 0.5 },
      { transform: "scale(1)", opacity: 1 },
    ],
    {
      duration: Math.min(170, durationMs),
      easing: "ease-in-out",
    }
  );
}

export function createTopDownTurtleSvg(sizePx = 28, angleDeg = 0) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("width", String(sizePx));
  svg.setAttribute("height", String(sizePx));
  svg.style.overflow = "visible";
  svg.style.pointerEvents = "none";
  svg.style.transform = `rotate(${angleDeg.toFixed(1)}deg)`;
  svg.innerHTML = `
    <g stroke="var(--pal-ink-dark, #111)" stroke-width="1.4" stroke-linejoin="round">
      <path d="M 4 16 L 1.5 14.5 L 1.5 17.5 Z" fill="var(--pal-lime, #8EE058)"/>
      <ellipse cx="10.5" cy="7" rx="3.4" ry="2.2" transform="rotate(-25 10.5 7)" fill="var(--pal-lime, #8EE058)"/>
      <ellipse cx="10.5" cy="25" rx="3.4" ry="2.2" transform="rotate(25 10.5 25)" fill="var(--pal-lime, #8EE058)"/>
      <ellipse cx="20.5" cy="7.5" rx="3.8" ry="2.3" transform="rotate(28 20.5 7.5)" fill="var(--pal-lime, #8EE058)"/>
      <ellipse cx="20.5" cy="24.5" rx="3.8" ry="2.3" transform="rotate(-28 20.5 24.5)" fill="var(--pal-lime, #8EE058)"/>
      <ellipse cx="26.5" cy="16" rx="4.2" ry="3.3" fill="var(--pal-lime, #8EE058)"/>
      <circle cx="28" cy="14.5" r="0.85" fill="var(--pal-ink-dark, #111)" stroke="none"/>
      <circle cx="28" cy="17.5" r="0.85" fill="var(--pal-ink-dark, #111)" stroke="none"/>
      <ellipse cx="15" cy="16" rx="9.2" ry="7.6" fill="var(--pal-green, #45C87E)"/>
      <polygon points="11.5,12.5 18.5,12.5 20.8,16 18.5,19.5 11.5,19.5 9.2,16" fill="var(--pal-teal, #2BB6BF)" fill-opacity="0.55" stroke-width="1"/>
    </g>
  `;
  return svg;
}
