#![allow(static_mut_refs)]

//! Racing Royale Auto WASM core.
//!
//! Zero-copy bridge: JS creates one Float32Array over `BUFFER` (linear WASM
//! memory) using `buf_ptr()` / `buf_len()`. JS writes body state and raw
//! controls into the input region, calls `step(...)` (which runs the fixed
//! 120 Hz substep loop), then reads the updated state + interpolated chassis
//! transforms from the output region — no serialization or JS object copies
//! cross the boundary.
//!
//! Buffer layout (all offsets in f32 elements, exported by functions):
//!   [0 .. 512)      INPUT  region: 8 bodies x INPUT_STRIDE (64) floats
//!   [512 .. 1280)   OUTPUT region: 8 bodies x OUTPUT_STRIDE (96) floats
//!   [1280 .. 1312)  SCRATCH region: road eval/projection/bounds (32 floats)
//! [1312 .. 1756) PACK: 17 records x 26 floats (AI + takedown state) and two brake prompt fields.

mod pack;
mod combat;
mod physics;
mod road;

use bytemuck::{Pod, Zeroable};
use physics::{BodyState, Controls, MAX_BODIES, INPUT_STRIDE, OUTPUT_STRIDE, TICK, TICK_HZ};
use wasm_bindgen::prelude::*;

const INPUT_BASE: usize = 0;
const OUTPUT_BASE: usize = INPUT_BASE + MAX_BODIES * INPUT_STRIDE; // 512
const SCRATCH_BASE: usize = OUTPUT_BASE + MAX_BODIES * OUTPUT_STRIDE; // 1280
const SCRATCH_LEN: usize = 32;
const PACK: usize = SCRATCH_BASE + SCRATCH_LEN;
const PACK_STRIDE: usize = pack::pack_stride_const();
const COMBAT:usize=PACK+PACK_STRIDE*17+2;
const BUF_LEN:usize=COMBAT+combat::SIZE;

// Scratch layout (offsets from SCRATCH_BASE):
const SC_EVAL: usize = 0; // 0..8: x,y,z,heading,grade,curve,bank,altitude
const SC_D: usize = 8;
const SC_L: usize = 9;
const SC_DIST_SQ: usize = 10;
const SC_BOUNDS: usize = 16; // 16..24: min_x,max_x,min_y,max_y,min_z,max_z,length,stage
const SC_LAMPS: usize = 24; // tunnel shade for a queried d

/// Flat, repr(C), Pod state/telemetry buffer shared with JavaScript as one
/// Float32Array view over WASM linear memory (zero per-frame copies).
#[repr(C)]
#[derive(Clone, Copy)]
struct CoreBuffer {
    data: [f32; BUF_LEN],
}
// [f32; 1312] exceeds bytemuck's const-generic array impls, so the flat
// f32-only struct asserts Pod/Zeroable manually (no padding in repr(C)).
unsafe impl Zeroable for CoreBuffer {
    fn zeroed() -> Self {
        Self { data: [0.0; BUF_LEN] }
    }
}
unsafe impl Pod for CoreBuffer {}

static mut BUFFER: CoreBuffer = CoreBuffer { data: [0.0; BUF_LEN] };
static mut ACC: [f64; MAX_BODIES] = [0.0; MAX_BODIES];
static mut PREV: [BodyState; MAX_BODIES] = [BodyState::zero(); MAX_BODIES];
static mut HAS_PREV: [bool; MAX_BODIES] = [false; MAX_BODIES];

#[inline]
fn buffer_ref() -> &'static CoreBuffer {
    unsafe { &*std::ptr::addr_of!(BUFFER) }
}

#[inline]
fn buffer_mut() -> &'static mut CoreBuffer {
    unsafe { &mut *std::ptr::addr_of_mut!(BUFFER) }
}

#[wasm_bindgen]
pub fn init_core() {
    road::ensure_init();
    {
        let buf = &mut buffer_mut().data;
        for v in buf.iter_mut() {
            *v = 0.0;
        }
    }
    unsafe {
        for i in 0..MAX_BODIES {
            ACC[i] = 0.0;
            PREV[i] = BodyState::zero();
            HAS_PREV[i] = false;
        }
    }
}

#[wasm_bindgen]
pub fn layout_version() -> u32 {
    1
}

/// Byte pointer to the flat Float32 state/telemetry buffer in WASM memory.
#[wasm_bindgen]
pub fn buf_ptr() -> usize {
    buffer_ref().data.as_ptr() as usize
}

