// Bridges the live game state (Drive + race + climate + sectors) into the
// React GT7 HUD API exposed at window.RacingRoyaleHUD. Every value here is
// derived from the real running simulation.
import {
  clamp, heading, altitude, tunnelShade, roadPoint, LENGTH, STAGE, sections, stageAt
} from './route.js';
import { setup } from './chassis.js';
import { lineup } from './motor.js';

const RAD = 180 / Math.PI;
const WEATHER_WIND = [28, 145, 205, 62];
const WEATHER_TRACK_OFFSET = [7, 1, -2, 14];
const RIVAL_COLORS = ['#f8fafc', '#f59e0b', '#38bdf8', '#a3e635', '#f472b6', '#c4b5fd', '#fb7185'];
const RACE_COUNTRIES = {
  'G. Serra': 'IT', 'L. Riva': 'IT', 'N. Bellini': 'IT', 'M. Gallo': 'IT', 'A. Costa': 'IT'
};
const PLAYER_COUNTRY = 'IT';

const norm = deg => ((deg % 360) + 360) % 360;
const round1 = v => Math.round(v * 10) / 10;

let trackOutline = null;
function trackPoints() {
  if (trackOutline) return trackOutline;
  const forward = [];
  for (let d = 0; d < LENGTH; d += 240) {
    const p = roadPoint(d);
    forward.push({ x: round1(p.x), y: round1(p.z) });
  }
  const finish = roadPoint(LENGTH);
  forward.push({ x: round1(finish.x), y: round1(finish.z) });
  // The HUD closes every track path with Z. Going out along the route and
  // back along the same points hides that closing seam (no stray chord).
  trackOutline = forward.concat(forward.slice(1, -1).reverse());
  return trackOutline;
}

let bridge = { api: null, imperial: undefined };
let scratch = null;
function roadXZ(d, l) {
  if (!scratch) scratch = roadPoint(d, l);
  else roadPoint(d, l, 0, scratch);
  return scratch;
}

function tireLife(s, i) {
  const damage = clamp(s.tyreDamage?.[i] || 0, 0, 1);
  const pressure = s.ride?.wheels?.[i]?.pressure ?? 1;
  const wear = clamp(Math.max(damage, 1 - pressure), 0, 1);
  return clamp(100 * (1 - wear), 0, 100);
}

function buildLeaderboard(s) {
  const race = s.competing ? s.race : null;
  if (race?.order?.length) {
    return [...race.order]
      .sort((a, b) => a.place - b.place)
      .map(row => ({
        position: row.place,
        name: row.player ? 'You' : row.name,
        country: row.player ? PLAYER_COUNTRY : (RACE_COUNTRIES[row.name] || 'IT'),
        gapSec: row.player ? 0 : undefined,
        isPlayer: Boolean(row.player),
        carColor: row.player ? undefined : RIVAL_COLORS[((row.grid ?? row.place) - 1) % RIVAL_COLORS.length],
      }));
  }
  return [{ position: 1, name: 'You', country: PLAYER_COUNTRY, gapSec: 0, isPlayer: true }];
}

function buildRivals(s) {
  const rivals = [];
  const race = s.competing ? s.race : null;
  const places = new Map();
  if (race?.order) {
    for (const row of race.order) if (row.car) places.set(row.car, row.place);
  }
  const traffic = s.traffic || [];
  for (let i = 0; i < traffic.length; i++) {
    const t = traffic[i];
    if (!t || !t.active) continue;
    if (!race && Math.abs(t.d - s.d) > 1600) continue;
    const p = roadXZ(t.d, t.l || 0);
    const x = round1(p.x);
    const z = round1(p.z);
    const place = places.get(t);
    const yaw = (t.yaw || 0) + (t.sign < 0 ? Math.PI : 0);
    rivals.push({
      id: `car-${i}`,
      x,
      y: z,
      heading: norm((heading(t.d) + yaw) * RAD),
      color: t.wrecked
        ? '#ef4444'
        : race
          ? RIVAL_COLORS[((t.grid ?? i) - 1 + RIVAL_COLORS.length) % RIVAL_COLORS.length]
          : t.sign < 0 ? '#fbbf24' : '#e2e8f0',
      position: place,
      name: t.name || (t.sign < 0 ? 'Oncoming' : 'Traffic'),
    });
  }
  return rivals;
}

