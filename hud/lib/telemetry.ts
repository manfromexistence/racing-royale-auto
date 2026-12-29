export type SpeedUnit = 'km/h' | 'mph';
export type TransmissionMode = 'AT' | 'MT';
export type MfdPageId = 'track' | 'radar' | 'fuel' | 'weather';

export interface MfdPageMeta {
  id: MfdPageId;
  label: string;
}

export const MFD_PAGES: MfdPageMeta[] = [
  { id: 'track', label: 'Track Map' },
  { id: 'radar', label: 'Proximity Radar' },
  { id: 'fuel', label: 'Fuel' },
  { id: 'weather', label: 'Weather' },
];

export interface TireSet {
  /** Tire wear / remaining life percentage (0..100, where 100 is fresh) */
  fl: number;
  fr: number;
  rl: number;
  rr: number;
  /** Compound tag e.g. RH, RM, RS, IM, W */
  compound: string;
  /** Optional tire temperatures (0..1 normalized heat: 0 cool, 0.5 optimal, 1 hot) */
  flTemp?: number;
  frTemp?: number;
  rlTemp?: number;
  rrTemp?: number;
}

export interface LeaderboardEntry {
  position: number;
  name: string;
  /** Two-letter ISO country code e.g. JP, GB, DE, SG, BE, RO */
  country: string;
  /** Cumulative gap to leader in seconds (0 for P1) */
  gapSec?: number;
  /** Formatted gap badge text override */
  gapText?: string;
  /** Interval to player or adjacent row */
  intervalAboveSec?: number;
  intervalBelowSec?: number;
  isPlayer?: boolean;
  carColor?: string;
  /** Bot wrecked/DNF status shown greyed at the bottom of the tower */
  wrecked?: boolean;
  status?: string;
}

export interface TrackPoint {
  x: number;
  y: number;
}

export interface PlayerPosition {
  x: number;
  y: number;
  /** Heading in degrees (0 = North / up, clockwise positive) */
  heading: number;
}

export interface RivalPosition {
  id?: string | number;
  x: number;
  y: number;
  heading?: number;
  color?: string;
  position?: number;
  name?: string;
}

export interface AssistState {
  tcs: boolean;
  tcsActive?: boolean;
  abs: boolean;
  absActive?: boolean;
  asm: boolean;
  asmActive?: boolean;
  countersteer?: boolean;
  /** Brake balance (-5 front .. +5 rear) */
  brakeBalance?: number;
  /** Fuel mixture map (1 = Power .. 6 = Lean) */
  fuelMap?: number;
}

export interface TelemetryData {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  redlineRpm: number;
  /** Gear number (1..8) or 'R' / 'N' */
  progressPct?: number;
  remaining?: number;
  steering?: number;
  rig?: boolean;
  rumble?: number;
  lever?: number;
  safety?: boolean;
  combat?: Float32Array;
  suggestedGear?: number;
  takedowns?: number;
  takedownName?: string;
  gear: number | 'R' | 'N';
  transmission: TransmissionMode;
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** Boost pressure in kPa relative to atmospheric (-100 to +200 kPa -> -1 to +2 x100 kPa) */
  boostKpa: number;
  /** 0..100 */
  fuelPct: number;
  /** Odometer in kilometers */
  odometerKm: number;
  position: number;
  totalCars: number;
  lap: number;
  totalLaps: number;
  /** Current lap elapsed time in ms */
  lapTimeMs: number;
  /** Optional total race elapsed time in ms (falls back to lapTimeMs) */
  totalTimeMs?: number;
  /** Optional last completed lap time in ms (null shows --:--.---) */
  lastLapMs?: number | null;
  /** Optional best lap time in ms */
  bestLapMs?: number | null;
  /** Optional lap history badge number (e.g., 1) */
  historyLap?: number;
  /** Wind speed in m/s */
  windSpeedMs: number;
  /** Wind direction angle in degrees (0 = pointing North) */
  windAngleDeg: number;
  /** Optional ambient/track environment telemetry for MFD Weather */
  trackTempC?: number;
  airTempC?: number;
  surfaceWetPct?: number;
  /** Optional turn indicator states */
  turnLeft?: boolean;
  turnRight?: boolean;
  /** Optional gap overrides for timing tower */
  gapAboveSec?: number | null;
  gapBelowSec?: number | null;
  playerGapSec?: number | null;
  /** Estimated laps remaining on current fuel */
  fuelLapsRemaining?: number;
  tires: TireSet;
  assists?: AssistState;
  leaderboard: LeaderboardEntry[];
  trackPoints: TrackPoint[];
  playerPos: PlayerPosition;
  rivals: RivalPosition[];
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function kmhToMph(kmh: number): number {
  return kmh * 0.621371;
}

export function formatSpeed(speedKmh: number, unit: SpeedUnit): string {
  const val = unit === 'mph' ? kmhToMph(speedKmh) : speedKmh;
  return String(Math.max(0, Math.round(val)));
}

/**
 * Formats milliseconds as M:SS.mmm (e.g., 2:35.650) matching GT7 timer typography.
 */
export function formatLapTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--:--.---';
  }
  const totalMs = Math.floor(ms);
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * Formats interval gap seconds with explicit sign spacing like GT7: "+ 7.744" or "- 1.689".
 */
