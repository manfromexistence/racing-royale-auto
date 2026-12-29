//! Fixed-step 120 Hz vehicle dynamics for one chassis body.
//! Mirrors the JS fallback (src/chassis.js) coordinate system, powertrain,
//! Pacejka lateral curve and the shared high-speed steering assist from
//! src/steering.js so ?engine=js and ?engine=wasm drive the same way.

use crate::road;
use glam::Vec3;
use std::f64::consts::PI;

pub const MAX_BODIES: usize = 8;
pub const INPUT_STRIDE: usize = 64;
pub const OUTPUT_STRIDE: usize = 96;
pub const TICK_HZ: u32 = 120;
pub const TICK: f64 = 1.0 / 120.0;
const G: f64 = 9.81;
const TAU: f64 = PI * 2.0;
pub const MAX_SUBSTEPS: usize = 16;
const OUTPUT_BASE: usize = MAX_BODIES * INPUT_STRIDE; // 512

// Input buffer offsets (f32 indices relative to each body input block).
pub const I_CAR_ID: usize = 0;
pub const I_D: usize = 1;
pub const I_L: usize = 2;
pub const I_VEL: usize = 3;
pub const I_SIDE_VEL: usize = 4;
pub const I_YAW: usize = 5;
pub const I_ROT: usize = 6;
pub const I_STEER: usize = 7;
pub const I_STEER_DEMAND: usize = 8;
pub const I_THROTTLE: usize = 9;
pub const I_BRAKE: usize = 10;
pub const I_HAND: usize = 11;
pub const I_ANGLE: usize = 12;
pub const I_GEAR: usize = 13;
pub const I_RPM: usize = 14;
pub const I_SHIFT: usize = 15;
pub const I_SHIFT_LENGTH: usize = 16;
pub const I_DRIVE_LOAD: usize = 17;
pub const I_REVERSE_HOLD: usize = 18;
pub const I_REQUEST: usize = 19;
pub const I_DOWNSHIFT: usize = 20;
pub const I_TIME: usize = 21;
pub const I_WETNESS: usize = 22;
pub const I_RAIN: usize = 23;
pub const I_LAMPS: usize = 24;
pub const I_TOUR: usize = 25;
pub const I_MANUAL: usize = 26;
pub const I_AUTOPILOT: usize = 27;
pub const I_WRECKED: usize = 28;
pub const I_SCRAPE: usize = 29;
pub const I_BODY_WEAR: usize = 30;
pub const I_GRINDING: usize = 31;
pub const I_ENGINE_DAMAGE: usize = 32;
pub const I_ALIGNMENT: usize = 33;
pub const I_FRONT_WHEEL: usize = 34;
pub const I_REAR_WHEEL: usize = 35;
pub const I_WHEEL: usize = 36;
pub const I_AX: usize = 37;
pub const I_AY: usize = 38;
pub const I_LAT: usize = 39;
pub const I_SLIDE: usize = 40;
pub const I_NORMAL_G: usize = 41;
pub const I_TCS: usize = 42;
pub const I_ABS: usize = 43;
pub const I_FRONT_SLIP: usize = 44;
pub const I_REAR_SLIP: usize = 45;
pub const I_SLIP_RATIO: usize = 46;
pub const I_BRAKE_LIGHT: usize = 47;
pub const I_REVERSE_LIGHT: usize = 48;
pub const I_SHIFT_FROM: usize = 49;
pub const I_STARTED: usize = 50;
pub const I_RACING: usize = 51;
pub const I_ACTIVE: usize = 52;
pub const I_SLIP: usize = 53;
pub const I_CTRL_THROTTLE: usize = 60;
pub const I_CTRL_BRAKE: usize = 61;
pub const I_CTRL_TURN: usize = 62;
pub const I_CTRL_HAND: usize = 63;

// Output buffer offsets (f32 indices relative to each body output block).
pub const O_D: usize = 0;
pub const O_L: usize = 1;
pub const O_VEL: usize = 2;
pub const O_SIDE_VEL: usize = 3;
pub const O_YAW: usize = 4;
pub const O_ROT: usize = 5;
pub const O_STEER: usize = 6;
pub const O_STEER_DEMAND: usize = 7;
pub const O_THROTTLE: usize = 8;
pub const O_BRAKE: usize = 9;
pub const O_HAND: usize = 10;
pub const O_ANGLE: usize = 11;
pub const O_GEAR: usize = 12;
pub const O_RPM: usize = 13;
pub const O_SHIFT: usize = 14;
pub const O_SHIFT_LENGTH: usize = 15;
pub const O_DRIVE_LOAD: usize = 16;
pub const O_REVERSE_HOLD: usize = 17;
pub const O_REQUEST: usize = 18;
pub const O_DOWNSHIFT: usize = 19;
pub const O_AX: usize = 20;
pub const O_AY: usize = 21;
pub const O_LAT: usize = 22;
pub const O_SLIDE: usize = 23;
pub const O_NORMAL_G: usize = 24;
pub const O_TCS: usize = 25;
pub const O_ABS: usize = 26;
pub const O_FRONT_SLIP: usize = 27;
pub const O_REAR_SLIP: usize = 28;
pub const O_SLIP_RATIO: usize = 29;
pub const O_BRAKE_LIGHT: usize = 30;
pub const O_REVERSE_LIGHT: usize = 31;
pub const O_SHIFT_FROM: usize = 32;
pub const O_FRONT_WHEEL: usize = 33;
pub const O_REAR_WHEEL: usize = 34;
pub const O_WHEEL: usize = 35;
pub const O_SPEED_MS: usize = 36;
pub const O_SPEED_KMH: usize = 37;
pub const O_ALPHA: usize = 38;
pub const O_SUBSTEPS: usize = 39;
pub const O_X_INTERP: usize = 40;
pub const O_Y_INTERP: usize = 41;
pub const O_Z_INTERP: usize = 42;
pub const O_HEADING_INTERP: usize = 43;
pub const O_HEADING_DEG: usize = 44;
pub const O_PITCH_INTERP: usize = 45;
pub const O_ROLL_INTERP: usize = 46;
pub const O_STEER_FL: usize = 47;
pub const O_STEER_FR: usize = 48;
pub const O_SPIN_FL: usize = 49;
pub const O_SPIN_FR: usize = 50;
pub const O_SPIN_RL: usize = 51;
pub const O_SPIN_RR: usize = 52;
pub const O_SLIP_RATIO_FL: usize = 53;
pub const O_SLIP_RATIO_FR: usize = 54;
pub const O_SLIP_RATIO_RL: usize = 55;
pub const O_SLIP_RATIO_RR: usize = 56;
pub const O_SLIP_ANGLE_FL: usize = 57;
pub const O_SLIP_ANGLE_FR: usize = 58;
pub const O_SLIP_ANGLE_RL: usize = 59;
pub const O_SLIP_ANGLE_RR: usize = 60;
pub const O_STEER_DEG: usize = 61;
pub const O_RPM_INTERP: usize = 62;
pub const O_GEAR_CODE: usize = 63;
pub const O_ROAD_HEADING: usize = 64;
pub const O_GRADE: usize = 65;
pub const O_BANK: usize = 66;
pub const O_CURVE: usize = 67;
pub const O_ALTITUDE: usize = 68;
pub const O_D_INTERP: usize = 69;
pub const O_L_INTERP: usize = 70;
pub const O_WHEEL_SPIN_AVG: usize = 71;
pub const O_LAMPS: usize = 72;
pub const O_PITCH: usize = 73;
pub const O_ROLL: usize = 74;
pub const O_HEAVE: usize = 75;
pub const O_SLIP: usize = 76;

