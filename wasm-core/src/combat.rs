// Driver zero is canonical for the existing chassis ABI. Records follow cars
// through swaps; the physical car ID, not the ranking slot, owns inventory.
use super::{buffer_mut, pack, COMBAT, PACK, PACK_STRIDE as W};
use wasm_bindgen::prelude::*;
const H: usize = 48;
const S: usize = 16;
const TRAIL: usize = H + 17 * S;
pub const SIZE: usize = TRAIL + 64 * 4;
const WALL: f32 = 1.;
const ROCKET: f32 = 2.;
const BOMB: f32 = 3.;
const MELT: f32 = 4.;
const JUMP: f32 = 5.;
fn row(i: usize) -> usize {
    H + i * S
}
#[wasm_bindgen]
pub fn combat_index() -> usize {
    COMBAT
}
#[wasm_bindgen]
pub fn combat_stride() -> usize {
    S
}
#[wasm_bindgen]
pub fn combat_reset(n: usize, seed: u32) {
    let (a, c) = buffer_mut().data.split_at_mut(COMBAT);
    let b = &mut a[PACK..];
    c.fill(0.);
    c[14] = 2500.;
    c[44] = 500.;
    c[35] = (seed % 65521) as f32;
    for i in 0..n.min(17) {
        let q = row(i);
        c[q] = i as f32;
        c[q + 2] = 25.;
        c[q + 3] = 4.;
        c[q + 9] = b[i * W + 23];
    }
    c[29] = 100.;
    c[30] = 4.;
    c[31] = 25.;
}
fn kill(b: &mut [f32], i: usize, cause: f32, time: f64) {
    let k = i * W;
    if b[k + 13] > 0. || b[k + 3] > 0. {
        return;
    }
    pack::wreck_bot(b, k, if b[k + 1] < 0. { -1. } else { 1. }, 9., time);
    b[k + 25] = cause;
}
fn blast(b: &mut [f32], c: &mut [f32], n: usize, d: f32, l: f32, r: f32, cause: f32, time: f64) {
    c[24] = 0.55;
    c[25] = d;
    c[26] = l;
    c[27] = r;
    c[39] = cause;
    for i in 0..n {
        let k = i * W;
        let q = row(i);
        if (b[k] - d).powi(2) + (b[k + 1] - l).powi(2) + (if i == 0 { c[7] * c[7] } else { 0. })
            > r * r
        {
            continue;
        }
        if i == 0 {
            if c[3] <= 0. && c[45] <= 0. {
                c[19] = 1.;
            }
        } else if c[q + 5] != 1. || cause == MELT {
            kill(b, i, if c[q + 4] > 0. { JUMP } else { cause }, time);
        }
    }
}
#[wasm_bindgen]
pub fn combat_step(
    n: usize,
    dt: f32,
    time: f64,
    keys: u32,
    gas: f32,
    turn: f32,
    rpm: f32,
    disabled: bool,
) {
    if !(2..=17).contains(&n) || !(dt > 0. && dt <= 0.1) {
        return;
    }
    let (a, c) = buffer_mut().data.split_at_mut(COMBAT);
    let b = &mut a[PACK..];
    c[2] = 0.;
    c[19] = 0.;
    for j in [3, 9, 17, 18, 24, 28, 32, 33, 34, 40, 41, 45, 46] {
        c[j] = (c[j] - dt).max(0.);
    }
    let d = b[0];
    let l = b[1];
    let v = b[2];
    if disabled {
        c[15] = 0.;
        c[16] = 0.;
        c[18] = 0.;
        c[34] = 0.;
        c[4] = 0.;
        c[5] = 0.;
        c[10] = 0.;
        c[29] = 100.;
    }
    if disabled {
        c[45] = 0.;
    }
    if d >= c[44] && c[44] > 0. {
        let pad = c[44];
        c[44] += 1000.;
        if c[44] == 1500. {
            c[44] = 2000.;
        }
        if !disabled && d - pad < 5. && l.abs() < 4.5 {
            c[45] = 8.;
            c[46] = 1.5;
            c[H + 3] = (c[H + 3] + 2.).min(8.);
            c[H + 2] = (c[H + 2] + 25.).min(100.);
        }
    }
    if d >= c[14] && c[14] > 0. {
        c[14] += 2500.;
        if !disabled {
            if l < 0. {
                c[29] = (c[29] + 10.).min(100.);
                c[40] = 2.;
            } else {
                c[35] = ((c[35] as u32 * 25173 + 13849) % 65521) as f32;
                c[15] = 1. + c[35] % 3.;
                c[16] = 20.;
                if c[15] == 2. {
                    c[29] = 1.
                }
                if c[15] == 3. {
                    c[H + 2] = (c[H + 2] + 40.).min(100.);
                }
            }
        }
    }
    if c[16] > 0. {
        c[16] -= dt;
        if c[16] <= 0. {
            c[15] = 0.;
            c[17] = 2.;
            c[18] = 10.;
        }
    }
    // The race stage includes the first mountain tunnel. Reserve exit distance
    // for the return rotation even at maximum speed.
    let inside = (1472.0..1648.0).contains(&d);
    if keys & 4 != 0 && inside && !disabled {
        c[34] = 6.;
    }
    if !inside || 1648. - d < v.max(0.) * 0.42 {
        c[34] = 0.;
    }
    if c[34] > 0. && turn.abs() > 0.65 && c[8] == 0. {
        c[8] = turn.signum();
        c[38] = l;
    }
    let old = c[6];
    if c[34] > 0. {
        c[6] = (old + c[8] * dt * 6.2).clamp(-std::f32::consts::PI, std::f32::consts::PI);
    } else {
        c[6] = old.signum() * (old.abs() - dt * 8.).max(0.);
        c[8] = 0.;
    }
    c[7] = 2.72 * (1. - c[6].cos());
    if old != 0. || c[6] != 0. {
        let blend = (1. - c[6].abs() / 1.57).max(0.);
        b[1] = 3.52 * c[6].sin() + c[38] * blend * blend;
        if blend == 0. {
            c[38] = 0.;
        }
        b[9] = 0.;
        if old != 0. && c[6] == 0. {
            c[9] = 0.3;
        }
    }
    let mut target = 0;
    let mut best = 8.001;
    let mut draft = 0;
    let mut gap = 18.01;
    let mut locked = 0;
    for i in 1..n {
        let k = i * W;
        let q = row(i);
        c[q + 6] = (c[q + 6] - dt).max(0.);
        if c[q + 5] == 3. && c[q + 6] <= 0. {
            c[q + 5] = 0.;
        }
        if b[k + 13] > 0. {
            c[q + 7] = b[k + 25];
            c[q + 4] = 0.;
            if b[k + 22] >= 9. && d < 3950. {
                let cause = c[q + 7];
                c[q + 5] = if cause == WALL {
                    2.
                } else if cause == JUMP {
                    3.
                } else {
                    1.
                };
                c[q + 6] = if cause == JUMP { 15. } else { 0. };
                b[k + 3..k + 11].fill(0.);
                b[k + 12..k + 26].fill(0.);
                b[k] = (d - 26. - i as f32 * 6.).max(0.);
                b[k + 1] = if i % 2 == 0 { 1.7 } else { -1.7 };
                b[k + 2] = v.max(23.);
                b[k + 12] = 100.;
                b[k + 14] = -1000.;
                b[k + 23] = c[q + 9] * if cause == WALL { 1.5 } else { 1. };
                c[q + 2] = 25.;
                c[q + 3] = 4.;
            }
            continue;
        }
        if b[k + 3] > 0. {
            continue;
        }
        if c[q + 4] > 0. {
            c[q + 4] -= dt;
            b[k + 2] = (b[k + 2] + 12. * dt).min(115.);
            b[k + 1] = c[q + 10];
            b[k + 9] = 0.;
            let collision = (1..n).any(|j| {
                i != j
                    && b[j * W + 13] == 0.
                    && (b[k] - b[j * W]).abs() < 4.55
                    && (b[k + 1] - b[j * W + 1]).abs() < 1.9
            });
            if c[q + 4] <= 0. || collision {
                let radius = if c[q + 11] > 0. { 15. } else { 12. };
                kill(b, i, JUMP, time);
                blast(
                    b,
                    c,
                    n,
                    b[k],
                    b[k + 1],
                    radius,
                    if radius > 12. { MELT } else { BOMB },
                    time,
                );
                c[q + 4] = 0.;
            }
            continue;
        }
        let dz = b[k] - d;
        let x = (b[k + 1] - l).abs();
        let dist = dz.hypot(x);
        if !disabled && c[6] == 0. && v > 20.1168 && dz >= -2.5 && dist <= 8. {
            if c[q + 6] > 0. {
                locked = i;
            } else if dist < best {
                best = dist;
                target = i;
            }
        }
        if !disabled
            && c[7] < 1.
            && (4.0..=18.0).contains(&dz)
            && x <= 2.5
            && dz < gap
            && b[k + 2] >= c[q + 12] - dt * 10.
        {
            draft = i;
            gap = dz;
        }
        c[q + 12] = b[k + 2];
    }
    c[1] = target as f32;
    if keys & 1 != 0 && target == 0 && locked != 0 {
        c[33] = 0.6;
        c[29] -= 12.;
        b[2] *= 0.88;
    }
    let armed = c[4] >= 95.;
    let hot = !disabled && keys & 2 != 0 && gas > 0.8 && (rpm >= 0.96 || c[5] > 0.);
    c[5] = if hot { 1. } else { 0. };
    c[4] = if hot {
        (c[4] + dt * 25.).min(100.)
    } else {
        (c[4] - dt * 40.).max(0.)
    };
    if keys & 1 != 0 && target > 0 {
        let k = target * W;
        let q = row(target);
        let nuclear = armed || c[4] >= 95.;
        for j in [0, 1, 2, 8, 9, 12, 23] {
            b.swap(j, k + j);
        }
        for j in [0, 1, 2, 3, 9] {
            c.swap(H + j, q + j);
        }
        c[0] = c[H];
        c[2] = target as f32;
        b[k + 25] = -1.;
        b[k + 24] = 0.;
        b[23] = c[H + 9];
        b[k + 10] = d;
        c[3] = 0.35;
        c[1] = 0.;
        c[29] = if c[15] == 2. { 1. } else { b[12] };
        c[q + 4] = if nuclear { dt } else { 3.5 };
        c[q + 10] = l;
        c[q + 11] = if nuclear { 1. } else { 0. };
        c[q + 5] = 0.;
        c[q + 6] = 0.;
        b[k + 12] = 100.;
        b[k + 14] = -1000.;
        b[k + 15..k + 23].fill(0.);
        c[4] = 0.;
        c[5] = 0.;
        c[10] = 0.;
        draft = 0;
    } else if c[4] >= 99.999 {
        blast(b, c, n, d, l, 15., MELT, time);
        c[19] = 1.;
        c[4] = 0.;
        c[5] = 0.;
    }
    if draft != c[10] as usize {
        c[11] = 0.;
        c[10] = draft as f32;
    }
    c[12] = 0.;
    if draft > 0 {
        c[11] += dt;
        if c[11] > 0.4 {
            let k = draft * W;
            let drain = b[k + 2].max(0.) * 0.12 * dt;
            b[k + 2] -= drain;
            b[2] += drain;
            c[H + 2] = (c[H + 2] + drain * 2.).min(100.);
            c[12] = 1200.;
            if c[11] > 1.55 {
                b[k + 1] += (if b[k + 1] > 0. { -1. } else { 1. }) * dt * 4.;
                b[k + 2] = (b[k + 2] - dt * 15.).max(0.);
            }
        }
    }
    let nitro = !disabled && keys & 16 != 0 && c[H + 2] > 0.;
    if nitro {
        c[H + 2] = (c[H + 2] - dt * 24.).max(0.);
    }
    c[13] = if c[18] > 0. {
        0.25
    } else if c[15] == 1. {
        0.35
    } else if c[15] == 3. {
        0.4
    } else if c[5] > 0. {
        0.3
    } else if nitro {
        0.18
    } else {
        0.
    };
    if c[13] > 0. && gas > 0.2 {
        let top = [305., 335., 278.][(c[H + 1] as usize).min(2)] / 3.6 * (1. + c[13]);
        if b[2] < top {
            b[2] = (b[2] + dt * (if hot { 24. } else { 12. })).min(top);
        }
    }
    c[42] = if c[5] > 0. || c[15] == 3. { 1. } else { 0. };
    if c[42] > 0. && (d - c[37]).abs() > 1.8 {
        let j = TRAIL + 4 * c[36] as usize;
        c[j] = d - 2.;
        c[j + 1] = l;
        c[j + 2] = 1.5;
        c[j + 3] = c[7];
        c[36] = (c[36] + 1.) % 64.;
        c[37] = d;
    }
    for j in (TRAIL..SIZE).step_by(4) {
        c[j + 2] = (c[j + 2] - dt).max(0.);
    }
    for i in 1..n {
        let k = i * W;
        if b[k + 13] == 0.
            && (TRAIL..SIZE).step_by(4).any(|j| {
                c[j + 2] > 0.
                    && c[j + 3] < 1.
                    && (b[k] - c[j]).abs() < 2.
                    && (b[k + 1] - c[j + 1]).abs() < 1.5
            })
        {
            b[k + 12] -= dt * 65.;
            if b[k + 12] <= 0. {
                kill(b, i, MELT, time);
            }
        }
    }
    if keys & 8 != 0 && !disabled && c[20] <= 0. && c[32] <= 0. && (c[H + 3] > 0. || c[15] == 2.) {
        if c[15] != 2. {
            c[H + 3] -= 1.;
        }
        c[47] += 1.;
        c[32] = 0.45;
        c[20] = 1.6;
        c[21] = b[0] + 2.;
        c[22] = b[1];
        c[43] = c[7] + c[6].cos();
        c[23] = -1.;
        let mut nearest = 150.;
        for i in 1..n {
            let k = i * W;
            let z = b[k] - d;
            if z > 0. && z < nearest && b[k + 13] == 0. {
                nearest = z;
                c[23] = i as f32;
            }
        }
    }
    if c[20] > 0. {
        c[20] -= dt;
        let i = c[23].max(0.) as usize;
        let k = i * W;
        let step = dt * 148.;
        let forward = c[23] != 0.;
        c[21] += if forward { step } else { -step };
        if c[23] >= 0. {
            let ratio = (step / ((b[k] - c[21]).abs() + step)).min(1.);
            c[22] += (b[k + 1] - c[22]) * ratio;
            c[43] += ((if i == 0 { c[7] + c[6].cos() } else { 1. }) - c[43]) * ratio;
            if (b[k] - c[21]).abs() < 2.6 {
                if i == 0 {
                    if c[45] <= 0. {
                        c[19] = 1.;
                    }
                    c[20] = 0.;
                    blast(b, c, n, d, l, 5., ROCKET, time);
                } else if c[row(i) + 5] == 1. {
                    c[23] = 0.;
                    c[20] = 1.6;
                } else {
                    kill(b, i, ROCKET, time);
                    c[20] = 0.;
                    blast(b, c, n, b[k], b[k + 1], 5., ROCKET, time);
                }
            }
        }
    }
    if c[29] <= 0. {
        c[19] = 1.;
    }
    if c[19] > 0. {
        c[17] = 0.;
        c[29] = 0.;
        c[16] = 0.;
        c[15] = 0.;
        c[18] = 0.;
    }
    b[12] = c[29];
    c[30] = c[H + 3];
    c[31] = c[H + 2];
}

#[wasm_bindgen]
pub fn combat_contact(slot: usize, delta: f32) {
    if slot > 16 || !delta.is_finite() || delta < 1.2 {
        return;
    }
    let c = &mut buffer_mut().data[COMBAT..];
    if c[45] > 0. {
        return;
    }
    let reflect = slot > 0 && c[row(slot) + 5] == 2.;
    c[29] -= delta * if reflect { 6. } else { 1.8 };
    if reflect {
        c[33] = 0.45;
    }
}