/// Buffer length in f32 elements.
#[wasm_bindgen]
pub fn buf_len() -> usize {
    BUF_LEN
}

/// Buffer length in bytes (bytemuck cast of the Pod buffer).
#[wasm_bindgen]
pub fn buf_byte_len() -> usize {
    bytemuck::cast_slice::<f32, u8>(&buffer_ref().data).len()
}

#[wasm_bindgen]
pub fn max_bodies() -> usize {
    MAX_BODIES
}

#[wasm_bindgen]
pub fn input_stride() -> usize {
    INPUT_STRIDE
}

#[wasm_bindgen]
pub fn output_stride() -> usize {
    OUTPUT_STRIDE
}

/// f32 index (from buffer start) of a body's input block.
#[wasm_bindgen]
pub fn input_index(slot: usize) -> usize {
    INPUT_BASE + slot * INPUT_STRIDE
}

/// f32 index (from buffer start) of a body's output block.
#[wasm_bindgen]
pub fn output_index(slot: usize) -> usize {
    OUTPUT_BASE + slot * OUTPUT_STRIDE
}

#[wasm_bindgen]
pub fn scratch_index() -> usize {
    SCRATCH_BASE
}

#[wasm_bindgen]
pub fn scratch_len() -> usize {
    SCRATCH_LEN
}

#[wasm_bindgen]
pub fn tick_hz() -> u32 {
    TICK_HZ
}

#[wasm_bindgen]
pub fn tick_dt() -> f64 {
    TICK
}

/// Zero one body slot (input, output, accumulator and interpolation history).
#[wasm_bindgen]
pub fn reset_slot(slot: usize) {
    if slot >= MAX_BODIES {
        return;
    }
    {
        let buf = &mut buffer_mut().data;
        let ib = INPUT_BASE + slot * INPUT_STRIDE;
        let ob = OUTPUT_BASE + slot * OUTPUT_STRIDE;
        for i in 0..INPUT_STRIDE {
            buf[ib + i] = 0.0;
        }
        for i in 0..OUTPUT_STRIDE {
            buf[ob + i] = 0.0;
        }
    }
    unsafe {
        ACC[slot] = 0.0;
        PREV[slot] = BodyState::zero();
        HAS_PREV[slot] = false;
    }
}

/// Step one body slot with raw driver controls. Runs the fixed 120 Hz internal
/// substep loop and writes the current state + interpolated transform to the
/// output block. Returns the number of substeps executed.
#[wasm_bindgen]
pub fn step(slot: usize, dt: f32, throttle: f32, brake: f32, turn: f32, hand: f32) -> u32 {
    step_slot(
        slot,
        dt as f64,
        Controls {
            throttle: throttle as f64,
            brake: brake as f64,
            turn: turn as f64,
            hand: hand as f64,
        },
    )
}

#[wasm_bindgen]
pub fn step_player(dt: f32, throttle: f32, brake: f32, turn: f32, hand: f32) -> u32 {
    step(0, dt, throttle, brake, turn, hand)
}

/// Step every active body slot (player + up to 6 AI cars) for one frame.
/// Per-slot raw controls are read from input indices 60..63 so JS can write
/// the whole fleet into shared memory and make a single WASM call.
#[wasm_bindgen]
pub fn step_fleet(dt: f32) -> u32 {
    let mut total = 0u32;
    for slot in 0..MAX_BODIES {
        let (active, controls) = {
            let buf = &buffer_ref().data;
            let ib = INPUT_BASE + slot * INPUT_STRIDE;
            (
                buf[ib + physics::I_ACTIVE] > 0.5,
                Controls {
                    throttle: buf[ib + physics::I_CTRL_THROTTLE] as f64,
                    brake: buf[ib + physics::I_CTRL_BRAKE] as f64,
                    turn: buf[ib + physics::I_CTRL_TURN] as f64,
                    hand: buf[ib + physics::I_CTRL_HAND] as f64,
                },
            )
        };
        if active {
            total = total.wrapping_add(step_slot(slot, dt as f64, controls));
        }
    }
    total
}

