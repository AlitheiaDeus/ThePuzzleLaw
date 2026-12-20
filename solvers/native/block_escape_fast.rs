// High-speed 256-bit bitboard solver for Block Escape (BFS / A* / W-A* / Greedy)
// Compile: rustc -C opt-level=3 -C target-cpu=native solvers/native/block_escape_fast.rs -o solvers/native/block_escape_fast.exe

use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::io::{self, BufRead, Write};
use std::time::Instant;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
struct Mask256([u64; 4]);

impl Mask256 {
    #[inline(always)]
    fn is_zero(self) -> bool {
        (self.0[0] | self.0[1] | self.0[2] | self.0[3]) == 0
    }

    #[inline(always)]
    fn or(self, other: Self) -> Self {
        Mask256([
            self.0[0] | other.0[0],
            self.0[1] | other.0[1],
            self.0[2] | other.0[2],
            self.0[3] | other.0[3],
        ])
    }

    #[inline(always)]
    fn and(self, other: Self) -> Self {
        Mask256([
            self.0[0] & other.0[0],
            self.0[1] & other.0[1],
            self.0[2] & other.0[2],
            self.0[3] & other.0[3],
        ])
    }

    #[inline(always)]
    fn xor(self, other: Self) -> Self {
        Mask256([
            self.0[0] ^ other.0[0],
            self.0[1] ^ other.0[1],
            self.0[2] ^ other.0[2],
            self.0[3] ^ other.0[3],
        ])
    }

    #[inline(always)]
    fn shl(self, shift: u32) -> Self {
        if shift == 0 {
            return self;
        }
        let words = (shift / 64) as usize;
        let bits = shift % 64;
        let mut out = [0u64; 4];
        for i in words..4 {
            out[i] = self.0[i - words] << bits;
            if bits != 0 && i > words {
                out[i] |= self.0[i - words - 1] >> (64 - bits);
            }
        }
        Mask256(out)
    }

    #[inline(always)]
    fn shr(self, shift: u32) -> Self {
        if shift == 0 {
            return self;
        }
        let words = (shift / 64) as usize;
        let bits = shift % 64;
        let mut out = [0u64; 4];
        for i in 0..(4 - words) {
            out[i] = self.0[i + words] >> bits;
            if bits != 0 && i + words + 1 < 4 {
                out[i] |= self.0[i + words + 1] << (64 - bits);
            }
        }
        Mask256(out)
    }

    #[inline(always)]
    fn shift_signed(self, delta: i32) -> Self {
        if delta >= 0 {
            self.shl(delta as u32)
        } else {
            self.shr((-delta) as u32)
        }
    }

    #[inline(always)]
    fn lowest_bit_idx(self) -> usize {
        for i in 0..4 {
            if self.0[i] != 0 {
                return i * 64 + self.0[i].trailing_zeros() as usize;
            }
        }
        0
    }

    fn highest_bit_idx(self) -> usize {
        for i in (0..4).rev() {
            if self.0[i] != 0 {
                return i * 64 + (63 - self.0[i].leading_zeros() as usize);
            }
        }
        0
    }

    fn bit_indices(self) -> Vec<u8> {
        let mut out = Vec::new();
        for w in 0..4 {
            let mut v = self.0[w];
            while v != 0 {
                let tz = v.trailing_zeros() as usize;
                out.push((w * 64 + tz) as u8);
                v &= v - 1;
            }
        }
        out
    }

    #[inline(always)]
    fn has_bit(self, idx: usize) -> bool {
        (self.0[idx >> 6] & (1u64 << (idx & 63))) != 0
    }

    fn from_hex(s: &str) -> Self {
        let mut out = [0u64; 4];
        let mut idx = 0;
        let mut pos = s.len();
        while pos > 0 && idx < 4 {
            let start = pos.saturating_sub(16);
            out[idx] = u64::from_str_radix(&s[start..pos], 16).unwrap_or(0);
            pos = start;
            idx += 1;
        }
        Mask256(out)
    }

    fn to_hex(self) -> String {
        format!(
            "{:016x}{:016x}{:016x}{:016x}",
            self.0[3], self.0[2], self.0[1], self.0[0]
        )
    }
}

struct Action {
    is_tap: bool,
    axis: u8, // 0 = tap/none, 1 = horiz (|delta| == 1), 2 = vert (|delta| > 1)
    deltas: Vec<(usize, i32)>,
}

struct GroupSpec {
    ids: Vec<usize>,
    is_ice: bool,
    actions: Vec<Action>,
}

#[inline(always)]
fn mix64(mut x: u64) -> u64 {
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}

fn hash_state(anchors: &[u8], pending: u16) -> u64 {
    let mut h = mix64(pending as u64 ^ 0x9e3779b97f4a7c15);
    let mut i = 0;
    while i + 8 <= anchors.len() {
        let chunk = u64::from_le_bytes([
            anchors[i],
            anchors[i + 1],
            anchors[i + 2],
            anchors[i + 3],
            anchors[i + 4],
            anchors[i + 5],
            anchors[i + 6],
            anchors[i + 7],
        ]);
        h = mix64(h ^ chunk);
        i += 8;
    }
    if i < anchors.len() {
        let mut tail = 0u64;
        let mut shift = 0;
        while i < anchors.len() {
            tail |= (anchors[i] as u64) << shift;
            shift += 8;
            i += 1;
        }
        h = mix64(h ^ tail);
    }
    h
}

struct StateTable {
    n_blocks: usize,
    use_pending: bool,
    arena: Vec<u8>,
    pending: Vec<u16>, // empty when !use_pending; u16::MAX = None, else group idx
    parent: Vec<u32>,
    move_code: Vec<u32>, // packed (g_idx << 16) | (ld_idx << 4) | kind
    buckets: Vec<u32>,
}

impl StateTable {
    fn new(n_blocks: usize, use_pending: bool) -> Self {
        Self {
            n_blocks,
            use_pending,
            arena: Vec::with_capacity(65536 * n_blocks),
            pending: if use_pending { Vec::with_capacity(65536) } else { Vec::new() },
            parent: Vec::with_capacity(65536),
            move_code: Vec::with_capacity(65536),
            buckets: vec![u32::MAX; 1 << 18],
        }
    }

    #[inline(always)]
    fn len(&self) -> usize {
        self.parent.len()
    }

    #[inline(always)]
    fn get_pending(&self, sid: usize) -> u16 {
        if self.use_pending {
            self.pending[sid]
        } else {
            u16::MAX
        }
    }

    #[inline(always)]
    fn get_anchors(&self, sid: u32) -> &[u8] {
        let start = sid as usize * self.n_blocks;
        &self.arena[start..start + self.n_blocks]
    }

    fn rehash(&mut self) {
        let new_cap = self.buckets.len() * 2;
        let mask = new_cap - 1;
        let mut new_buckets = vec![u32::MAX; new_cap];
        let n = self.len();
        for sid in 0..n {
            let h = hash_state(self.get_anchors(sid as u32), self.get_pending(sid));
            let mut idx = (h as usize) & mask;
            while new_buckets[idx] != u32::MAX {
                idx = (idx + 1) & mask;
            }
            new_buckets[idx] = sid as u32;
        }
        self.buckets = new_buckets;
    }

    fn insert_or_get(
        &mut self,
        canon: &[u8],
        pend: u16,
        par: u32,
        mcode: u32,
    ) -> (u32, bool) {
        let h = hash_state(canon, pend);
        self.insert_with_hash(canon, pend, h, par, mcode)
    }

    fn insert_with_hash(
        &mut self,
        canon: &[u8],
        pend: u16,
        h: u64,
        par: u32,
        mcode: u32,
    ) -> (u32, bool) {
        if (self.len() + 1) * 2 >= self.buckets.len() {
            self.rehash();
        }
        let mask = self.buckets.len() - 1;
        let mut idx = (h as usize) & mask;
        loop {
            let existing = self.buckets[idx];
            if existing == u32::MAX {
                let sid = self.len() as u32;
                self.arena.extend_from_slice(canon);
                if self.use_pending {
                    self.pending.push(pend);
                }
                self.parent.push(par);
                self.move_code.push(mcode);
                self.buckets[idx] = sid;
                return (sid, true);
            }
            if (!self.use_pending || self.pending[existing as usize] == pend)
                && self.get_anchors(existing) == canon
            {
                return (existing, false);
            }
            idx = (idx + 1) & mask;
        }
    }
}

