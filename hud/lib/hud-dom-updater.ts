import {
  boostKpaToAngle,
  buildSvgPath,
  buildTimingTowerRows,
  clamp,
  computeRpmMetrics,
  computeTrackBounds,
  formatGear,
  formatLapTime,
  formatOdometer,
  formatSpeed,
  fuelPctToDashOffset,
  getTireFillColor,
  projectTrackPoint,
  worldToHeadingUp,
  type TelemetryData,
} from './telemetry';
import { getFlagSvgMarkup } from '@/components/FlagIcon';
import type { HudDomRefs, HudRuntimeCache } from '@/components/hud-types';

const SVG_NS = 'http://www.w3.org/2000/svg';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function setTireBar(
  el: HTMLElement | null,
  wearPct: number,
  tempNorm?: number
) {
  if (!el) return;
  const clamped = clamp(wearPct, 0, 100);
  const scaleY = clamped / 100;
  el.style.transform = `scaleY(${scaleY.toFixed(3)})`;
  el.style.backgroundColor = getTireFillColor(clamped, tempNorm ?? 0.48);
}

function syncAssistLight(
  el: HTMLElement | null,
  enabled: boolean,
  active: boolean
) {
  if (!el) return;
  if (active) {
    el.dataset.state = 'active';
  } else if (enabled) {
    el.dataset.state = 'on';
  } else {
    el.dataset.state = 'off';
  }
}

function syncCirclePool(
  group: SVGGElement | null,
  items: Array<{ x: number; y: number; r: number; fill: string; stroke: string }>
) {
  if (!group) return;
  // Reuse SVG circle nodes instead of destroying/recreating every frame
  while (group.childNodes.length < items.length) {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('stroke-width', '0.9');
    group.appendChild(c);
  }
  while (group.childNodes.length > items.length) {
    group.removeChild(group.lastChild!);
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const node = group.childNodes[i] as SVGCircleElement;
    node.setAttribute('cx', item.x.toFixed(1));
    node.setAttribute('cy', item.y.toFixed(1));
    node.setAttribute('r', item.r.toFixed(1));
    node.setAttribute('fill', item.fill);
    node.setAttribute('stroke', item.stroke);
  }
}

function renderTimingTowerDom(
  container: HTMLElement,
  data: TelemetryData
) {
  const rows = buildTimingTowerRows(
    data.leaderboard,
    data.position,
    data.gapAboveSec,
    data.gapBelowSec,
    data.playerGapSec
  );

  let html = '';
  for (const row of rows) {
    if (row.type === 'gap') {
      html += `
        <div class="flex justify-end w-[196px]">
          <div class="bg-[#0e1218]/78 px-2 py-[1px] text-[12px] font-semibold tracking-[0.04em] text-white/95 hud-tabular hud-text-shadow leading-[1.25]">
            ${escapeHtml(row.gapText ?? '')}
          </div>
        </div>
      `;
    } else if (row.entry) {
      const e = row.entry;
      const flagMarkup = getFlagSvgMarkup(e.country);
      const safeName = escapeHtml(e.name);
      if (e.isPlayer) {
        html += `
          <div class="flex items-stretch">
            <div class="flex items-center w-[196px] h-[25px] hud-panel-light border-y border-white/80">
              <div class="w-[26px] h-full flex items-center justify-center bg-[#1c212b] text-white text-[13px] font-bold hud-tabular shrink-0">
                ${e.position}
              </div>
              <div class="flex-1 px-2 text-[13px] font-bold text-[#141820] tracking-[0.02em] truncate">
                ${safeName}
              </div>
              <div class="pr-1.5 flex items-center shrink-0">
                <svg viewBox="0 0 18 12" class="w-[18px] h-[12px] rounded-[1px] ring-1 ring-black/35">${flagMarkup}</svg>
              </div>
            </div>
            <div class="h-[25px] px-2 flex items-center justify-center bg-[#c81820] text-white text-[12px] font-bold tracking-[0.04em] hud-tabular shadow-[0_2px_8px_rgba(0,0,0,0.4)] whitespace-nowrap">
              ${escapeHtml(e.gapText ?? '+ 0.000')}
            </div>
          </div>
        `;
      } else {
        html += `
          <div class="flex items-center w-[196px] h-[24px] hud-panel border-b border-white/[0.08]">
            <div class="w-[26px] h-full flex items-center justify-center bg-black/25 text-white/95 text-[13px] font-semibold hud-tabular border-r border-white/[0.12] shrink-0">
              ${e.position}
            </div>
            <div class="flex-1 px-2 text-[13px] font-medium text-white/95 tracking-[0.02em] truncate hud-text-shadow">
              ${safeName}
            </div>
            <div class="pr-1.5 flex items-center shrink-0">
              <svg viewBox="0 0 18 12" class="w-[18px] h-[12px] rounded-[1px] ring-1 ring-black/40">${flagMarkup}</svg>
            </div>
          </div>
        `;
      }
    }
  }

  container.innerHTML = html;
}

