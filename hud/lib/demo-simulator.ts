import type { TelemetryData, TransmissionMode } from './telemetry';
import {
  DEFAULT_DRIVERS,
  DEFAULT_SAMPLED_TRACK,
  SMOOTH_DEFAULT_TRACK,
  sampleTrackAt,
} from './track-data';

export type DemoScenarioId =
  | 'qualifying'
  | 'battle'
  | 'redline'
  | 'braking'
  | 'lowfuel';

export interface DemoScenarioMeta {
  id: DemoScenarioId;
  label: string;
}

export const DEMO_SCENARIOS: DemoScenarioMeta[] = [
  { id: 'qualifying', label: 'Hot Lap' },
  { id: 'battle', label: 'Pack Battle' },
  { id: 'redline', label: 'Redline Shift' },
  { id: 'braking', label: 'Hard Braking' },
  { id: 'lowfuel', label: 'Low Fuel' },
];

// Gear ratio upper speed ceilings (km/h) for a GT3-spec twin-turbo coupe
const GEAR_MAX_SPEED = [0, 74, 118, 162, 205, 250, 304];

export interface SimulatorState {
  elapsedSec: number;
  lapProgress: number; // 0..1 around the circuit
  lap: number;
  lapTimeMs: number;
  totalTimeMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  odometerKm: number;
  fuelPct: number;
  speedKmh: number;
  gear: number;
  rpm: number;
  throttle: number;
  brake: number;
  boostKpa: number;
  position: number;
  shiftCooldownSec: number;
  scenario: DemoScenarioId;
  transmission: TransmissionMode;
  tireWear: { fl: number; fr: number; rl: number; rr: number };
}

export function createSimulatorState(
  scenario: DemoScenarioId = 'qualifying',
  transmission: TransmissionMode = 'AT'
): SimulatorState {
  return {
    elapsedSec: 0,
    lapProgress: 0.94,
    lap: 1,
    lapTimeMs: 155650,
    totalTimeMs: 155650,
    lastLapMs: null,
    bestLapMs: null,
    odometerKm: 37.3,
    fuelPct: scenario === 'lowfuel' ? 11.4 : 82,
    speedKmh: 234,
    gear: 5,
    rpm: 6950,
    throttle: 0.94,
    brake: 0,
    boostKpa: 118,
    position: scenario === 'battle' ? 6 : 7,
    shiftCooldownSec: 0,
    scenario,
    transmission,
    tireWear:
      scenario === 'lowfuel'
        ? { fl: 29, fr: 22, rl: 36, rr: 31 }
        : { fl: 86, fr: 83, rl: 89, rr: 87 },
  };
}

/**
 * Computes target driving profile (speed, throttle, brake) from scenario & time.
 */