struct ExpandBuf {
    cur_masks: Vec<Mask256>,
    sim_masks: Vec<Mask256>,
    tele_masks: Vec<Mask256>,
    cand_canon: Vec<u8>,
    out_anchors: Vec<u8>,
    out_meta: Vec<(u64, u32, u32, u16)>, // (hash, parent_sid, mcode, pend)
}

impl ExpandBuf {
    fn new(n_blocks: usize) -> Self {
        Self {
            cur_masks: vec![Mask256::default(); n_blocks],
            sim_masks: vec![Mask256::default(); n_blocks],
            tele_masks: vec![Mask256::default(); n_blocks],
            cand_canon: vec![0u8; n_blocks],
            out_anchors: Vec::with_capacity(n_blocks * 64),
            out_meta: Vec::with_capacity(64),
        }
    }
}

// Precomputed geometry & dependency tables for fast blocking-chain heuristics
struct HeurCtx {
    enabled: bool,
    n_groups: usize,
    t_group: usize,
    t_canon_idx: usize,
    target_anchor: u8,
    wall_cells: [bool; 256],
    block_group: Vec<u8>,
    base_cells: Vec<Vec<u8>>,
    // Per group, per non-tap action: Vec of (bid, enter_offsets)
    group_dir_enters: Vec<Vec<Vec<(usize, Vec<i32>)>>>,
    t_valid: [bool; 256],
    t_deltas: Vec<i32>,
    t_cells_at: Vec<Vec<u8>>,
    // t_enter_cells[pos * n_t_deltas + d_idx] = cells newly entered by t moving from pos by t_deltas[d_idx]
    t_enter_cells: Vec<Vec<u8>>,
}

struct HeurScratch {
    cell_owner: [u8; 256],
    block_anchors: Vec<u8>,
    unlock_cost: [u16; 64],
    dir_blockers: [[u64; 4]; 64],
    dir_count: [u8; 64],
    visited: [bool; 256],
    in_blocked: [bool; 256],
    cur_front: Vec<u8>,
    blocked_front: Vec<u8>,
    dist: [u16; 256],
    heap: BinaryHeap<Reverse<(u16, u8)>>,
}

impl HeurScratch {
    fn new(n_blocks: usize) -> Self {
        Self {
            cell_owner: [u8::MAX; 256],
            block_anchors: vec![0u8; n_blocks],
            unlock_cost: [16; 64],
            dir_blockers: [[0; 4]; 64],
            dir_count: [0; 64],
            visited: [false; 256],
            in_blocked: [false; 256],
            cur_front: Vec::with_capacity(256),
            blocked_front: Vec::with_capacity(256),
            dist: [u16::MAX; 256],
            heap: BinaryHeap::with_capacity(256),
        }
    }
}

impl HeurCtx {
    fn build(
        n_blocks: usize,
        t_id: usize,
        t_canon_idx: usize,
        target_anchor: u8,
        wall_mask: Mask256,
        board_mask: Mask256,
        base_shapes: &[Mask256],
        groups: &[GroupSpec],
        portals: &[(Mask256, Mask256)],
    ) -> Self {
        let mut t_group = 0usize;
        let mut block_group = vec![0u8; n_blocks];
        for (g_idx, grp) in groups.iter().enumerate() {
            for &bid in &grp.ids {
                block_group[bid] = g_idx as u8;
                if bid == t_id {
                    t_group = g_idx;
                }
            }
        }
        let t_unchained = groups[t_group].ids.len() == 1;
        let enabled = portals.is_empty() && t_unchained && groups.len() <= 64;

        let mut wall_cells = [false; 256];
        for i in 0..256 {
            wall_cells[i] = wall_mask.has_bit(i);
        }

        let base_cells: Vec<Vec<u8>> = base_shapes.iter().map(|m| m.bit_indices()).collect();

        let mut group_dir_enters = Vec::with_capacity(groups.len());
        for grp in groups {
            let mut dirs = Vec::new();
            for act in &grp.actions {
                if act.is_tap {
                    continue;
                }
                let mut bid_enters = Vec::with_capacity(act.deltas.len());
                for &(bid, delta) in &act.deltas {
                    let bcells = &base_cells[bid];
                    let mut enters = Vec::new();
                    for &off in bcells {
                        let shifted = off as i32 + delta;
                        let still_inside = bcells.iter().any(|&c| c as i32 == shifted);
                        if !still_inside {
                            enters.push(shifted);
                        }
                    }
                    bid_enters.push((bid, enters));
                }
                dirs.push(bid_enters);
            }
            group_dir_enters.push(dirs);
        }

        let mut t_deltas = Vec::new();
        for act in &groups[t_group].actions {
            if !act.is_tap && act.deltas.len() == 1 {
                t_deltas.push(act.deltas[0].1);
            }
        }

        let t_base = base_shapes[t_id];
        let t_span = t_base.highest_bit_idx();
        let mut t_valid = [false; 256];
        let mut t_cells_at = vec![Vec::new(); 256];
        let mut t_masks = vec![Mask256::default(); 256];
        for pos in 0..256 {
            if pos + t_span < 256 {
                let m = t_base.shl(pos as u32);
                if !m.is_zero() && m.and(wall_mask).is_zero() && m.and(board_mask) == m {
                    t_valid[pos] = true;
                    t_masks[pos] = m;
                    t_cells_at[pos] = m.bit_indices();
                }
            }
        }

        let nd = t_deltas.len();
        let mut t_enter_cells = vec![Vec::new(); 256 * nd.max(1)];
        if nd > 0 {
            for pos in 0..256 {
                if !t_valid[pos] {
                    continue;
                }
                for (di, &delta) in t_deltas.iter().enumerate() {
                    let nxt = pos as i32 + delta;
                    if nxt >= 0 && nxt < 256 && t_valid[nxt as usize] {
                        let nm = t_masks[nxt as usize];
                        let enter_m = nm.and(t_masks[pos].xor(Mask256([u64::MAX; 4])));
                        t_enter_cells[pos * nd + di] = enter_m.bit_indices();
                    }
                }
            }
        }

        Self {
            enabled,
            n_groups: groups.len(),
            t_group,
            t_canon_idx,
            target_anchor,
            wall_cells,
            block_group,
            base_cells,
            group_dir_enters,
            t_valid,
            t_deltas,
            t_cells_at,
            t_enter_cells,
        }
    }

    #[inline(always)]
    fn fill_cell_owner(
        &self,
        ck: &[u8],
        canon_classes: &[Vec<usize>],
        sc: &mut HeurScratch,
    ) {
        sc.cell_owner.fill(u8::MAX);
        let mut p = 0;
        for cls in canon_classes {
            for &bid in cls {
                let anc = ck[p];
                sc.block_anchors[bid] = anc;
                let g = self.block_group[bid];
                if g as usize != self.t_group {
                    let a = anc as usize;
                    for &off in &self.base_cells[bid] {
                        sc.cell_owner[a + off as usize] = g;
                    }
                }
                p += 1;
            }
        }
    }

