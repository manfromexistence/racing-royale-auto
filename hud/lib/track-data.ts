import type { LeaderboardEntry, TelemetryData, TrackPoint } from './telemetry';

/**
 * Closed circuit spline inspired by the sweeping silhouette in the GT7 reference screenshot
 * (long right-hand back straight with a twisty technical left-hand complex).
 * Normalized roughly inside x: [0..100], y: [0..160].
 */
export const DEFAULT_TRACK_POINTS: TrackPoint[] = [
  { x: 79, y: 146 },
  { x: 77, y: 132 },
  { x: 73, y: 112 },
  { x: 68, y: 86 },
  { x: 63, y: 60 },
  { x: 58, y: 36 },
  { x: 53, y: 18 },
  { x: 46, y: 9 },
  { x: 37, y: 8 },
  { x: 28, y: 13 },
  { x: 22, y: 23 },
  { x: 21, y: 35 },
  { x: 26, y: 43 },
  { x: 24, y: 53 },
  { x: 18, y: 60 },
  { x: 17, y: 70 },
  { x: 24, y: 76 },
  { x: 22, y: 84 },
  { x: 19, y: 94 },
  { x: 26, y: 103 },
  { x: 29, y: 112 },
  { x: 37, y: 120 },
  { x: 44, y: 128 },
  { x: 52, y: 134 },
  { x: 60, y: 139 },
  { x: 69, y: 144 },
  { x: 74, y: 149 },
];

export interface SampledTrack {
  points: TrackPoint[];
  cumLengths: number[];
  totalLength: number;
}

/**
 * Catmull-Rom closed spline interpolation for silky-smooth circuit paths on both
 * the top-right minimap and the zoomed heading-up MFD map.
 */
export function buildSmoothClosedTrack(
  control: TrackPoint[],
  segmentsPerEdge = 8
): TrackPoint[] {
  const n = control.length;
  if (n < 3) return control;
  const out: TrackPoint[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = control[(i - 1 + n) % n];
    const p1 = control[i];
    const p2 = control[(i + 1) % n];
    const p3 = control[(i + 2) % n];
    for (let s = 0; s < segmentsPerEdge; s++) {
      const t = s / segmentsPerEdge;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  return out;
}

export const SMOOTH_DEFAULT_TRACK = buildSmoothClosedTrack(DEFAULT_TRACK_POINTS, 6);

export function createSampledTrack(points: TrackPoint[]): SampledTrack {
  const cumLengths: number[] = [0];
  let total = 0;
  for (let i = 1; i <= points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i % points.length];
    total += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    cumLengths.push(total);
  }
  return { points, cumLengths, totalLength: total };
}

export const DEFAULT_SAMPLED_TRACK = createSampledTrack(SMOOTH_DEFAULT_TRACK);

/**
 * Samples world (x, y) and heading in degrees (0 = North/-Y, clockwise) at normalized s in [0, 1).
 */
export function sampleTrackAt(
  track: SampledTrack,
  sNorm: number
): { x: number; y: number; heading: number } {
  const n = track.points.length;
  if (n === 0 || track.totalLength <= 0) {
    return { x: 0, y: 0, heading: 0 };
  }
  const wrapped = ((sNorm % 1) + 1) % 1;
  const targetDist = wrapped * track.totalLength;

  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track.cumLengths[mid + 1] < targetDist) lo = mid + 1;
    else hi = mid;
  }

  const p1 = track.points[lo];
  const p2 = track.points[(lo + 1) % n];
  const segStart = track.cumLengths[lo];
  const segLen = Math.max(1e-5, track.cumLengths[lo + 1] - segStart);
  const alpha = (targetDist - segStart) / segLen;

  const x = p1.x + (p2.x - p1.x) * alpha;
  const y = p1.y + (p2.y - p1.y) * alpha;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  // Screen-space heading where North is (0, -1), East is (+1, 0)
  const heading = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  return { x, y, heading };
}

