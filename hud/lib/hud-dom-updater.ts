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
// Only track points inside this world-space radius can land in the heading-up
// MFD viewport (~23 m radius at zoom 3.1). A generous window keeps the chord of
// the closed path well outside the clipped SVG area.
const MFD_WINDOW_M = 600;
const MFD_WINDOW_SQ = MFD_WINDOW_M * MFD_WINDOW_M;

function buildMfdPath(
  pts: TelemetryData['trackPoints'],
  player: TelemetryData['playerPos'],
  zoom: number,
  cx: number,
  cy: number
): string {
  const n = pts.length;
  if (n === 0) return '';
  // Nearest track sample to the player: a cheap index scan, no allocations.
  let nearest = 0;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const dx = pts[i].x - player.x;
    const dy = pts[i].y - player.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      nearest = i;
    }
  }
  let lo = nearest;
  while (lo > 0) {
    const dx = pts[lo - 1].x - player.x;
    const dy = pts[lo - 1].y - player.y;
    if (dx * dx + dy * dy > MFD_WINDOW_SQ) break;
    lo--;
  }
  let hi = nearest;
  while (hi < n - 1) {
    const dx = pts[hi + 1].x - player.x;
    const dy = pts[hi + 1].y - player.y;
    if (dx * dx + dy * dy > MFD_WINDOW_SQ) break;
    hi++;
  }
  const rad = (player.heading * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const px = player.x;
  const py = player.y;
  let d = '';
  for (let i = lo; i <= hi; i++) {
    const dx = pts[i].x - px;
    const dy = pts[i].y - py;
    const x = cx + (dx * cos + dy * sin) * zoom;
    const y = cy + (-dx * sin + dy * cos) * zoom;
    d += (i === lo ? 'M ' : ' L ') + x.toFixed(1) + ' ' + y.toFixed(1);
  }
  if (hi - lo + 1 > 2) d += ' Z';
  return d;
}

// Per-cache paint guards so the 60 Hz loop does not rebuild the timing tower
// or SVG minimap every frame. Maps/leaderboard run at 20 Hz / 10 Hz max.
const paintThrottle = new WeakMap<HudRuntimeCache, { tower: number; map: number }>();
function throttleFor(cache: HudRuntimeCache) {
  let t = paintThrottle.get(cache);
  if (!t) {
    t = { tower: 0, map: 0 };
    paintThrottle.set(cache, t);
  }
  return t;
}

function setText(el: HTMLElement | SVGElement | null, value: string) {
  if (el && el.textContent !== value) el.textContent = value;
}

function setStyle(el: HTMLElement | SVGElement | null, prop: string, value: string) {
  if (!el) return;
  const style = (el as HTMLElement).style as unknown as Record<string, string>;
  if (style[prop] !== value) style[prop] = value;
}

function setAttr(el: Element | null, name: string, value: string) {
  if (el && el.getAttribute(name) !== value) el.setAttribute(name, value);
}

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
  setStyle(el, 'transform', `scaleY(${scaleY.toFixed(3)})`);
  setStyle(el, 'backgroundColor', getTireFillColor(clamped, tempNorm ?? 0.48));
}

function syncAssistLight(
  el: HTMLElement | null,
  enabled: boolean,
  active: boolean
) {
  if (!el) return;
  const state = active ? 'active' : enabled ? 'on' : 'off';
  if (el.dataset.state !== state) el.dataset.state = state;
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
    setAttr(node, 'cx', item.x.toFixed(1));
    setAttr(node, 'cy', item.y.toFixed(1));
    setAttr(node, 'r', item.r.toFixed(1));
    setAttr(node, 'fill', item.fill);
    setAttr(node, 'stroke', item.stroke);
  }
}