export function buildGt7Telemetry(app) {
  const s = app.state;
  const d = clamp(s.d || 0, 0, LENGTH);
  const maxRpm = s.maxRPM || setup[s.carId]?.redline || 8000;
  const gearRaw = s.gear ?? 1;
  const gear = gearRaw < 0 ? 'R' : gearRaw > 0 ? gearRaw : 'N';
  const transmission = s.manual && !s.autopilot ? 'MT' : 'AT';
  const throttle = clamp(s.throttle ?? 0, 0, 1);
  const brake = clamp(s.brake ?? 0, 0, 1);
  const steer = s.steer || 0;

  const type = lineup[s.carId]?.type || '';
  const turbo = !/naturally aspirated/i.test(type);
  const load = clamp(s.driveLoad ?? throttle, 0, 1);
  const boostKpa = turbo
    ? clamp(-80 + (load * 0.75 + throttle * 0.25) * 250, -100, 200)
    : clamp(-80 + load * 85, -100, 200);

  const progress = d / LENGTH;
  const fuelPct = clamp(100 * (1 - progress), 0, 100);
  const fuelLapsRemaining = Math.max(0, (LENGTH - d) / STAGE);
  const odometerKm = d / 1000;

  const weather = clamp(s.weather ?? 0, 0, 3);
  const rain = clamp(s.rain ?? 0, 0, 1);
  const cover = clamp(s.cover ?? 0, 0, 1);
  const wetness = clamp(s.wetness ?? 0, 0, 1);
  const windSpeedMs = 1.2 + 6.2 * rain + 1.1 * cover + (weather === 3 ? 1.4 : 0);
  const windAngleDeg = norm(WEATHER_WIND[weather] + 14 * Math.sin(d / 900));
  // Same ambient model as src/thermals.js, using real elevation/rain/cover.
  const airTempC = 23 - 0.0065 * altitude(d) - 1.85 * wetness - 3.1 * rain - 2.2 * cover - 1.4 * tunnelShade(d);
  const trackTempC = airTempC + WEATHER_TRACK_OFFSET[weather];
  const surfaceWetPct = clamp(100 * (0.85 * wetness + 0.15 * rain), 0, 100);

  const totalLaps = sections.length;
  const lap = clamp((s.sector ?? stageAt(d)) + 1, 1, totalLaps);
  const splits = s.sectorTimes || [];
  const lastSplit = splits.length ? splits[splits.length - 1] : null;
  const currentSectorMs = Math.max(0, ((s.timing ?? 0) - (s.lastGate || 0)) * 1000);
  const lapTimeMs = s.finished && lastSplit != null ? lastSplit * 1000 : currentSectorMs;
  const bestSplit = splits.length ? Math.min(...splits) : null;

  const race = s.competing ? s.race : null;
  const speedForGap = Math.max(Math.abs(s.vel || 0), 6);
  const gapAboveSec = race && race.ahead != null ? race.ahead / speedForGap : null;
  const gapBelowSec = race && race.behind != null ? race.behind / speedForGap : null;
  const playerGapSec = race ? Math.max(0, race.gap || 0) / speedForGap : null;

  const tour = s.assist === 'tour';
  const assists = {
    tcs: true,
    tcsActive: (s.tcs || 0) > 0.14,
    abs: true,
    absActive: (s.abs || 0) > 0.14,
    asm: tour,
    asmActive: tour && (Math.abs(s.yaw || 0) > 0.12 || Math.abs(s.sideVel || 0) > 1.2),
    countersteer: false,
    brakeBalance: clamp(Math.round((0.5 - (setup[s.carId]?.brakes ?? 0.6)) * 10), -5, 5),
    fuelMap: 1,
  };

  const compound = rain > 0.3 ? 'W' : wetness > 0.7 ? 'IM' : 'RH';
  const tires = {
    fl: tireLife(s, 0),
    fr: tireLife(s, 1),
    rl: tireLife(s, 2),
    rr: tireLife(s, 3),
    compound,
  };

  const player = roadXZ(d, s.l || 0);
  const playerPos = {
    x: round1(player.x),
    y: round1(player.z),
    heading: norm((heading(d) + (s.yaw || 0)) * RAD),
  };

  return {
    speedKmh: s.kmh || 0,
    rpm: s.rpm || 0,
    maxRpm,
    redlineRpm: maxRpm * 0.89,
    gear,
    transmission,
    throttle,
    brake,
    boostKpa,
    fuelPct,
    odometerKm,
    position: race ? race.place : 1,
    totalCars: race ? race.total : 1,
    lap,
    totalLaps,
    lapTimeMs,
    totalTimeMs: Math.max(0, (s.time || 0) * 1000),
    lastLapMs: lastSplit != null ? lastSplit * 1000 : null,
    bestLapMs: bestSplit != null ? bestSplit * 1000 : null,
    historyLap: splits.length || lap,
    windSpeedMs,
    windAngleDeg,
    trackTempC,
    airTempC,
    surfaceWetPct,
    turnLeft: steer < -0.055,
    turnRight: steer > 0.055,
    gapAboveSec,
    gapBelowSec,
    playerGapSec,
    fuelLapsRemaining,
    tires,
    assists,
    leaderboard: buildLeaderboard(s),
    trackPoints: trackPoints(),
    playerPos,
    rivals: buildRivals(s),
  };
}

export function syncGt7Hud(app) {
  const api = typeof window !== 'undefined' ? window.RacingRoyaleHUD : null;
  if (!api || typeof api.update !== 'function' || !app?.state) return;
  if (bridge.api !== api) {
    bridge = { api, imperial: undefined };
  }
  // Follow the game's mph/km/h preference when it changes in Settings. The
  // HUD's own U-key toggle still works freely while the preference is unchanged.
  const imperial = Boolean(app.prefs?.imperial);
  if (bridge.imperial !== imperial) {
    bridge.imperial = imperial;
    try {
      api.setSpeedUnit(imperial ? 'mph' : 'km/h');
    } catch { /* ignore */ }
  }
  api.update(buildGt7Telemetry(app));
}