    // Strictly admissible lower bound: dist_map[t] + disjoint blocking waves
    fn h_admissible(
        &self,
        ck: &[u8],
        dist_map: &[u32; 256],
        canon_classes: &[Vec<usize>],
        sc: &mut HeurScratch,
    ) -> u32 {
        let t_anc = ck[self.t_canon_idx] as usize;
        let base_d = dist_map[t_anc];
        if !self.enabled || t_anc == self.target_anchor as usize || base_d == u32::MAX {
            return base_d;
        }

        self.fill_cell_owner(ck, canon_classes, sc);
        sc.visited.fill(false);
        sc.in_blocked.fill(false);
        sc.cur_front.clear();
        sc.blocked_front.clear();

        sc.visited[t_anc] = true;
        sc.cur_front.push(t_anc as u8);
        let mut removed_groups: u64 = 0;
        let mut waves: u32 = 0;

        loop {
            let mut wave_groups: u64 = 0;
            let mut head = 0usize;
            while head < sc.cur_front.len() {
                let u = sc.cur_front[head] as usize;
                head += 1;
                for &delta in &self.t_deltas {
                    let nv_i = u as i32 + delta;
                    if nv_i < 0 || nv_i >= 256 {
                        continue;
                    }
                    let nv = nv_i as usize;
                    if !self.t_valid[nv] || sc.visited[nv] {
                        continue;
                    }
                    let mut blk_mask: u64 = 0;
                    for &c in &self.t_cells_at[nv] {
                        let g = sc.cell_owner[c as usize];
                        if g != u8::MAX {
                            let bit = 1u64 << g;
                            if (removed_groups & bit) == 0 {
                                blk_mask |= bit;
                            }
                        }
                    }
                    if blk_mask == 0 {
                        if nv == self.target_anchor as usize {
                            return base_d + waves;
                        }
                        sc.visited[nv] = true;
                        sc.cur_front.push(nv as u8);
                    } else {
                        wave_groups |= blk_mask;
                        if !sc.in_blocked[nv] {
                            sc.in_blocked[nv] = true;
                            sc.blocked_front.push(nv as u8);
                        }
                    }
                }
            }

            if wave_groups == 0 {
                return base_d + waves;
            }
            waves += 1;
            removed_groups |= wave_groups;
            sc.cur_front.clear();
            let mut i = 0;
            while i < sc.blocked_front.len() {
                let v = sc.blocked_front[i] as usize;
                if sc.visited[v] {
                    sc.blocked_front.swap_remove(i);
                    continue;
                }
                let mut still_blocked = false;
                for &c in &self.t_cells_at[v] {
                    let g = sc.cell_owner[c as usize];
                    if g != u8::MAX && (removed_groups & (1u64 << g)) == 0 {
                        still_blocked = true;
                        break;
                    }
                }
                if !still_blocked {
                    if v == self.target_anchor as usize {
                        return base_d + waves;
                    }
                    sc.visited[v] = true;
                    sc.cur_front.push(v as u8);
                    sc.blocked_front.swap_remove(i);
                } else {
                    i += 1;
                }
            }
        }
    }

