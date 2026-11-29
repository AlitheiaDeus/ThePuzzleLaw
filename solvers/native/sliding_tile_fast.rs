// Fast zero-dependency IDA* solver for Sliding Tile (N-Puzzle) up to 25 tiles (5x5).
// Uses incremental Manhattan distance + row/column Linear Conflict pruning.
// Compile: rustc -O sliding_tile_fast.rs -o sliding_tile_fast.exe

use std::io::{self, Read};

const MAX_CELLS: usize = 25;
const MAX_DEPTH: usize = 160;
const INF: i32 = 1_000_000_000;

struct Solver {
    rows: usize,
    cols: usize,
    n: usize,
    board: [u8; MAX_CELLS],
    goal_r: [usize; MAX_CELLS],
    goal_c: [usize; MAX_CELLS],
    row_lc: [i32; 5],
    col_lc: [i32; 5],
    nodes: u64,
    path: [u8; MAX_DEPTH],
    path_len: usize,
}

impl Solver {
    fn new(rows: usize, cols: usize, init: &[u8]) -> Self {
        let n = rows * cols;
        let mut board = [0u8; MAX_CELLS];
        board[..n].copy_from_slice(&init[..n]);

        let mut goal_r = [0usize; MAX_CELLS];
        let mut goal_c = [0usize; MAX_CELLS];
        for v in 1..n {
            let g = v - 1;
            goal_r[v] = g / cols;
            goal_c[v] = g % cols;
        }

        let mut s = Self {
            rows,
            cols,
            n,
            board,
            goal_r,
            goal_c,
            row_lc: [0; 5],
            col_lc: [0; 5],
            nodes: 0,
            path: [0; MAX_DEPTH],
            path_len: 0,
        };
        for r in 0..rows {
            s.row_lc[r] = s.compute_row_lc(r);
        }
        for c in 0..cols {
            s.col_lc[c] = s.compute_col_lc(c);
        }
        s
    }

    #[inline]
    fn compute_row_lc(&self, r: usize) -> i32 {
        let base = r * self.cols;
        let mut cols_arr = [0usize; 5];
        let mut len = 0usize;
        for c in 0..self.cols {
            let v = self.board[base + c] as usize;
            if v != 0 && self.goal_r[v] == r {
                cols_arr[len] = self.goal_c[v];
                len += 1;
            }
        }
        if len < 2 {
            return 0;
        }
        let mut conflicts = 0i32;
        for i in 0..len {
            for j in (i + 1)..len {
                if cols_arr[i] > cols_arr[j] {
                    conflicts += 2;
                }
            }
        }
        conflicts
    }

    #[inline]
    fn compute_col_lc(&self, c: usize) -> i32 {
        let mut rows_arr = [0usize; 5];
        let mut len = 0usize;
        for r in 0..self.rows {
            let v = self.board[r * self.cols + c] as usize;
            if v != 0 && self.goal_c[v] == c {
                rows_arr[len] = self.goal_r[v];
                len += 1;
            }
        }
        if len < 2 {
            return 0;
        }
        let mut conflicts = 0i32;
        for i in 0..len {
            for j in (i + 1)..len {
                if rows_arr[i] > rows_arr[j] {
                    conflicts += 2;
                }
            }
        }
        conflicts
    }

    fn initial_manhattan(&self) -> i32 {
        let mut md = 0i32;
        for idx in 0..self.n {
            let v = self.board[idx] as usize;
            if v != 0 {
                let r = idx / self.cols;
                let c = idx % self.cols;
                md += (r as i32 - self.goal_r[v] as i32).abs()
                    + (c as i32 - self.goal_c[v] as i32).abs();
            }
        }
        md
    }

    #[inline]
    fn total_lc(&self) -> i32 {
        let mut sum = 0i32;
        for r in 0..self.rows {
            sum += self.row_lc[r];
        }
        for c in 0..self.cols {
            sum += self.col_lc[c];
        }
        sum
    }