export function formatGap(seconds: number | null | undefined, forceSign = true): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return '';
  }
  const abs = Math.abs(seconds).toFixed(3);
  if (seconds < -0.0005) return `- ${abs}`;
  if (seconds > 0.0005 || forceSign) return `+ ${abs}`;
  return `± ${abs}`;
}

/**
 * Formats odometer kilometers as 8-character zero-padded decimal: "000037.3"
 */
export function formatOdometer(km: number): string {
  const safe = clamp(Number.isFinite(km) ? km : 0, 0, 999999.9);
  const whole = Math.floor(safe);
  const tenth = Math.floor((safe - whole) * 10 + 1e-6);
  return `${String(whole).padStart(6, '0')}.${tenth}`;
}

export function formatGear(gear: number | 'R' | 'N'): string {
  if (gear === 'R' || gear === 'N') return gear;
  const g = Math.round(gear);
  if (g <= 0) return 'N';
  return String(clamp(g, 1, 9));
}

/**
 * Computes normalized RPM fraction (0..1) and redline region flags for the curved GT7 tach.
 */
export function computeRpmMetrics(
  rpm: number,
  maxRpm: number,
  redlineRpm: number
): {
  ratio: number;
  redlineStartRatio: number;
  isRedline: boolean;
  isShiftFlash: boolean;
} {
  const safeMax = Math.max(1000, Number.isFinite(maxRpm) ? maxRpm : 8500);
  const safeRedline = clamp(
    Number.isFinite(redlineRpm) ? redlineRpm : safeMax * 0.85,
    safeMax * 0.4,
    safeMax * 0.99
  );
  const safeRpm = clamp(Number.isFinite(rpm) ? rpm : 0, 0, safeMax);
  const ratio = safeRpm / safeMax;
  const redlineStartRatio = safeRedline / safeMax;
  return {
    ratio,
    redlineStartRatio,
    isRedline: safeRpm >= safeRedline,
    isShiftFlash: safeRpm >= safeRedline + (safeMax - safeRedline) * 0.35,
  };
}

/**
 * Maps boost pressure (-100 .. +200 kPa, i.e., -1 .. +2 x100 kPa) to needle rotation degrees.
 * Dial sweep: -1 sits at -135 deg (lower-left/bottom), 0 at -45 deg (upper-left),
 * 1 at +45 deg (upper-right), 2 at +135 deg (lower-right).
 */
export function boostKpaToAngle(boostKpa: number): number {
  const bar = clamp((Number.isFinite(boostKpa) ? boostKpa : 0) / 100, -1, 2);
  // Linear mapping from [-1, 2] -> [-135, 135]
  return -135 + ((bar + 1) / 3) * 270;
}

/**
 * Converts a normalized fuel percentage (0..100) into SVG stroke-dashoffset.
 */
export function fuelPctToDashOffset(fuelPct: number, arcLength: number): number {
  const pct = clamp(Number.isFinite(fuelPct) ? fuelPct : 0, 0, 100) / 100;
  return arcLength * (1 - pct);
}

/**
 * Determines visual fill color for GT7 vertical tire bars based on wear (0..100) and heat (0..1).
 */
export function getTireFillColor(wearPct: number, tempNorm = 0.45): string {
  const wear = clamp(Number.isFinite(wearPct) ? wearPct : 100, 0, 100);
  if (wear <= 18) return '#ef4444'; // critical worn red
  if (tempNorm >= 0.86) return '#f87171'; // overheating red
  if (wear <= 40 || tempNorm >= 0.72) return '#f59e0b'; // amber warning
  if (tempNorm <= 0.18) return '#93c5fd'; // cold blue tint
  return '#f4f6fa'; // optimal crisp GT7 white
}

/**
 * Normalizes arbitrary track coordinates into a fitted SVG viewBox preserving aspect ratio.
 */