    // Blocker-chain guided heuristic for W-A* and Greedy
    fn h_guided(
        &self,
        ck: &[u8],
        dist_map: &[u32; 256],
        canon_classes: &[Vec<usize>],
        sc: &mut HeurScratch,
    ) -> u32 {
        let t_anc = ck[self.t_canon_idx] as usize;
        if t_anc == self.target_anchor as usize {
            return 0;
        }
        if !self.enabled {
            let d = dist_map[t_anc];
            return if d == u32::MAX { 0 } else { d };
        }

        self.fill_cell_owner(ck, canon_classes, sc);

        // 1. Compute 1-step blockers for every non-target group
        for g in 0..self.n_groups {
            if g == self.t_group {
                sc.unlock_cost[g] = 1;
                sc.dir_count[g] = 0;
                continue;
            }
            let dirs = &self.group_dir_enters[g];
            let mut movable = false;
            let mut dc = 0usize;
            for bid_enters in dirs {
                let mut wall_hit = false;
                let mut bmask: u64 = 0;
                for (bid, enters) in bid_enters {
                    let anc = sc.block_anchors[*bid] as i32;
                    for &eo in enters {
                        let cell = anc + eo;
                        if cell < 0 || cell >= 256 || self.wall_cells[cell as usize] {
                            wall_hit = true;
                            break;
                        }
                        let owner = sc.cell_owner[cell as usize];
                        if owner != u8::MAX && owner as usize != g {
                            bmask |= 1u64 << owner;
                        }
                    }
                    if wall_hit {
                        break;
                    }
                }
                if !wall_hit {
                    if bmask == 0 {
                        movable = true;
                        break;
                    }
                    if dc < 4 {
                        sc.dir_blockers[g][dc] = bmask;
                        dc += 1;
                    }
                }
            }
            if movable {
                sc.unlock_cost[g] = 1;
                sc.dir_count[g] = 0;
            } else {
                sc.unlock_cost[g] = 12;
                sc.dir_count[g] = dc as u8;
            }
        }

        // 2. Relax blocker dependency costs (3 passes)
        for _ in 0..3 {
            let mut changed = false;
            for g in 0..self.n_groups {
                let dc = sc.dir_count[g] as usize;
                if dc == 0 {
                    continue;
                }
                let mut best = sc.unlock_cost[g];
                for d in 0..dc {
                    let mut bm = sc.dir_blockers[g][d];
                    let mut c: u16 = 1;
                    while bm != 0 {
                        let b = bm.trailing_zeros() as usize;
                        bm &= bm - 1;
                        c = c.saturating_add(sc.unlock_cost[b]);
                        if c >= best {
                            break;
                        }
                    }
                    if c < best {
                        best = c;
                    }
                }
                if best < sc.unlock_cost[g] {
                    sc.unlock_cost[g] = best;
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }

        // 3. Obstacle-weighted shortest path for target t to target_anchor
        sc.dist.fill(u16::MAX);
        sc.heap.clear();
        sc.dist[t_anc] = 0;
        sc.heap.push(Reverse((0, t_anc as u8)));
        let nd = self.t_deltas.len();

        while let Some(Reverse((d_u, u_u8))) = sc.heap.pop() {
            let u = u_u8 as usize;
            if d_u > sc.dist[u] {
                continue;
            }
            if u == self.target_anchor as usize {
                return d_u as u32;
            }
            for di in 0..nd {
                let nxt_i = u as i32 + self.t_deltas[di];
                if nxt_i < 0 || nxt_i >= 256 {
                    continue;
                }
                let nv = nxt_i as usize;
                if !self.t_valid[nv] {
                    continue;
                }
                let enters = &self.t_enter_cells[u * nd + di];
                let mut seen_g: u64 = 0;
                for &c in enters {
                    let owner = sc.cell_owner[c as usize];
                    if owner != u8::MAX {
                        seen_g |= 1u64 << owner;
                    }
                }
                let mut step_cost: u16 = 1;
                while seen_g != 0 {
                    let g = seen_g.trailing_zeros() as usize;
                    seen_g &= seen_g - 1;
                    step_cost = step_cost.saturating_add(sc.unlock_cost[g] * 4);
                }
                let ndist = d_u.saturating_add(step_cost);
                if ndist < sc.dist[nv] {
                    sc.dist[nv] = ndist;
                    sc.heap.push(Reverse((ndist, nv as u8)));
                }
            }
        }

        let d = dist_map[t_anc];
        if d == u32::MAX { 0 } else { d }
    }
}

#[inline(always)]
fn canonicalize_masks_to_anchors(raw: &[Mask256], out: &mut [u8], canon_classes: &[Vec<usize>]) {
    let mut p = 0;
    for cls in canon_classes {
        if cls.len() == 1 {
            out[p] = raw[cls[0]].lowest_bit_idx() as u8;
            p += 1;
        } else {
            let start = p;
            for &bid in cls {
                out[p] = raw[bid].lowest_bit_idx() as u8;
                p += 1;
            }
            out[start..p].sort_unstable();
        }
    }
}

#[inline(always)]
fn uncanonicalize_anchors_to_masks(
    ck: &[u8],
    raw: &mut [Mask256],
    base_shapes: &[Mask256],
    canon_classes: &[Vec<usize>],
) {
    let mut p = 0;
    for cls in canon_classes {
        for &bid in cls {
            raw[bid] = base_shapes[bid].shl(ck[p] as u32);
            p += 1;
        }
    }
}

#[inline(always)]
fn push_cand(
    masks_slice: &[Mask256],
    pend_val: u16,
    cur_sid: u32,
    mcode: u32,
    t_canon_idx: usize,
    prune_dead_t: bool,
    dist_map: &[u32; 256],
    cand_canon: &mut [u8],
    canon_classes: &[Vec<usize>],
    out_anchors: &mut Vec<u8>,
    out_meta: &mut Vec<(u64, u32, u32, u16)>,
) {
    canonicalize_masks_to_anchors(masks_slice, cand_canon, canon_classes);
    if prune_dead_t && dist_map[cand_canon[t_canon_idx] as usize] == u32::MAX {
        return;
    }
    let h = hash_state(cand_canon, pend_val);
    out_anchors.extend_from_slice(cand_canon);
    out_meta.push((h, cur_sid, mcode, pend_val));
}

fn expand_state_into(
    ck: &[u8],
    cur_sid: u32,
    cur_pend: u16,
    skip_g_idx: usize,
    skip_axis: u8,
    t_canon_idx: usize,
    prune_dead_t: bool,
    dist_map: &[u32; 256],
    wall_mask: Mask256,
    board_mask: Mask256,
    base_shapes: &[Mask256],
    portals: &[(Mask256, Mask256)],
    groups: &[GroupSpec],
    canon_classes: &[Vec<usize>],
    glitches_allowed: bool,
    multi_step: bool,
    buf: &mut ExpandBuf,
) {
    uncanonicalize_anchors_to_masks(ck, &mut buf.cur_masks, base_shapes, canon_classes);
    let mut total_occ = Mask256::default();
    for &m in &buf.cur_masks {
        total_occ = total_occ.or(m);
    }
    let empty_mask = board_mask.xor(total_occ);

    for (g_idx, group) in groups.iter().enumerate() {
        if cur_pend != u16::MAX && g_idx != cur_pend as usize {
            continue;
        }
        let mut group_occ = Mask256::default();
        for &bid in &group.ids {
            group_occ = group_occ.or(buf.cur_masks[bid]);
        }
        let other_occ = total_occ.xor(group_occ);
        let blocked_mask = wall_mask.or(other_occ);

        for (ld_idx, act) in group.actions.iter().enumerate() {
            if g_idx == skip_g_idx && skip_axis != 0 && act.axis == skip_axis {
                continue;
            }
            if act.is_tap {
                buf.sim_masks.copy_from_slice(&buf.cur_masks);
                let mut teleported = false;
                for &bid in &group.ids {
                    let bm = buf.sim_masks[bid];
                    for &(p1, p2) in portals {
                        let dest = if bm == p1 {
                            p2
                        } else if bm == p2 {
                            p1
                        } else {
                            Mask256::default()
                        };
                        if !dest.is_zero() {
                            let mut cur_other = other_occ;
                            for &ob in &group.ids {
                                if ob != bid {
                                    cur_other = cur_other.or(buf.sim_masks[ob]);
                                }
                            }
                            if dest.and(wall_mask.or(cur_other)).is_zero() {
                                buf.sim_masks[bid] = dest;
                                teleported = true;
                            }
                            break;
                        }
                    }
                }
                if teleported {
                    let mcode = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 0;
                    push_cand(
                        &buf.sim_masks,
                        u16::MAX,
                        cur_sid,
                        mcode,
                        t_canon_idx,
                        prune_dead_t,
                        dist_map,
                        &mut buf.cand_canon,
                        canon_classes,
                        &mut buf.out_anchors,
                        &mut buf.out_meta,
                    );
                }
                continue;
            }

            if group.ids.len() == 1 {
                let (b0, d0) = act.deltas[0];
                if buf.cur_masks[b0].shift_signed(d0).and(empty_mask.or(buf.cur_masks[b0])).is_zero() {
                    continue;
                }
            }

            buf.sim_masks.copy_from_slice(&buf.cur_masks);
            let mut stepped = false;
            loop {
                let mut collision = false;
                for &(bid, delta) in &act.deltas {
                    let nm = buf.sim_masks[bid].shift_signed(delta);
                    if !nm.and(blocked_mask).is_zero() {
                        collision = true;
                        break;
                    }
                }
                if collision {
                    break;
                }
                for &(bid, delta) in &act.deltas {
                    buf.sim_masks[bid] = buf.sim_masks[bid].shift_signed(delta);
                }
                stepped = true;
                if !group.is_ice {
                    if !portals.is_empty() {
                        buf.tele_masks.copy_from_slice(&buf.sim_masks);
                        let mut teleported = false;
                        for &bid in &group.ids {
                            let bm = buf.tele_masks[bid];
                            for &(p1, p2) in portals {
                                let dest = if bm == p1 {
                                    p2
                                } else if bm == p2 {
                                    p1
                                } else {
                                    Mask256::default()
                                };
                                if !dest.is_zero() {
                                    let mut cur_other = other_occ;
                                    for &ob in &group.ids {
                                        if ob != bid {
                                            cur_other = cur_other.or(buf.tele_masks[ob]);
                                        }
                                    }
                                    if dest.and(wall_mask.or(cur_other)).is_zero() {
                                        buf.tele_masks[bid] = dest;
                                        teleported = true;
                                    }
                                    break;
                                }
                            }
                        }
                        if teleported {
                            let mcode2 = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 2;
                            push_cand(
                                &buf.tele_masks,
                                u16::MAX,
                                cur_sid,
                                mcode2,
                                t_canon_idx,
                                prune_dead_t,
                                dist_map,
                                &mut buf.cand_canon,
                                canon_classes,
                                &mut buf.out_anchors,
                                &mut buf.out_meta,
                            );
                            if glitches_allowed {
                                let mcode3 = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 3;
                                push_cand(
                                    &buf.sim_masks,
                                    g_idx as u16,
                                    cur_sid,
                                    mcode3,
                                    t_canon_idx,
                                    prune_dead_t,
                                    dist_map,
                                    &mut buf.cand_canon,
                                    canon_classes,
                                    &mut buf.out_anchors,
                                    &mut buf.out_meta,
                                );
                            }
                        } else {
                            let mcode1 = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 1;
                            push_cand(
                                &buf.sim_masks,
                                u16::MAX,
                                cur_sid,
                                mcode1,
                                t_canon_idx,
                                prune_dead_t,
                                dist_map,
                                &mut buf.cand_canon,
                                canon_classes,
                                &mut buf.out_anchors,
                                &mut buf.out_meta,
                            );
                        }
                    } else {
                        let mcode1 = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 1;
                        push_cand(
                            &buf.sim_masks,
                            u16::MAX,
                            cur_sid,
                            mcode1,
                            t_canon_idx,
                            prune_dead_t,
                            dist_map,
                            &mut buf.cand_canon,
                            canon_classes,
                            &mut buf.out_anchors,
                            &mut buf.out_meta,
                        );
                    }
                    if !multi_step {
                        break;
                    }
                }
            }
            if !stepped || !group.is_ice {
                continue;
            }

            if !portals.is_empty() {
                buf.tele_masks.copy_from_slice(&buf.sim_masks);
                let mut teleported = false;
                for &bid in &group.ids {
                    let bm = buf.tele_masks[bid];
                    for &(p1, p2) in portals {
                        let dest = if bm == p1 {
                            p2
                        } else if bm == p2 {
                            p1
                        } else {
                            Mask256::default()
                        };
                        if !dest.is_zero() {
                            let mut cur_other = other_occ;
                            for &ob in &group.ids {
                                if ob != bid {
                                    cur_other = cur_other.or(buf.tele_masks[ob]);
                                }
                            }
                            if dest.and(wall_mask.or(cur_other)).is_zero() {
                                buf.tele_masks[bid] = dest;
                                teleported = true;
                            }
                            break;
                        }
                    }
                }
                if teleported {
                    let mcode2 = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 2;
                    push_cand(
                        &buf.tele_masks,
                        u16::MAX,
                        cur_sid,
                        mcode2,
                        t_canon_idx,
                        prune_dead_t,
                        dist_map,
                        &mut buf.cand_canon,
                        canon_classes,
                        &mut buf.out_anchors,
                        &mut buf.out_meta,
                    );
                    if glitches_allowed {
                        let mcode3 = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 3;
                        push_cand(
                            &buf.sim_masks,
                            g_idx as u16,
                            cur_sid,
                            mcode3,
                            t_canon_idx,
                            prune_dead_t,
                            dist_map,
                            &mut buf.cand_canon,
                            canon_classes,
                            &mut buf.out_anchors,
                            &mut buf.out_meta,
                        );
                    }
                    continue;
                }
            }
            let mcode1 = ((g_idx as u32) << 16) | ((ld_idx as u32) << 4) | 1;
            push_cand(
                &buf.sim_masks,
                u16::MAX,
                cur_sid,
                mcode1,
                t_canon_idx,
                prune_dead_t,
                dist_map,
                &mut buf.cand_canon,
                canon_classes,
                &mut buf.out_anchors,
                &mut buf.out_meta,
            );
        }
    }
}

#[derive(Clone, Copy)]
struct PlanMove {
    g_idx: usize,
    ld_idx: usize,
    steps: u32,
}

fn apply_plan_move(
    cur: &mut [Mask256],
    mv: PlanMove,
    wall_mask: Mask256,
    groups: &[GroupSpec],
) -> bool {
    let grp = &groups[mv.g_idx];
    let act = &grp.actions[mv.ld_idx];
    if act.is_tap {
        return false;
    }
    let mut total_occ = Mask256::default();
    for &m in cur.iter() {
        total_occ = total_occ.or(m);
    }
    let mut group_occ = Mask256::default();
    for &bid in &grp.ids {
        group_occ = group_occ.or(cur[bid]);
    }
    let blocked = wall_mask.or(total_occ.xor(group_occ));

    if grp.is_ice {
        let mut stepped = false;
        loop {
            for &(bid, delta) in &act.deltas {
                if !cur[bid].shift_signed(delta).and(blocked).is_zero() {
                    return stepped;
                }
            }
            for &(bid, delta) in &act.deltas {
                cur[bid] = cur[bid].shift_signed(delta);
            }
            stepped = true;
        }
    } else {
        if mv.steps == 0 {
            return false;
        }
        for _ in 0..mv.steps {
            for &(bid, delta) in &act.deltas {
                if !cur[bid].shift_signed(delta).and(blocked).is_zero() {
                    return false;
                }
            }
            for &(bid, delta) in &act.deltas {
                cur[bid] = cur[bid].shift_signed(delta);
            }
        }
        true
    }
}

fn replay_plan(
    init_masks: &[Mask256],
    plan: &[PlanMove],
    wall_mask: Mask256,
    groups: &[GroupSpec],
    t_id: usize,
    target_mask: Mask256,
) -> Option<Vec<(u32, Vec<Mask256>)>> {
    let mut cur = init_masks.to_vec();
    let mut out = Vec::with_capacity(plan.len());
    for &mv in plan {
        if !apply_plan_move(&mut cur, mv, wall_mask, groups) {
            return None;
        }
        let mcode = ((mv.g_idx as u32) << 16) | ((mv.ld_idx as u32) << 4) | 1;
        out.push((mcode, cur.clone()));
    }
    if cur[t_id] == target_mask {
        Some(out)
    } else {
        None
    }
}

fn build_inverse_actions(groups: &[GroupSpec]) -> Option<Vec<Vec<usize>>> {
    let mut inv = Vec::with_capacity(groups.len());
    for grp in groups {
        if grp.is_ice {
            return None;
        }
        let mut g_inv = vec![usize::MAX; grp.actions.len()];
        for (i, a) in grp.actions.iter().enumerate() {
            if a.is_tap {
                return None;
            }
            let pos = grp.actions.iter().position(|b| {
                !b.is_tap
                    && b.deltas.len() == a.deltas.len()
                    && b.deltas
                        .iter()
                        .zip(a.deltas.iter())
                        .all(|(&(b1, d1), &(b2, d2))| b1 == b2 && d1 == -d2)
            })?;
            g_inv[i] = pos;
        }
        inv.push(g_inv);
    }
    Some(inv)
}

fn anchors_from_masks(masks: &[Mask256]) -> Vec<u8> {
    masks.iter().map(|m| m.lowest_bit_idx() as u8).collect()
}

fn expand_raw_moves(
    anc: &[u8],
    skip_g: usize,
    skip_axis: u8,
    wall_mask: Mask256,
    base_shapes: &[Mask256],
    groups: &[GroupSpec],
    multi_step: bool,
    out: &mut Vec<(Vec<u8>, PlanMove)>,
) {
    out.clear();
    let n = anc.len();
    let mut cur = vec![Mask256::default(); n];
    let mut total_occ = Mask256::default();
    for i in 0..n {
        let m = base_shapes[i].shl(anc[i] as u32);
        cur[i] = m;
        total_occ = total_occ.or(m);
    }
    for (g_idx, grp) in groups.iter().enumerate() {
        let mut group_occ = Mask256::default();
        for &bid in &grp.ids {
            group_occ = group_occ.or(cur[bid]);
        }
        let blocked = wall_mask.or(total_occ.xor(group_occ));
        for (ld_idx, act) in grp.actions.iter().enumerate() {
            if act.is_tap || (g_idx == skip_g && skip_axis != 0 && act.axis == skip_axis) {
                continue;
            }
            let mut sim = cur.clone();
            let mut s_cnt = 0u32;
            loop {
                let mut col = false;
                for &(bid, delta) in &act.deltas {
                    if !sim[bid].shift_signed(delta).and(blocked).is_zero() {
                        col = true;
                        break;
                    }
                }
                if col {
                    break;
                }
                for &(bid, delta) in &act.deltas {
                    sim[bid] = sim[bid].shift_signed(delta);
                }
                s_cnt += 1;
                let mut nxt_anc = anc.to_vec();
                for &(bid, _) in &act.deltas {
                    nxt_anc[bid] = sim[bid].lowest_bit_idx() as u8;
                }
                out.push((nxt_anc, PlanMove { g_idx, ld_idx, steps: s_cnt }));
                if !multi_step {
                    break;
                }
            }
        }
    }
}

fn bdir_shortcut_window(
    start_anc: Vec<u8>,
    goal_anc: Vec<u8>,
    cur_window_len: usize,
    wall_mask: Mask256,
    base_shapes: &[Mask256],
    groups: &[GroupSpec],
    inv_acts: &[Vec<usize>],
    multi_step: bool,
    node_budget: usize,
) -> Option<Vec<PlanMove>> {
    if cur_window_len <= 1 {
        return None;
    }
    if start_anc == goal_anc {
        return Some(Vec::new());
    }
    struct Node {
        anc: Vec<u8>,
        parent: usize,
        mv: PlanMove,
    }
    let dummy = PlanMove { g_idx: usize::MAX, ld_idx: 0, steps: 0 };
    let mut f_nodes = vec![Node { anc: start_anc.clone(), parent: usize::MAX, mv: dummy }];
    let mut b_nodes = vec![Node { anc: goal_anc.clone(), parent: usize::MAX, mv: dummy }];
    let mut f_map: HashMap<Vec<u8>, usize> = HashMap::with_capacity(1024);
    let mut b_map: HashMap<Vec<u8>, usize> = HashMap::with_capacity(1024);
    f_map.insert(start_anc, 0);
    b_map.insert(goal_anc, 0);

    let mut f_front = vec![0usize];
    let mut b_front = vec![0usize];
    let mut df = 0usize;
    let mut db = 0usize;
    let mut exp_buf: Vec<(Vec<u8>, PlanMove)> = Vec::with_capacity(128);

    while df + db + 1 < cur_window_len
        && !f_front.is_empty()
        && !b_front.is_empty()
        && f_nodes.len() + b_nodes.len() < node_budget
    {
        let expand_fwd = f_front.len() <= b_front.len();
        if expand_fwd {
            let mut nxt_front = Vec::new();
            for &nid in &f_front {
                if f_nodes.len() + b_nodes.len() >= node_budget {
                    break;
                }
                let (skip_g, skip_axis) = if multi_step && f_nodes[nid].parent != usize::MAX {
                    let pm = f_nodes[nid].mv;
                    (pm.g_idx, groups[pm.g_idx].actions[pm.ld_idx].axis)
                } else {
                    (usize::MAX, 0)
                };
                let anc_clone = f_nodes[nid].anc.clone();
                expand_raw_moves(
                    &anc_clone,
                    skip_g,
                    skip_axis,
                    wall_mask,
                    base_shapes,
                    groups,
                    multi_step,
                    &mut exp_buf,
                );
                for (nanc, mv) in exp_buf.drain(..) {
                    if let Some(&bid) = b_map.get(&nanc) {
                        // Reconstruct forward + reversed backward
                        let mut path = Vec::with_capacity(df + db + 1);
                        let mut c = nid;
                        while f_nodes[c].parent != usize::MAX {
                            path.push(f_nodes[c].mv);
                            c = f_nodes[c].parent;
                        }
                        path.reverse();
                        path.push(mv);
                        let mut bc = bid;
                        while b_nodes[bc].parent != usize::MAX {
                            let bmv = b_nodes[bc].mv;
                            path.push(PlanMove {
                                g_idx: bmv.g_idx,
                                ld_idx: inv_acts[bmv.g_idx][bmv.ld_idx],
                                steps: bmv.steps,
                            });
                            bc = b_nodes[bc].parent;
                        }
                        if path.len() < cur_window_len {
                            return Some(path);
                        }
                    }
                    if !f_map.contains_key(&nanc) {
                        let new_id = f_nodes.len();
                        f_map.insert(nanc.clone(), new_id);
                        f_nodes.push(Node { anc: nanc, parent: nid, mv });
                        nxt_front.push(new_id);
                    }
                }
            }
            f_front = nxt_front;
            df += 1;
        } else {
            let mut nxt_front = Vec::new();
            for &nid in &b_front {
                if f_nodes.len() + b_nodes.len() >= node_budget {
                    break;
                }
                let (skip_g, skip_axis) = if multi_step && b_nodes[nid].parent != usize::MAX {
                    let pm = b_nodes[nid].mv;
                    (pm.g_idx, groups[pm.g_idx].actions[pm.ld_idx].axis)
                } else {
                    (usize::MAX, 0)
                };
                let anc_clone = b_nodes[nid].anc.clone();
                expand_raw_moves(
                    &anc_clone,
                    skip_g,
                    skip_axis,
                    wall_mask,
                    base_shapes,
                    groups,
                    multi_step,
                    &mut exp_buf,
                );
                for (nanc, mv) in exp_buf.drain(..) {
                    if let Some(&fid) = f_map.get(&nanc) {
                        let mut path = Vec::with_capacity(df + db + 1);
                        let mut c = fid;
                        while f_nodes[c].parent != usize::MAX {
                            path.push(f_nodes[c].mv);
                            c = f_nodes[c].parent;
                        }
                        path.reverse();
                        path.push(PlanMove {
                            g_idx: mv.g_idx,
                            ld_idx: inv_acts[mv.g_idx][mv.ld_idx],
                            steps: mv.steps,
                        });
                        let mut bc = nid;
                        while b_nodes[bc].parent != usize::MAX {
                            let bmv = b_nodes[bc].mv;
                            path.push(PlanMove {
                                g_idx: bmv.g_idx,
                                ld_idx: inv_acts[bmv.g_idx][bmv.ld_idx],
                                steps: bmv.steps,
                            });
                            bc = b_nodes[bc].parent;
                        }
                        if path.len() < cur_window_len {
                            return Some(path);
                        }
                    }
                    if !b_map.contains_key(&nanc) {
                        let new_id = b_nodes.len();
                        b_map.insert(nanc.clone(), new_id);
                        b_nodes.push(Node { anc: nanc, parent: nid, mv });
                        nxt_front.push(new_id);
                    }
                }
            }
            b_front = nxt_front;
            db += 1;
        }
    }
    None
}

fn compact_plan_passes(
    init_masks: &[Mask256],
    plan: &mut Vec<PlanMove>,
    wall_mask: Mask256,
    groups: &[GroupSpec],
    t_id: usize,
    target_mask: Mask256,
    multi_step: bool,
) {
    let mut improved = true;
    while improved {
        improved = false;
        for k in (0..plan.len()).rev() {
            let mut cand = plan.clone();
            cand.remove(k);
            if replay_plan(init_masks, &cand, wall_mask, groups, t_id, target_mask).is_some() {
                *plan = cand;
                improved = true;
                break;
            }
        }
        if improved {
            continue;
        }
        if multi_step {
            'merge: for i in 0..plan.len() {
                let g = plan[i].g_idx;
                let grp = &groups[g];
                if grp.is_ice {
                    continue;
                }
                let ax_i = grp.actions[plan[i].ld_idx].axis;
                if ax_i == 0 {
                    continue;
                }
                let d_i = grp.actions[plan[i].ld_idx].deltas[0].1;
                let s_i = if d_i > 0 { plan[i].steps as i32 } else { -(plan[i].steps as i32) };

                for j in (i + 1)..plan.len() {
                    if plan[j].g_idx != g {
                        continue;
                    }
                    if grp.actions[plan[j].ld_idx].axis != ax_i {
                        continue;
                    }
                    let d_j = grp.actions[plan[j].ld_idx].deltas[0].1;
                    let s_j = if d_j > 0 { plan[j].steps as i32 } else { -(plan[j].steps as i32) };
                    let net = s_i + s_j;

                    let merged_mv: Option<PlanMove> = if net == 0 {
                        None
                    } else {
                        let want_pos = net > 0;
                        let target_ld = grp.actions.iter().position(|a| {
                            !a.is_tap && a.axis == ax_i && (a.deltas[0].1 > 0) == want_pos
                        });
                        match target_ld {
                            Some(ld) => Some(PlanMove { g_idx: g, ld_idx: ld, steps: net.unsigned_abs() }),
                            None => continue,
                        }
                    };

                    let mut cand1 = plan.clone();
                    cand1.remove(j);
                    if let Some(m) = merged_mv {
                        cand1[i] = m;
                    } else {
                        cand1.remove(i);
                    }
                    if replay_plan(init_masks, &cand1, wall_mask, groups, t_id, target_mask).is_some() {
                        *plan = cand1;
                        improved = true;
                        break 'merge;
                    }

                    if let Some(m) = merged_mv {
                        let mut cand2 = plan.clone();
                        cand2[j] = m;
                        cand2.remove(i);
                        if replay_plan(init_masks, &cand2, wall_mask, groups, t_id, target_mask).is_some() {
                            *plan = cand2;
                            improved = true;
                            break 'merge;
                        }
                    }
                }
            }
        }
    }
}

fn extract_and_compact_plan(
    init_masks: &[Mask256],
    steps: &[(u32, u32)],
    table: &StateTable,
    wall_mask: Mask256,
    base_shapes: &[Mask256],
    groups: &[GroupSpec],
    canon_classes: &[Vec<usize>],
    t_id: usize,
    target_mask: Mask256,
    multi_step: bool,
) -> Option<Vec<(u32, Vec<Mask256>)>> {
    let n_blocks = init_masks.len();
    let mut cur = init_masks.to_vec();
    let mut cand_ck = vec![0u8; n_blocks];
    let mut plan: Vec<PlanMove> = Vec::with_capacity(steps.len());

    // Recover concrete non-permuted moves from canonical trajectory
    for &(sid, _mcode) in steps {
        let target_ck = table.get_anchors(sid);
        let mut found: Option<(PlanMove, Vec<Mask256>)> = None;
        let mut total_occ = Mask256::default();
        for &m in &cur {
            total_occ = total_occ.or(m);
        }

        'outer: for (g_idx, grp) in groups.iter().enumerate() {
            let mut group_occ = Mask256::default();
            for &bid in &grp.ids {
                group_occ = group_occ.or(cur[bid]);
            }
            let blocked = wall_mask.or(total_occ.xor(group_occ));
            for (ld_idx, act) in grp.actions.iter().enumerate() {
                if act.is_tap {
                    continue;
                }
                let mut sim = cur.clone();
                let mut s_cnt = 0u32;
                loop {
                    let mut col = false;
                    for &(bid, delta) in &act.deltas {
                        if !sim[bid].shift_signed(delta).and(blocked).is_zero() {
                            col = true;
                            break;
                        }
                    }
                    if col {
                        break;
                    }
                    for &(bid, delta) in &act.deltas {
                        sim[bid] = sim[bid].shift_signed(delta);
                    }
                    s_cnt += 1;
                    if !grp.is_ice {
                        canonicalize_masks_to_anchors(&sim, &mut cand_ck, canon_classes);
                        if cand_ck.as_slice() == target_ck {
                            found = Some((PlanMove { g_idx, ld_idx, steps: s_cnt }, sim));
                            break 'outer;
                        }
                        if !multi_step {
                            break;
                        }
                    }
                }
                if grp.is_ice && s_cnt > 0 {
                    canonicalize_masks_to_anchors(&sim, &mut cand_ck, canon_classes);
                    if cand_ck.as_slice() == target_ck {
                        found = Some((PlanMove { g_idx, ld_idx, steps: s_cnt }, sim));
                        break 'outer;
                    }
                }
            }
        }
        let (mv, next_cur) = found?;
        plan.push(mv);
        cur = next_cur;
    }

