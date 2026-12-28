use super::{buffer_mut, road, PACK};
use glam::DVec2;
use wasm_bindgen::prelude::*;
const W: usize = 12;
#[wasm_bindgen]
pub fn pack_index() -> usize {
    PACK
}
#[wasm_bindgen]
pub fn pack_stride() -> usize {
    W
}

fn limit(d: f64, grip: f64) -> (f64, f64) {
    let mut best = 80.0;
    let mut entry = 80.0;
    for j in 1..=24 {
        let x = j as f64 * 8.0;
        let safe = (grip / road::curve(d + x).abs().max(0.0001)).sqrt();
        let cap = (safe * safe + 14.0 * (x - 12.0).max(0.0)).sqrt();
        if cap < best {
            best = cap;
            entry = safe;
        }
    }
    (best, entry)
}

// d,l,v,finish,rank,leader seconds,ahead seconds,behind seconds,
// fractional metres, lateral velocity, previous d, grid slot
#[wasm_bindgen]
pub fn pack_step(n: usize, dt: f64, level: f64, wet: f64) {
    if !(2..=17).contains(&n) {
        return;
    }
    let b = &mut buffer_mut().data[PACK..];
    let mut next = [DVec2::ZERO; 17];
    for i in 1..n {
        let k = i * W;
        let d = b[k] as f64 + b[k + 8] as f64;
        let l = b[k + 1] as f64;
        let v = b[k + 2] as f64;
        let side = if b[k + 11] as i32 % 2 == 0 { 1.0 } else { -1.0 };
        let mut lane = side * 1.65;
        let contender = i <= 4;
        let mut cap = if contender { 66.0 } else { 56.0 }
            + level * 10.0
            + (i % 5) as f64 * 1.35
            + ((b[0] as f64 - d) * 0.065).clamp(-5.0, 9.0);
        let mut following = 100.0_f64;
        let mut nearest = 36.0;
        for j in 0..n {
            if i == j {
                continue;
            }
            let q = j * W;
            let gap = b[q] as f64 - d;
            let offset = b[q + 1] as f64 - l;
            if gap > 0.0 && gap < nearest && offset.abs() < 2.1 {
                nearest = gap;
                let other = b[q + 2] as f64;
                let target = if b[q + 1] > 0.0 { -1.8 } else { 1.8 };
                let clear = (0..n).all(|p| {
                    p == i
                        || (b[p * W] as f64 - d).abs() > 9.0
                        || (b[p * W + 1] as f64 - target).abs() > 2.15
                });
                if clear && v + 2.0 > other {
                    lane = target;
                }
                following = (other + (gap - 6.0 - v * 0.15) * 1.25).max(0.0);
            }
        }
        for j in 0..n {
            if j != i && (b[j * W] as f64 - d).abs() < 6.0 {
                let x = b[j * W + 1] as f64;
                lane = if l < x {
                    lane.min(x - 2.12)
                } else {
                    lane.max(x + 2.12)
                };
            }
        }
        if nearest > 6.0 && nearest < 36.0 {
            cap += 2.5;
        }
        let safe = limit(
            d,
            (11.4 + if contender { 2.0 } else { 0.0 } + level * 2.0) * (1.0 - wet * 0.2),
        )
        .0;
        let a = (cap.min(safe).min(following) - v).clamp(
            -12.0,
            (if contender { 11.4 } else { 9.4 }) + (i % 4) as f64 * 0.29 - v * 0.10,
        );
        next[i] = DVec2::new(
            (v + a * dt).max(0.0),
            ((lane.clamp(-2.9, 2.9) - l) * 1.65).clamp(-2.4, 2.4),
        );
    }
    for i in 1..n {
        let k = i * W;
        let d = b[k] as f64 + b[k + 8] as f64 + next[i].x * dt;
        b[k + 10] = b[k];
        b[k] = d as f32;
        b[k + 8] = (d - b[k] as f64) as f32;
        b[k + 1] += (next[i].y * dt) as f32;
        b[k + 2] = next[i].x as f32;
        b[k + 9] = next[i].y as f32;
    }
}

// Interpolate the final crossing within the current physics step.
const FINISH: f32 = 4000.0;
#[wasm_bindgen]
pub fn pack_rank(n: usize, time: f64, dt: f64, car: usize) {
    if !(2..=17).contains(&n) {
        return;
    }
    let b = &mut buffer_mut().data[PACK..];
    let mut ids = [0usize; 17];
    let mut speed = 0.0;
    let mut active = 0;
    for i in 0..n {
        let k = i * W;
        let old = b[k + 10];
        let d = b[k];
        if d >= FINISH && b[k + 3] == 0.0 {
            let fraction = ((FINISH - old) / (d - old).max(0.00001)).clamp(0.0, 1.0);
            b[k + 3] = ((time - dt) as f32 + dt as f32 * fraction).max(0.00001);
        }
        if b[k + 3] == 0.0 {
            speed += b[k + 2].max(0.0);
            active += 1;
        }
        ids[i] = i;
    }
    let pace = speed / (active.max(1) as f32);
    ids[..n].sort_unstable_by(|&i, &j| {
        let a = i * W;
        let c = j * W;
        match (b[a + 3] > 0.0, b[c + 3] > 0.0) {
            (true, true) => b[a + 3].total_cmp(&b[c + 3]),
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => b[c].total_cmp(&b[a]),
        }
        .then(b[a + 11].total_cmp(&b[c + 11]))
    });
    for p in 0..n {
        let i = ids[p];
        let k = i * W;
        let gap = |j: usize| {
            if b[k + 3] > 0.0 {
                return (b[k + 3] - b[j * W + 3]).max(0.0);
            }
            if pace < 0.1 {
                return 0.0;
            }
            (b[j * W].min(FINISH) - b[k]).max(0.0) / pace
        };
        let leader = gap(ids[0]);
        let ahead = if p > 0 { gap(ids[p - 1]) } else { -1.0 };
        b[k + 4] = (p + 1) as f32;
        b[k + 5] = leader;
        b[k + 6] = ahead;
        b[k + 7] = -1.0;
        if p > 0 {
            b[ids[p - 1] * W + 7] = ahead;
        }
    }
    let (cap, target) = limit(b[0] as f64, 9.5);
    let ratios: [&[f64]; 3] = [
        &[72., 113., 159., 204., 248., 283., 318.],
        &[89., 132., 180., 228., 273., 313., 349.],
        &[82., 133., 191., 243., 292.],
    ];
    let gears = ratios[car.min(2)];
    b[204] = (1 + gears
        .iter()
        .position(|v| *v >= target * 3.8)
        .unwrap_or(gears.len() - 1)) as f32;
    b[205] = if b[2] as f64 > cap && target < 42.0 {
        1.0
    } else {
        0.0
    };
}