// Shared steering-assist constants (must match src/steering.js).
pub const PEAK_FRONT_SLIP: f64 = 8.0 * PI / 180.0;
pub const HIGH_SPEED_STEER_FLOOR: f64 = 0.105;

#[derive(Clone, Copy, Debug)]
pub struct CarCfg {
    pub wb: f64,
    pub radius: f64,
    pub front: f64,
    pub height: f64,
    pub inertia: f64,
    pub drive: f64,
    pub redline: f64,
    pub gears: [f64; 7],
    pub gear_count: usize,
    pub aero: f64,
    pub delivery: f64,
    pub brakes: f64,
    pub lock: f64,
    pub boost: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct CarSpec {
    pub power: f64,
    pub weight: f64,
    pub speed: f64,
    pub grip: f64,
}

pub const SETUPS: [CarCfg; 3] = [
    CarCfg {
        wb: 2.54, radius: 0.352, front: 0.421, height: 0.465, inertia: 1.55, drive: 0.34,
        redline: 7850.0, gears: [72.0, 113.0, 159.0, 204.0, 248.0, 283.0, 318.0], gear_count: 7,
        aero: 0.000143, delivery: 0.104, brakes: 0.604, lock: 0.487, boost: 0.994,
    },
    CarCfg {
        wb: 2.77, radius: 0.364, front: 0.438, height: 0.412, inertia: 1.624, drive: 0.0,
        redline: 8850.0, gears: [89.0, 132.0, 180.0, 228.0, 273.0, 313.0, 349.0], gear_count: 7,
        aero: 0.000196, delivery: 0.068, brakes: 0.615, lock: 0.441, boost: 0.969,
    },
    CarCfg {
        wb: 2.49, radius: 0.334, front: 0.484, height: 0.528, inertia: 1.47, drive: 0.0,
        redline: 7440.0, gears: [82.0, 133.0, 191.0, 243.0, 292.0, 0.0, 0.0], gear_count: 5,
        aero: 0.000089, delivery: 0.235, brakes: 0.646, lock: 0.524, boost: 0.941,
    },
];

pub const CARS: [CarSpec; 3] = [
    CarSpec { power: 518.0, weight: 1510.0, speed: 305.0, grip: 1.08 },
    CarSpec { power: 702.0, weight: 1430.0, speed: 335.0, grip: 1.16 },
    CarSpec { power: 362.0, weight: 1150.0, speed: 278.0, grip: 0.98 },
];

#[derive(Clone, Copy, Debug)]
pub struct Controls {
    pub throttle: f64,
    pub brake: f64,
    pub turn: f64,
    pub hand: f64,
}

impl Default for Controls {
    fn default() -> Self {
        Self { throttle: 0.0, brake: 0.0, turn: 0.0, hand: 0.0 }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct BodyState {
    pub car_id: i32,
    pub d: f64,
    pub l: f64,
    pub vel: f64,
    pub side_vel: f64,
    pub yaw: f64,
    pub rot: f64,
    pub steer: f64,
    pub steer_demand: f64,
    pub throttle: f64,
    pub brake: f64,
    pub hand: f64,
    pub angle: f64,
    pub gear: i32,
    pub rpm: f64,
    pub shift: f64,
    pub shift_length: f64,
    pub shift_from: i32,
    pub drive_load: f64,
    pub reverse_hold: f64,
    pub request: f64,
    pub downshift: bool,
    pub time: f64,
    pub wetness: f64,
    pub rain: f64,
    pub lamps: f64,
    pub assist_tour: bool,
    pub manual: bool,
    pub autopilot: bool,
    pub wrecked: bool,
    pub scrape: f64,
    pub body_wear: f64,
    pub grinding: f64,
    pub engine_damage: f64,
    pub alignment: f64,
    pub front_wheel: f64,
    pub rear_wheel: f64,
    pub wheel: f64,
    pub ax: f64,
    pub ay: f64,
    pub lat: f64,
    pub slide: f64,
    pub normal_g: f64,
    pub tcs: f64,
    pub abs: f64,
    pub front_slip: f64,
    pub rear_slip: f64,
    pub slip_ratio: f64,
    pub brake_light: f64,
    pub reverse_light: f64,
    pub started: bool,
    pub racing: bool,
    pub active: f64,
    pub slip: f64,
    pub boost: f64,
    pub combat: bool,
    pub rev_bonus: f64,
    pub mag: bool,
    pub no_brakes: bool,
    pub wheel_spin_avg: f64,
    pub slip_ratio_front: f64,
    pub slip_ratio_rear: f64,
}

impl BodyState {
    pub const fn zero() -> Self {
        Self {
            car_id: 0, d: 0.0, l: 0.0, vel: 0.0, side_vel: 0.0, yaw: 0.0, rot: 0.0,
            steer: 0.0, steer_demand: 0.0, throttle: 0.0, brake: 0.0, hand: 0.0, angle: 0.0,
            gear: 1, rpm: 934.0, shift: 0.0, shift_length: 0.0, shift_from: 0, drive_load: 0.0,
            reverse_hold: 0.0, request: 0.0, downshift: false, time: 0.0, wetness: 1.0,
            rain: 0.0, lamps: 0.0, assist_tour: true, manual: false, autopilot: false,
            wrecked: false, scrape: 0.0, body_wear: 0.0, grinding: 0.0, engine_damage: 0.0,
            alignment: 0.0, front_wheel: 0.0, rear_wheel: 0.0, wheel: 0.0, ax: 0.0, ay: 0.0,
            lat: 0.0, slide: 0.0, normal_g: 1.0, tcs: 0.0, abs: 0.0, front_slip: 0.0,
            rear_slip: 0.0, slip_ratio: 0.0, brake_light: 0.0, reverse_light: 0.0,
            started: false, racing: false, active: 0.0, slip: 0.0, boost:0.0, combat:false, rev_bonus:0.0, mag:false, no_brakes:false, wheel_spin_avg: 0.0,
            slip_ratio_front: 0.0, slip_ratio_rear: 0.0,
        }
    }
}

#[inline]
pub fn damp(a: f64, b: f64, lambda: f64, dt: f64) -> f64 {
    road::mix(a, b, 1.0 - (-lambda * dt).exp())
}

#[inline]
pub fn js_sign(x: f64) -> f64 {
    if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 }
}

#[inline]
pub fn pacejka_lateral(slip: f64) -> f64 {
    let x = slip.abs();
    if x < 1e-6 {
        return 0.0;
    }
    let peak = PEAK_FRONT_SLIP;
    let t = (x / peak).min(1.0);
    let rise = (t * PI * 0.5).sin();
    let over = (x - peak).max(0.0);
    let fall = 1.0 - 0.18 * (1.0 - (-over * 5.5).exp()) - 0.05 * (over / 0.9).min(1.0);
    js_sign(slip) * rise * fall
}

#[inline]
pub fn high_speed_steer_floor(speed: f64, steer_input: f64) -> f64 {
    // Mirrors src/steering.js: full ~6 deg floor at 200+ km/h, scaled by
    // meaningful steering input (0.2..0.6 of travel).
    let input = road::smooth(0.2, 0.6, steer_input.abs());
    HIGH_SPEED_STEER_FLOOR * road::smooth(48.0, 55.5, speed) * input
}

#[inline]
pub fn front_slip_angle(steer: f64, u: f64, v: f64, a: f64, r: f64) -> f64 {
    let sd = steer.sin();
    let cd = steer.cos();
    let vf = v + a * r;
    (u * sd - vf * cd).atan2((u * cd + vf * sd).abs().max(5.5))
}

#[inline]
pub fn clamp_steering_to_front_slip(desired: f64, u: f64, v: f64, a: f64, r: f64, hand: f64) -> f64 {
    if desired.abs() < 1e-5 {
        return desired;
    }
    let slip = front_slip_angle(desired, u, v, a, r);
    let excess = slip.abs() - PEAK_FRONT_SLIP;
    if excess <= 0.0 {
        return desired;
    }
    let post = pacejka_lateral(slip).abs();
    let give = 1.0 - post;
    let scale = 1.0 / (1.0 + excess * (2.1 + 1.8 * give) * (1.0 - 0.35 * road::clamp(hand, 0.0, 1.0)));
    desired * scale.max(0.62)
}

#[inline]
pub fn yaw_rate_damping(steer_input: f64, speed: f64, hand: f64) -> f64 {
    let released = 1.0 - road::smooth(0.02, 0.2, steer_input.abs());
    released * road::smooth(6.0, 34.0, speed) * (2.6 + 2.8 * (1.0 - road::clamp(hand, 0.0, 1.0) * 0.55))
}

fn set_ratio(b: &mut BodyState, cfg: &CarCfg, snap: bool) -> f64 {
    let gears = cfg.gears;
    let count = cfg.gear_count;
    let speed = (b.vel.abs()) * 3.6;
    let mut next = if b.vel < -0.08 || b.reverse_hold > 0.39 {
        -1
    } else {
        (b.gear.clamp(1, count as i32)) as i32
    };
    if !snap && b.manual && !b.autopilot && next > 0 {
        if speed < 3.7 && b.throttle < 0.03 && b.brake > 0.09 {
            next = 1;
        }
        if b.request != 0.0 && b.shift <= 0.0 {
            let selected = next + b.request.round() as i32;
            if selected >= 1 && selected <= count as i32 {
                let fraction = speed / gears[(selected - 1) as usize];
                if !(b.request < 0.0 && fraction > 0.985) && (b.request < 0.0 || fraction > 0.13) {
                    next = selected;
                }
            }
            b.request = 0.0;
        }
    } else {
        b.request = 0.0;
        let point = 0.819 + (if b.combat {0.19} else {0.15}) * b.throttle;
        while next > 0 && next < count as i32 && speed > gears[(next - 1) as usize] * point {
            next += 1;
        }
        while next > 1 && speed < gears[(next - 2) as usize] * (0.585 + 0.172 * b.throttle) {
            next -= 1;
        }
    }
    if next != b.gear && (snap || next == -1 || b.gear == -1 || b.shift <= 0.0) {
        if !snap && speed > 12.0 && next > 0 {
            let length = if next > b.gear {
                [0.151, 0.092, 0.243][b.car_id.clamp(0, 2) as usize]
            } else {
                0.126
            };
            b.shift_from = b.gear;
            b.shift = length;
            b.shift_length = length;
            b.downshift = next < b.gear;
        }
        b.gear = next;
    }
    let ratio_speed = if b.gear == -1 { 48.0 } else { gears[(b.gear - 1).clamp(0, count as i32 - 1) as usize] };
    speed / ratio_speed * cfg.redline
}

fn powertrain(b: &mut BodyState, cfg: &CarCfg, car: &CarSpec, dt: f64) -> (f64, f64, f64) {
    let u = b.vel;
    let speed = u.abs();
    let hand = b.hand;
    if b.reverse_hold > 0.39 {
        if b.throttle > 0.18 || b.brake < 0.125 || b.wrecked {
            b.reverse_hold = 0.0;
        }
    } else if !b.wrecked && b.brake > 0.47 && speed < 0.16 && b.throttle < 0.05 && hand < 0.1 && b.d > 0.04 {
        b.reverse_hold += dt;
    } else {
        b.reverse_hold = 0.0;
    }
    b.shift = (b.shift - dt).max(0.0);
    let coupled = set_ratio(b, cfg, b.wrecked);
    let back = b.gear < 0;
    let rev = cfg.redline;
    let throttle = if back {
        if b.reverse_hold > 0.39 { b.brake } else { 0.0 }
    } else {
        b.throttle
    };
    let brake = if b.wrecked {
        0.845
    } else if back {
        if b.reverse_hold < 0.39 { b.throttle.max(0.22) } else { 0.0 }
    } else {
        b.brake
    };
    b.brake_light = if b.wrecked {
        1.0
    } else if back {
        if b.throttle > 0.18 { b.throttle } else { 0.0 }
    } else {
        b.brake
    };
    b.reverse_light = if back && !b.wrecked { 1.0 } else { 0.0 };
    let idle = 917.0
        + (8.7 * b.time).sin() * 27.0
        + (14.5 * b.time).sin() * 14.0
        + b.engine_damage
            * ((31.3 * b.time).sin() * 65.0 + (11.9 * b.time).sin() * 42.0);
    let clutch = (idle + throttle * (2230.0 + hand * 2290.0) - speed * 119.0).max(idle);
    let rev_flare = b.tcs * 210.0 + hand * throttle * 1248.0;
    let paddle = b.manual && !b.autopilot && !b.wrecked && !back;
    let match_ = if paddle && b.downshift && b.shift > 0.0 {
        (PI * b.shift / b.shift_length).sin()
    } else {
        0.0
    };
    let raw_rpm = (clutch.max(coupled + rev_flare + match_ * 267.0)).clamp(810.0, rev);
    let target_rpm = if b.wrecked { idle } else { raw_rpm };
    b.rpm = damp(b.rpm, target_rpm, if b.shift > 0.0 { 24.0 } else { 14.0 }, dt);
    let load = b.rpm / rev;
    let opening = if paddle {
        (throttle * (1.0 - road::smooth(0.968, 1.0, load.max(coupled / rev)))).max(match_ * 0.15)
    } else {
        throttle * (1.0 - road::smooth(0.952, 1.008, load))
    };
    let boost_lag = if opening > b.drive_load { 1.0 / cfg.delivery } else { 20.0 };
    b.drive_load = damp(b.drive_load, opening, boost_lag, dt);
    let shift_cut = if b.shift > 0.0 {
        road::smooth(1.0, 0.77, b.shift / b.shift_length)
            * road::smooth(0.03, 0.59, b.shift / b.shift_length)
    } else {
        0.0
    };
    let torque = (0.735 + 0.465 * (((load + 0.13) * 2.522).clamp(0.0, PI)).sin()) * cfg.boost;
    let power = car.power * 745.7 * 0.893 / car.weight;
    let gear_index = (b.gear - 1).clamp(0, cfg.gear_count as i32 - 1) as usize;
    let coupled_speed = cfg.gears[gear_index] / 3.6;
    let kmh = speed * 3.6;
    let demand = if back {
        -b.drive_load * 5.31 * road::smooth(11.9, 10.43, speed)
    } else {
        b.drive_load * power * torque / coupled_speed * (1.0 - 0.83 * shift_cut)
            * road::smooth(car.speed + 2.0, car.speed - 5.0, kmh)
    };
    let drag = power / (car.speed / 3.6).powi(3) * speed * speed * 0.89;
    let rolling = 0.129 + 0.005 * speed;
    let scrub = b.scrape * (0.34 + 0.076 * speed + (0.00083 + 0.00126 * b.grinding) * speed * speed);
    let bent = b.body_wear * (0.271 + 0.000546 * speed * speed);
    let resist = drag + rolling + scrub + bent + (1.0 - throttle) * (0.373 + 0.692 * load) + hand * 0.29;
    let force = if b.wrecked {
        0.0
    } else {
        demand * (1.0 - 0.839 * brake) * (1.0 - 0.454 * b.engine_damage)
    };
    let overrun = if paddle {
        (1.0 - throttle) * 0.511 * load * load + road::smooth(1.0, 1.049, coupled / rev) * 1.71
    } else {
        0.0
    };
    (force, brake, resist + overrun)
}

fn axle_force(
    request: f64,
    alpha: f64,
    grip_axle: f64,
    priority: f64,
    modulation: f64,
    lock_mult: f64,
) -> (f64, f64, f64) {
    let raw = pacejka_lateral(alpha);
    let reserve = priority * raw;
    let limit = grip_axle * modulation * (1.0 - reserve * reserve).max(0.0).sqrt();
    let fx = request.clamp(-limit, limit);
    let room = (grip_axle * grip_axle - fx * fx).max(0.0).sqrt();
    let fy = (grip_axle * raw).clamp(-room, room) * lock_mult;
    let shortfall = (request - fx).abs();
    let loss = if shortfall > 0.01 {
        (shortfall / request.abs().max(1.0)).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (fx, fy, loss)
}

/// One 120 Hz physics substep. Mirrors src/chassis.js stepChassis for motion,
/// steering, powertrain, tire forces and yaw stability.
pub fn substep(b: &mut BodyState, input: Controls, dt: f64) {
    if dt <= 0.0 || !dt.is_finite() {
        return;
    }
    let car_id = b.car_id.clamp(0, 2) as usize;
    let mut tuned=SETUPS[car_id];
    let mut spec=CARS[car_id];
    tuned.redline += b.rev_bonus;
    spec.speed *= 1.0+b.boost;
    let cfg=&tuned;
    let car=&spec;

    let gas = if b.wrecked { 0.0 } else { input.throttle.clamp(0.0, 1.0) };
    b.throttle = damp(b.throttle, gas, if gas > b.throttle { 19.0 } else { 31.0 }, dt);
    let hand_in = if b.wrecked || b.no_brakes { 0.0 } else { input.hand.clamp(0.0, 1.0) };
    b.hand = damp(b.hand, hand_in, if hand_in > b.hand { 13.0 } else { 8.0 }, dt);
    let stop_in = if b.wrecked { 0.83 } else if b.no_brakes { 0.0 } else { input.brake.clamp(0.0, 1.0) };
    b.brake = damp(b.brake, stop_in, 26.0, dt);
    let turn_in = if b.wrecked || b.mag { 0.0 } else { input.turn.clamp(-1.0, 1.0) };
    if b.no_brakes && !b.wrecked { b.hand = 0.0; b.brake = 0.0; }
    let angle_rate = if b.autopilot {
        19.0
    } else if turn_in == 0.0 {
        13.4
    } else if turn_in * b.angle < 0.0 {
        16.0
    } else {
        12.0
    };
    b.angle = damp(b.angle, turn_in, angle_rate, dt);

    let auto = b.autopilot;
    let tour = b.assist_tour;
    let pilot = auto || tour;
    let u = b.vel;
    let v = b.side_vel;
    let r = b.rot;
    let speed = u.abs();

    let slope = road::grade(b.d);
    let incline = road::bank(b.d) - 0.00234 * b.l;
    let k = road::curve(b.d);
    let r_road = road::heading(b.d);
    let cy = b.yaw.cos();
    let sy = b.yaw.sin();
    let pitch_grade = (road::grade(b.d + 2.0) - road::grade(b.d - 2.0)) * 0.25;
    let vertical = (1.0 + speed * speed * pitch_grade / G).clamp(0.69, 1.251);
    b.normal_g = damp(b.normal_g, vertical, 8.0, dt);
    b.lamps = road::tunnel_shade(b.d);
    let wet = b.wetness * (1.0 - 0.54 * b.lamps);
    let coefficient = car.grip * (1.274 - 0.221 * wet) * (if pilot { 1.065 } else { 1.0 });
    let g_load = G * (b.normal_g + cfg.aero * speed * speed);

    let (drive, brake_eff, resistance) = powertrain(b, cfg, car, dt);

    let lat_transfer = (b.ay.abs() / G * 0.035).clamp(0.0, 0.063);
    let capacity = coefficient * g_load * (1.0 - lat_transfer);
    let transfer = (b.ax * cfg.height / (cfg.wb * g_load)).clamp(-0.255, 0.243);
    let weight_f = (cfg.front - transfer).clamp(0.241, 0.782);
    let front_grip = capacity * weight_f;
    let rear_grip = capacity * (1.0 - weight_f);
    let grip_total = capacity;

    let a = cfg.wb * (1.0 - cfg.front);
    let b_arm = cfg.wb * cfg.front;
    let dir = if u < -0.01 { -1.0 } else { 1.0 };
    let beta = v.atan2(2.4_f64.max(speed));
    let course = b.yaw + dir * beta;
    let reverse = dir < 0.0;

    let input_max = (speed * 0.887 * cfg.lock / cfg.wb)
        .min(capacity * (if pilot { 1.06 } else { 1.2 }) / speed.max(3.0));
    let preview = road::curve(b.d + u * (if auto { 0.138 } else { 0.103 }));
    let feed = if auto {
        1.0
    } else if b.racing {
        if tour { 0.281 } else { 0.143 }
    } else if tour {
        0.889
    } else {
        0.436
    };
    let r_feed = preview * u * feed / 0.82_f64.max(1.0 - b.l * preview);
    let straighten = road::clamp(speed * 0.53, 0.06, if pilot { 3.92 } else { 2.89 });
    let heading_error = road::clamp(course, -0.47, 0.47);
    let aim_assist = if reverse { 0.0 } else { r_feed - straighten * heading_error };
    let demand = (b.angle + b.alignment) * input_max * dir + (1.0 - 0.727 * b.hand) * aim_assist;
    let target = road::clamp(demand, -input_max * 1.215, input_max * 1.215);
    let low = 1.0 - road::smooth(3.0, 10.0, speed);
    let kinematic = (cfg.wb * target / speed.max(0.61)).atan() * dir;
    let slip_comp = target * speed * 0.00176 * dir;
    let rate_comp = road::clamp((target - r) * 0.098 * dir, -0.104, 0.104);
    let manual_angle = b.angle * cfg.lock;
    let mut desired = road::mix(kinematic + slip_comp + rate_comp, manual_angle, low);
    if !auto && !reverse {
        desired = clamp_steering_to_front_slip(desired, u, v, a, r, b.hand);
        let floor = high_speed_steer_floor(speed, b.angle);
        if floor > 0.0 && b.angle.abs() > 0.02 {
            let direction = if b.angle > 0.0 { 1.0 } else { -1.0 };
            // Keep at least the floor in the driver's requested direction
            // even if aim assist wants to countersteer.
            if desired * direction < floor {
                desired = direction * floor;
            }
        }
    }
    let bite = if auto { 0.0 } else {
        road::smooth(17.88, 24.0, speed) * road::smooth(0.35, 0.8, b.angle.abs())
    };
    let drift = bite * b.hand.max(b.brake);
    desired += bite * js_sign(b.angle) * 0.032 + drift * (beta * 0.72).clamp(-0.22, 0.22);
    let demand_with_rack = if b.wrecked { 0.0 } else { desired };
    b.steer_demand = demand_with_rack.clamp(-cfg.lock, cfg.lock);
    b.steer = damp(b.steer, b.steer_demand, 27.0, dt);
    let sd = b.steer.sin();
    let cd = b.steer.cos();
    let fwd_front = u * cd + (v + a * r) * sd;
    let front_slip = (u * sd - (v + a * r) * cd).atan2(fwd_front.abs().max(5.5));
    let rear_slip = (b_arm * r - v).atan2(speed.max(5.5));
    b.front_slip = front_slip;
    b.rear_slip = rear_slip;

    let rolling = if v.abs() > 0.31 {
        (speed / (0.64 * v.abs())).min(1.0)
    } else {
        1.0
    };
    let brake_demand = brake_eff * 16.42 * rolling;
    let f_bias = road::mix(cfg.brakes, weight_f, 0.536);
    let stop_f = brake_demand * f_bias;
    let service_r = brake_demand * (1.0 - f_bias);
    let stop_r = service_r + b.hand * 11.0 * rolling;
    let drive_f = drive * cfg.drive;
    let drive_r = drive * (1.0 - cfg.drive);
    let priority = if brake_eff > 0.052 { 0.78 } else if pilot { 0.93 } else { 0.79 };
    let rear_priority = if brake_eff > 0.052 { 0.968 } else { priority };
    let modulation = 1.0 - brake_eff * (0.058 + 0.074 * wet);

    let (fx0, fy0, loss_f) = axle_force(
        drive_f - dir * stop_f, front_slip, front_grip, priority, modulation, 1.0,
    );
    let (fx1, fy1, loss_r) = axle_force(
        drive_r - dir * stop_r,
        rear_slip,
        rear_grip,
        rear_priority * (1.0 - b.hand),
        modulation,
        1.0 - (0.71 - 0.31 * bite) * b.hand,
    );
    let fx = fx0 * cd - fy0 * sd;
    let fy1 = fy1 * (1.0 - 0.4 * drift * (1.0 - b.hand));
    let fy = fy0 * cd * (1.0 + 0.16 * bite) + fx0 * sd;
    let ax_total = fx + fx1;
    let ay_total = fy + fy1;

    let ground_x = -G * (slope * cy + incline * sy) * road::smooth(0.0, 1.6, speed);
    let ground_y = G * (slope * sy - incline * cy) * road::smooth(0.37, 3.5, speed);
    let longitudinal = ax_total + ground_x - dir * resistance;
    let lateral = ay_total + ground_y;

    let yaw_moment = (a * fy - b_arm * fy1) / cfg.inertia;
    let stability = ((if pilot { 3.83 } else { 2.47 }) + 4.78 * brake_eff)
        * (1.0 - 0.878 * b.hand)
        * road::smooth(3.0, 13.0, speed);
    let yaw_safe = road::clamp(grip_total / speed.max(6.0), 0.138, 2.1);
    let counter = beta * stability * (1.62 + road::smooth(0.07, 0.184, beta.abs()) * 2.21);
    let corrective = road::clamp((target - r) * stability + counter, -3.83, 3.83);
    let spin = road::clamp((r.abs() - yaw_safe * 1.24) * 5.58, 0.0, 6.6) * js_sign(r);
    let yaw_damp = if auto { 0.0 } else { yaw_rate_damping(b.angle, speed, b.hand) };
    let yaw_acc = 0.85 * bite * (turn_in - b.angle) + yaw_moment + corrective - spin * (1.0 - 0.63 * b.hand) - r * yaw_damp;
    let max_spin = if auto { 0.32 } else { 0.986 };
    let arrest = road::smooth(max_spin * 0.561, max_spin, b.yaw.abs()) * road::smooth(0.2, 3.0, speed);
    let mut next_r = road::clamp(r + (yaw_acc - js_sign(b.yaw) * arrest * 14.0) * dt, -3.15, 3.15);

    let turn_step = 0.5 * (r + next_r) * dt;
    let c = turn_step.cos();
    let sn = turn_step.sin();
    let ahead = u + longitudinal * dt;
    let across = v + lateral * dt;
    let mut next_u = ahead * c + across * sn;
    let mut next_v = across * c - ahead * sn;

    if (u >= 0.0 && b.gear > 0 && next_u < 0.0) || (u <= 0.0 && b.gear < 0 && next_u > 0.0) {
        next_u = 0.0;
    }
    if speed < 0.137 && gas < 0.01 && b.reverse_hold <= 0.39 {
        next_u = 0.0;
    }
    if (b.hand > 0.73 || hand_in > 0.78) && speed < 0.31 {
        next_u = 0.0;
    }
    if (b.wrecked && speed < 0.171) || (b.d == 0.0 && next_u < 0.0) {
        next_u = 0.0;
    }
    if speed < 7.0 {
        let slow_r = next_u * b.steer.tan() / cfg.wb;
        let residual = (next_v - slow_r * b_arm).abs() + 0.68 * (next_r - slow_r).abs();
        let calm = (1.0 - road::smooth(1.3, 7.0, speed))
            * (1.0 - road::smooth(0.22, 1.16, residual))
            * (1.0 - (-dt * 24.0).exp());
        next_r = road::mix(next_r, slow_r, calm);
        next_v = road::mix(next_v, slow_r * b_arm, calm);
    }
    if next_u == 0.0 && v.abs() < 0.07 && r.abs() < 0.065 {
        next_r = 0.0;
        next_v = 0.0;
    }
    next_v *= (-(arrest * 7.3 + if b.wrecked { 0.14 } else { 0.0 }) * dt).exp();

    b.vel = road::clamp(next_u, (-12.1_f64).min(u), u.max(car.speed / 3.6));
    b.side_vel = road::clamp(next_v, -39.0, 39.0);
    b.rot = next_r;
    let forward = b.vel * c - b.side_vel * sn;
    let right = b.vel * sn + b.side_vel * c;
    b.lat = forward * sy + right * cy;
    let progress = (forward * cy - right * sy) / (1.0 - b.l * k);
    b.d = road::clamp(b.d + progress * dt, 0.0, road::LENGTH);
    b.l += b.lat * dt;
    if b.d == 0.0 && b.vel < 0.0 {
        b.vel = 0.0;
    }
    b.yaw += 0.5 * (r + b.rot) * dt - (road::heading(b.d) - r_road);

    b.ax = damp(b.ax, ((forward - u) / dt).clamp(-17.0, 13.0), 13.0, dt);
    b.ay = damp(b.ay, ((right - v) / dt).clamp(-23.0, 23.0), 11.0, dt);
    b.slide = damp(b.slide, -beta, 14.0, dt);

    let wheel_forward = b.vel * cd + (b.side_vel + a * b.rot) * sd;
    let front_speed = wheel_forward / (cfg.radius - 0.012) * (1.0 - 0.073 * b.abs + cfg.drive * b.tcs * 0.08);
    let rear_speed = b.vel / cfg.radius * (1.0 - 0.075 * b.abs + 0.081 * b.tcs) * (1.0 - b.hand);
    b.front_wheel = (b.front_wheel + front_speed * dt) % TAU;
    b.rear_wheel = (b.rear_wheel + rear_speed * dt) % TAU;
    b.wheel = b.rear_wheel;

    let boost = loss_f.max(loss_r);
    let abs_target = if brake_eff > 0.28 && speed > 3.0 { (boost * 2.6).clamp(0.0, 1.0) } else { 0.0 };
    b.abs = damp(b.abs, abs_target, 23.0, dt);
    let tcs_target = if brake_eff < 0.1 && gas > 0.1 && b.hand < 0.5 && speed > 0.18 {
        (boost * 1.6).clamp(0.0, 1.0)
    } else {
        0.0
    };
    b.tcs = damp(b.tcs, tcs_target, 15.0, dt);

    let slip = front_slip.abs().max(rear_slip.abs());
    let scrub = road::smooth(0.083, 0.276, slip);
    let lock = b.hand * road::smooth(2.0, 18.0, speed);
    b.slip_ratio = scrub.max(lock).max(b.tcs * 0.24).max(b.abs * 0.27);
    b.slip_ratio_front = road::smooth(0.083, 0.276, front_slip.abs()).max(b.tcs * 0.24).max(b.abs * 0.27);
    b.slip_ratio_rear = road::smooth(0.083, 0.276, rear_slip.abs()).max(lock).max(b.tcs * 0.24).max(b.abs * 0.27);
    let motion = road::smooth(0.3, 3.5, speed + b.side_vel.abs());
    b.slip = damp(b.slip, (motion * (b.slip_ratio + b.scrape * 0.45)).clamp(0.0, 1.0), 20.0, dt);
    b.wheel_spin_avg = 0.5 * (b.front_wheel + b.rear_wheel);
}

pub fn read_input(buf: &[f32], slot: usize) -> BodyState {
    let base = slot * INPUT_STRIDE;
    let f = |i: usize| buf[base + i] as f64;
    let b = |i: usize| buf[base + i] > 0.5;
    let combat = b(56);
    let effect = |j: usize| if combat { buf[crate::COMBAT + j] as f64 } else { 0.0 };
    BodyState {
        car_id: f(I_CAR_ID).round() as i32,
        d: f(I_D),
        l: f(I_L),
        vel: f(I_VEL),
        side_vel: f(I_SIDE_VEL),
        yaw: f(I_YAW),
        rot: f(I_ROT),
        steer: f(I_STEER),
        steer_demand: f(I_STEER_DEMAND),
        throttle: f(I_THROTTLE),
        brake: f(I_BRAKE),
        hand: f(I_HAND),
        angle: f(I_ANGLE),
        gear: f(I_GEAR).round() as i32,
        rpm: f(I_RPM),
        shift: f(I_SHIFT),
        shift_length: f(I_SHIFT_LENGTH),
        drive_load: f(I_DRIVE_LOAD),
        reverse_hold: f(I_REVERSE_HOLD),
        request: f(I_REQUEST),
        downshift: b(I_DOWNSHIFT),
        time: f(I_TIME),
        wetness: f(I_WETNESS),
        rain: f(I_RAIN),
        lamps: f(I_LAMPS),
        assist_tour: b(I_TOUR),
        manual: b(I_MANUAL),
        autopilot: b(I_AUTOPILOT),
        wrecked: b(I_WRECKED),
        scrape: f(I_SCRAPE),
        body_wear: f(I_BODY_WEAR),
        grinding: f(I_GRINDING),
        engine_damage: f(I_ENGINE_DAMAGE),
        alignment: f(I_ALIGNMENT),
        front_wheel: f(I_FRONT_WHEEL),
        rear_wheel: f(I_REAR_WHEEL),
        wheel: f(I_WHEEL),
        ax: f(I_AX),
        ay: f(I_AY),
        lat: f(I_LAT),
        slide: f(I_SLIDE),
        normal_g: f(I_NORMAL_G),
        tcs: f(I_TCS),
        abs: f(I_ABS),
        front_slip: f(I_FRONT_SLIP),
        rear_slip: f(I_REAR_SLIP),
        slip_ratio: f(I_SLIP_RATIO),
        brake_light: f(I_BRAKE_LIGHT),
        reverse_light: f(I_REVERSE_LIGHT),
        shift_from: f(I_SHIFT_FROM).round() as i32,
        started: b(I_STARTED),
        racing: b(I_RACING),
        active: f(I_ACTIVE),
        slip: f(I_SLIP), boost: effect(13), combat, rev_bonus: effect(12),
        mag: effect(6) != 0.0, no_brakes: effect(15) == 1.0,
        wheel_spin_avg: 0.0,
        slip_ratio_front: 0.0,
        slip_ratio_rear: 0.0,
    }
}

pub fn write_output(buf: &mut [f32], slot: usize, b: &BodyState, prev: &BodyState, alpha: f64, substeps: u32) {
    let base = OUTPUT_BASE + slot * OUTPUT_STRIDE;
    let mut o = |i: usize, v: f64| buf[base + i] = v as f32;
    let d_i = road::mix(prev.d, b.d, alpha);
    let l_i = road::mix(prev.l, b.l, alpha);
    let yaw_i = road::mix(prev.yaw, b.yaw, alpha);
    let steer_i = road::mix(prev.steer, b.steer, alpha);
    let rpm_i = road::mix(prev.rpm, b.rpm, alpha);
    let fw_i = road::mix(prev.front_wheel, b.front_wheel, alpha);
    let rw_i = road::mix(prev.rear_wheel, b.rear_wheel, alpha);
    let pv = road::road_point(d_i, l_i, -0.00117 * l_i * l_i + 0.009);
    let p = Vec3::new(pv[0] as f32, pv[1] as f32, pv[2] as f32);
    let hd = road::heading(d_i);
    let heading_i = hd + yaw_i;
    let pitch_est = road::clamp(b.ax * SETUPS[b.car_id.clamp(0, 2) as usize].height * 0.00621, -0.048, 0.033);
    let roll_est = road::clamp(b.ay * SETUPS[b.car_id.clamp(0, 2) as usize].height * 0.00581, -0.072, 0.072);
    let pitch_i = pitch_est; // suspension spring response is updated by JS
    let roll_i = roll_est;
    let gear_code = if b.gear < 0 { -1.0 } else if b.gear == 0 { 0.0 } else { b.gear as f64 };

    o(O_D, b.d);
    o(O_L, b.l);
    o(O_VEL, b.vel);
    o(O_SIDE_VEL, b.side_vel);
    o(O_YAW, b.yaw);
    o(O_ROT, b.rot);
    o(O_STEER, b.steer);
    o(O_STEER_DEMAND, b.steer_demand);
    o(O_THROTTLE, b.throttle);
    o(O_BRAKE, b.brake);
    o(O_HAND, b.hand);
    o(O_ANGLE, b.angle);
    o(O_GEAR, b.gear as f64);
    o(O_RPM, b.rpm);
    o(O_SHIFT, b.shift);
    o(O_SHIFT_LENGTH, b.shift_length);
    o(O_DRIVE_LOAD, b.drive_load);
    o(O_REVERSE_HOLD, b.reverse_hold);
    o(O_REQUEST, b.request);
    o(O_DOWNSHIFT, if b.downshift { 1.0 } else { 0.0 });
    o(O_AX, b.ax);
    o(O_AY, b.ay);
    o(O_LAT, b.lat);
    o(O_SLIDE, b.slide);
    o(O_NORMAL_G, b.normal_g);
    o(O_TCS, b.tcs);
    o(O_ABS, b.abs);
    o(O_FRONT_SLIP, b.front_slip);
    o(O_REAR_SLIP, b.rear_slip);
    o(O_SLIP_RATIO, b.slip_ratio);
    o(O_BRAKE_LIGHT, b.brake_light);
    o(O_REVERSE_LIGHT, b.reverse_light);
    o(O_SHIFT_FROM, b.shift_from as f64);
    o(O_FRONT_WHEEL, b.front_wheel);
    o(O_REAR_WHEEL, b.rear_wheel);
    o(O_WHEEL, b.wheel);
    o(O_SPEED_MS, b.vel.abs());
    o(O_SPEED_KMH, b.vel.abs() * 3.6);
    o(O_ALPHA, alpha);
    o(O_SUBSTEPS, substeps as f64);
    o(O_X_INTERP, p.x as f64);
    o(O_Y_INTERP, p.y as f64);
    o(O_Z_INTERP, p.z as f64);
    o(O_HEADING_INTERP, heading_i);
    o(O_HEADING_DEG, heading_i.to_degrees().rem_euclid(360.0));
    o(O_PITCH_INTERP, pitch_i);
    o(O_ROLL_INTERP, roll_i);
    o(O_STEER_FL, steer_i);
    o(O_STEER_FR, steer_i);
    o(O_SPIN_FL, fw_i);
    o(O_SPIN_FR, fw_i);
    o(O_SPIN_RL, rw_i);
    o(O_SPIN_RR, rw_i);
    o(O_SLIP_RATIO_FL, b.slip_ratio_front);
    o(O_SLIP_RATIO_FR, b.slip_ratio_front);
    o(O_SLIP_RATIO_RL, b.slip_ratio_rear);
    o(O_SLIP_RATIO_RR, b.slip_ratio_rear);
    o(O_SLIP_ANGLE_FL, b.front_slip);
    o(O_SLIP_ANGLE_FR, b.front_slip);
    o(O_SLIP_ANGLE_RL, b.rear_slip);
    o(O_SLIP_ANGLE_RR, b.rear_slip);
    o(O_STEER_DEG, steer_i.to_degrees());
    o(O_RPM_INTERP, rpm_i);
    o(O_GEAR_CODE, gear_code);
    o(O_ROAD_HEADING, hd);
    o(O_GRADE, road::grade(d_i));
    o(O_BANK, road::bank(d_i));
    o(O_CURVE, road::curve(d_i));
    o(O_ALTITUDE, road::altitude(d_i));
    o(O_D_INTERP, d_i);
    o(O_L_INTERP, l_i);
    o(O_WHEEL_SPIN_AVG, 0.5 * (fw_i + rw_i));
    o(O_LAMPS, b.lamps);
    o(O_PITCH, pitch_est);
    o(O_ROLL, roll_est);
    o(O_HEAVE, (1.0 - b.normal_g) * 0.067);
    o(O_SLIP, b.slip);
    // Live force feedback channels: peak tire slip and shoulder contact.
    o(77, b.slip_ratio_front.max(b.slip_ratio_rear));
    let edge = b.l.abs()+0.82;
    o(78, if b.vel.abs()>4. && (3.72..4.36).contains(&edge) {1.} else {0.});
}