/**
 * Directly mutates HUD DOM/SVG nodes at 60+ FPS with zero React reconciliation overhead.
 */
export function applyTelemetryToDom(
  refs: HudDomRefs,
  cache: HudRuntimeCache,
  incoming: Partial<TelemetryData>
): TelemetryData {
  // Shallow-merge incoming telemetry onto previous snapshot so partial Strada packets work cleanly
  const prev = cache.lastTelemetry;
  const data: TelemetryData = {
    ...prev,
    ...incoming,
    tires: incoming.tires ? { ...prev.tires, ...incoming.tires } : prev.tires,
    assists: incoming.assists
      ? { ...(prev.assists ?? { tcs: true, abs: true, asm: true }), ...incoming.assists }
      : prev.assists,
    playerPos: incoming.playerPos
      ? { ...prev.playerPos, ...incoming.playerPos }
      : prev.playerPos,
  };
  cache.lastTelemetry = data;

  // 1. Top-Left: Position & Lap
  if (refs.positionValue) refs.positionValue.textContent = String(Math.max(1, Math.round(data.position)));
  if (refs.totalCarsValue) refs.totalCarsValue.textContent = `/ ${Math.max(1, Math.round(data.totalCars))}`;
  if (refs.lapValue) refs.lapValue.textContent = String(Math.max(1, Math.round(data.lap)));
  if (refs.totalLapsValue) refs.totalLapsValue.textContent = `/${Math.max(1, Math.round(data.totalLaps))}`;

  // 2. Mid-Left: Timing Tower (rebuilt strictly when text/position signature changes)
  if (refs.leaderboardContainer) {
    const gapA = data.gapAboveSec !== undefined && data.gapAboveSec !== null ? data.gapAboveSec.toFixed(3) : '';
    const gapB = data.gapBelowSec !== undefined && data.gapBelowSec !== null ? data.gapBelowSec.toFixed(3) : '';
    const gapP = data.playerGapSec !== undefined && data.playerGapSec !== null ? data.playerGapSec.toFixed(3) : '';
    const sig = `${data.position}|${gapA}|${gapB}|${gapP}|${data.leaderboard
      .slice(0, 12)
      .map((e) => `${e.position}:${e.name}:${e.country}:${e.gapText ?? ''}`)
      .join(',')}`;
    if (sig !== cache.lastTowerSignature) {
      cache.lastTowerSignature = sig;
      renderTimingTowerDom(refs.leaderboardContainer, data);
    }
  }

  // 3. Top-Center: Lap Timer
  const lapTimerStr = formatLapTime(data.lapTimeMs);
  if (refs.topLapTimer) refs.topLapTimer.textContent = lapTimerStr;

  // 5. Bottom-Left: Current / Total Time
  if (refs.bottomTimeValue) {
    refs.bottomTimeValue.textContent = formatLapTime(data.totalTimeMs ?? data.lapTimeMs);
  }

  // 4. Top-Right: Full Track Outline, Car Dots, Wind, Lap History
  const pts = data.trackPoints;
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    const trackSig = `${pts.length}|${first.x.toFixed(1)},${first.y.toFixed(1)}|${last.x.toFixed(1)},${last.y.toFixed(1)}`;
    if (trackSig !== cache.lastTrackSignature || !cache.trackBounds) {
      cache.lastTrackSignature = trackSig;
      const bounds = computeTrackBounds(pts, 118, 124, 10);
      cache.trackBounds = bounds;
      const projected = pts.map((p) => projectTrackPoint(p, bounds));
      const d = buildSvgPath(projected, true);
      if (refs.fullTrackOutline) refs.fullTrackOutline.setAttribute('d', d);
      if (refs.fullTrackPath) refs.fullTrackPath.setAttribute('d', d);
    }

    const bounds = cache.trackBounds;
    if (bounds) {
      // Rivals
      const rivalCircles = data.rivals.slice(0, 24).map((r) => {
        const pt = projectTrackPoint(r, bounds);
        return {
          x: pt.x,
          y: pt.y,
          r: r.position === 1 ? 2.8 : 2.1,
          fill: r.color ?? '#cbd5e1',
          stroke: 'rgba(0,0,0,0.65)',
        };
      });
      syncCirclePool(refs.fullTrackRivals, rivalCircles);

      // Player triangle marker on full track map
      if (refs.fullTrackPlayer) {
        const pp = projectTrackPoint(data.playerPos, bounds);
        refs.fullTrackPlayer.setAttribute(
          'transform',
          `translate(${pp.x.toFixed(1)}, ${pp.y.toFixed(1)}) rotate(${data.playerPos.heading.toFixed(1)})`
        );
      }
    }
  }

  if (refs.windArrow) {
    refs.windArrow.setAttribute('transform', `rotate(${data.windAngleDeg.toFixed(1)} 10 10)`);
  }
  if (refs.windSpeedValue) {
    refs.windSpeedValue.textContent = data.windSpeedMs.toFixed(1);
  }
  if (refs.historyLapBadge) {
    refs.historyLapBadge.textContent = String(Math.max(1, Math.round(data.historyLap ?? data.lap)));
  }
  if (refs.historyLapTime) {
    refs.historyLapTime.textContent = formatLapTime(data.lastLapMs);
  }

  // 6. Bottom-Center-Left: Tires, Fuel Arc, Odometer, Assists
  const compound = (data.tires.compound || 'RH').toUpperCase();
  if (refs.tireCompoundTop) refs.tireCompoundTop.textContent = compound;
  if (refs.tireCompoundBottom) refs.tireCompoundBottom.textContent = compound;

  setTireBar(refs.tireFlFill, data.tires.fl, data.tires.flTemp);
  setTireBar(refs.tireFrFill, data.tires.fr, data.tires.frTemp);
  setTireBar(refs.tireRlFill, data.tires.rl, data.tires.rlTemp);
  setTireBar(refs.tireRrFill, data.tires.rr, data.tires.rrTemp);

  if (refs.fuelArcFill && cache.fuelArcLength > 0) {
    const offset = fuelPctToDashOffset(data.fuelPct, cache.fuelArcLength);
    refs.fuelArcFill.style.strokeDashoffset = offset.toFixed(2);
    refs.fuelArcFill.style.stroke =
      data.fuelPct <= 14 ? '#ef4444' : data.fuelPct <= 28 ? '#f59e0b' : '#f8fafc';
  }
  if (refs.fuelIconWrap) {
    refs.fuelIconWrap.style.color = data.fuelPct <= 14 ? '#ef4444' : '#f8fafc';
  }
  if (refs.odometerValue) {
    refs.odometerValue.textContent = formatOdometer(data.odometerKm);
  }

  const bb = clamp(data.assists?.brakeBalance ?? 0, -5, 5);
  if (refs.brakeBalanceMarker) {
    const pct = ((bb + 5) / 10) * 80 + 10;
    refs.brakeBalanceMarker.style.top = `${pct.toFixed(1)}%`;
  }

  const assists = data.assists ?? { tcs: true, abs: true, asm: true };
  syncAssistLight(refs.assistAbsLeft, assists.abs, Boolean(assists.absActive));
  syncAssistLight(refs.assistTcsLeft, assists.tcs, Boolean(assists.tcsActive));
  syncAssistLight(refs.assistAsmLeft, assists.asm, Boolean(assists.asmActive));
  syncAssistLight(refs.assistCountersteerLeft, Boolean(assists.countersteer), false);

  // 7. Bottom-Center: Curved Horizontal RPM Bar, Speed, Gear
  const rpmInfo = computeRpmMetrics(data.rpm, data.maxRpm, data.redlineRpm);
  const rpmLen = cache.rpmPathLength || 300;
  if (refs.rpmWhiteFill) {
    const whiteRatio = Math.min(rpmInfo.ratio, rpmInfo.redlineStartRatio);
    refs.rpmWhiteFill.style.strokeDashoffset = (rpmLen * (1 - whiteRatio)).toFixed(2);
  }
  if (refs.rpmRedlineGlow) {
    // Guide spans the exact redline tail on the identical quadratic curve (zero seam!)
    const guideStart = rpmLen * rpmInfo.redlineStartRatio;
    const guideLen = rpmLen - guideStart;
    refs.rpmRedlineGlow.style.strokeDasharray = `${guideLen.toFixed(2)} ${rpmLen.toFixed(2)}`;
    refs.rpmRedlineGlow.style.strokeDashoffset = (-guideStart).toFixed(2);
    refs.rpmRedlineGlow.style.opacity = rpmInfo.isRedline ? '0.92' : '0.45';
  }
  if (refs.rpmRedFill) {
    if (rpmInfo.ratio > rpmInfo.redlineStartRatio) {
      const redStart = rpmLen * rpmInfo.redlineStartRatio;
      const redLen = rpmLen * (rpmInfo.ratio - rpmInfo.redlineStartRatio);
      refs.rpmRedFill.style.strokeDasharray = `${redLen.toFixed(2)} ${rpmLen.toFixed(2)}`;
      refs.rpmRedFill.style.strokeDashoffset = (-redStart).toFixed(2);
      refs.rpmRedFill.style.opacity = '1';
    } else {
      refs.rpmRedFill.style.strokeDasharray = `0 ${rpmLen.toFixed(2)}`;
      refs.rpmRedFill.style.opacity = '0';
    }
  }
  if (refs.rpmShiftDot) {
    refs.rpmShiftDot.style.opacity = rpmInfo.isShiftFlash ? '1' : rpmInfo.isRedline ? '0.75' : '0.25';
  }
  if (refs.tachHousing) {
    if (rpmInfo.isShiftFlash) {
      refs.tachHousing.classList.add('hud-shift-active');
    } else {
      refs.tachHousing.classList.remove('hud-shift-active');
    }
  }

  if (refs.speedValue) {
    refs.speedValue.textContent = formatSpeed(data.speedKmh, cache.speedUnit);
  }
  if (refs.speedUnitLabel) {
    refs.speedUnitLabel.textContent = cache.speedUnit;
  }
  if (refs.gearValue) {
    refs.gearValue.textContent = formatGear(data.gear);
  }
  if (refs.transmissionLabel) {
    refs.transmissionLabel.textContent = data.transmission === 'MT' ? 'MT' : 'AT';
  }
  if (refs.turnLeftArrow) {
    refs.turnLeftArrow.style.opacity = data.turnLeft ? '0.95' : '0.18';
  }
  if (refs.turnRightArrow) {
    refs.turnRightArrow.style.opacity = data.turnRight ? '0.95' : '0.18';
  }

  // 8. Bottom-Center-Right: Vertical Throttle & Brake, Assists, Boost Dial
  const throttle = clamp(data.throttle, 0, 1);
  const brake = clamp(data.brake, 0, 1);
  if (refs.throttleBarFill) {
    refs.throttleBarFill.style.transform = `scaleY(${throttle.toFixed(3)})`;
  }
  if (refs.brakeBarFill) {
    refs.brakeBarFill.style.transform = `scaleY(${brake.toFixed(3)})`;
  }

  syncAssistLight(refs.assistTcsRight, assists.tcs, Boolean(assists.tcsActive));
  syncAssistLight(refs.assistAbsRight, assists.abs, Boolean(assists.absActive));
  syncAssistLight(refs.assistAsmRight, assists.asm, Boolean(assists.asmActive));
  syncAssistLight(refs.assistWarnRight, data.fuelPct <= 14 || rpmInfo.isShiftFlash, data.fuelPct <= 14);

  const boostDeg = boostKpaToAngle(data.boostKpa);
  if (refs.boostNeedleGroup) {
    refs.boostNeedleGroup.setAttribute('transform', `rotate(${boostDeg.toFixed(1)} 42 42)`);
  }
  if (refs.boostActiveArc && cache.boostArcLength > 0) {
    const boostNorm = clamp((data.boostKpa + 100) / 300, 0, 1);
    refs.boostActiveArc.style.strokeDashoffset = (cache.boostArcLength * (1 - boostNorm)).toFixed(2);
    refs.boostActiveArc.style.stroke = data.boostKpa >= 145 ? '#ef4444' : '#f8fafc';
  }

  // 9. Bottom-Right: MFD Page 1 (Heading-up zoomed Track Map)
  if (refs.mfdRoadPath || refs.mfdRoadOutline) {
    const zoom = 3.1;
    const cx = 70;
    const cy = 62;
    const transformed = pts.map((p) => worldToHeadingUp(p, data.playerPos, zoom, cx, cy));
    const mfdD = buildSvgPath(transformed, true);
    if (refs.mfdRoadOutline) refs.mfdRoadOutline.setAttribute('d', mfdD);
    if (refs.mfdRoadPath) refs.mfdRoadPath.setAttribute('d', mfdD);

    const mfdRivals = data.rivals
      .map((r) => {
        const pt = worldToHeadingUp(r, data.playerPos, zoom, cx, cy);
        return {
          x: pt.x,
          y: pt.y,
          r: Math.abs((r.position ?? 99) - data.position) <= 1 ? 3.4 : 2.6,
          fill: r.color ?? '#ef4444',
          stroke: '#0f172a',
        };
      })
      .filter((pt) => pt.x >= -10 && pt.x <= 150 && pt.y >= -10 && pt.y <= 130);
    syncCirclePool(refs.mfdRivalsGroup, mfdRivals);
  }

  // MFD Page 2: Proximity Radar
  if (refs.mfdRadarRivalsGroup) {
    const radarZoom = 4.6;
    let closeAlert = false;
    const blips = data.rivals
      .map((r) => {
        const pt = worldToHeadingUp(r, data.playerPos, radarZoom, 70, 56);
        const dist = Math.hypot(pt.x - 70, pt.y - 56);
        if (dist <= 22) closeAlert = true;
        return {
          x: pt.x,
          y: pt.y,
          r: dist <= 22 ? 4.2 : 3.0,
          fill: dist <= 22 ? '#ef4444' : '#f8fafc',
          stroke: 'rgba(15, 23, 42, 0.85)',
        };
      })
      .filter((b) => Math.hypot(b.x - 70, b.y - 56) <= 44);
    syncCirclePool(refs.mfdRadarRivalsGroup, blips);
    if (refs.mfdRadarAlertRing) {
      refs.mfdRadarAlertRing.style.stroke = closeAlert ? '#ef4444' : 'rgba(255,255,255,0.22)';
      refs.mfdRadarAlertRing.style.strokeOpacity = closeAlert ? '0.9' : '0.45';
    }
  }

  // MFD Page 3: Fuel
  if (refs.mfdFuelBarFill) {
    const pct = clamp(data.fuelPct, 0, 100);
    refs.mfdFuelBarFill.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
    refs.mfdFuelBarFill.style.backgroundColor =
      pct <= 14 ? '#ef4444' : pct <= 28 ? '#f59e0b' : '#f8fafc';
  }
  if (refs.mfdFuelPctText) refs.mfdFuelPctText.textContent = `${Math.round(clamp(data.fuelPct, 0, 100))}%`;
  if (refs.mfdFuelLapsText) {
    const est = data.fuelLapsRemaining ?? Number(((data.fuelPct / 100) * 5.8).toFixed(1));
    refs.mfdFuelLapsText.textContent = est.toFixed(1);
  }
  if (refs.mfdFuelMapText) {
    refs.mfdFuelMapText.textContent = `MAP ${assists.fuelMap ?? 1}`;
  }
  if (refs.mfdFuelOdoText) {
    refs.mfdFuelOdoText.textContent = formatOdometer(data.odometerKm);
  }

  // MFD Page 4: Weather
  if (refs.mfdWeatherArrow) {
    refs.mfdWeatherArrow.setAttribute('transform', `rotate(${data.windAngleDeg.toFixed(1)} 28 28)`);
  }
  if (refs.mfdWeatherWindSpeed) {
    refs.mfdWeatherWindSpeed.textContent = `${data.windSpeedMs.toFixed(1)} m/s`;
  }
  if (refs.mfdWeatherTrackTemp) {
    refs.mfdWeatherTrackTemp.textContent = `${(data.trackTempC ?? 31.4).toFixed(1)}°C`;
  }
  if (refs.mfdWeatherAirTemp) {
    refs.mfdWeatherAirTemp.textContent = `${(data.airTempC ?? 22.8).toFixed(1)}°C`;
  }
  const wet = clamp(data.surfaceWetPct ?? 4, 0, 100);
  if (refs.mfdWeatherWetFill) {
    refs.mfdWeatherWetFill.style.transform = `scaleX(${(wet / 100).toFixed(3)})`;
  }
  if (refs.mfdWeatherWetText) {
    refs.mfdWeatherWetText.textContent = `${Math.round(wet)}%`;
  }

  return data;
}
