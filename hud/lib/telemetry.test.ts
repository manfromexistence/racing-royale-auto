import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boostKpaToAngle,
  buildTimingTowerRows,
  computeRpmMetrics,
  computeTrackBounds,
  cycleMfdPage,
  formatGap,
  formatGear,
  formatLapTime,
  formatOdometer,
  formatSpeed,
  fuelPctToDashOffset,
  getTireFillColor,
  worldToHeadingUp,
} from './telemetry';
import { createInitialTelemetry } from './track-data';
import { createSimulatorState, stepSimulator } from './demo-simulator';

test('formatLapTime matches GT7 M:SS.mmm precision', () => {
  assert.equal(formatLapTime(155650), '2:35.650');
  assert.equal(formatLapTime(0), '0:00.000');
  assert.equal(formatLapTime(62004), '1:02.004');
  assert.equal(formatLapTime(null), '--:--.---');
  assert.equal(formatLapTime(-1), '--:--.---');
});

test('formatGap renders spaced +/- signs', () => {
  assert.equal(formatGap(7.744), '+ 7.744');
  assert.equal(formatGap(-1.689), '- 1.689');
  assert.equal(formatGap(3.103), '+ 3.103');
  assert.equal(formatGap(null), '');
});

test('formatOdometer zero-pads to 000037.3', () => {
  assert.equal(formatOdometer(37.3), '000037.3');
  assert.equal(formatOdometer(0), '000000.0');
  assert.equal(formatOdometer(12345.6), '012345.6');
});

test('formatSpeed converts km/h and mph accurately', () => {
  assert.equal(formatSpeed(234, 'km/h'), '234');
  assert.equal(formatSpeed(100, 'mph'), '62');
  assert.equal(formatSpeed(-10, 'km/h'), '0');
});

test('formatGear handles numeric, neutral, and reverse gears', () => {
  assert.equal(formatGear(5), '5');
  assert.equal(formatGear('R'), 'R');
  assert.equal(formatGear('N'), 'N');
  assert.equal(formatGear(0), 'N');
});

test('computeRpmMetrics detects redline and shift flash thresholds', () => {
  const cruise = computeRpmMetrics(5000, 8500, 7200);
  assert.equal(cruise.isRedline, false);
  assert.equal(cruise.isShiftFlash, false);
  assert.ok(cruise.ratio > 0.5 && cruise.ratio < 0.7);

  const red = computeRpmMetrics(7400, 8500, 7200);
  assert.equal(red.isRedline, true);
  assert.equal(red.isShiftFlash, false);

  const shift = computeRpmMetrics(8100, 8500, 7200);
  assert.equal(shift.isRedline, true);
  assert.equal(shift.isShiftFlash, true);
});

test('boostKpaToAngle maps -100..+200 kPa linearly across 270 deg', () => {
  assert.equal(boostKpaToAngle(-100), -135);
  assert.equal(boostKpaToAngle(0), -45);
  assert.equal(boostKpaToAngle(100), 45);
  assert.equal(boostKpaToAngle(200), 135);
  assert.equal(boostKpaToAngle(400), 135);
});

test('fuelPctToDashOffset handles full, half, and empty tank', () => {
  assert.equal(fuelPctToDashOffset(100, 200), 0);
  assert.equal(fuelPctToDashOffset(50, 200), 100);
  assert.equal(fuelPctToDashOffset(0, 200), 200);
});

test('getTireFillColor escalates from white to amber to red', () => {
  assert.equal(getTireFillColor(85, 0.5), '#f4f6fa');
  assert.equal(getTireFillColor(35, 0.5), '#f59e0b');
  assert.equal(getTireFillColor(12, 0.5), '#ef4444');
  assert.equal(getTireFillColor(85, 0.9), '#f87171');
});

test('worldToHeadingUp rotates points so player heading faces up', () => {
  // Player facing East (90 deg); target directly East should map straight UP (-Y)
  const pt = worldToHeadingUp(
    { x: 20, y: 10 },
    { x: 10, y: 10, heading: 90 },
    2,
    50,
    50
  );
  assert.ok(Math.abs(pt.x - 50) < 0.001);
  assert.ok(Math.abs(pt.y - 30) < 0.001);
});

test('cycleMfdPage wraps forward and backward across all 4 pages', () => {
  assert.equal(cycleMfdPage(0, 1), 1);
  assert.equal(cycleMfdPage(3, 1), 0);
  assert.equal(cycleMfdPage(0, -1), 3);
});

test('buildTimingTowerRows inserts interval gaps around active player', () => {
  const initial = createInitialTelemetry();
  const rows = buildTimingTowerRows(
    initial.leaderboard,
    7,
    3.103,
    1.689,
    7.744
  );
  const gapRows = rows.filter((r) => r.type === 'gap');
  assert.equal(gapRows.length, 2);
  assert.equal(gapRows[0].gapText, '+ 3.103');
  assert.equal(gapRows[1].gapText, '- 1.689');
  const playerRow = rows.find((r) => r.entry?.isPlayer);
  assert.ok(playerRow);
  assert.equal(playerRow.entry?.gapText, '+ 7.744');
});

test('computeTrackBounds fits spline cleanly inside SVG viewport', () => {
  const bounds = computeTrackBounds(
    [
      { x: 0, y: 0 },
      { x: 100, y: 200 },
    ],
    100,
    100,
    10
  );
  assert.ok(bounds.scale > 0);
  assert.equal(bounds.scale, 0.4);
});

test('stepSimulator advances telemetry deterministically', () => {
  const sim = createSimulatorState('redline', 'MT');
  const startTime = sim.lapTimeMs;
  const out = stepSimulator(sim, 0.016);
  assert.ok(out.lapTimeMs > startTime);
  assert.equal(out.transmission, 'MT');
  assert.ok(out.speedKmh > 0 && out.speedKmh <= 302);
  assert.equal(out.leaderboard.length, 20);
  assert.equal(out.rivals.length, 19);
});
