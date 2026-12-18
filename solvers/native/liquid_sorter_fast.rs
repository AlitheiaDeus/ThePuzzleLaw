// Fast zero-dependency A* solver for Liquid Sorter with variable capacities & symmetry pruning.
// Compile: rustc -O liquid_sorter_fast.rs -o liquid_sorter_fast.exe

use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::io::{self, Read};

struct Node {
    parent: Option<usize>,
    src: usize,
    dst: usize,
    amt: usize,
    g: u32,
    tubes: Vec<Vec<u8>>,
}

fn heuristic(tubes: &[Vec<u8>]) -> u32 {
    let mut transitions = 0u32;
    for t in tubes {
        for k in 1..t.len() {
            if t[k] != t[k - 1] {
                transitions += 1;
            }
        }
    }
    transitions
}

fn is_solved(
    tubes: &[Vec<u8>],
    caps: &[usize],
    allow_split: bool,
    total_counts: &[usize],
) -> bool {
    let mut seen_colors = vec![false; total_counts.len()];
    for (idx, t) in tubes.iter().enumerate() {
        if t.is_empty() {
            continue;
        }
        let c0 = t[0];
        if t.iter().any(|&c| c != c0) {
            return false;
        }
        if allow_split {
            if t.len() != caps[idx] {
                return false;
            }
        } else {
            if t.len() != total_counts[c0 as usize] || t.len() != caps[idx] {
                return false;
            }
            if seen_colors[c0 as usize] {
                return false;
            }
            seen_colors[c0 as usize] = true;
        }
    }
    true
}

fn normalize(tubes: &[Vec<u8>], caps: &[usize]) -> Vec<u8> {
    let mut pairs: Vec<(usize, &[u8])> = tubes
        .iter()
        .enumerate()
        .map(|(i, t)| (caps[i], t.as_slice()))
        .collect();
    pairs.sort_unstable();
    let total_len: usize = pairs.iter().map(|(_, t)| 2 + t.len()).sum();
    let mut key = Vec::with_capacity(total_len);
    for (cap, t) in pairs {
        key.push(cap as u8);
        key.push(t.len() as u8);
        key.extend_from_slice(t);
    }
    key
}