function renderTimingTowerDom(
  container: HTMLElement,
  data: TelemetryData,
  rebuild: boolean
) {
  const rows = buildTimingTowerRows(
    data.leaderboard,
    data.position,
    data.gapAboveSec,
    data.gapBelowSec,
    data.playerGapSec
  );

  // A gap tick should not discard every flag SVG and standings row.
  if(!rebuild && container.childElementCount===rows.length){
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      if(row.type==='gap'||row.entry?.isPlayer){
        setText(container.children[i].lastElementChild as HTMLElement,
          row.type==='gap'?row.gapText??'':row.entry?.gapText??'+ 0.000');
      }
    }
    return;
  }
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
      } else if (e.wrecked) {
        html += `
          <div class="flex items-center w-[196px] h-[24px] border-b border-white/[0.06]" style="background:linear-gradient(90deg,rgba(20,23,29,.72),rgba(28,31,37,.42));filter:grayscale(1);opacity:.68">
            <div class="w-[26px] h-full flex items-center justify-center bg-black/30 text-white/70 text-[13px] font-semibold hud-tabular border-r border-white/[0.08] shrink-0">
              ${e.position}
            </div>
            <div class="flex-1 px-2 text-[12px] font-semibold text-white/65 tracking-[0.04em] truncate" style="text-decoration:line-through">
              ${safeName}
            </div>
            <div class="pr-1.5 flex items-center shrink-0">
              <span style="font:700 9px/1 var(--font-hud),sans-serif;letter-spacing:.08em;color:#ff7a7f;border:1px solid rgba(255,80,90,.55);background:rgba(90,10,16,.65);padding:2px 4px;border-radius:2px">WRECKED</span>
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
  incoming: Partial<TelemetryData>,
  now = 0
): TelemetryData {
  // Shallow-merge incoming telemetry onto the previous snapshot in place so the
  // 60 Hz path allocates nothing for the top-level packet or its sub-objects.
  const data = cache.lastTelemetry;
  for (const key in incoming) {
    (data as unknown as Record<string, unknown>)[key] = (
      incoming as unknown as Record<string, unknown>
    )[key];
  }
  if (incoming.tires) Object.assign(data.tires, incoming.tires);
  if (incoming.assists) {
    if (data.assists) Object.assign(data.assists, incoming.assists);
    else data.assists = { ...incoming.assists };
  }
  if (incoming.playerPos) Object.assign(data.playerPos, incoming.playerPos);
  const paintGuard = throttleFor(cache);
  const mapDue = !now || now - paintGuard.map >= 50;

  // 1. Top-Left: Position & Lap
  setText(refs.positionValue, String(Math.max(1, Math.round(data.position))));
  setText(refs.totalCarsValue, `/ ${Math.max(1, Math.round(data.totalCars))}`);
  const stage=data.remaining!=null;
  setText(refs.progressLabel,stage?'PROGRESS':'LAP');
  setText(refs.lapValue,stage?Math.floor(data.progressPct??0)+'%':String(Math.max(1,Math.round(data.lap))));
  const c=data.combat;
  if(refs.rig){
    if(refs.rig.hidden===!!data.rig)refs.rig.hidden=!data.rig;
    if(data.rig){
      const parts=refs.rig.children;
      const wheel=parts[0] as SVGElement;
      setStyle(wheel,'transform','translateY('+((data.rumble||0)*270).toFixed(1)+'px) rotate('+((data.steering||0)*145).toFixed(1)+'deg)');
      const leds=wheel.lastElementChild!.children;
      const level=(data.rpm/Math.max(1,data.maxRpm)-.53)*20;
      for(let i=0;i<9;i++)setAttr(leds[i],'opacity',i<level?'1':'.17');
      for(let i=1;i<=2;i++)setStyle(parts[i] as HTMLElement,'transform','scaleY('+(1-.45*(i===1?data.brake:data.throttle)).toFixed(2)+')');
      refs.rig.classList.toggle('hot',!!c?.[42]);
      parts[3].classList.toggle('pulled',(data.lever||0)>.1);
      const fire=parts[4] as HTMLElement;
      if(fire.hidden===!!c)fire.hidden=!c;
      parts[4].classList.toggle('pulled',!!data.safety||!!c?.[5]||!!c?.[32]);
    }
  }
  setAttr(refs.heat,'stroke-dasharray',(c?.[4]||0).toFixed(1)+' 100');
  refs.tachHousing?.classList.toggle('rr-vamp',!!c?.[12]);
  const mod=c?.[15];
  const label=mod===1?'NO BRAKES +35%':mod===2?'1 HP GLASS CANNON':'PERMA-MELTDOWN';
  setText(refs.wager,!c?'':c[46]?'SHIELD +8s · ROCKETS +2':c[33]?'ELECTRIC COUNTER':mod?'BLOOD WAGER · '+label+' — '+c[16].toFixed(1)+'s':
    c[17]?'WAGER WON':c[18]?'+25% SURGE · '+c[18].toFixed(1)+'s':c[40]?'SAFE LINE · +10 HP':
    c[34]?'MAG-TIRES · '+(c[6]?'ENGAGED':'STEER HARD'):c[5]?'MELTDOWN · '+Math.ceil(c[4])+'%':c[12]?'SIPHON +1200 RPM':'');
  if(refs.inventory){
    if(refs.inventory.hidden===!!c)refs.inventory.hidden=!c;
    if(c)for(let i=0;i<5;i++){
      const cell=refs.inventory.children[i];
      const value=i===0?c[29]:i===1?c[31]:i===2?c[4]:i===3?c[45]:c[30];
      setText(cell.children[2] as HTMLElement,i===4?'×'+(mod===2?'∞':value):i===3?value.toFixed(1)+'s':Math.ceil(value)+'%');
      setStyle(cell.children[3] as HTMLElement,'transform','scaleX('+Math.min(1,value/(i===4?4:i===3?8:100)).toFixed(2)+')');
    }
  }
  setStyle(refs.steeringDot,'transform','translateX('+((data.steering??0)*80).toFixed(1)+'px)');
  // Takedown banner + running counter (updated via refs, no React re-render).
  const takedownName = data.takedownName || '';
  if (refs.takedownBanner) {
    refs.takedownBanner.hidden = !takedownName;
    if (takedownName) setText(refs.takedownName, '— ' + takedownName.toUpperCase());
  }
  if (refs.takedownCounter) {
    const count = data.takedowns ?? 0;
    refs.takedownCounter.hidden = !count;
    if (count) setText(refs.takedownCounter, 'TAKEDOWNS: ' + count);
  }
  setText(refs.totalLapsValue, stage?" "+Math.ceil(data.remaining??0)+" m":`/${Math.max(1, Math.round(data.totalLaps))}`);

  // 2. Mid-Left: Timing Tower (rebuilt at most 10 Hz when signature changes)
  if (refs.leaderboardContainer && (!now || now - paintGuard.tower >= 100)) {
    paintGuard.tower = now;
    let sig = data.position+'|'+(data.gapAboveSec!=null)+'|'+(data.gapBelowSec!=null);
    for(const e of data.leaderboard)sig+='|'+e.position+e.name+e.country+(e.wrecked?'W':'');
    renderTimingTowerDom(refs.leaderboardContainer,data,sig!==cache.lastTowerSignature);
    cache.lastTowerSignature=sig;
  }

  // 3. Top-Center: Lap Timer
  const lapTimerStr = formatLapTime(data.lapTimeMs);
  setText(refs.topLapTimer, lapTimerStr);

  // 5. Bottom-Left: Current / Total Time
  setText(refs.bottomTimeValue, formatLapTime(data.totalTimeMs ?? data.lapTimeMs));

  // 4. Top-Right: Full Track Outline, Car Dots, Wind, Lap History
  const pts = data.trackPoints;
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    const trackSig = `${pts.length}|${first.x.toFixed(1)},${first.y.toFixed(1)}|${last.x.toFixed(1)},${last.y.toFixed(1)}`;
    if (trackSig !== cache.lastTrackSignature || !cache.trackBounds) {
      cache.lastTrackSignature = trackSig;
      const bounds = computeTrackBounds(pts, 118, 124, 12, true);
      cache.trackBounds = bounds;
      const projected = pts.map((p) => projectTrackPoint(p, bounds));
      const d = buildSvgPath(projected, false);
      const end=projected[projected.length-1];
      setAttr(refs.finishFlag,'transform','translate('+end.x+' '+end.y+')');
      if (refs.fullTrackOutline) refs.fullTrackOutline.setAttribute('d', d);
      if (refs.fullTrackPath) refs.fullTrackPath.setAttribute('d', d);
    }

    const bounds = cache.trackBounds;
    if (bounds) {
      // Rivals (20 Hz pool update)
      if (mapDue) {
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
      }

      // Player triangle marker on full track map (60 Hz, cheap transform)
      if (refs.fullTrackPlayer) {
        const pp = projectTrackPoint(data.playerPos, bounds);
        setAttr(
          refs.fullTrackPlayer,
          'transform',
          `translate(${pp.x.toFixed(1)}, ${pp.y.toFixed(1)}) rotate(${(Math.atan2(Math.sin(data.playerPos.heading*Math.PI/180-(bounds.rotation||0))*bounds.scale,Math.cos(data.playerPos.heading*Math.PI/180-(bounds.rotation||0))*(bounds.scaleY??bounds.scale))*180/Math.PI).toFixed(1)})`
        );
      }
    }
  }

  setAttr(refs.windArrow, 'transform', `rotate(${data.windAngleDeg.toFixed(1)} 10 10)`);
  setText(refs.windSpeedValue, data.windSpeedMs.toFixed(1));
  setText(refs.historyLapBadge, (stage?"S":"")+String(Math.max(1, Math.round(data.historyLap ?? data.lap))));
  setText(refs.historyLapTime, formatLapTime(data.lastLapMs));

  // 6. Bottom-Center-Left: Tires, Fuel Arc, Odometer, Assists
  const compound = (data.tires.compound || 'RH').toUpperCase();
  setText(refs.tireCompoundTop, compound);
  setText(refs.tireCompoundBottom, compound);

  setTireBar(refs.tireFlFill, data.tires.fl, data.tires.flTemp);
  setTireBar(refs.tireFrFill, data.tires.fr, data.tires.frTemp);
  setTireBar(refs.tireRlFill, data.tires.rl, data.tires.rlTemp);
  setTireBar(refs.tireRrFill, data.tires.rr, data.tires.rrTemp);

  if (refs.fuelArcFill && cache.fuelArcLength > 0) {
    const offset = fuelPctToDashOffset(data.fuelPct, cache.fuelArcLength);
    setStyle(refs.fuelArcFill, 'strokeDashoffset', offset.toFixed(2));
    setStyle(refs.fuelArcFill, 'stroke',
      data.fuelPct <= 14 ? '#ef4444' : data.fuelPct <= 28 ? '#f59e0b' : '#f8fafc');
  }
  setStyle(refs.fuelIconWrap, 'color', data.fuelPct <= 14 ? '#ef4444' : '#f8fafc');
  setText(refs.odometerValue, formatOdometer(data.odometerKm));

  const bb = clamp(data.assists?.brakeBalance ?? 0, -5, 5);
  if (refs.brakeBalanceMarker) {
    const pct = ((bb + 5) / 10) * 80 + 10;
    setStyle(refs.brakeBalanceMarker, 'top', `${pct.toFixed(1)}%`);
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
    setStyle(refs.rpmWhiteFill, 'strokeDashoffset', (rpmLen * (1 - whiteRatio)).toFixed(2));
  }
  if (refs.rpmRedlineGlow) {
    // Guide spans the exact redline tail on the identical quadratic curve (zero seam!)
    const guideStart = rpmLen * rpmInfo.redlineStartRatio;
    const guideLen = rpmLen - guideStart;
    setStyle(refs.rpmRedlineGlow, 'strokeDasharray', `${guideLen.toFixed(2)} ${rpmLen.toFixed(2)}`);
    setStyle(refs.rpmRedlineGlow, 'strokeDashoffset', (-guideStart).toFixed(2));
    setStyle(refs.rpmRedlineGlow, 'opacity', rpmInfo.isRedline ? '0.92' : '0.45');
  }
  if (refs.rpmRedFill) {
    if (rpmInfo.ratio > rpmInfo.redlineStartRatio) {
      const redStart = rpmLen * rpmInfo.redlineStartRatio;
      const redLen = rpmLen * (rpmInfo.ratio - rpmInfo.redlineStartRatio);
      setStyle(refs.rpmRedFill, 'strokeDasharray', `${redLen.toFixed(2)} ${rpmLen.toFixed(2)}`);
      setStyle(refs.rpmRedFill, 'strokeDashoffset', (-redStart).toFixed(2));
      setStyle(refs.rpmRedFill, 'opacity', '1');
    } else {
      setStyle(refs.rpmRedFill, 'strokeDasharray', `0 ${rpmLen.toFixed(2)}`);
      setStyle(refs.rpmRedFill, 'opacity', '0');
    }
  }
  if (refs.rpmShiftDot) {
    setStyle(refs.rpmShiftDot, 'opacity', rpmInfo.isShiftFlash ? '1' : rpmInfo.isRedline ? '0.75' : '0.25');
  }
  if (refs.tachHousing) {
    if (data.rpm >= data.maxRpm*.92) {
      refs.tachHousing.classList.add('hud-shift-active');
    } else {
      refs.tachHousing.classList.remove('hud-shift-active');
    }
  }

  setText(refs.speedValue, formatSpeed(data.speedKmh, cache.speedUnit));
  setText(refs.speedUnitLabel, cache.speedUnit);
  setText(refs.gearValue, formatGear(data.gear));
  if (refs.suggestedGear) {
    refs.suggestedGear.hidden = !data.suggestedGear;
    setText(refs.suggestedGear, String(data.suggestedGear || ''));
  }
  setText(refs.transmissionLabel, data.transmission === 'MT' ? 'MT' : 'AT');
  setStyle(refs.turnLeftArrow, 'opacity', data.turnLeft ? '0.95' : '0.18');
  setStyle(refs.turnRightArrow, 'opacity', data.turnRight ? '0.95' : '0.18');

  // 8. Bottom-Center-Right: Vertical Throttle & Brake, Assists, Boost Dial
  const throttle = clamp(data.throttle, 0, 1);
  const brake = clamp(data.brake, 0, 1);
  setStyle(refs.throttleBarFill, 'transform', `scaleY(${throttle.toFixed(3)})`);
  setStyle(refs.brakeBarFill, 'transform', `scaleY(${brake.toFixed(3)})`);

  syncAssistLight(refs.assistTcsRight, assists.tcs, Boolean(assists.tcsActive));
  syncAssistLight(refs.assistAbsRight, assists.abs, Boolean(assists.absActive));
  syncAssistLight(refs.assistAsmRight, assists.asm, Boolean(assists.asmActive));
  syncAssistLight(refs.assistWarnRight, data.fuelPct <= 14 || rpmInfo.isShiftFlash, data.fuelPct <= 14);

  const boostDeg = boostKpaToAngle(data.boostKpa);
  setAttr(refs.boostNeedleGroup, 'transform', `rotate(${boostDeg.toFixed(1)} 42 42)`);
  if (refs.boostActiveArc && cache.boostArcLength > 0) {
    const boostNorm = clamp((data.boostKpa + 100) / 300, 0, 1);
    setStyle(refs.boostActiveArc, 'strokeDashoffset', (cache.boostArcLength * (1 - boostNorm)).toFixed(2));
    setStyle(refs.boostActiveArc, 'stroke', data.boostKpa >= 145 ? '#ef4444' : '#f8fafc');
  }

  // 9. Bottom-Right: MFD Page 1/2 (heading-up map + radar, throttled to 20 Hz)
  if (mapDue) {
    paintGuard.map = now;
    if (refs.mfdRoadPath || refs.mfdRoadOutline) {
      const zoom = 3.1;
      const cx = 70;
      const cy = 62;
      // The heading-up MFD window shows roughly a 23 m radius around the car.
      // Transform and stringify only the contiguous track span within 600 m
      // (a few dozen points) instead of all ~2,400 track points every 50 ms.
      const mfdD = buildMfdPath(pts, data.playerPos, zoom, cx, cy);
      setAttr(refs.mfdRoadOutline, 'd', mfdD);
      setAttr(refs.mfdRoadPath, 'd', mfdD);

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
        setStyle(refs.mfdRadarAlertRing, 'stroke', closeAlert ? '#ef4444' : 'rgba(255,255,255,0.22)');
        setStyle(refs.mfdRadarAlertRing, 'strokeOpacity', closeAlert ? '0.9' : '0.45');
      }
    }
  }

  // MFD Page 3: Fuel
  if (refs.mfdFuelBarFill) {
    const pct = clamp(data.fuelPct, 0, 100);
    setStyle(refs.mfdFuelBarFill, 'transform', `scaleX(${(pct / 100).toFixed(3)})`);
    setStyle(refs.mfdFuelBarFill, 'backgroundColor',
      pct <= 14 ? '#ef4444' : pct <= 28 ? '#f59e0b' : '#f8fafc');
  }
  setText(refs.mfdFuelPctText, `${Math.round(clamp(data.fuelPct, 0, 100))}%`);
  if (refs.mfdFuelLapsText) {
    const est = data.fuelLapsRemaining ?? Number(((data.fuelPct / 100) * 5.8).toFixed(1));
    setText(refs.mfdFuelLapsText, est.toFixed(1));
  }
  setText(refs.mfdFuelMapText, `MAP ${assists.fuelMap ?? 1}`);
  setText(refs.mfdFuelOdoText, formatOdometer(data.odometerKm));

  // MFD Page 4: Weather
  setAttr(refs.mfdWeatherArrow, 'transform', `rotate(${data.windAngleDeg.toFixed(1)} 28 28)`);
  setText(refs.mfdWeatherWindSpeed, `${data.windSpeedMs.toFixed(1)} m/s`);
  setText(refs.mfdWeatherTrackTemp, `${(data.trackTempC ?? 31.4).toFixed(1)}°C`);
  setText(refs.mfdWeatherAirTemp, `${(data.airTempC ?? 22.8).toFixed(1)}°C`);
  const wet = clamp(data.surfaceWetPct ?? 4, 0, 100);
  setStyle(refs.mfdWeatherWetFill, 'transform', `scaleX(${(wet / 100).toFixed(3)})`);
  setText(refs.mfdWeatherWetText, `${Math.round(wet)}%`);

  return data;
}
