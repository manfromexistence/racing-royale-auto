use super::{buffer_mut, road, PACK};
use glam::DVec2;
use wasm_bindgen::prelude::*;

// Per-bot pack record layout (f32 elements):
//  0 d, 1 l, 2 v, 3 finish, 4 rank, 5 leader s, 6 ahead s, 7 behind s,
//  8 fractional metres, 9 lateral velocity, 10 previous d, 11 grid slot,
// 12 health (0..100), 13 wrecked state, 14 player_hit_time,
// 15 player_lateral_impulse, 16 standard shove or arcade wall time, 17 wall_impulse,
// 18 push_velocity, 19 yaw_rate, 20 roll, 21 pitch, 22 wreck_time,
// 23 mass, 24 spin_yaw, 25 reserved.
const W: usize = 26;
const MAX_CARS: usize = 17;
pub const fn pack_stride_const() -> usize {
    W
}

// Takedown tuning (shared with the JS/HUD thresholds report).
pub const PACK_HEALTH_MAX: f32 = 100.0;
pub const PACK_HIT_MIN_DV: f64 = 1.2; // m/s: lighter rubs do not count
pub const PACK_SLAM_WINDOW: f64 = 1.5; // s: wall contact must follow player hit
pub const PACK_SLAM_IMPULSE: f64 = 5200.0; // N*s: player lateral impulse + wall impulse
pub const PACK_WALL_MIN_OUT: f64 = 0.45; // m/s outward speed to count a rail hit
pub const PACK_RAIL_L: f32 = 3.72; // m: car-centre lateral position at guardrail
pub const PACK_RAIL_BOUNCE: f32 = 0.18;
pub const PACK_PUSH_DECAY: f32 = 1.35; // 1/s lateral shove decay
pub const PACK_WRECK_SCRAPE_DECEL: f64 = 4.2; // m/s² along-road scrape braking
pub const PACK_WRECK_SPIN_TORQUE: f64 = 3.8; // rad/s initial spin scale
const PACK_DEFAULT_MASS: f64 = 1450.0;

#[wasm_bindgen]
pub fn pack_index() -> usize {
    PACK
}
#[wasm_bindgen]
pub fn pack_stride() -> usize {
    W
}