    compact_plan_passes(init_masks, &mut plan, wall_mask, groups, t_id, target_mask, multi_step);

    // Sliding-window bidirectional BFS shortcutting (Large Neighborhood Search)
    if let Some(inv_acts) = build_inverse_actions(groups) {
        let mut lns_improved = true;
        while lns_improved {
            lns_improved = false;
            let states_full = match replay_plan(init_masks, &plan, wall_mask, groups, t_id, target_mask) {
                Some(s) => s,
                None => break,
            };
            let mut ancs: Vec<Vec<u8>> = Vec::with_capacity(plan.len() + 1);
            ancs.push(anchors_from_masks(init_masks));
            for (_, mvec) in &states_full {
                ancs.push(anchors_from_masks(mvec));
            }
            let plen = plan.len();
            let max_w = plen.min(6);
            'win: for w in (3..=max_w).rev() {
                for i in 0..=(plen - w) {
                    let j = i + w;
                    if let Some(short) = bdir_shortcut_window(
                        ancs[i].clone(),
                        ancs[j].clone(),
                        w,
                        wall_mask,
                        base_shapes,
                        groups,
                        &inv_acts,
                        multi_step,
                        4_000,
                    ) {
                        let mut new_plan = Vec::with_capacity(plen - w + short.len());
                        new_plan.extend_from_slice(&plan[..i]);
                        new_plan.extend_from_slice(&short);
                        new_plan.extend_from_slice(&plan[j..]);
                        if replay_plan(init_masks, &new_plan, wall_mask, groups, t_id, target_mask).is_some() {
                            plan = new_plan;
                            compact_plan_passes(init_masks, &mut plan, wall_mask, groups, t_id, target_mask, multi_step);
                            lns_improved = true;
                            break 'win;
                        }
                    }
                }
            }
        }
    }

    replay_plan(init_masks, &plan, wall_mask, groups, t_id, target_mask)
}