fn step_slot(slot: usize, dt: f64, controls: Controls) -> u32 {
    if slot >= MAX_BODIES || !(dt > 0.0) || !dt.is_finite() {
        return 0;
    }
    let acc_prev = unsafe { ACC[slot] };
    let has_prev = unsafe { HAS_PREV[slot] };
    let stored_prev = unsafe { PREV[slot] };
    let mut state = {
        let buf = &buffer_ref().data;
        physics::read_input(buf, slot)
    };
    let mut prev = if has_prev { stored_prev } else { state };
    let mut acc = acc_prev + dt;
    let mut substeps = 0u32;
    if dt >= TICK - 1e-9 {
        while acc >= TICK - 1e-9 && substeps < physics::MAX_SUBSTEPS as u32 {
            prev = state;
            physics::substep(&mut state, controls, TICK);
            acc -= TICK;
            substeps += 1;
        }
        if substeps == physics::MAX_SUBSTEPS as u32 {
            acc = acc.rem_euclid(TICK);
        }
    } else if acc >= TICK - 1e-9 {
        prev = state;
        physics::substep(&mut state, controls, TICK);
        acc -= TICK;
        substeps = 1;
    } else {
        // Collision micro-substep: preserve exact subdivision timing.
        prev = state;
        physics::substep(&mut state, controls, dt);
        acc = 0.0;
        substeps = 1;
    }
    let alpha = if substeps > 0 { (acc / TICK).clamp(0.0, 1.0) } else { 0.0 };
    unsafe {
        ACC[slot] = acc;
        PREV[slot] = prev;
        HAS_PREV[slot] = true;
    }
    let buf = &mut buffer_mut().data;
    physics::write_output(buf, slot, &state, &prev, alpha, substeps);
    write_state_to_input(buf, slot, &state);
    substeps
}

/// Persist the stepped state back into the input block so `step_fleet` /
/// callers that do not refresh inputs every frame continue seamlessly.
fn write_state_to_input(buf: &mut [f32], slot: usize, b: &BodyState) {
    let i = INPUT_BASE + slot * INPUT_STRIDE;
    let mut w = |idx: usize, v: f64| buf[i + idx] = v as f32;
    w(physics::I_CAR_ID, b.car_id as f64);
    w(physics::I_D, b.d);
    w(physics::I_L, b.l);
    w(physics::I_VEL, b.vel);
    w(physics::I_SIDE_VEL, b.side_vel);
    w(physics::I_YAW, b.yaw);
    w(physics::I_ROT, b.rot);
    w(physics::I_STEER, b.steer);
    w(physics::I_STEER_DEMAND, b.steer_demand);
    w(physics::I_THROTTLE, b.throttle);
    w(physics::I_BRAKE, b.brake);
    w(physics::I_HAND, b.hand);
    w(physics::I_ANGLE, b.angle);
    w(physics::I_GEAR, b.gear as f64);
    w(physics::I_RPM, b.rpm);
    w(physics::I_SHIFT, b.shift);
    w(physics::I_SHIFT_LENGTH, b.shift_length);
    w(physics::I_DRIVE_LOAD, b.drive_load);
    w(physics::I_REVERSE_HOLD, b.reverse_hold);
    w(physics::I_REQUEST, b.request);
    w(physics::I_DOWNSHIFT, if b.downshift { 1.0 } else { 0.0 });
    w(physics::I_TIME, b.time);
    w(physics::I_WETNESS, b.wetness);
    w(physics::I_RAIN, b.rain);
    w(physics::I_LAMPS, b.lamps);
    w(physics::I_TOUR, if b.assist_tour { 1.0 } else { 0.0 });
    w(physics::I_MANUAL, if b.manual { 1.0 } else { 0.0 });
    w(physics::I_AUTOPILOT, if b.autopilot { 1.0 } else { 0.0 });
    w(physics::I_WRECKED, if b.wrecked { 1.0 } else { 0.0 });
    w(physics::I_SCRAPE, b.scrape);
    w(physics::I_BODY_WEAR, b.body_wear);
    w(physics::I_GRINDING, b.grinding);
    w(physics::I_ENGINE_DAMAGE, b.engine_damage);
    w(physics::I_ALIGNMENT, b.alignment);
    w(physics::I_FRONT_WHEEL, b.front_wheel);
    w(physics::I_REAR_WHEEL, b.rear_wheel);
    w(physics::I_WHEEL, b.wheel);
    w(physics::I_AX, b.ax);
    w(physics::I_AY, b.ay);
    w(physics::I_LAT, b.lat);
    w(physics::I_SLIDE, b.slide);
    w(physics::I_NORMAL_G, b.normal_g);
    w(physics::I_TCS, b.tcs);
    w(physics::I_ABS, b.abs);
    w(physics::I_FRONT_SLIP, b.front_slip);
    w(physics::I_REAR_SLIP, b.rear_slip);
    w(physics::I_SLIP_RATIO, b.slip_ratio);
    w(physics::I_BRAKE_LIGHT, b.brake_light);
    w(physics::I_REVERSE_LIGHT, b.reverse_light);
    w(physics::I_SHIFT_FROM, b.shift_from as f64);
    w(physics::I_STARTED, if b.started { 1.0 } else { 0.0 });
    w(physics::I_RACING, if b.racing { 1.0 } else { 0.0 });
    w(physics::I_ACTIVE, b.active);
    w(physics::I_SLIP, b.slip);
}

