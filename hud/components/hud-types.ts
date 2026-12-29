import type { SpeedUnit, TelemetryData } from '@/lib/telemetry';

export interface HudDomRefs {
  root: HTMLElement | null;

  // 1. Top-Left: Position & Lap
  positionValue: HTMLElement | null;
  totalCarsValue: HTMLElement | null;
  lapValue: HTMLElement | null;
  totalLapsValue: HTMLElement | null;

  // 2. Mid-Left: Timing tower container (mutated only when signature changes)
  leaderboardContainer: HTMLElement | null;

  // 3. Top-Center: Lap Timer
  topLapTimer: HTMLElement | null;

  // 4. Top-Right: Full track map, wind, lap history
  fullTrackOutline: SVGPathElement | null;
  fullTrackPath: SVGPathElement | null;
  fullTrackRivals: SVGGElement | null;
  finishFlag: SVGGElement | null;
  heat: SVGPathElement | null;
  rig: HTMLElement | null;
  inventory: HTMLElement | null;
  wager: HTMLElement | null;
  steeringDot: HTMLElement | null;
  progressLabel: HTMLElement | null;
  takedownBanner: HTMLElement | null;
  takedownName: HTMLElement | null;
  takedownCounter: HTMLElement | null;
  fullTrackPlayer: SVGGElement | null;
  windArrow: SVGGElement | null;
  windSpeedValue: HTMLElement | null;
  historyLapBadge: HTMLElement | null;
  historyLapTime: HTMLElement | null;

  // 5. Bottom-Left: Current / Total Time
  bottomTimeValue: HTMLElement | null;

  // 6. Bottom-Center-Left: Tires, Fuel, Odometer, Assists, Brake Balance
  tireCompoundTop: HTMLElement | null;
  tireCompoundBottom: HTMLElement | null;
  tireFlFill: HTMLElement | null;
  tireFrFill: HTMLElement | null;
  tireRlFill: HTMLElement | null;
  tireRrFill: HTMLElement | null;
  fuelArcFill: SVGPathElement | null;
  fuelIconWrap: HTMLElement | null;
  odometerValue: HTMLElement | null;
  brakeBalanceMarker: HTMLElement | null;
  assistAbsLeft: HTMLElement | null;
  assistTcsLeft: HTMLElement | null;
  assistAsmLeft: HTMLElement | null;
  assistCountersteerLeft: HTMLElement | null;

  // 7. Bottom-Center: Curved RPM bar, Speed, Gear, AT/MT, Turn chevrons
  tachHousing: HTMLElement | null;
  rpmWhiteFill: SVGPathElement | null;
  rpmRedFill: SVGPathElement | null;
  rpmRedlineGlow: SVGPathElement | null;
  rpmShiftDot: SVGCircleElement | null;
  speedValue: HTMLElement | null;
  speedUnitLabel: HTMLElement | null;
  suggestedGear: HTMLElement | null;
  gearValue: HTMLElement | null;
  transmissionLabel: HTMLElement | null;
  turnLeftArrow: SVGSVGElement | null;
  turnRightArrow: SVGSVGElement | null;

  // 8. Bottom-Center-Right: Pedals, Assists, Turbo Boost Dial
  throttleBarFill: HTMLElement | null;
  brakeBarFill: HTMLElement | null;
  assistTcsRight: HTMLElement | null;
  assistAbsRight: HTMLElement | null;
  assistAsmRight: HTMLElement | null;
  assistWarnRight: HTMLElement | null;
  boostNeedleGroup: SVGGElement | null;
  boostActiveArc: SVGPathElement | null;

  // 9. Bottom-Right: MFD pages
  mfdRoadOutline: SVGPathElement | null;
  mfdRoadPath: SVGPathElement | null;
  mfdRivalsGroup: SVGGElement | null;
  mfdRadarRivalsGroup: SVGGElement | null;
  mfdRadarAlertRing: SVGCircleElement | null;
  mfdFuelBarFill: HTMLElement | null;
  mfdFuelPctText: HTMLElement | null;
  mfdFuelLapsText: HTMLElement | null;
  mfdFuelMapText: HTMLElement | null;
  mfdFuelOdoText: HTMLElement | null;
  mfdWeatherArrow: SVGGElement | null;
  mfdWeatherWindSpeed: HTMLElement | null;
  mfdWeatherTrackTemp: HTMLElement | null;
  mfdWeatherAirTemp: HTMLElement | null;
  mfdWeatherWetFill: HTMLElement | null;
  mfdWeatherWetText: HTMLElement | null;
}

export interface HudRuntimeCache {
  lastTrackSignature: string;
  lastTowerSignature: string;
  trackBounds: ReturnType<typeof import('@/lib/telemetry').computeTrackBounds> | null;
  speedUnit: SpeedUnit;
  rpmPathLength: number;
  fuelArcLength: number;
  boostArcLength: number;
  lastTelemetry: TelemetryData;
}

export const RPM_ARC_PATH = 'M 14 48 Q 160 6 306 48';
export const FUEL_ARC_PATH = 'M 12 46 A 26 26 0 1 1 60 46';
export const BOOST_ARC_PATH = 'M 23.6 60.4 A 26 26 0 1 1 60.4 60.4';