export const DEFAULT_DRIVERS: Array<{ name: string; country: string; color: string }> = [
  { name: 'M. Naito', country: 'JP', color: '#e5e7eb' },
  { name: 'T. Fisher', country: 'GB', color: '#d1d5db' },
  { name: 'B. Gloeckner', country: 'DE', color: '#9ca3af' },
  { name: 'L. Moretti', country: 'IT', color: '#fca5a5' },
  { name: 'W. Tan', country: 'SG', color: '#f3f4f6' },
  { name: 'N. Reilly', country: 'GB', color: '#cbd5e1' },
  { name: 'O. Paun', country: 'GB', color: '#ef4444' },
  { name: 'N. Claes', country: 'BE', color: '#fde047' },
  { name: 'G. Rowland', country: 'GB', color: '#93c5fd' },
  { name: 'K. Sato', country: 'JP', color: '#e5e7eb' },
  { name: 'A. Moreau', country: 'FR', color: '#a5b4fc' },
  { name: 'R. Alvarez', country: 'ES', color: '#fb923c' },
  { name: 'S. De Vries', country: 'NL', color: '#fdba74' },
  { name: 'C. Lindqvist', country: 'SE', color: '#bae6fd' },
  { name: 'D. Kowalski', country: 'PL', color: '#f9a8d4' },
  { name: 'M. Rossi', country: 'IT', color: '#fca5a5' },
  { name: 'J. Miller', country: 'US', color: '#bfdbfe' },
  { name: 'H. Kim', country: 'KR', color: '#e2e8f0' },
  { name: 'P. Novak', country: 'CH', color: '#fecaca' },
  { name: 'F. Santos', country: 'BR', color: '#86efac' },
];

export function createInitialTelemetry(): TelemetryData {
  const playerTrackProgress = 0.96;
  const playerSample = sampleTrackAt(DEFAULT_SAMPLED_TRACK, playerTrackProgress);

  const leaderboard: LeaderboardEntry[] = DEFAULT_DRIVERS.map((driver, idx) => {
    const pos = idx + 1;
    const isPlayer = pos === 7;
    return {
      position: pos,
      name: driver.name,
      country: driver.country,
      gapSec: pos === 1 ? 0 : idx < 6 ? idx * 0.92 : 7.744 + (idx - 6) * 1.42,
      intervalAboveSec: isPlayer ? 3.103 : undefined,
      intervalBelowSec: isPlayer ? 1.689 : undefined,
      isPlayer,
      carColor: driver.color,
    };
  });

  const rivals = DEFAULT_DRIVERS.map((driver, idx) => {
    const pos = idx + 1;
    if (pos === 7) return null;
    // Keep immediate battle neighbors nearby so both maps read cleanly without clumping all 19 dots
    const offset =
      pos === 6
        ? 0.024
        : pos === 8
          ? -0.028
          : pos < 6
            ? 0.07 + (6 - pos) * 0.068
            : -0.08 - (pos - 8) * 0.046;
    const pt = sampleTrackAt(DEFAULT_SAMPLED_TRACK, playerTrackProgress + offset);
    return {
      id: `rival-${pos}`,
      x: pt.x,
      y: pt.y,
      heading: pt.heading,
      color: pos === 1 ? '#f8fafc' : pos === 6 || pos === 8 ? '#ef4444' : '#cbd5e1',
      position: pos,
      name: driver.name,
    };
  }).filter((v): v is NonNullable<typeof v> => v !== null);

  return {
    speedKmh: 234,
    rpm: 6950,
    maxRpm: 8500,
    redlineRpm: 7200,
    gear: 5,
    transmission: 'AT',
    throttle: 0.94,
    brake: 0,
    boostKpa: 118,
    fuelPct: 82,
    odometerKm: 37.3,
    position: 7,
    totalCars: 20,
    lap: 1,
    totalLaps: 3,
    lapTimeMs: 155650, // 2:35.650 exact screenshot readout
    totalTimeMs: 155650,
    lastLapMs: null,
    bestLapMs: null,
    historyLap: 1,
    windSpeedMs: 3.6,
    windAngleDeg: 28,
    trackTempC: 31.4,
    airTempC: 22.8,
    surfaceWetPct: 4,
    turnLeft: false,
    turnRight: false,
    gapAboveSec: 3.103,
    gapBelowSec: 1.689,
    playerGapSec: 7.744,
    fuelLapsRemaining: 4.8,
    tires: {
      fl: 86,
      fr: 83,
      rl: 89,
      rr: 87,
      compound: 'RH',
      flTemp: 0.56,
      frTemp: 0.62,
      rlTemp: 0.48,
      rrTemp: 0.51,
    },
    assists: {
      tcs: true,
      tcsActive: false,
      abs: true,
      absActive: false,
      asm: true,
      asmActive: false,
      countersteer: false,
      brakeBalance: 0,
      fuelMap: 1,
    },
    leaderboard,
    trackPoints: SMOOTH_DEFAULT_TRACK,
    playerPos: playerSample,
    rivals,
  };
}
