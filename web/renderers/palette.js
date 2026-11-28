// Shared theme-adapted semantic color palette for all puzzle renderers.
// Themes in web/styles.css define the actual hue/saturation/contrast of each --pal-* token.

export const PALETTE_MAP = {
  red: "var(--pal-red)",
  orange: "var(--pal-orange)",
  yellow: "var(--pal-yellow)",
  lime: "var(--pal-lime)",
  green: "var(--pal-green)",
  teal: "var(--pal-teal)",
  cyan: "var(--pal-cyan)",
  blue: "var(--pal-blue)",
  indigo: "var(--pal-indigo)",
  purple: "var(--pal-purple)",
  pink: "var(--pal-pink)",
  brown: "var(--pal-brown)",
  white: "var(--pal-white)",
  gray: "var(--pal-gray)",
  empty: "var(--pal-empty)",
  wall: "var(--pal-wall)",
};

export const PALETTE_ORDER = [
  "var(--pal-orange)",
  "var(--pal-cyan)",
  "var(--pal-pink)",
  "var(--pal-yellow)",
  "var(--pal-green)",
  "var(--pal-purple)",
  "var(--pal-red)",
  "var(--pal-blue)",
  "var(--pal-lime)",
  "var(--pal-teal)",
  "var(--pal-indigo)",
  "var(--pal-brown)",
  "var(--pal-white)",
  "var(--pal-gray)",
];

export const INITIAL_HINT_MAP = {
  r: "var(--pal-red)",
  o: "var(--pal-orange)",
  y: "var(--pal-yellow)",
  l: "var(--pal-lime)",
  g: "var(--pal-green)",
  t: "var(--pal-teal)",
  c: "var(--pal-cyan)",
  b: "var(--pal-blue)",
  i: "var(--pal-indigo)",
  p: "var(--pal-purple)",
  v: "var(--pal-purple)",
  m: "var(--pal-pink)",
  w: "var(--pal-white)",
  k: "var(--pal-gray)",
};

/**
 * Resolve a semantic palette name ("red", "empty", "wall"), numeric index,
 * or pass-through CSS color/var() string into a theme-adapted CSS color value.
 */
export function resolveColor(token) {
  if (token === null || token === undefined || token === "") return "";
  if (typeof token === "number") {
    return PALETTE_ORDER[Math.abs(token) % PALETTE_ORDER.length];
  }
  const key = String(token).trim().toLowerCase();
  if (key in PALETTE_MAP) return PALETTE_MAP[key];
  return String(token);
}

/**
 * Return a translucent theme-adapted tint for region/zone overlays (Sudoku, Palisade, etc.).
 */
export function zoneTint(idx, pct = 22) {
  const base = PALETTE_ORDER[Math.abs(idx) % PALETTE_ORDER.length];
  return `color-mix(in srgb, ${base} ${pct}%, transparent)`;
}

/**
 * Return a translucent tint for any named palette color.
 */
export function colorTint(token, pct = 24) {
  const base = resolveColor(token);
  return `color-mix(in srgb, ${base} ${pct}%, transparent)`;
}

/**
 * Resolve appropriate foreground ink for text/glyphs placed on top of a palette tile.
 */
export function contrastInk(token) {
  const key = String(token || "").trim().toLowerCase();
  if (["blue", "indigo", "purple", "brown", "wall", "empty"].includes(key)) {
    return "var(--pal-ink-light)";
  }
  return "var(--pal-ink-dark)";
}
