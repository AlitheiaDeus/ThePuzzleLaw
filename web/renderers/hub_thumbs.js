import { resolveColor } from "/renderers/palette.js";

/**
 * Custom theme-aware SVG thumbnails for each puzzle on the Hub landing page.
 * All SVGs use viewBox="0 0 120 64" and CSS theme variables so they adapt to every theme.
 */

function solverColor(solver, key, fallback) {
  const raw = solver?.grid_meta?.colors?.[String(key)];
  return raw ? resolveColor(raw) : fallback;
}

const THUMBS = {
  // Solvable: vertical blocker on right can slide down into open space, freeing the red target block to exit right
  block_escape: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <rect x="20" y="8" width="72" height="48" rx="4" fill="none" stroke="var(--border)" stroke-width="2"/>
      <line x1="92" y1="22" x2="92" y2="34" stroke="var(--bg-surface)" stroke-width="3"/>
      <rect x="25" y="13" width="12" height="24" rx="3" fill="var(--accent-secondary)" opacity="0.75"/>
      <rect x="41" y="23" width="24" height="10" rx="3" fill="var(--accent-hot)"/>
      <rect x="69" y="13" width="12" height="22" rx="3" fill="var(--accent-primary)" opacity="0.75"/>
      <rect x="25" y="41" width="38" height="10" rx="3" fill="var(--text-muted)" opacity="0.45"/>
      <path d="M95 28 L106 28 M102 24 L106 28 L102 32" fill="none" stroke="var(--accent-hot)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

  // Superking (King + Rook): 3x3 attack square around piece + cardinal rook rays
  chess_attack: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <rect x="44" y="16" width="32" height="32" rx="3" fill="var(--accent-hot)" opacity="0.22" stroke="var(--accent-hot)" stroke-width="1.4" stroke-dasharray="3 2"/>
      <line x1="60" y1="4" x2="60" y2="60" stroke="var(--accent-hot)" stroke-width="2" stroke-linecap="round" opacity="0.75"/>
      <line x1="22" y1="32" x2="98" y2="32" stroke="var(--accent-hot)" stroke-width="2" stroke-linecap="round" opacity="0.75"/>
      <circle cx="60" cy="32" r="9" fill="var(--accent-primary)"/>
      <text x="60" y="36" text-anchor="middle" font-size="12" font-weight="700" fill="var(--bg-main)">♛</text>
    </svg>`,

  // Centered rotating cipher wheel with A->D
  cipher_suite: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <circle cx="60" cy="32" r="23" fill="none" stroke="var(--border)" stroke-width="2"/>
      <circle cx="60" cy="32" r="15" fill="none" stroke="var(--accent-primary)" stroke-width="2" stroke-dasharray="5 3"/>
      <text x="60" y="36" text-anchor="middle" font-family="var(--font-mono)" font-size="11" font-weight="700" fill="var(--accent-primary)">A→D</text>
    </svg>`,

  flip: (s) => {
    const on = solverColor(s, 1, "var(--accent-primary)");
    return `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g stroke="var(--border)" stroke-width="1.5">
        <rect x="36" y="8" width="14" height="14" rx="3" fill="var(--bg-panel)"/>
        <rect x="53" y="8" width="14" height="14" rx="3" fill="${on}"/>
        <rect x="70" y="8" width="14" height="14" rx="3" fill="var(--bg-panel)"/>
        <rect x="36" y="25" width="14" height="14" rx="3" fill="${on}"/>
        <rect x="53" y="25" width="14" height="14" rx="3" fill="${on}"/>
        <rect x="70" y="25" width="14" height="14" rx="3" fill="${on}"/>
        <rect x="36" y="42" width="14" height="14" rx="3" fill="var(--bg-panel)"/>
        <rect x="53" y="42" width="14" height="14" rx="3" fill="${on}"/>
        <rect x="70" y="42" width="14" height="14" rx="3" fill="var(--bg-panel)"/>
      </g>
    </svg>`;
  },

  // Crisp 4x4 grid flood-fill using solver's palette
  flood: (s) => {
    const c1 = solverColor(s, 1, "var(--accent-primary)");
    const c2 = solverColor(s, 2, "var(--accent-secondary)");
    const c3 = solverColor(s, 3, "var(--accent-hot)");
    return `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g stroke="var(--bg-surface)" stroke-width="1.4">
        <rect x="36" y="8" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="48" y="8" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="60" y="8" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="72" y="8" width="12" height="12" rx="1.5" fill="${c3}"/>
        <rect x="36" y="20" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="48" y="20" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="60" y="20" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="72" y="20" width="12" height="12" rx="1.5" fill="${c3}"/>
        <rect x="36" y="32" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="48" y="32" width="12" height="12" rx="1.5" fill="${c3}"/>
        <rect x="60" y="32" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="72" y="32" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="36" y="44" width="12" height="12" rx="1.5" fill="${c3}"/>
        <rect x="48" y="44" width="12" height="12" rx="1.5" fill="${c3}"/>
        <rect x="60" y="44" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="72" y="44" width="12" height="12" rx="1.5" fill="${c1}"/>
      </g>
    </svg>`;
  },

  // Clean 3c x 2r Numberlink grid with snaking primary path + hot pair
  flow: (s) => {
    const c1 = solverColor(s, 1, "var(--accent-primary)");
    const c2 = solverColor(s, 2, "var(--accent-hot)");
    return `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g fill="none" stroke="var(--border)" stroke-width="1.2">
        <rect x="27" y="10" width="66" height="44" rx="3"/>
        <line x1="49" y1="10" x2="49" y2="54"/>
        <line x1="71" y1="10" x2="71" y2="54"/>
        <line x1="27" y1="32" x2="93" y2="32"/>
      </g>
      <path d="M38 21 L60 21 L82 21 L82 43" fill="none" stroke="${c1}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M38 43 L60 43" fill="none" stroke="${c2}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="38" cy="21" r="4.5" fill="${c1}"/>
      <circle cx="82" cy="43" r="4.5" fill="${c1}"/>
      <circle cx="38" cy="43" r="4.5" fill="${c2}"/>
      <circle cx="60" cy="43" r="4.5" fill="${c2}"/>
    </svg>`;
  },

  // Solvable 2-color Liquid Sorter (3 tubes, cap 3): [P,H,P], [H,P,H], []
  liquid_sorter: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <rect x="32" y="38" width="10" height="10" rx="2" fill="var(--accent-primary)"/>
      <rect x="32" y="27" width="10" height="10" fill="var(--accent-hot)"/>
      <rect x="32" y="16" width="10" height="10" fill="var(--accent-primary)"/>
      <rect x="55" y="38" width="10" height="10" rx="2" fill="var(--accent-hot)"/>
      <rect x="55" y="27" width="10" height="10" fill="var(--accent-primary)"/>
      <rect x="55" y="16" width="10" height="10" fill="var(--accent-hot)"/>
      <g fill="none" stroke="var(--border)" stroke-width="2">
        <path d="M30 12 L30 45 A7 7 0 0 0 44 45 L44 12"/>
        <path d="M53 12 L53 45 A7 7 0 0 0 67 45 L67 12"/>
        <path d="M76 12 L76 45 A7 7 0 0 0 90 45 L90 12"/>
      </g>
    </svg>`,

  // Valid 2x2 Slitherlink L-loop: (0,0)=3, (0,1)=2, (1,1)=3
  loop_games: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <path d="M38 12 L60 12 L60 32 L82 32 L82 52 L38 52 Z" fill="none" stroke="var(--accent-primary)" stroke-width="3" stroke-linejoin="round"/>
      <g fill="var(--text-muted)">
        <circle cx="38" cy="12" r="2.2"/><circle cx="60" cy="12" r="2.2"/><circle cx="82" cy="12" r="2.2"/>
        <circle cx="38" cy="32" r="2.2"/><circle cx="60" cy="32" r="2.2"/><circle cx="82" cy="32" r="2.2"/>
        <circle cx="38" cy="52" r="2.2"/><circle cx="60" cy="52" r="2.2"/><circle cx="82" cy="52" r="2.2"/>
      </g>
      <text x="49" y="26" text-anchor="middle" font-family="var(--font-mono)" font-size="11" font-weight="700" fill="var(--text-main)">3</text>
      <text x="71" y="26" text-anchor="middle" font-family="var(--font-mono)" font-size="11" font-weight="700" fill="var(--text-main)">2</text>
      <text x="71" y="46" text-anchor="middle" font-family="var(--font-mono)" font-size="11" font-weight="700" fill="var(--text-main)">3</text>
    </svg>`,

  maze_navigator: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <rect x="26" y="8" width="68" height="48" rx="4" fill="none" stroke="var(--border)" stroke-width="2"/>
      <path d="M44 8 L44 36 M62 24 L62 56 M76 8 L76 32" stroke="var(--text-muted)" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M35 18 L35 46 L53 46 L53 18 L70 18 L70 46 L85 46" fill="none" stroke="var(--accent-primary)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="35" cy="18" r="3.5" fill="var(--accent-secondary)"/>
      <circle cx="85" cy="46" r="3.5" fill="var(--accent-hot)"/>
    </svg>`,

  // Universally recognizable SOS (... --- ...)
  morse_decoder: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <circle cx="16" cy="26" r="3.2" fill="var(--accent-primary)"/>
      <circle cx="25" cy="26" r="3.2" fill="var(--accent-primary)"/>
      <circle cx="34" cy="26" r="3.2" fill="var(--accent-primary)"/>
      <rect x="43" y="22.8" width="10" height="6.4" rx="3.2" fill="var(--accent-hot)"/>
      <rect x="55" y="22.8" width="10" height="6.4" rx="3.2" fill="var(--accent-hot)"/>
      <rect x="67" y="22.8" width="10" height="6.4" rx="3.2" fill="var(--accent-hot)"/>
      <circle cx="86" cy="26" r="3.2" fill="var(--accent-primary)"/>
      <circle cx="95" cy="26" r="3.2" fill="var(--accent-primary)"/>
      <circle cx="104" cy="26" r="3.2" fill="var(--accent-primary)"/>
      <path d="M16 44 L42 44 L48 37 L54 50 L60 44 L104 44" fill="none" stroke="var(--accent-secondary)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

  // Nonogram with matching row AND column clues
  packing_grids: (s) => {
    const fill = solverColor(s, 1, "var(--accent-primary)");
    return `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g font-family="var(--font-mono)" font-size="8" fill="var(--text-muted)" text-anchor="middle">
        <text x="50" y="18">3</text>
        <text x="63" y="11">1</text>
        <text x="63" y="19">1</text>
        <text x="76" y="18">2</text>
      </g>
      <g font-family="var(--font-mono)" font-size="8" fill="var(--text-muted)" text-anchor="end">
        <text x="39" y="31">2</text>
        <text x="39" y="42">1 1</text>
        <text x="39" y="53">3</text>
      </g>
      <g stroke="var(--border)" stroke-width="1.1">
        <rect x="44" y="22" width="13" height="11" fill="${fill}"/>
        <rect x="57" y="22" width="13" height="11" fill="${fill}"/>
        <rect x="70" y="22" width="13" height="11" fill="var(--bg-panel)"/>
        <rect x="44" y="33" width="13" height="11" fill="${fill}"/>
        <rect x="57" y="33" width="13" height="11" fill="var(--bg-panel)"/>
        <rect x="70" y="33" width="13" height="11" fill="${fill}"/>
        <rect x="44" y="44" width="13" height="11" fill="${fill}"/>
        <rect x="57" y="44" width="13" height="11" fill="${fill}"/>
        <rect x="70" y="44" width="13" height="11" fill="${fill}"/>
      </g>
    </svg>`;
  },

  // Valid 3x2 Palisade: two 3-cell regions, clues match exact border counts (3, 2, 2)
  palisade: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <rect x="30" y="10" width="60" height="44" rx="3" fill="var(--bg-panel)" stroke="var(--accent-primary)" stroke-width="2.4"/>
      <path d="M50 10 L50 32 L70 32 L70 54" fill="none" stroke="var(--accent-hot)" stroke-width="2.6" stroke-linejoin="round"/>
      <text x="40" y="25" text-anchor="middle" font-family="var(--font-mono)" font-size="10" font-weight="700" fill="var(--text-main)">3</text>
      <text x="40" y="47" text-anchor="middle" font-family="var(--font-mono)" font-size="10" font-weight="700" fill="var(--text-main)">2</text>
      <text x="80" y="25" text-anchor="middle" font-family="var(--font-mono)" font-size="10" font-weight="700" fill="var(--text-main)">2</text>
    </svg>`,

  // Minimal Peg Solitaire: 2 pegs (solver yellow) and 1 empty hole
  peg_solitaire: (s) => {
    const peg = solverColor(s, 2, "var(--pal-yellow)");
    return `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <circle cx="38" cy="32" r="6" fill="${peg}"/>
      <circle cx="60" cy="32" r="6" fill="${peg}"/>
      <circle cx="82" cy="32" r="6" fill="none" stroke="var(--border)" stroke-width="2" stroke-dasharray="2.5 2"/>
    </svg>`;
  },

  // Clean 4x4 grid tiled by 4 recognizable tetrominoes (L, T, O, I)
  polyomino_dlx: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g stroke="var(--bg-surface)" stroke-width="1.5" stroke-linejoin="round">
        <path d="M36 8 H48 V32 H60 V44 H36 Z" fill="var(--accent-primary)"/>
        <path d="M48 8 H72 V20 H60 V32 H48 Z" fill="var(--accent-hot)"/>
        <rect x="72" y="8" width="12" height="48" fill="var(--accent-secondary)"/>
        <rect x="60" y="20" width="12" height="24" fill="var(--text-muted)" opacity="0.65"/>
        <rect x="36" y="44" width="36" height="12" fill="var(--accent-hot)" opacity="0.7"/>
      </g>
    </svg>`,

  // Valid Poly-Slitherlink: closed loop around outer perimeter of 2 adjacent hexes (clues 5 and 5)
  poly_slitherlink: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <polygon points="40,14 54,14 61,26 54,38 40,38 33,26" fill="none" stroke="var(--border)" stroke-width="1.4"/>
      <polygon points="61,26 75,26 82,38 75,50 61,50 54,38" fill="none" stroke="var(--border)" stroke-width="1.4"/>
      <polygon points="33,26 40,14 54,14 61,26 75,26 82,38 75,50 61,50 54,38 40,38" fill="none" stroke="var(--accent-primary)" stroke-width="2.6" stroke-linejoin="round"/>
      <text x="47" y="30" text-anchor="middle" font-family="var(--font-mono)" font-size="10" font-weight="700" fill="var(--text-main)">5</text>
      <text x="68" y="42" text-anchor="middle" font-family="var(--font-mono)" font-size="10" font-weight="700" fill="var(--text-main)">5</text>
    </svg>`,

  // Proper 3x3 isometric Rubik's Cube
  rubiks_cube: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <polygon points="60,8 84,20 60,32 36,20" fill="#f2c14e" stroke="var(--bg-surface)" stroke-width="1.4"/>
      <polygon points="36,20 60,32 60,56 36,44" fill="#4d9de0" stroke="var(--bg-surface)" stroke-width="1.4"/>
      <polygon points="84,20 60,32 60,56 84,44" fill="#e05a47" stroke="var(--bg-surface)" stroke-width="1.4"/>
      <g stroke="var(--bg-surface)" stroke-width="1.3">
        <!-- Top face 3x3 -->
        <line x1="52" y1="12" x2="76" y2="24"/><line x1="44" y1="16" x2="68" y2="28"/>
        <line x1="68" y1="12" x2="44" y2="24"/><line x1="76" y1="16" x2="52" y2="28"/>
        <!-- Left face 3x3 -->
        <line x1="44" y1="24" x2="44" y2="48"/><line x1="52" y1="28" x2="52" y2="52"/>
        <line x1="36" y1="28" x2="60" y2="40"/><line x1="36" y1="36" x2="60" y2="48"/>
        <!-- Right face 3x3 -->
        <line x1="68" y1="28" x2="68" y2="52"/><line x1="76" y1="24" x2="76" y2="48"/>
        <line x1="84" y1="28" x2="60" y2="40"/><line x1="84" y1="36" x2="60" y2="48"/>
      </g>
    </svg>`,

  sliding_tile: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g font-family="var(--font-mono)" font-size="10" font-weight="700" text-anchor="middle">
        <rect x="34" y="8" width="15" height="15" rx="3" fill="var(--bg-panel)" stroke="var(--border)"/>
        <text x="41.5" y="19" fill="var(--text-main)">1</text>
        <rect x="52" y="8" width="15" height="15" rx="3" fill="var(--bg-panel)" stroke="var(--border)"/>
        <text x="59.5" y="19" fill="var(--text-main)">2</text>
        <rect x="70" y="8" width="15" height="15" rx="3" fill="var(--bg-panel)" stroke="var(--border)"/>
        <text x="77.5" y="19" fill="var(--text-main)">3</text>
        <rect x="34" y="26" width="15" height="15" rx="3" fill="var(--bg-panel)" stroke="var(--border)"/>
        <text x="41.5" y="37" fill="var(--text-main)">4</text>
        <rect x="52" y="26" width="15" height="15" rx="3" fill="var(--accent-primary)"/>
        <text x="59.5" y="37" fill="var(--bg-main)">5</text>
        <rect x="70" y="26" width="15" height="15" rx="3" fill="none" stroke="var(--accent-hot)" stroke-dasharray="2 2"/>
        <rect x="34" y="44" width="15" height="15" rx="3" fill="var(--bg-panel)" stroke="var(--border)"/>
        <text x="41.5" y="55" fill="var(--text-main)">7</text>
        <rect x="52" y="44" width="15" height="15" rx="3" fill="var(--bg-panel)" stroke="var(--border)"/>
        <text x="59.5" y="55" fill="var(--text-main)">8</text>
        <rect x="70" y="44" width="15" height="15" rx="3" fill="var(--bg-panel)" stroke="var(--border)"/>
        <text x="77.5" y="55" fill="var(--text-main)">6</text>
      </g>
    </svg>`,

  sudoku: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <rect x="36" y="8" width="48" height="48" rx="3" fill="var(--bg-panel)" stroke="var(--accent-primary)" stroke-width="2"/>
      <line x1="52" y1="8" x2="52" y2="56" stroke="var(--border)" stroke-width="1.2"/>
      <line x1="68" y1="8" x2="68" y2="56" stroke="var(--border)" stroke-width="1.2"/>
      <line x1="36" y1="24" x2="84" y2="24" stroke="var(--border)" stroke-width="1.2"/>
      <line x1="36" y1="40" x2="84" y2="40" stroke="var(--border)" stroke-width="1.2"/>
      <g font-family="var(--font-mono)" font-size="11" font-weight="700" text-anchor="middle">
        <text x="44" y="20" fill="var(--text-main)">5</text>
        <text x="60" y="20" fill="var(--accent-primary)">3</text>
        <text x="76" y="36" fill="var(--text-main)">9</text>
        <text x="44" y="52" fill="var(--accent-secondary)">1</text>
        <text x="60" y="52" fill="var(--text-main)">7</text>
      </g>
    </svg>`,

  towers: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <line x1="26" y1="52" x2="94" y2="52" stroke="var(--border)" stroke-width="2"/>
      <rect x="34" y="38" width="12" height="14" rx="2" fill="var(--accent-secondary)" opacity="0.8"/>
      <rect x="50" y="24" width="12" height="28" rx="2" fill="var(--accent-primary)"/>
      <rect x="66" y="12" width="12" height="40" rx="2" fill="var(--accent-hot)"/>
      <rect x="82" y="30" width="10" height="22" rx="2" fill="var(--text-muted)" opacity="0.55"/>
      <text x="20" y="48" font-family="var(--font-mono)" font-size="11" font-weight="700" fill="var(--accent-primary)">3→</text>
    </svg>`,

  // Clean Tower of Hanoi: poles and discs only
  tower_of_hanoi: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <line x1="18" y1="52" x2="102" y2="52" stroke="var(--border)" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="34" y1="16" x2="34" y2="52" stroke="var(--text-muted)" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="16" x2="60" y2="52" stroke="var(--text-muted)" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="86" y1="16" x2="86" y2="52" stroke="var(--text-muted)" stroke-width="2.5" stroke-linecap="round"/>
      <rect x="20" y="44" width="28" height="6" rx="3" fill="var(--accent-primary)"/>
      <rect x="24" y="36" width="20" height="6" rx="3" fill="var(--accent-secondary)"/>
      <rect x="28" y="28" width="12" height="6" rx="3" fill="var(--accent-hot)"/>
    </svg>`,

  unequal: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <rect x="24" y="18" width="24" height="28" rx="4" fill="var(--bg-panel)" stroke="var(--border)" stroke-width="1.8"/>
      <rect x="72" y="18" width="24" height="28" rx="4" fill="var(--bg-panel)" stroke="var(--border)" stroke-width="1.8"/>
      <text x="36" y="36" text-anchor="middle" font-family="var(--font-mono)" font-size="14" font-weight="700" fill="var(--text-main)">2</text>
      <text x="84" y="36" text-anchor="middle" font-family="var(--font-mono)" font-size="14" font-weight="700" fill="var(--accent-primary)">4</text>
      <path d="M64 25 L55 32 L64 39" fill="none" stroke="var(--accent-hot)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

  // Even 4x4 Unruly grid using solver's two custom colors (cyan & pink)
  unruly: (s) => {
    const c1 = solverColor(s, 1, "var(--pal-cyan)");
    const c2 = solverColor(s, 2, "var(--pal-pink)");
    return `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g stroke="var(--bg-surface)" stroke-width="1.2">
        <rect x="36" y="8" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="48" y="8" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="60" y="8" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="72" y="8" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="36" y="20" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="48" y="20" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="60" y="20" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="72" y="20" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="36" y="32" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="48" y="32" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="60" y="32" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="72" y="32" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="36" y="44" width="12" height="12" rx="1.5" fill="${c2}"/>
        <rect x="48" y="44" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="60" y="44" width="12" height="12" rx="1.5" fill="${c1}"/>
        <rect x="72" y="44" width="12" height="12" rx="1.5" fill="${c2}"/>
      </g>
    </svg>`;
  },

  // Rotating Pipe Network (Net): lit center source feeding 3x3 pipe tree + bulbs
  net_pipes: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g fill="none" stroke="var(--border)" stroke-width="1.2">
        <rect x="33" y="5" width="54" height="54" rx="4"/>
        <line x1="51" y1="5" x2="51" y2="59"/>
        <line x1="69" y1="5" x2="69" y2="59"/>
        <line x1="33" y1="23" x2="87" y2="23"/>
        <line x1="33" y1="41" x2="87" y2="41"/>
      </g>
      <g fill="none" stroke="var(--accent-primary)" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M42 14 L60 14 L60 50 L78 50"/>
        <path d="M60 32 L42 32 L42 50"/>
        <path d="M60 32 L78 32 L78 14"/>
      </g>
      <circle cx="60" cy="32" r="5.5" fill="var(--bg-panel)" stroke="var(--accent-primary)" stroke-width="2.2"/>
      <circle cx="60" cy="32" r="2.4" fill="var(--accent-primary)"/>
      <circle cx="42" cy="14" r="3.6" fill="var(--accent-hot)"/>
      <circle cx="78" cy="14" r="3.6" fill="var(--accent-primary)"/>
      <circle cx="42" cy="50" r="3.6" fill="var(--accent-primary)"/>
      <circle cx="78" cy="50" r="3.6" fill="var(--accent-hot)"/>
    </svg>`,

  // Sliding Pipe: Start (S) -> sliding pipe tile -> End [E] with blank slot and slide arrow
  pipe_slide: `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <g fill="var(--bg-panel)" stroke="var(--border)" stroke-width="1.4">
        <rect x="24" y="10" width="22" height="22" rx="3"/>
        <rect x="49" y="10" width="22" height="22" rx="3" fill="none" stroke-dasharray="3 2"/>
        <rect x="74" y="10" width="22" height="22" rx="3"/>
        <rect x="24" y="34" width="22" height="22" rx="3"/>
        <rect x="49" y="34" width="22" height="22" rx="3" stroke="var(--accent-primary)"/>
        <rect x="74" y="34" width="22" height="22" rx="3"/>
      </g>
      <path d="M35 21 L46 21" stroke="var(--accent-primary)" stroke-width="3.6" stroke-linecap="round"/>
      <circle cx="35" cy="21" r="4.8" fill="var(--accent-primary)"/>
      <path d="M74 21 L85 21" stroke="var(--accent-hot)" stroke-width="3.6" stroke-linecap="round"/>
      <rect x="80" y="16" width="10" height="10" rx="2" fill="var(--bg-panel)" stroke="var(--accent-hot)" stroke-width="2"/>
      <path d="M49 45 L71 45" stroke="var(--accent-primary)" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M60 33 L60 22 M56.5 25.5 L60 22 L63.5 25.5" fill="none" stroke="var(--accent-secondary)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

  // Simple hot & cold circles using Urjo's custom colors (red & blue)
  urjo: (s) => {
    const cold = solverColor(s, 1, "var(--pal-blue)");
    const hot = solverColor(s, 2, "var(--pal-red)");
    return `
    <svg viewBox="0 0 120 64" class="hub-svg" aria-hidden="true">
      <circle cx="44" cy="32" r="13" fill="${hot}"/>
      <circle cx="76" cy="32" r="13" fill="${cold}"/>
    </svg>`;
  },
};

export function createHubThumbnail(solver) {
  const thumb = document.createElement("div");
  thumb.className = "card-thumb";
  const entry = THUMBS[solver.slug];
  if (entry) {
    thumb.innerHTML = typeof entry === "function" ? entry(solver) : entry;
    return thumb;
  }
  const fallback = document.createElement("div");
  fallback.className = "thumb-glyph";
  fallback.textContent = (solver.category || "PUZZLE").toUpperCase();
  thumb.appendChild(fallback);
  return thumb;
}