// Convenience getters for the HUD/JS bridge and verification.
#[wasm_bindgen]
pub fn pack_health(bot: usize) -> f32 {
    if bot >= MAX_CARS {
        return 0.0;
    }
    buffer_mut().data[PACK + bot * W + 12]
}
#[wasm_bindgen]
pub fn pack_wrecked(bot: usize) -> f32 {
    if bot >= MAX_CARS {
        return 0.0;
    }
    buffer_mut().data[PACK + bot * W + 13]
}
#[wasm_bindgen]
pub fn pack_slam_threshold() -> f64 {
    PACK_SLAM_IMPULSE
}
#[wasm_bindgen]
pub fn pack_health_max() -> f32 {
    PACK_HEALTH_MAX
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

fn mass_of(b: &[f32], k: usize) -> f64 {
    let m = b[k + 23] as f64;
    if m > 300.0 {
        m
    } else {
        PACK_DEFAULT_MASS
    }
}

pub(crate) fn wreck_bot(b: &mut [f32], k: usize, side: f64, dv: f64, time: f64) {
    let v = b[k + 2] as f64;
    b[k+25]=1.0;
    b[k + 13] = 1.0;
    b[k + 22] = 0.0;
    b[k + 24] = 0.0;
    b[k + 20] = (side * 0.08) as f32;
    b[k + 21] = 0.02;
    let spin = -side * (1.35 + 0.20 * dv).clamp(1.35, PACK_WRECK_SPIN_TORQUE + 0.10 * dv);
    b[k + 19] = spin as f32;
    // A hard hit also imparts an immediate sideways slide and slows the car.
    let slide = side * (v * 0.30 + dv * 0.22).clamp(0.8, 4.8);
    b[k + 9] = slide as f32;
    b[k + 18] = (side * dv * 0.25).clamp(-4.5, 4.5) as f32;
    b[k + 2] = (v * 0.72).max(0.4) as f32;
    b[k + 12] = 0.0;
    b[k + 16] = time as f32;
}

// Normal racing uses actual changes in velocity, not the arcade HP counter.
// Match WRECK_DELTA_V in contact.js. A light rub cannot accumulate a KO.
const WRECK_DV: f64 = 15.0;

#[wasm_bindgen]
pub fn pack_collision(bot: usize, dv: f64, lateral: f64, time: f64) {
    if bot == 0 || bot >= MAX_CARS || !dv.is_finite() || dv <= 0.0
        || !lateral.is_finite() || !time.is_finite()
    {
        return;
    }
    let b = &mut buffer_mut().data[PACK..];
    let k = bot * W;
    if b[k + 13] > 0.5 || b[k + 3] > 0.0 {
        return;
    }
    if dv >= WRECK_DV {
        wreck_bot(b, k, lateral.signum(), dv, time);
    } else {
        let push = lateral / mass_of(b, k);
        b[k + 18] = (b[k + 18] as f64 + push).clamp(-16.0, 16.0) as f32;
        // Keep only the most recent substantial sideways hit for a rail strike.
        if push.abs() >= 3.0 {
            b[k + 15] = lateral as f32;
            b[k + 16] = time as f32;
        }
    }
}

/// Report a player -> bot impact. `lateral_impulse` is the lateral component
/// of the bot's impulse in N*s, `push_side` is +1/-1 to shove the bot toward
/// the uphill/downhill rail, `time` is the race clock in seconds.
/// Returns the bot's remaining structural integrity (0..100).
#[wasm_bindgen]
pub fn pack_apply_hit(bot: usize, dv: f64, lateral_impulse: f64, push_side: f64, time: f64) -> f64 {
    if bot == 0 || bot >= MAX_CARS {
        return 0.0;
    }
    let b = &mut buffer_mut().data[PACK..];
    let k = bot * W;
    if b[k + 13] > 0.5
        || b[k + 3] > 0.0
        || !time.is_finite()
        || !dv.is_finite()
        || !lateral_impulse.is_finite()
    {
        return b[k + 12] as f64;
    }
    if dv < PACK_HIT_MIN_DV {
        return b[k + 12] as f64;
    }
    let fresh = time - b[k + 14] as f64 > PACK_SLAM_WINDOW;
    if fresh {
        b[k + 15] = 0.0;
        b[k + 17] = 0.0;
    }
    b[k + 14] = time as f32;
    b[k + 15] = ((b[k + 15] as f64) + lateral_impulse.abs()).min(40000.0) as f32;

    let damage = (4.0 + 2.8 * dv).clamp(0.0, 48.0);
    let health = (b[k + 12] as f64 - damage).max(0.0);
    b[k + 12] = health as f32;

    let side = if push_side >= 0.0 { 1.0 } else { -1.0 };
    let shove = (lateral_impulse.abs() / mass_of(b, k)).min(6.5) * side;
    b[k + 18] = ((b[k + 18] as f64) + shove).clamp(-7.5, 7.5) as f32;

    if health <= 0.0 {
        wreck_bot(b, k, side, dv, time);
        return 0.0;
    }
    health
}

/// Report an explicit wall/guardrail hit (e.g. from a JS barrier resolver).
/// Returns 1 if the hit caused a WRECKED state (player contact within 1.5 s
/// and combined lateral impulse >= 5200 N*s), else 0.
#[wasm_bindgen]
pub fn pack_wall_hit(bot: usize, impulse: f64, side: f64, time: f64) -> u32 {
    if bot == 0 || bot >= MAX_CARS || impulse <= 0.0 {
        return 0;
    }
    let b = &mut buffer_mut().data[PACK..];
    let k = bot * W;
    wall_contact(b, k, impulse, side, time) as u32
}

fn wall_contact(b: &mut [f32], k: usize, impulse: f64, side: f64, time: f64) -> bool {
    let age = time - b[k + 14] as f64;
    let outward = impulse / mass_of(b, k);
    if b[k + 13] > 0.5
        || b[k + 3] > 0.0
        || b[k + 14] < 0.0
        || !(-0.0001..=PACK_SLAM_WINDOW + 0.0001).contains(&age)
        || !outward.is_finite()
        || outward <= PACK_WALL_MIN_OUT
    {
        return false;
    }
    b[k + 16] = time as f32;
    b[k + 17] = (b[k + 17] + impulse as f32).min(40000.0);
    if ((b[k + 15] + b[k + 17]) as f64) < PACK_SLAM_IMPULSE {
        return false;
    }
    wreck_bot(
        b,
        k,
        if side >= 0.0 { 1.0 } else { -1.0 },
        outward.max(3.0),
        time,
    );
    true
}

// d,l,v,finish,rank,leader seconds,ahead seconds,behind seconds,
// fractional metres, lateral velocity, previous d, grid slot ...
// `time` is the race clock in seconds used for the 1.5 s wall-slam window.
#[wasm_bindgen]
pub fn pack_step(n: usize, dt: f64, level: f64, wet: f64, time: f64) {
    if !(2..=17).contains(&n) || !(dt > 0.0) {
        return;
    }
    let b = &mut buffer_mut().data[PACK..];
    let mut next = [DVec2::ZERO; 17];
    for i in 1..n {
        let k = i * W;
        if b[k + 13] > 0.5 || b[k + 25] < 0. {
            continue; // WRECKED: no more spline-following AI
        }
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
                if clear && v + 2.0 > other && b[q + 13] < 0.5 {
                    lane = target;
                }
                following = (other + (gap - 6.0 - v * 0.15) * 1.25).max(0.0);
            }
        }
        for j in 0..n {
            if j != i && (b[j * W] as f64 - d).abs() < 6.0 && b[j * W + 13] < 0.5 {
                let x = b[j * W + 1] as f64;
                lane = if l < x {
                    lane.min(x - 2.12)
                } else {
                    lane.max(x + 2.12)
                }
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
        if b[k + 25] < 0. { b[k] += b[k+2] * dt as f32; continue; }
        let mass = mass_of(b, k);
        if b[k + 13] > 0.5 {
            // WRECKED physics: spin out, tilt, scrape along the guardrail and die.
            let mut v = b[k + 2] as f64;
            let mut yaw_rate = b[k + 19] as f64;
            let mut yaw = b[k + 24] as f64;
            let mut roll = b[k + 20] as f64;
            let mut pitch = b[k + 21] as f64;
            let mut push = b[k + 18] as f64;
            let mut latv = b[k + 9] as f64;
            let mut l = b[k + 1] as f64;
            let dtf = dt;
            yaw_rate *= (-0.55 * dtf).exp();
            yaw += yaw_rate * dtf;
            let near_rail = if l.abs() > 3.05 { 1.0 } else { 0.0 };
            let scrape = PACK_WRECK_SCRAPE_DECEL + near_rail * 2.4 + latv.abs() * 0.20;
            v = (v - scrape * dtf).max(0.0);
            push *= (-(PACK_PUSH_DECAY as f64) * 0.55 * dtf).exp();
            latv = latv * (-0.55 * dtf).exp() + push * dtf;
            if v < 0.25 && latv.abs() < 0.35 && yaw_rate.abs() < 0.2 {
                v = 0.0;
                latv = 0.0;
                push = 0.0;
                yaw_rate = 0.0;
            }
            l += latv * dtf;
            if l.abs() >= PACK_RAIL_L as f64 {
                let side = if l >= 0.0 { 1.0 } else { -1.0 };
                l = side * PACK_RAIL_L as f64;
                let out = latv * side;
                if out > 0.0 {
                    let wall_imp = mass * out;
                    b[k + 16] = time as f32;
                    b[k + 17] = ((b[k + 17] as f64) + wall_imp).min(40000.0) as f32;
                    latv = -latv * PACK_RAIL_BOUNCE as f64;
                    push *= -0.12;
                    v *= (-0.9 * dtf).exp();
                    yaw_rate += -side * out * 0.62 * dtf;
                }
            }
            let roll_target = (-latv * 0.055 - yaw_rate * 0.095).clamp(-0.42, 0.42);
            let pitch_target = (-v * 0.004 + latv.abs() * 0.028 + 0.025).clamp(-0.09, 0.10);
            let k_tilt = 1.0 - (-6.0 * dtf).exp();
            roll += (roll_target - roll) * k_tilt;
            pitch += (pitch_target - pitch) * k_tilt;
            let d = (b[k] as f64 + b[k + 8] as f64 + v * dt).max(0.0);
            b[k + 10] = b[k];
            b[k] = (d.min(road::LENGTH)) as f32;
            b[k + 8] = (d - b[k] as f64) as f32;
            b[k + 1] = l as f32;
            b[k + 2] = v as f32;
            b[k + 9] = latv as f32;
            b[k + 18] = push as f32;
            b[k + 19] = yaw_rate as f32;
            b[k + 24] = yaw as f32;
            b[k + 20] = roll as f32;
            b[k + 21] = pitch as f32;
            b[k + 22] = (b[k + 22] as f64 + dtf) as f32;
            continue;
        }
        // Active racer: lane velocity plus any lateral shove from contacts.
        let push = (b[k + 18] as f64) * (-PACK_PUSH_DECAY as f64 * dt).exp();
        let recent_hit = time - b[k + 14] as f64 <= PACK_SLAM_WINDOW && b[k + 14] as f64 > -100.0;
        // While shoved by the player, AI line recovery is suppressed so the
        // bot can actually be pinned against the guardrail instead of
        // snapping straight back onto its racing line.
        let gain = if recent_hit { 0.12 } else { 1.0 } * (1.0 - (push.abs() * 0.55).min(0.90));
        let lane_v = next[i].y * gain;
        let lv = lane_v + push;
        let d = b[k] as f64 + b[k + 8] as f64 + next[i].x * dt;
        let mut l = b[k + 1] as f64 + lv * dt;
        let mut lat_vel = lv;
        let mut wrecked_now = false;
        if l.abs() >= PACK_RAIL_L as f64 {
            let side = if l >= 0.0 { 1.0 } else { -1.0 };
            l = side * PACK_RAIL_L as f64;
            let out = lv * side;
            let wall_dv = out * (1.0 + PACK_RAIL_BOUNCE as f64);
            let age = time - b[k + 16] as f64;
            let shove = if (-0.0001..=0.35).contains(&age) {
                (side * b[k + 15] as f64 / mass).max(0.0)
            } else {
                0.0
            };
            if out > 0.0 && b[k + 14] < 0.0 {
                b[k + 15] = 0.0;
            }
            if b[k + 14] < 0.0 && (wall_dv >= WRECK_DV ||
                (wall_dv >= 5.0 && wall_dv + shove >= WRECK_DV)) {
                wreck_bot(b, k, side, wall_dv, time);
                wrecked_now = true;
            } else if out > PACK_WALL_MIN_OUT {
                wrecked_now = wall_contact(b, k, mass * out, side, time);
            }
            if out > 0.0 {
                lat_vel = -side * PACK_RAIL_BOUNCE as f64 * out;
            }
        }
        b[k + 10] = b[k];
        b[k] = d as f32;
        b[k + 8] = (d - b[k] as f64) as f32;
        b[k + 1] = l as f32;
        if wrecked_now {
            // Keep the spin velocity/slide set by wreck_bot().
            continue;
        }
        b[k + 2] = next[i].x as f32;
        b[k + 9] = lat_vel as f32;
        b[k + 18] = if lv * lat_vel < 0.0 {
            lat_vel as f32
        } else {
            push as f32
        };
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
        if b[k + 13] < 0.5 && b[k+25]>=0. && d >= FINISH && b[k + 3] == 0.0 {
            let fraction = ((FINISH - old) / (d - old).max(0.00001)).clamp(0.0, 1.0);
            b[k + 3] = ((time - dt) as f32 + dt as f32 * fraction).max(0.00001);
        }
        if b[k + 3] == 0.0 && b[k + 13] < 0.5 {
            speed += b[k + 2].max(0.0);
            active += 1;
        }
        ids[i] = i;
    }
    let pace = speed / (active.max(1) as f32);
    ids[..n].sort_unstable_by(|&i, &j| {
        let a = i * W;
        let c = j * W;
        let wa = b[a + 13] > 0.5;
        let wc = b[c + 13] > 0.5;
        match (wa, wc) {
            (true, true) => b[c].total_cmp(&b[a]),
            (true, false) => std::cmp::Ordering::Greater,
            (false, true) => std::cmp::Ordering::Less,
            _ => match (b[a + 3] > 0.0, b[c + 3] > 0.0) {
                (true, true) => b[a + 3].total_cmp(&b[c + 3]),
                (true, false) => std::cmp::Ordering::Less,
                (false, true) => std::cmp::Ordering::Greater,
                _ => b[c].total_cmp(&b[a]),
            },
        }
        .then(b[a + 11].total_cmp(&b[c + 11]))
    });
    for p in 0..n {
        let i = ids[p];
        let k = i * W;
        let wrecked = b[k + 13] > 0.5;
        let gap = |j: usize| {
            if wrecked || b[j * W + 13] > 0.5 {
                return 0.0;
            }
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
        b[k + 5] = if wrecked { 0.0 } else { leader } as f32;
        b[k + 6] = if wrecked { -1.0 } else { ahead } as f32;
        b[k + 7] = -1.0;
        if p > 0 && !wrecked {
            b[ids[p - 1] * W + 7] = ahead as f32;
        }
    }
    let (cap, target) = limit(b[0] as f64, 9.5);
    let ratios: [&[f64]; 3] = [
        &[72., 113., 159., 204., 248., 283., 318.],
        &[89., 132., 180., 228., 273., 313., 349.],
        &[82., 133., 191., 243., 292.],
    ];
    let gears = ratios[car.min(2)];
    let prompt = 17 * W;
    b[prompt] = (1 + gears
        .iter()
        .position(|v| *v >= target * 3.8)
        .unwrap_or(gears.len() - 1)) as f32;
    b[prompt + 1] = if b[2] as f64 > cap && target < 42.0 {
        1.0
    } else {
        0.0
    };
}