export interface NormalizedTrackBounds {
  rotation?: number;
  scaleY?: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function computeTrackBounds(
  points: TrackPoint[],
  width: number,
  height: number,
  padding = 8,
  stage = false
): NormalizedTrackBounds {
  if (points.length === 0) {
    return {
      minX: 0,
      maxX: 1,
      minY: 0,
      maxY: 1,
      scale: 1,
      offsetX: width / 2,
      offsetY: height / 2,
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const first=points[0],last=points[points.length-1];
  const rotation=stage?Math.atan2(last.x-first.x,first.y-last.y):0;
  for (const q of points) {
    const p={x:q.x*Math.cos(rotation)+q.y*Math.sin(rotation),
      y:q.y*Math.cos(rotation)-q.x*Math.sin(rotation)};
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);
  const availW = Math.max(1, width - padding * 2);
  const availH = Math.max(1, height - padding * 2);
  const scale = stage?availW/spanX:Math.min(availW / spanX, availH / spanY);
  const scaleY=stage?availH/spanY:scale;
  const offsetX = padding + (availW - spanX * scale) / 2;
  const offsetY = padding + (availH - spanY * scaleY) / 2;
  return { rotation, scaleY, minX, maxX, minY, maxY, scale, offsetX, offsetY };
}

export function projectTrackPoint(
  point: TrackPoint,
  bounds: NormalizedTrackBounds
): TrackPoint {
  const a=bounds.rotation||0;
  return {
    x: bounds.offsetX + (point.x*Math.cos(a)+point.y*Math.sin(a)-bounds.minX)*bounds.scale,
    y: bounds.offsetY + (point.y*Math.cos(a)-point.x*Math.sin(a)-bounds.minY)*(bounds.scaleY??bounds.scale),
  };
}

export function buildSvgPath(points: TrackPoint[], closed = true): string {
  if (points.length === 0) return '';
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)}`;
  }
  if (closed && points.length > 2) {
    d += ' Z';
  }
  return d;
}

/**
 * Transforms a world coordinate into heading-up local coordinates centered on the player.
 * Heading 0 = facing North (-Y on screen), clockwise positive.
 */
export function worldToHeadingUp(
  target: TrackPoint,
  player: PlayerPosition,
  zoomScale: number,
  centerX: number,
  centerY: number
): TrackPoint {
  const dx = target.x - player.x;
  const dy = target.y - player.y;
  const rad = (player.heading * Math.PI) / 180;
  // Rotate world offset by -heading so player heading aligns straight up (-Y).
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos + dy * sin;
  const ry = -dx * sin + dy * cos;
  return {
    x: centerX + rx * zoomScale,
    y: centerY + ry * zoomScale,
  };
}

/**
 * Cycles MFD page index with clean wraparound.
 */
export function cycleMfdPage(current: number, delta: number): number {
  const len = MFD_PAGES.length;
  return ((current + delta) % len + len) % len;
}

/**
 * Returns the compact timing tower slice centered around the player, preserving top leaders
 * exactly like the Gran Turismo 7 broadcast layout (P1..P3 + player neighborhood).
 */
export interface DisplayTowerRow {
  type: 'entry' | 'gap';
  entry?: LeaderboardEntry;
  gapText?: string;
  key: string;
}

export function buildTimingTowerRows(
  leaderboard: LeaderboardEntry[],
  playerPosition: number,
  gapAboveSec?: number | null,
  gapBelowSec?: number | null,
  playerGapSec?: number | null
): DisplayTowerRow[] {
  const sorted = leaderboard;
  const rows: DisplayTowerRow[] = [];
  for (let idx=0; idx<sorted.length; idx++) {
    const entry = sorted[idx];
    const isPlayer = Boolean(entry.isPlayer || entry.position === playerPosition);

    if (isPlayer) {
      const aboveVal =
        gapAboveSec !== undefined && gapAboveSec !== null
          ? gapAboveSec
          : entry.intervalAboveSec ?? null;
      if (aboveVal !== null && entry.position > 1) {
        rows.push({
          type: 'gap',
          gapText: formatGap(Math.abs(aboveVal)),
          key: `gap-above-${entry.position}`,
        });
      }

      const selfGap =
        entry.gapText ??
        (playerGapSec !== undefined && playerGapSec !== null
          ? formatGap(playerGapSec)
          : entry.gapSec !== undefined
            ? formatGap(entry.gapSec)
            : '+ 7.744');

      rows.push({
        type: 'entry',
        entry: { ...entry, isPlayer: true, gapText: selfGap },
        key: `entry-${entry.position}-${entry.name}`,
      });

      const belowVal =
        gapBelowSec !== undefined && gapBelowSec !== null
          ? gapBelowSec
          : entry.intervalBelowSec ?? null;
      if (belowVal !== null && idx < sorted.length - 1) {
        rows.push({
          type: 'gap',
          gapText: formatGap(-Math.abs(belowVal)),
          key: `gap-below-${entry.position}`,
        });
      }
    } else {
      rows.push({
        type: 'entry',
        entry: { ...entry, isPlayer: false },
        key: `entry-${entry.position}-${entry.name}`,
      });
    }
  }

  return rows;
}