    fn dfs(
        &mut self,
        blank: usize,
        prev_blank: usize,
        g: i32,
        bound: i32,
        md: i32,
        lc: i32,
    ) -> i32 {
        self.nodes += 1;
        let h = md + lc;
        let f = g + h;
        if f > bound {
            return f;
        }
        if md == 0 {
            return -1; // Found!
        }

        let br = blank / self.cols;
        let bc = blank % self.cols;
        let mut min_next = INF;

        // 4 neighbors: Up, Down, Left, Right
        let dirs: [(isize, isize); 4] = [(-1, 0), (1, 0), (0, -1), (0, 1)];
        for (dr, dc) in dirs {
            let nr_i = br as isize + dr;
            let nc_i = bc as isize + dc;
            if nr_i < 0 || nr_i >= self.rows as isize || nc_i < 0 || nc_i >= self.cols as isize {
                continue;
            }
            let nr = nr_i as usize;
            let nc = nc_i as usize;
            let n_idx = nr * self.cols + nc;
            if n_idx == prev_blank {
                continue;
            }

            let tile = self.board[n_idx];
            let tv = tile as usize;
            let gr = self.goal_r[tv] as i32;
            let gc = self.goal_c[tv] as i32;

            let old_md = (nr as i32 - gr).abs() + (nc as i32 - gc).abs();
            let new_md_tile = (br as i32 - gr).abs() + (bc as i32 - gc).abs();
            let next_md = md - old_md + new_md_tile;

            // Swap blank and tile
            self.board[blank] = tile;
            self.board[n_idx] = 0;

            let next_lc;
            let saved_a;
            let saved_b;
            if dr != 0 {
                // Vertical move: only row br and row nr can change row linear conflicts
                saved_a = self.row_lc[br];
                saved_b = self.row_lc[nr];
                let new_a = self.compute_row_lc(br);
                let new_b = self.compute_row_lc(nr);
                self.row_lc[br] = new_a;
                self.row_lc[nr] = new_b;
                next_lc = lc - saved_a - saved_b + new_a + new_b;
            } else {
                // Horizontal move: only col bc and col nc can change col linear conflicts
                saved_a = self.col_lc[bc];
                saved_b = self.col_lc[nc];
                let new_a = self.compute_col_lc(bc);
                let new_b = self.compute_col_lc(nc);
                self.col_lc[bc] = new_a;
                self.col_lc[nc] = new_b;
                next_lc = lc - saved_a - saved_b + new_a + new_b;
            }

            self.path[self.path_len] = tile;
            self.path_len += 1;

            let res = self.dfs(n_idx, blank, g + 1, bound, next_md, next_lc);
            if res == -1 {
                return -1;
            }
            if res < min_next {
                min_next = res;
            }

            // Undo move & restore LC
            self.path_len -= 1;
            if dr != 0 {
                self.row_lc[br] = saved_a;
                self.row_lc[nr] = saved_b;
            } else {
                self.col_lc[bc] = saved_a;
                self.col_lc[nc] = saved_b;
            }
            self.board[n_idx] = tile;
            self.board[blank] = 0;
        }

        min_next
    }

    fn solve(&mut self) -> bool {
        let mut blank = 0usize;
        for i in 0..self.n {
            if self.board[i] == 0 {
                blank = i;
                break;
            }
        }
        let md = self.initial_manhattan();
        let lc = self.total_lc();
        let mut bound = md + lc;
        while bound < MAX_DEPTH as i32 {
            let res = self.dfs(blank, usize::MAX, 0, bound, md, lc);
            if res == -1 {
                return true;
            }
            if res >= INF {
                return false;
            }
            bound = res;
        }
        false
    }
}

fn main() {
    let mut input = String::new();
    if io::stdin().read_to_string(&mut input).is_err() {
        println!("FAIL");
        return;
    }
    let mut nums = input
        .split_whitespace()
        .filter_map(|s| s.parse::<usize>().ok());

    let (rows, cols) = match (nums.next(), nums.next()) {
        (Some(r), Some(c)) if r >= 2 && c >= 2 && r <= 5 && c <= 5 && r * c <= MAX_CELLS => (r, c),
        _ => {
            println!("FAIL");
            return;
        }
    };

    let n = rows * cols;
    let mut board = [0u8; MAX_CELLS];
    for i in 0..n {
        match nums.next() {
            Some(v) if v < n => board[i] = v as u8,
            _ => {
                println!("FAIL");
                return;
            }
        }
    }

    let mut solver = Solver::new(rows, cols, &board);
    if solver.solve() {
        println!("OK {} {}", solver.nodes, solver.path_len);
        let moves: Vec<String> = solver.path[..solver.path_len]
            .iter()
            .map(|t| t.to_string())
            .collect();
        println!("{}", moves.join(" "));
    } else {
        println!("FAIL");
    }
}
