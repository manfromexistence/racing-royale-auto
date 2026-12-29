// Zero-copy JS wrapper around the Rust WASM core (wasm-core/).
// One Float32Array view is kept over WASM linear memory: game state is
// written straight into the input blocks, `wasm.step(...)` runs the fixed
// 120 Hz substep loop, and the updated state/interpolated transform is read
// straight back from the output blocks with no serialization or allocation.

// Input block layout (f32 indices) — keep in sync with wasm-core/src/physics.rs
const I = {
  CAR_ID: 0, D: 1, L: 2, VEL: 3, SIDE_VEL: 4, YAW: 5, ROT: 6, STEER: 7,
  STEER_DEMAND: 8, THROTTLE: 9, BRAKE: 10, HAND: 11, ANGLE: 12, GEAR: 13,
  RPM: 14, SHIFT: 15, SHIFT_LENGTH: 16, DRIVE_LOAD: 17, REVERSE_HOLD: 18,
  REQUEST: 19, DOWNSHIFT: 20, TIME: 21, WETNESS: 22, RAIN: 23, LAMPS: 24,
  TOUR: 25, MANUAL: 26, AUTOPILOT: 27, WRECKED: 28, SCRAPE: 29, BODY_WEAR: 30,
  GRINDING: 31, ENGINE_DAMAGE: 32, ALIGNMENT: 33, FRONT_WHEEL: 34, REAR_WHEEL: 35,
  WHEEL: 36, AX: 37, AY: 38, LAT: 39, SLIDE: 40, NORMAL_G: 41, TCS: 42, ABS: 43,
  FRONT_SLIP: 44, REAR_SLIP: 45, SLIP_RATIO: 46, BRAKE_LIGHT: 47, REVERSE_LIGHT: 48,
  SHIFT_FROM: 49, STARTED: 50, RACING: 51, ACTIVE: 52, SLIP: 53,
  CTRL_THROTTLE: 60, CTRL_BRAKE: 61, CTRL_TURN: 62, CTRL_HAND: 63,
};

// Output block layout (f32 indices) — keep in sync with wasm-core/src/physics.rs
const O = {
  D: 0, L: 1, VEL: 2, SIDE_VEL: 3, YAW: 4, ROT: 5, STEER: 6, STEER_DEMAND: 7,
  THROTTLE: 8, BRAKE: 9, HAND: 10, ANGLE: 11, GEAR: 12, RPM: 13, SHIFT: 14,
  SHIFT_LENGTH: 15, DRIVE_LOAD: 16, REVERSE_HOLD: 17, REQUEST: 18, DOWNSHIFT: 19,
  AX: 20, AY: 21, LAT: 22, SLIDE: 23, NORMAL_G: 24, TCS: 25, ABS: 26,
  FRONT_SLIP: 27, REAR_SLIP: 28, SLIP_RATIO: 29, BRAKE_LIGHT: 30, REVERSE_LIGHT: 31,
  SHIFT_FROM: 32, FRONT_WHEEL: 33, REAR_WHEEL: 34, WHEEL: 35,
  SPEED_MS: 36, SPEED_KMH: 37, ALPHA: 38, SUBSTEPS: 39,
  X_INTERP: 40, Y_INTERP: 41, Z_INTERP: 42, HEADING_INTERP: 43, HEADING_DEG: 44,
  PITCH_INTERP: 45, ROLL_INTERP: 46, STEER_FL: 47, STEER_FR: 48,
  SPIN_FL: 49, SPIN_FR: 50, SPIN_RL: 51, SPIN_RR: 52,
  SLIP_RATIO_FL: 53, SLIP_RATIO_FR: 54, SLIP_RATIO_RL: 55, SLIP_RATIO_RR: 56,
  SLIP_ANGLE_FL: 57, SLIP_ANGLE_FR: 58, SLIP_ANGLE_RL: 59, SLIP_ANGLE_RR: 60,
  STEER_DEG: 61, RPM_INTERP: 62, GEAR_CODE: 63,
  ROAD_HEADING: 64, GRADE: 65, BANK: 66, CURVE: 67, ALTITUDE: 68,
  D_INTERP: 69, L_INTERP: 70, WHEEL_SPIN_AVG: 71, LAMPS: 72,
  PITCH: 73, ROLL: 74, HEAVE: 75, SLIP: 76,
};

const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const flag = v => (v ? 1 : 0);