fn main() {
    let mut input = String::new();
    if io::stdin().read_to_string(&mut input).is_err() {
        println!("FAIL 0");
        return;
    }
    let mut lines = input.lines().map(|l| l.trim()).filter(|l| !l.is_empty());

    let first = match lines.next() {
        Some(l) => l,
        None => {
            println!("FAIL 0");
            return;
        }
    };
    let mut f_it = first.split_whitespace().filter_map(|s| s.parse::<usize>().ok());
    let num_tubes = match f_it.next() {
        Some(n) if n >= 2 => n,
        _ => {
            println!("FAIL 0");
            return;
        }
    };
    let allow_split = f_it.next().unwrap_or(0) != 0;

    let caps_line = match lines.next() {
        Some(l) => l,
        None => {
            println!("FAIL 0");
            return;
        }
    };
    let caps: Vec<usize> = caps_line
        .split_whitespace()
        .filter_map(|s| s.parse::<usize>().ok())
        .collect();
    if caps.len() != num_tubes {
        println!("FAIL 0");
        return;
    }

    let mut start_tubes: Vec<Vec<u8>> = Vec::with_capacity(num_tubes);
    let mut max_color = 0usize;
    for _ in 0..num_tubes {
        let line = lines.next().unwrap_or("-");
        if line == "-" {
            start_tubes.push(Vec::new());
        } else {
            let mut t = Vec::new();
            for tok in line.split_whitespace() {
                if let Ok(c) = tok.parse::<usize>() {
                    if c + 1 > max_color {
                        max_color = c + 1;
                    }
                    t.push(c as u8);
                }
            }
            start_tubes.push(t);
        }
    }

    let mut total_counts = vec![0usize; max_color.max(1)];
    for t in &start_tubes {
        for &c in t {
            total_counts[c as usize] += 1;
        }
    }

    let mut arena: Vec<Node> = Vec::new();
    let mut best_cost: HashMap<Vec<u8>, u32> = HashMap::new();
    let mut pq: BinaryHeap<Reverse<(u32, u64, usize)>> = BinaryHeap::new();

    let init_key = normalize(&start_tubes, &caps);
    best_cost.insert(init_key, 0);
    arena.push(Node {
        parent: None,
        src: 0,
        dst: 0,
        amt: 0,
        g: 0,
        tubes: start_tubes,
    });
    pq.push(Reverse((0, 0, 0)));

    let mut seq: u64 = 0;
    let mut expanded: u64 = 0;

    while let Some(Reverse((_, _, node_id))) = pq.pop() {
        let g = arena[node_id].g;
        let cur_key = normalize(&arena[node_id].tubes, &caps);
        if g > *best_cost.get(&cur_key).unwrap_or(&u32::MAX) {
            continue;
        }
        expanded += 1;

        if is_solved(&arena[node_id].tubes, &caps, allow_split, &total_counts) {
            let mut path: Vec<(usize, usize, usize)> = Vec::new();
            let mut cur = node_id;
            while let Some(p) = arena[cur].parent {
                path.push((arena[cur].src, arena[cur].dst, arena[cur].amt));
                cur = p;
            }
            path.reverse();
            println!("OK {} {}", expanded, path.len());
            for (s, d, a) in path {
                println!("{} {} {}", s, d, a);
            }
            return;
        }

        // Compute first empty tube index per capacity
        let mut first_empty: Vec<(usize, usize)> = Vec::new();
        for j in 0..num_tubes {
            if arena[node_id].tubes[j].is_empty() {
                let cj = caps[j];
                if !first_empty.iter().any(|&(cap, _)| cap == cj) {
                    first_empty.push((cj, j));
                }
            }
        }

        for i in 0..num_tubes {
            let src_len = arena[node_id].tubes[i].len();
            if src_len == 0 {
                continue;
            }
            let cap_i = caps[i];
            let top = arena[node_id].tubes[i][src_len - 1];
            let mut block = 0usize;
            for &seg in arena[node_id].tubes[i].iter().rev() {
                if seg == top {
                    block += 1;
                } else {
                    break;
                }
            }
            if !allow_split
                && src_len == cap_i
                && block == src_len
                && cap_i == total_counts[top as usize]
            {
                continue;
            }

            for j in 0..num_tubes {
                if i == j {
                    continue;
                }
                let dst_len = arena[node_id].tubes[j].len();
                let cap_j = caps[j];
                if dst_len >= cap_j {
                    continue;
                }
                let space = cap_j - dst_len;
                let is_empty = dst_len == 0;
                if is_empty {
                    let first_j = first_empty
                        .iter()
                        .find(|&&(cap, _)| cap == cap_j)
                        .map(|&(_, idx)| idx);
                    if first_j != Some(j) {
                        continue;
                    }
                } else if arena[node_id].tubes[j][dst_len - 1] != top {
                    continue;
                }

                let amt = block.min(space);
                if is_empty && amt == src_len && cap_j == cap_i {
                    continue;
                }

                let mut nxt = arena[node_id].tubes.clone();
                let new_src_len = src_len - amt;
                nxt[i].truncate(new_src_len);
                nxt[j].resize(dst_len + amt, top);

                let new_g = g + 1;
                let norm = normalize(&nxt, &caps);
                if new_g < *best_cost.get(&norm).unwrap_or(&u32::MAX) {
                    best_cost.insert(norm, new_g);
                    let prio = new_g + heuristic(&nxt);
                    seq += 1;
                    let nxt_id = arena.len();
                    arena.push(Node {
                        parent: Some(node_id),
                        src: i,
                        dst: j,
                        amt,
                        g: new_g,
                        tubes: nxt,
                    });
                    pq.push(Reverse((prio, seq, nxt_id)));
                }
            }
        }
    }

    println!("FAIL {}", expanded);
}