function computeTargetInputs(
  state: SimulatorState
): { targetSpeed: number; throttle: number; brake: number } {
  const t = state.elapsedSec;
  switch (state.scenario) {
    case 'redline': {
      // Sustained high-RPM acceleration & rapid upshifts past redline
      const cycle = t % 4.2;
      if (cycle < 3.6) {
        const accel = cycle / 3.6;
        return { targetSpeed: 185 + accel * 112, throttle: 1.0, brake: 0 };
      }
      return { targetSpeed: 195, throttle: 0.2, brake: 0.72 };
    }
    case 'braking': {
      // Dramatic threshold braking into hairpins + brief ABS activation
      const cycle = t % 6.0;
      if (cycle < 2.2) {
        return { targetSpeed: 268, throttle: 0.98, brake: 0 };
      }
      if (cycle < 4.1) {
        const b = Math.sin(((cycle - 2.2) / 1.9) * Math.PI);
        return { targetSpeed: 88, throttle: 0.0, brake: 0.38 + b * 0.62 };
      }
      return { targetSpeed: 192, throttle: 0.85, brake: 0 };
    }
    case 'battle': {
      // Dynamic mid-pack slipstream wave
      const wave = Math.sin(t * 0.55) * 32 + Math.sin(t * 1.4) * 14;
      const targetSpeed = Math.max(125, Math.min(286, 224 + wave));
      const throttle = wave > -10 ? 0.82 + (wave / 46) * 0.18 : 0.22;
      const brake = wave < -18 ? Math.min(0.85, (-wave - 18) / 30) : 0;
      return { targetSpeed, throttle, brake };
    }
    case 'lowfuel': {
      // Lift-and-coast fuel saving rhythm
      const cycle = t % 7.5;
      if (cycle < 3.2) return { targetSpeed: 222, throttle: 0.76, brake: 0 };
      if (cycle < 5.0) return { targetSpeed: 175, throttle: 0.12, brake: 0.08 };
      return { targetSpeed: 120, throttle: 0.0, brake: 0.58 };
    }
    case 'qualifying':
    default: {
      // Natural circuit rhythm combining long straight, sweepers, and braking zones
      const s = state.lapProgress;
      const inBackStraight = s > 0.86 || s < 0.14;
      if (inBackStraight) {
        return { targetSpeed: 282, throttle: 0.98, brake: 0 };
      }
      const wave =
        Math.sin(t * 0.62) * 58 + Math.cos(t * 0.29) * 34;
      const rawTarget = 198 + wave;
      const clamped = Math.max(92, Math.min(286, rawTarget));
      const delta = clamped - state.speedKmh;
      if (delta > 6) {
        return { targetSpeed: clamped, throttle: Math.min(1, 0.55 + delta / 55), brake: 0 };
      }
      if (delta < -10) {
        return { targetSpeed: clamped, throttle: 0, brake: Math.min(1, -delta / 70) };
      }
      return { targetSpeed: clamped, throttle: 0.64, brake: 0 };
    }
  }
}