export class WasmEngine {
  constructor(wasm) {
    this.name = 'WASM';
    this.wasm = wasm;
    this.ptr = wasm.buf_ptr();
    this.len = wasm.buf_len();
    this.maxBodies = wasm.max_bodies();
    this.inputStride = wasm.input_stride();
    this.outputStride = wasm.output_stride();
    this.inBase = new Int32Array(this.maxBodies);
    this.outBase = new Int32Array(this.maxBodies);
    for (let i = 0; i < this.maxBodies; i++) {
      this.inBase[i] = wasm.input_index(i);
      this.outBase[i] = wasm.output_index(i);
    }
    this.scratchBase = wasm.scratch_index();
    this.tickHz = wasm.tick_hz();
    this.tickDt = wasm.tick_dt();
    wasm.init_core();
    this._view = null;
    this._viewBuffer = null;
    // Slot assignment: slot 0 is reserved for the player Drive body; slots
    // 1..7 host the race AI (Opponent) bodies.
    this.slots = new WeakMap();
    this.used = new Array(this.maxBodies).fill(null);
    this.lastUse = new Float64Array(this.maxBodies);
    this.clock = 0;
    this.boundsOut = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0, length: 0, stage: 0 };
  }

  // Cached Float32Array over WASM linear memory (recreated only if memory grows).
  view() {
    const memory = this.wasm.memory;
    if (!this._view || this._viewBuffer !== memory.buffer) {
      this._view = new Float32Array(memory.buffer, this.ptr, this.len);
      this._viewBuffer = memory.buffer;
    }
    return this._view;
  }

  slotFor(body) {
    let slot = this.slots.get(body);
    if (slot !== undefined && this.used[slot] === body) {
      this.lastUse[slot] = ++this.clock;
      return slot;
    }
    const isPlayer = typeof body.recover === 'function' && 'mode' in body;
    let chosen = -1;
    if (!isPlayer) {
      for (let i = 1; i < this.maxBodies; i++) {
        if (this.used[i] === null || this.used[i] === body) {
          chosen = i;
          break;
        }
      }
    } else if (this.used[0] === null || this.used[0] === body) {
      chosen = 0;
    }
    if (chosen < 0) {
      if (isPlayer) chosen = 0;
      else {
        let oldest = 1;
        let oldestClock = Infinity;
        for (let i = 1; i < this.maxBodies; i++) {
          if (this.lastUse[i] < oldestClock) {
            oldestClock = this.lastUse[i];
            oldest = i;
          }
        }
        chosen = oldest;
      }
    }
    if (this.used[chosen] !== body) {
      this.used[chosen] = body;
      this.wasm.reset_slot(chosen);
    }
    this.slots.set(body, chosen);
    this.lastUse[chosen] = ++this.clock;
    return chosen;
  }

  writeInput(body, base, view) {
    const s = body;
    view[base + I.CAR_ID] = s.carId ?? s.id ?? 0;
    view[base + I.D] = num(s.d);
    view[base + I.L] = num(s.l, 1.38);
    view[base + I.VEL] = num(s.vel);
    view[base + I.SIDE_VEL] = num(s.sideVel);
    view[base + I.YAW] = num(s.yaw);
    view[base + I.ROT] = num(s.rot);
    view[base + I.STEER] = num(s.steer);
    view[base + I.STEER_DEMAND] = num(s.steerDemand);
    view[base + I.THROTTLE] = num(s.throttle);
    view[base + I.BRAKE] = num(s.brake);
    view[base + I.HAND] = num(s.hand);
    view[base + I.ANGLE] = num(s.angle);
    view[base + I.GEAR] = num(s.gear, 1);
    view[base + I.RPM] = num(s.rpm, 934);
    view[base + I.SHIFT] = num(s.shift);
    view[base + I.SHIFT_LENGTH] = num(s.shiftLength);
    view[base + I.DRIVE_LOAD] = num(s.driveLoad);
    view[base + I.REVERSE_HOLD] = num(s.reverseHold);
    view[base + I.REQUEST] = num(s.request);
    view[base + I.DOWNSHIFT] = flag(s.downshift);
    view[base + I.TIME] = num(s.time);
    view[base + I.WETNESS] = num(s.wetness, 1);
    view[base + I.RAIN] = num(s.rain);
    view[base + I.LAMPS] = num(s.lamps);
    view[base + I.TOUR] = flag(s.assist === 'tour');
    view[base + I.MANUAL] = flag(s.manual);
    view[base + I.AUTOPILOT] = flag(s.autopilot);
    view[base + I.WRECKED] = flag(s.wrecked);
    view[base + I.SCRAPE] = num(s.scrape);
    view[base + I.BODY_WEAR] = num(s.bodyWear);
    view[base + I.GRINDING] = num(s.grinding);
    view[base + I.ENGINE_DAMAGE] = num(s.engineDamage);
    view[base + I.ALIGNMENT] = num(s.alignment);
    view[base + I.FRONT_WHEEL] = num(s.frontWheel);
    view[base + I.REAR_WHEEL] = num(s.rearWheel);
    view[base + I.WHEEL] = num(s.wheel);
    view[base + I.AX] = num(s.ax);
    view[base + I.AY] = num(s.ay);
    view[base + I.LAT] = num(s.lat);
    view[base + I.SLIDE] = num(s.slide);
    view[base + I.NORMAL_G] = num(s.normalG, 1);
    view[base + I.TCS] = num(s.tcs);
    view[base + I.ABS] = num(s.abs);
    view[base + I.FRONT_SLIP] = num(s.frontSlip);
    view[base + I.REAR_SLIP] = num(s.rearSlip);
    view[base + I.SLIP_RATIO] = num(s.slipRatio);
    view[base + I.BRAKE_LIGHT] = num(s.brakeLight);
    view[base + I.REVERSE_LIGHT] = num(s.reverseLight);
    view[base + I.SHIFT_FROM] = num(s.shiftFrom);
    view[base + I.STARTED] = flag(s.started);
    view[base + I.RACING] = flag(s.racing);
    view[base + I.ACTIVE] = 1;
    view[base + I.SLIP] = num(s.slip);
  }

  readOutput(body, base, view) {
    const s = body;
    s.d = view[base + O.D];
    s.l = view[base + O.L];
    s.vel = view[base + O.VEL];
    s.sideVel = view[base + O.SIDE_VEL];
    s.yaw = view[base + O.YAW];
    s.rot = view[base + O.ROT];
    s.steer = view[base + O.STEER];
    s.steerDemand = view[base + O.STEER_DEMAND];
    s.throttle = view[base + O.THROTTLE];
    s.brake = view[base + O.BRAKE];
    s.hand = view[base + O.HAND];
    s.angle = view[base + O.ANGLE];
    s.gear = Math.round(view[base + O.GEAR]);
    s.rpm = view[base + O.RPM];
    s.shift = view[base + O.SHIFT];
    s.shiftLength = view[base + O.SHIFT_LENGTH];
    s.driveLoad = view[base + O.DRIVE_LOAD];
    s.reverseHold = view[base + O.REVERSE_HOLD];
    s.request = view[base + O.REQUEST];
    s.downshift = view[base + O.DOWNSHIFT] > 0.5;
    s.ax = view[base + O.AX];
    s.ay = view[base + O.AY];
    s.lat = view[base + O.LAT];
    s.slide = view[base + O.SLIDE];
    s.normalG = view[base + O.NORMAL_G];
    s.tcs = view[base + O.TCS];
    s.abs = view[base + O.ABS];
    s.frontSlip = view[base + O.FRONT_SLIP];
    s.rearSlip = view[base + O.REAR_SLIP];
    s.slipRatio = view[base + O.SLIP_RATIO];
    s.brakeLight = view[base + O.BRAKE_LIGHT];
    s.reverseLight = view[base + O.REVERSE_LIGHT];
    s.shiftFrom = Math.round(view[base + O.SHIFT_FROM]);
    s.frontWheel = view[base + O.FRONT_WHEEL];
    s.rearWheel = view[base + O.REAR_WHEEL];
    s.wheel = view[base + O.WHEEL];
    s.lamps = view[base + O.LAMPS];
    s.slip = view[base + O.SLIP];
    s.tireBuzz=view[base+77];s.curb=view[base+78];
  }

  // Called by chassis.js stepChassis for every player / race-AI body.
  step(body, input, dt) {
    const slot = this.slotFor(body);
    if (slot < 0) return false;
    const view = this.view();
    const ib = this.inBase[slot];
    const ob = this.outBase[slot];
    this.writeInput(body, ib, view);
    const combat=body.race?.combat;
    view[ib+56]=combat?1:0;
    const throttle = num(input?.throttle);
    const brake = num(input?.brake);
    const turn = num(input?.turn);
    const hand = num(input?.hand);
    this.wasm.step(
      slot,
      Number.isFinite(dt) && dt > 0 ? dt : this.tickDt,
      throttle,
      brake,
      turn,
      hand
    );
    this.readOutput(body, ob, view);
    return true;
  }

  // Batch step of active fleet slots using controls stored in each input
  // block at indices 60..63. Returns total 120 Hz substeps executed.
  stepFleet(dt) {
    return this.wasm.step_fleet(Number.isFinite(dt) && dt > 0 ? dt : this.tickDt);
  }

  // ---- Road-spline projection/bounds math (zero-copy scratch view) ----
  evalRoad(d, l = 0) {
    const view = this.view();
    this.wasm.road_eval(d, l);
    return view;
  }

  roadPointXZ(d, l = 0) {
    const view = this.evalRoad(d, l);
    const sb = this.scratchBase;
    return { x: view[sb], y: view[sb + 2] };
  }

  headingAt(d) {
    const view = this.evalRoad(d, 0);
    return view[this.scratchBase + 3];
  }

  projectRoad(x, z) {
    const view = this.view();
    this.wasm.road_project(x, z);
    const sb = this.scratchBase;
    return { d: view[sb + 8], l: view[sb + 9], distSq: view[sb + 10] };
  }

  roadBounds() {
    const view = this.view();
    this.wasm.road_bounds();
    const sb = this.scratchBase + 16;
    const out = this.boundsOut;
    out.minX = view[sb]; out.maxX = view[sb + 1];
    out.minY = view[sb + 2]; out.maxY = view[sb + 3];
    out.minZ = view[sb + 4]; out.maxZ = view[sb + 5];
    out.length = view[sb + 6]; out.stage = view[sb + 7];
    return out;
  }
}