#[inline(always)]
fn prev_skip_info(
    sid: usize,
    mcode: u32,
    multi_step: bool,
    portals_empty: bool,
    groups: &[GroupSpec],
) -> (usize, u8) {
    if sid == 0 || !multi_step || !portals_empty {
        return (usize::MAX, 0);
    }
    let prev_g = (mcode >> 16) as usize;
    let prev_ld = ((mcode >> 4) & 0xFFF) as usize;
    if prev_g < groups.len() && !groups[prev_g].is_ice && prev_ld < groups[prev_g].actions.len() {
        (prev_g, groups[prev_g].actions[prev_ld].axis)
    } else {
        (usize::MAX, 0)
    }
}

fn main() {
    let stdin = io::stdin();
    let mut lines = stdin.lock().lines();
    let next_line = |ls: &mut io::Lines<io::StdinLock>| -> Vec<String> {
        ls.next()
            .expect("eof")
            .expect("io")
            .split_whitespace()
            .map(|s| s.to_string())
            .collect()
    };

    let hdr = next_line(&mut lines);
    let n_blocks: usize = hdr[0].parse().unwrap();
    let t_id: usize = hdr[1].parse().unwrap();
    let search_mode = hdr[2].clone();
    let glitches_allowed = hdr[3] == "1";
    let multi_step = hdr.get(4).map(|s| s == "1").unwrap_or(true);

    let masks_line = next_line(&mut lines);
    let wall_mask = Mask256::from_hex(&masks_line[0]);
    let board_mask = Mask256::from_hex(&masks_line[1]);
    let target_mask = Mask256::from_hex(&masks_line[2]);

    let init_line = next_line(&mut lines);
    let init_masks: Vec<Mask256> = init_line.iter().map(|s| Mask256::from_hex(s)).collect();

    let n_portals: usize = next_line(&mut lines)[0].parse().unwrap();
    let mut portals = Vec::with_capacity(n_portals);
    for _ in 0..n_portals {
        let p = next_line(&mut lines);
        portals.push((Mask256::from_hex(&p[0]), Mask256::from_hex(&p[1])));
    }

    let n_groups: usize = next_line(&mut lines)[0].parse().unwrap();
    let mut groups = Vec::with_capacity(n_groups);
    for _ in 0..n_groups {
        let g = next_line(&mut lines);
        let is_ice = g[0] == "1";
        let n_ids: usize = g[1].parse().unwrap();
        let ids: Vec<usize> = g[2..2 + n_ids].iter().map(|s| s.parse().unwrap()).collect();
        let n_acts: usize = next_line(&mut lines)[0].parse().unwrap();
        let mut actions = Vec::with_capacity(n_acts);
        for _ in 0..n_acts {
            let a = next_line(&mut lines);
            if a[0] == "T" {
                actions.push(Action {
                    is_tap: true,
                    axis: 0,
                    deltas: Vec::new(),
                });
            } else {
                let k: usize = a[1].parse().unwrap();
                let mut deltas = Vec::with_capacity(k);
                for j in 0..k {
                    let bid: usize = a[2 + 2 * j].parse().unwrap();
                    let d: i32 = a[3 + 2 * j].parse().unwrap();
                    deltas.push((bid, d));
                }
                let axis = if deltas.is_empty() {
                    0
                } else if deltas.iter().all(|&(_, d)| d.abs() == 1) {
                    1
                } else if deltas.iter().all(|&(_, d)| d.abs() > 1) {
                    2
                } else {
                    0
                };
                actions.push(Action {
                    is_tap: false,
                    axis,
                    deltas,
                });
            }
        }
        groups.push(GroupSpec {
            ids,
            is_ice,
            actions,
        });
    }

    let n_classes: usize = next_line(&mut lines)[0].parse().unwrap();
    let mut canon_classes = Vec::with_capacity(n_classes);
    let mut t_canon_idx = 0usize;
    let mut pos = 0usize;
    for _ in 0..n_classes {
        let c = next_line(&mut lines);
        let k: usize = c[0].parse().unwrap();
        let cls: Vec<usize> = c[1..1 + k].iter().map(|s| s.parse().unwrap()).collect();
        if k == 1 && cls[0] == t_id {
            t_canon_idx = pos;
        }
        pos += k;
        canon_classes.push(cls);
    }

    let mut dist_map = [u32::MAX; 256];
    let dline = next_line(&mut lines);
    let n_dist: usize = dline[0].parse().unwrap();
    for i in 0..n_dist {
        let idx: usize = dline[1 + 2 * i].parse().unwrap();
        let val: u32 = dline[2 + 2 * i].parse().unwrap();
        if idx < 256 {
            dist_map[idx] = val;
        }
    }

    let base_shapes: Vec<Mask256> = init_masks
        .iter()
        .map(|&m| m.shr(m.lowest_bit_idx() as u32))
        .collect();
    let target_anchor_u8: u8 = target_mask.lowest_bit_idx() as u8;

    let heur_ctx = HeurCtx::build(
        n_blocks,
        t_id,
        t_canon_idx,
        target_anchor_u8,
        wall_mask,
        board_mask,
        &base_shapes,
        &groups,
        &portals,
    );
    let prune_dead_t = portals.is_empty() && groups[heur_ctx.t_group].ids.len() == 1 && n_dist > 0;
    let use_pending = glitches_allowed && !portals.is_empty();

    let mut table = StateTable::new(n_blocks, use_pending);
    let mut init_canon = vec![0u8; n_blocks];
    canonicalize_masks_to_anchors(&init_masks, &mut init_canon, &canon_classes);
    let (init_sid, _) = table.insert_or_get(&init_canon, u16::MAX, u32::MAX, 0);

    let mut solved_sid: Option<u32> = None;
    let mut last_report = Instant::now();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    if search_mode == "astar" || search_mode == "wastar" || search_mode == "greedy" {
        let is_greedy = search_mode == "greedy";
        let is_astar = search_mode == "astar";
        let mut g_scores = vec![u32::MAX; 1];
        g_scores[0] = 0;
        let mut h_scratch = HeurScratch::new(n_blocks);
        let h0 = if is_astar {
            heur_ctx.h_admissible(&init_canon, &dist_map, &canon_classes, &mut h_scratch)
        } else {
            heur_ctx.h_guided(&init_canon, &dist_map, &canon_classes, &mut h_scratch)
        };
        // Priority tuple: (f, heur, u32::MAX - g, sid) -> smallest f, then smallest h, then largest g
        let mut heap: BinaryHeap<Reverse<(u32, u32, u32, u32)>> = BinaryHeap::new();
        let tie_g0 = if is_greedy { 0 } else { u32::MAX };
        heap.push(Reverse((h0, h0, tie_g0, init_sid)));
        let mut buf = ExpandBuf::new(n_blocks);

        while let Some(Reverse((_, _, tie_g, cur_sid))) = heap.pop() {
            let cur_g = if is_greedy { tie_g } else { u32::MAX - tie_g };
            if cur_g > g_scores[cur_sid as usize] {
                continue;
            }
            let cur_pend = table.get_pending(cur_sid as usize);
            {
                let ck = table.get_anchors(cur_sid);
                if cur_pend == u16::MAX && ck[t_canon_idx] == target_anchor_u8 {
                    solved_sid = Some(cur_sid);
                    break;
                }
            }

            if last_report.elapsed().as_millis() >= 500 {
                last_report = Instant::now();
                let _ = writeln!(out, "PROG {} {}", table.len(), cur_g);
                let _ = out.flush();
            }

            buf.out_anchors.clear();
            buf.out_meta.clear();
            let (skip_g, skip_axis) = prev_skip_info(
                cur_sid as usize,
                table.move_code[cur_sid as usize],
                multi_step,
                portals.is_empty(),
                &groups,
            );
            {
                let ck = table.get_anchors(cur_sid);
                expand_state_into(
                    ck,
                    cur_sid,
                    cur_pend,
                    skip_g,
                    skip_axis,
                    t_canon_idx,
                    prune_dead_t,
                    &dist_map,
                    wall_mask,
                    board_mask,
                    &base_shapes,
                    &portals,
                    &groups,
                    &canon_classes,
                    glitches_allowed,
                    multi_step,
                    &mut buf,
                );
            }

            let nxt_g = cur_g + 1;
            for (idx, &(h, _, mcode, pend_val)) in buf.out_meta.iter().enumerate() {
                let cand = &buf.out_anchors[idx * n_blocks..(idx + 1) * n_blocks];
                let (nsid, is_new) = table.insert_with_hash(cand, pend_val, h, cur_sid, mcode);
                if is_new {
                    g_scores.push(nxt_g);
                } else if nxt_g < g_scores[nsid as usize] {
                    g_scores[nsid as usize] = nxt_g;
                    table.parent[nsid as usize] = cur_sid;
                    table.move_code[nsid as usize] = mcode;
                } else {
                    continue;
                }
                let heur = if is_astar {
                    heur_ctx.h_admissible(cand, &dist_map, &canon_classes, &mut h_scratch)
                } else {
                    heur_ctx.h_guided(cand, &dist_map, &canon_classes, &mut h_scratch)
                };
                let f = if is_greedy {
                    heur
                } else if is_astar {
                    nxt_g.saturating_add(heur)
                } else {
                    // Weighted A*: strong guidance with g-cost to prefer shorter routes
                    nxt_g.saturating_mul(3).saturating_add(heur.saturating_mul(2))
                };
                let tie_g = if is_greedy { nxt_g } else { u32::MAX - nxt_g };
                heap.push(Reverse((f, heur, tie_g, nsid)));
            }
        }
    } else {
        // Multi-core level-synchronous parallel BFS
        let n_threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
            .min(16);
        let mut level_start: usize = 0;
        let mut level_end: usize = 1;
        let mut cur_depth: u32 = 0;
        let mut seq_buf = ExpandBuf::new(n_blocks);
        let portals_empty = portals.is_empty();

        while level_start < level_end {
            for sid in level_start..level_end {
                if table.get_pending(sid) == u16::MAX
                    && table.get_anchors(sid as u32)[t_canon_idx] == target_anchor_u8
                {
                    solved_sid = Some(sid as u32);
                    break;
                }
            }
            if solved_sid.is_some() {
                break;
            }

            let mut batch_start = level_start;
            while batch_start < level_end {
                let batch_end = (batch_start + 16384).min(level_end);
                if last_report.elapsed().as_millis() >= 500 {
                    last_report = Instant::now();
                    let _ = writeln!(out, "PROG {} {}", table.len(), cur_depth);
                    let _ = out.flush();
                }

                let batch_len = batch_end - batch_start;
                if n_threads <= 1 || batch_len < 64 {
                    seq_buf.out_anchors.clear();
                    seq_buf.out_meta.clear();
                    for sid in batch_start..batch_end {
                        let ck = table.get_anchors(sid as u32);
                        let pend = table.get_pending(sid);
                        let (skip_g, skip_axis) = prev_skip_info(
                            sid,
                            table.move_code[sid],
                            multi_step,
                            portals_empty,
                            &groups,
                        );
                        expand_state_into(
                            ck,
                            sid as u32,
                            pend,
                            skip_g,
                            skip_axis,
                            t_canon_idx,
                            prune_dead_t,
                            &dist_map,
                            wall_mask,
                            board_mask,
                            &base_shapes,
                            &portals,
                            &groups,
                            &canon_classes,
                            glitches_allowed,
                            multi_step,
                            &mut seq_buf,
                        );
                    }
                    for (idx, &(h, par_sid, mcode, pend_val)) in seq_buf.out_meta.iter().enumerate() {
                        let cand = &seq_buf.out_anchors[idx * n_blocks..(idx + 1) * n_blocks];
                        table.insert_with_hash(cand, pend_val, h, par_sid, mcode);
                    }
                } else {
                    let workers = n_threads.min(batch_len / 16).max(1);
                    let chunk = (batch_len + workers - 1) / workers;
                    let table_ref = &table;
                    let shapes_ref = &base_shapes;
                    let portals_ref = &portals;
                    let groups_ref = &groups;
                    let classes_ref = &canon_classes;
                    let dist_ref = &dist_map;

                    let worker_outputs: Vec<ExpandBuf> = std::thread::scope(|s| {
                        let mut handles = Vec::with_capacity(workers);
                        for w in 0..workers {
                            let ws = batch_start + w * chunk;
                            let we = (ws + chunk).min(batch_end);
                            if ws >= we {
                                continue;
                            }
                            handles.push(s.spawn(move || {
                                let mut wbuf = ExpandBuf::new(n_blocks);
                                for sid in ws..we {
                                    let ck = table_ref.get_anchors(sid as u32);
                                    let pend = table_ref.get_pending(sid);
                                    let (skip_g, skip_axis) = prev_skip_info(
                                        sid,
                                        table_ref.move_code[sid],
                                        multi_step,
                                        portals_empty,
                                        groups_ref,
                                    );
                                    expand_state_into(
                                        ck,
                                        sid as u32,
                                        pend,
                                        skip_g,
                                        skip_axis,
                                        t_canon_idx,
                                        prune_dead_t,
                                        dist_ref,
                                        wall_mask,
                                        board_mask,
                                        shapes_ref,
                                        portals_ref,
                                        groups_ref,
                                        classes_ref,
                                        glitches_allowed,
                                        multi_step,
                                        &mut wbuf,
                                    );
                                }
                                wbuf
                            }));
                        }
                        handles.into_iter().map(|h| h.join().unwrap()).collect()
                    });

                    for wbuf in &worker_outputs {
                        for (idx, &(h, par_sid, mcode, pend_val)) in wbuf.out_meta.iter().enumerate() {
                            let cand = &wbuf.out_anchors[idx * n_blocks..(idx + 1) * n_blocks];
                            table.insert_with_hash(cand, pend_val, h, par_sid, mcode);
                        }
                    }
                }
                batch_start = batch_end;
            }

            level_start = level_end;
            level_end = table.len();
            cur_depth += 1;
        }
    }

    if let Some(end_sid) = solved_sid {
        let mut steps: Vec<(u32, u32)> = Vec::new();
        let mut cur = end_sid;
        while table.parent[cur as usize] != u32::MAX {
            steps.push((cur, table.move_code[cur as usize]));
            cur = table.parent[cur as usize];
        }
        steps.reverse();
        if (search_mode == "wastar" || search_mode == "greedy")
            && portals.is_empty()
            && !glitches_allowed
            && steps.len() > 1
        {
            if let Some(compacted) = extract_and_compact_plan(
                &init_masks,
                &steps,
                &table,
                wall_mask,
                &base_shapes,
                &groups,
                &canon_classes,
                t_id,
                target_mask,
                multi_step,
            ) {
                let _ = writeln!(out, "SOL {} {}", compacted.len(), table.len());
                for (mcode, raw) in compacted {
                    let hexes: Vec<String> = raw.iter().map(|m| m.to_hex()).collect();
                    let _ = writeln!(out, "{} {}", mcode, hexes.join(" "));
                }
                let _ = out.flush();
                return;
            }
        }
        let _ = writeln!(out, "SOL {} {}", steps.len(), table.len());
        let mut raw = vec![Mask256::default(); n_blocks];
        for (sid, mcode) in steps {
            uncanonicalize_anchors_to_masks(table.get_anchors(sid), &mut raw, &base_shapes, &canon_classes);
            let hexes: Vec<String> = raw.iter().map(|m| m.to_hex()).collect();
            let _ = writeln!(out, "{} {}", mcode, hexes.join(" "));
        }
    } else {
        let _ = writeln!(out, "FAIL {}", table.len());
    }
    let _ = out.flush();
}