// ---------------------------------------------------------------------------
// Road-spline exports (shared with JS for telemetry/projection/bounds math)
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub fn road_heading(d: f64) -> f64 {
    road::heading(d)
}

#[wasm_bindgen]
pub fn road_grade(d: f64) -> f64 {
    road::grade(d)
}

#[wasm_bindgen]
pub fn road_curve(d: f64) -> f64 {
    road::curve(d)
}

#[wasm_bindgen]
pub fn road_bank(d: f64) -> f64 {
    road::bank(d)
}

#[wasm_bindgen]
pub fn road_altitude(d: f64) -> f64 {
    road::altitude(d)
}

#[wasm_bindgen]
pub fn road_tunnel_shade(d: f64) -> f64 {
    let v = road::tunnel_shade(d);
    buffer_mut().data[SCRATCH_BASE + SC_LAMPS] = v as f32;
    v
}

fn write_eval_scratch(vals: [f64; 8]) {
    let buf = &mut buffer_mut().data;
    for i in 0..8 {
        buf[SCRATCH_BASE + SC_EVAL + i] = vals[i] as f32;
    }
}

/// Evaluate the road spline at (d, l): writes
/// [x, y, z, heading, grade, curve, bank, altitude] into scratch[0..8].
#[wasm_bindgen]
pub fn road_eval(d: f64, l: f64) {
    write_eval_scratch(road::eval_road(d, l));
    let buf = &mut buffer_mut().data;
    buf[SCRATCH_BASE + SC_D] = d as f32;
    buf[SCRATCH_BASE + SC_L] = l as f32;
}

/// Evaluate world x/y/z for (d, l, h): writes [x, y, z] into scratch[0..3].
#[wasm_bindgen]
pub fn road_point_xyz(d: f64, l: f64, h: f64) {
    let p = road::road_point(d, l, h);
    let buf = &mut buffer_mut().data;
    buf[SCRATCH_BASE] = p[0] as f32;
    buf[SCRATCH_BASE + 1] = p[1] as f32;
    buf[SCRATCH_BASE + 2] = p[2] as f32;
}

/// Project a world (x, z) point onto the road spline. Writes eval channels
/// into scratch[0..8], d/l/distance_sq into scratch[8..11].
#[wasm_bindgen]
pub fn road_project(x: f64, z: f64) {
    let (d, l, _heading, dsq) = road::project_road(x, z);
    write_eval_scratch(road::eval_road(d, l));
    let buf = &mut buffer_mut().data;
    buf[SCRATCH_BASE + SC_D] = d as f32;
    buf[SCRATCH_BASE + SC_L] = l as f32;
    buf[SCRATCH_BASE + SC_DIST_SQ] = dsq as f32;
}

/// Compute route bounds and write
/// [min_x, max_x, min_y, max_y, min_z, max_z, length, stage] into scratch[16..24].
#[wasm_bindgen]
pub fn road_bounds() {
    let b = road::spline_bounds();
    let buf = &mut buffer_mut().data;
    for i in 0..8 {
        buf[SCRATCH_BASE + SC_BOUNDS + i] = b[i] as f32;
    }
}

/// Read scratch float at an offset (convenience for non-typed-array callers).
#[wasm_bindgen]
pub fn scratch_get(offset: usize) -> f32 {
    if offset >= SCRATCH_LEN {
        return 0.0;
    }
    buffer_ref().data[SCRATCH_BASE + offset]
}

/// Integrate relative pointer motion at the chassis rate. Front slip is in
/// radians. Beyond peak grip, progressively steer into the rear slide.
#[wasm_bindgen]
pub fn mouse_steer(previous:f32, dx:f32, front:f32, rear:f32, dt:f32) -> f32 {
    let load=(front.abs()/8_f32.to_radians()).min(1.);
    let gain=0.0055/(1.+2.1*load*load);
    let slide=((rear.abs()-0.08)/0.28).clamp(0.,1.);
    let target=-rear.signum()*slide*0.68;
    let align=1.-(-(1.6+slide*5.)*dt.clamp(0.,0.05)).exp();
    (previous+(target-previous)*align+dx*gain).clamp(-1.,1.)
}
