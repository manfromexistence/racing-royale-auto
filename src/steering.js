// Shared high-speed steering assist. The exact same constants and curve are
// implemented in wasm-core/src/physics.rs so ?engine=js and ?engine=wasm
// respond identically to A/D input.

export const PEAK_FRONT_SLIP = 8 * Math.PI / 180; // 8 deg target front slip peak
export const HIGH_SPEED_STEER_FLOOR = 0.105; // ~6 deg minimum at 200+ km/h

const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
const smooth = (a, b, x) => {
  const f = clamp01((x - a) / (b - a));
  return f * f * (3 - 2 * f);
};

// Normalized Pacejka-style lateral curve: rises smoothly to 1.0 at the peak
// slip angle (~8 deg), then falls gently to a forgiving post-peak plateau
// (~0.82) so a handbrake or hard-cornering slide stays controllable instead
// of snapping into an instant spin.
export function pacejkaLateral(slip, peak = PEAK_FRONT_SLIP) {
  const x = Math.abs(slip);
  if (x < 1e-6) return 0;
  const t = Math.min(1, x / peak);
  const rise = Math.sin(t * Math.PI * 0.5);
  const over = Math.max(0, x - peak);
  const fall = 1 - 0.18 * (1 - Math.exp(-over * 5.5)) - 0.05 * Math.min(1, over / 0.9);
  return Math.sign(slip) * rise * fall;
}

// Minimum front-wheel angle (rad) that scales in from ~173 km/h and reaches
// the full ~6 deg floor at 200 km/h (55.6 m/s). Scaled smoothly by meaningful
// driver steering input (0.2..0.6 of travel) so minor lane corrections and a
// released wheel stay naturally gentle.
export function highSpeedSteerFloor(speed, steerInput) {
  const input = smooth(0.2, 0.6, Math.abs(steerInput));
  return HIGH_SPEED_STEER_FLOOR * smooth(48, 55.5, speed) * input;
}

export function frontSlipAngle(steer, u, v, a, r) {
  const sd = Math.sin(steer), cd = Math.cos(steer);
  const vf = v + a * r;
  return Math.atan2(u * sd - vf * cd, Math.max(5.5, Math.abs(u * cd + vf * sd)));
}

// Slip-angle-clamped steering assist. When the estimated front slip is past
// the 8 deg Pacejka peak, softly pull the requested lock back toward the peak
// angle. The pull uses the post-peak part of the curve, so it is firm at the
// limit but forgiving during a drift (handbrake keeps more of the lock).
export function clampSteeringToFrontSlip(desired, u, v, a, r, hand = 0) {
  if (Math.abs(desired) < 1e-5) return desired;
  const slip = frontSlipAngle(desired, u, v, a, r);
  const excess = Math.abs(slip) - PEAK_FRONT_SLIP;
  if (excess <= 0) return desired;
  const post = Math.abs(pacejkaLateral(slip)); // 1.0 at peak -> ~0.82 plateau
  const give = 1 - post;
  const scale = 1 / (1 + excess * (2.1 + 1.8 * give) * (1 - 0.35 * clamp01(hand)));
  return desired * Math.max(0.62, scale);
}

// Speed-scaled yaw-rate damping, strongest when the driver has released the
// steering (or is near centre) so the nose snaps straight without wobbling.
// Handbrake slides reduce it so rotation stays controllable.
export function yawRateDamping(steerInput, speed, hand = 0) {
  const released = 1 - smooth(0.02, 0.2, Math.abs(steerInput));
  return released * smooth(6, 34, speed) * (2.6 + 2.8 * (1 - clamp01(hand) * 0.55));
}