export function stepSimulator(state: SimulatorState, rawDt: number): TelemetryData {
  const dt = Math.min(0.05, Math.max(0.001, rawDt));
  state.elapsedSec += dt;
  state.shiftCooldownSec = Math.max(0, state.shiftCooldownSec - dt);

  const { targetSpeed, throttle, brake } = computeTargetInputs(state);

  // Smooth pedal response
  state.throttle += (throttle - state.throttle) * Math.min(1, dt * 11);
  state.brake += (brake - state.brake) * Math.min(1, dt * 13);

  // Speed integration
  const speedDiff = targetSpeed - state.speedKmh;
  const accelRate = speedDiff > 0 ? (state.scenario === 'redline' ? 38 : 26) : 52;
  state.speedKmh += Math.sign(speedDiff) * Math.min(Math.abs(speedDiff), accelRate * dt);
  state.speedKmh = Math.max(24, Math.min(302, state.speedKmh));

  // Distance & lap progression (realistic 15 km loop feel compressed slightly for visible map motion)
  const kmPerSec = state.speedKmh / 3600;
  state.odometerKm += kmPerSec * dt;
  const prevProgress = state.lapProgress;
  // ~70s visual demo loop speed factor so moving dots are clearly alive
  state.lapProgress = (state.lapProgress + (state.speedKmh / 14500) * dt) % 1;

  state.lapTimeMs += dt * 1000;
  state.totalTimeMs += dt * 1000;

  if (state.lapProgress < prevProgress && state.elapsedSec > 10) {
    state.lastLapMs = state.lapTimeMs;
    if (state.bestLapMs === null || state.lapTimeMs < state.bestLapMs) {
      state.bestLapMs = state.lapTimeMs;
    }
    state.lapTimeMs = 0;
    state.lap = state.lap >= 3 ? 1 : state.lap + 1;
  }

  // Gear & RPM calculation
  let desiredGear = 1;
  for (let g = 1; g <= 6; g++) {
    if (state.speedKmh <= GEAR_MAX_SPEED[g] * 0.96 || g === 6) {
      desiredGear = g;
      break;
    }
  }
  if (desiredGear !== state.gear && state.shiftCooldownSec <= 0) {
    state.gear = desiredGear;
    state.shiftCooldownSec = 0.28;
  }

  const gearFloor = state.gear === 1 ? 0 : GEAR_MAX_SPEED[state.gear - 1] * 0.56;
  const gearCeil = GEAR_MAX_SPEED[state.gear];
  const speedRatio = Math.max(0, Math.min(1.06, (state.speedKmh - gearFloor) / (gearCeil - gearFloor)));
  const targetRpm =
    state.scenario === 'redline'
      ? 6100 + speedRatio * 2380
      : 3200 + speedRatio * 4850;
  state.rpm += (targetRpm - state.rpm) * Math.min(1, dt * 14);

  // Brief torque cut on upshift
  if (state.shiftCooldownSec > 0.19) {
    state.rpm *= 0.985;
  }

  // Turbo boost spool follows throttle and RPM
  const rpmLoad = Math.max(0, (state.rpm - 2400) / 6000);
  const targetBoost =
    state.throttle > 0.15
      ? -10 + state.throttle * rpmLoad * 185
      : -68 + (1 - state.brake) * 14;
  state.boostKpa += (targetBoost - state.boostKpa) * Math.min(1, dt * 6.5);

  // Fuel & tire wear
  const burnRate = state.scenario === 'lowfuel' ? 0.08 : 0.035;
  state.fuelPct = Math.max(4, state.fuelPct - burnRate * state.throttle * dt);
  if (state.fuelPct <= 4.1 && state.scenario !== 'lowfuel') state.fuelPct = 82;

  const wearScale = (0.04 + state.brake * 0.18 + Math.abs(Math.sin(state.elapsedSec)) * 0.03) * dt;
  state.tireWear.fl = Math.max(12, state.tireWear.fl - wearScale * 1.15);
  state.tireWear.fr = Math.max(12, state.tireWear.fr - wearScale * 1.25);
  state.tireWear.rl = Math.max(15, state.tireWear.rl - wearScale * 0.95);
  state.tireWear.rr = Math.max(15, state.tireWear.rr - wearScale * 1.0);

  // Position dynamics in battle mode
  if (state.scenario === 'battle') {
    const phase = Math.sin(state.elapsedSec * 0.28);
    state.position = phase > 0.45 ? 5 : phase < -0.45 ? 7 : 6;
  } else if (state.scenario === 'qualifying') {
    state.position = 7;
  } else if (state.scenario === 'redline') {
    state.position = 4;
  }

  // Player & rival track positions
  const playerPos = sampleTrackAt(DEFAULT_SAMPLED_TRACK, state.lapProgress);
  const rivalList = [];
  const leaderboard = [];

  for (let i = 0; i < DEFAULT_DRIVERS.length; i++) {
    const pos = i + 1;
    const isPlayer = pos === state.position;
    const driver = isPlayer ? DEFAULT_DRIVERS[6] : DEFAULT_DRIVERS[i];
    const gapJitter = Math.sin(state.elapsedSec * 0.9 + i * 1.3) * 0.18;
    const playerGap = 7.744 + Math.sin(state.elapsedSec * 0.22) * 0.85;
    const gapAbove = 3.103 + Math.sin(state.elapsedSec * 0.65) * 0.42;
    const gapBelow = 1.689 + Math.cos(state.elapsedSec * 0.55) * 0.34;

    leaderboard.push({
      position: pos,
      name: driver.name,
      country: driver.country,
      gapSec: pos === 1 ? 0 : Math.max(0.2, pos * 0.9 + gapJitter),
      intervalAboveSec: isPlayer ? gapAbove : undefined,
      intervalBelowSec: isPlayer ? gapBelow : undefined,
      isPlayer,
      carColor: driver.color,
    });

    if (!isPlayer) {
      const rankDelta = state.position - pos;
      const jitter = Math.sin(state.elapsedSec * 0.32 + pos * 0.9) * 0.003;
      const offset =
        Math.abs(rankDelta) === 1
          ? rankDelta * (state.scenario === 'battle' ? 0.015 : 0.024) + jitter
          : rankDelta > 0
            ? 0.065 + (rankDelta - 1) * 0.058 + jitter
            : -0.075 + (rankDelta + 1) * 0.044 + jitter;
      const pt = sampleTrackAt(DEFAULT_SAMPLED_TRACK, state.lapProgress + offset);
      rivalList.push({
        id: `rival-${pos}`,
        x: pt.x,
        y: pt.y,
        heading: pt.heading,
        color: pos === 1 ? '#ffffff' : Math.abs(rankDelta) <= 1 ? '#ef4444' : '#cbd5e1',
        position: pos,
        name: driver.name,
      });
    }
  }

  const gapAboveSec = 3.103 + Math.sin(state.elapsedSec * 0.65) * 0.42;
  const gapBelowSec = 1.689 + Math.cos(state.elapsedSec * 0.55) * 0.34;
  const playerGapSec = 7.744 + Math.sin(state.elapsedSec * 0.22) * 0.85;

  const heatPulse = Math.sin(state.elapsedSec * 0.7) * 0.08;
  const absActive = state.brake > 0.72;
  const tcsActive = state.throttle > 0.94 && state.gear <= 2;
  const asmActive = state.scenario === 'braking' && state.brake > 0.82;

  return {
    speedKmh: state.speedKmh,
    rpm: state.rpm,
    maxRpm: 8500,
    redlineRpm: 7200,
    gear: state.gear,
    transmission: state.transmission,
    throttle: state.throttle,
    brake: state.brake,
    boostKpa: state.boostKpa,
    fuelPct: state.fuelPct,
    odometerKm: state.odometerKm,
    position: state.position,
    totalCars: 20,
    lap: state.lap,
    totalLaps: 3,
    lapTimeMs: state.lapTimeMs,
    totalTimeMs: state.totalTimeMs,
    lastLapMs: state.lastLapMs,
    bestLapMs: state.bestLapMs,
    historyLap: state.lap,
    windSpeedMs: 3.6 + Math.sin(state.elapsedSec * 0.35) * 0.6,
    windAngleDeg: 28 + Math.sin(state.elapsedSec * 0.2) * 14,
    trackTempC: 31.4 + Math.sin(state.elapsedSec * 0.12) * 0.8,
    airTempC: 22.8 + Math.cos(state.elapsedSec * 0.1) * 0.3,
    surfaceWetPct: state.scenario === 'lowfuel' ? 18 : 4,
    turnLeft: false,
    turnRight: false,
    gapAboveSec,
    gapBelowSec,
    playerGapSec,
    fuelLapsRemaining: Number(((state.fuelPct / 100) * 5.8).toFixed(1)),
    tires: {
      fl: state.tireWear.fl,
      fr: state.tireWear.fr,
      rl: state.tireWear.rl,
      rr: state.tireWear.rr,
      compound: state.scenario === 'lowfuel' ? 'RM' : 'RH',
      flTemp: 0.56 + state.brake * 0.26 + heatPulse,
      frTemp: 0.61 + state.brake * 0.28 + heatPulse,
      rlTemp: 0.48 + state.throttle * 0.16,
      rrTemp: 0.5 + state.throttle * 0.17,
    },
    assists: {
      tcs: true,
      tcsActive,
      abs: true,
      absActive,
      asm: true,
      asmActive,
      countersteer: false,
      brakeBalance: state.scenario === 'braking' ? -1 : 0,
      fuelMap: state.scenario === 'lowfuel' ? 6 : 1,
    },
    leaderboard,
    trackPoints: SMOOTH_DEFAULT_TRACK,
    playerPos,
    rivals: rivalList,
  };
}
