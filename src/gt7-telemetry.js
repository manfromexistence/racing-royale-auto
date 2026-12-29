// Bridges the live game state (Drive + race + climate + sectors) into the
// React GT7 HUD API exposed at window.RacingRoyaleHUD. Every value here is
// derived from the real running simulation.
import {
  clamp, heading, altitude, tunnelShade, roadPoint, LENGTH, STAGE, sections, stageAt
} from './route.js';
import { setup } from './chassis.js';
import { lineup } from './motor.js';
import { getActiveEngine } from './physics-engine.js';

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
let trackOutlineEngine = null;
let bridge={api:null,imperial:undefined};
let trackLength=0;
function trackPoints(length) {
  const engine=getActiveEngine();
  if(trackOutline && trackLength===length && trackOutlineEngine===engine)return trackOutline;
  trackLength=length;
  trackOutlineEngine=engine;
  trackOutline=[];
  for(let d=0;d<=length;d+=10){
    const p=roadXZ(d,0);
    trackOutline.push({x:p.x,y:p.z});
  }
  return trackOutline;
}

function tireStress(s,i){
  const wheel=s.ride?.wheels?.[i];
  const slip=Math.abs((i<2?s.frontSlip:s.rearSlip)||0);
  // Estimated tread heat retains a short history of slip after a slide.
  const heat=s.hudHeat??=new Float32Array(4);
  const stress=clamp(Math.max(s.slip||0,slip*3,i<2?s.abs||0:Math.max(s.hand||0,s.tcs||0)),0,1);
  if(!s.time||s.time<s.hudHeatTime)heat.fill(0);
  const dt=clamp(s.time-(s.hudHeatTime??s.time),0,.25);
  heat[i]+=(stress-heat[i])*(1-Math.exp(-dt*(stress>heat[i]?2:.22)));
  if(i===3)s.hudHeatTime=s.time;
  return clamp(.28+.42*stress+.38*heat[i]+Math.min(.14,(wheel?.rotorC||0)/2400),0,1);
}

let scratch = null;
function roadXZ(d, l) {
  const engine = getActiveEngine();
  if (engine) {
    const v = engine.evalRoad(d, l);
    const sb = engine.scratchBase;
    if (!scratch) scratch = { x: 0, z: 0 };
    scratch.x = v[sb];
    scratch.z = v[sb + 2];
    return scratch;
  }
  if (!scratch) scratch = roadPoint(d, l);
  else roadPoint(d, l, 0, scratch);
  return scratch;
}

function headingAt(d) {
  const engine = getActiveEngine();
  return engine ? engine.headingAt(d) : heading(d);
}

function tireLife(s, i) {
  const damage = clamp(s.tyreDamage?.[i] || 0, 0, 1);
  const pressure = s.ride?.wheels?.[i]?.pressure ?? 1;
  const wear = clamp(Math.max(damage, 1 - pressure), 0, 1);
  return clamp(100 * (1 - wear), 0, 100);
}

// Reused packet objects: the HUD bridge runs every presented frame and only
// reads these values synchronously, so mutating one packet avoids allocating
// a dozen short-lived objects per frame.
const packet={assists:{tcs:true,tcsActive:false,abs:true,absActive:false,asm:true,asmActive:false,countersteer:false,brakeBalance:0,fuelMap:1},
  tires:{flTemp:0,frTemp:0,rlTemp:0,rrTemp:0,fl:100,fr:100,rl:100,rr:100,compound:'RH'},
  playerPos:{x:0,y:0,heading:0}};
const emptyRivals=[];
const soloBoard=[{position:1,name:'You',country:PLAYER_COUNTRY,gapSec:0,isPlayer:true}];
const placesScratch=new Map();

function buildLeaderboard(s) {
  const race = s.competing ? s.race : null;
  if (race?.order?.length) {
    const list=race.tower??=[]
    for(let i=0;i<race.order.length;i++){
      const row=race.order[i]
      const item=row.tower??={
        position: row.place,
        name: row.player ? 'You' : row.name,
        country: row.player ? PLAYER_COUNTRY : (row.car?.country || RACE_COUNTRIES[row.name] || 'IT'),
        gapSec: row.player ? 0 : undefined,
        isPlayer: Boolean(row.player),
        carColor: row.player ? undefined : RIVAL_COLORS[((row.grid ?? row.place) - 1) % RIVAL_COLORS.length],
      }
      item.position=row.place
      item.gapSec=row.gapSec
      item.wrecked=Boolean(row.wrecked||(row.car&&row.car.wrecked))
      item.status=item.wrecked?'WRECKED':undefined
      list[i]=item
    }
    return list
  }
  return soloBoard;
}

function buildRivals(s) {
  const rivals = s.race ? (s.race.markers ??= []) : emptyRivals;
  rivals.length=0;
  const race = s.competing ? s.race : null;
  const places = race?.slots ? null : placesScratch;
  if (places) {
    places.clear();
    if (race?.order) for (const row of race.order) if (row.car) places.set(row.car, row.place);
  }
  const traffic = s.traffic || [];
  for (let i = 0; i < traffic.length; i++) {
    const t = traffic[i];
    if (!t || !t.active) continue;
    if (!race && Math.abs(t.d - s.d) > 1600) continue;
    const p = roadXZ(t.d, t.l || 0);
    const x = round1(p.x);
    const z = round1(p.z);
    const place = t.place ?? places?.get(t);
    const yaw = (t.yaw || 0) + (t.sign < 0 ? Math.PI : 0);
    const marker = t.hudMarker ??= {id: 'car-'+i};
    marker.x=x;
    marker.y=z;
    marker.heading=norm((headingAt(t.d)+yaw)*RAD);
    marker.color=t.wrecked?'#ef4444':race?RIVAL_COLORS[(t.grid-1)%RIVAL_COLORS.length]:
      t.sign<0?'#fbbf24':'#e2e8f0';
    marker.position=place;
    marker.name=t.name||(t.sign<0?'Oncoming':'Traffic');
    rivals.push(marker);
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
    ? clamp(-80 + (load * 0.45 + throttle * 0.2 + throttle * .35 * s.rpm/maxRpm) * 250, -100, 200)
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

  const totalLaps = s.race?.finish===STAGE?4:sections.length;
  const lap = clamp((s.sector ?? stageAt(d)) + 1, 1, totalLaps);
  const splits = s.sectorTimes || [];
  const lastSplit = splits.length ? splits[splits.length - 1] : null;
  const currentSectorMs = Math.max(0, ((s.timing ?? 0) - (s.lastGate || 0)) * 1000);
  const lapTimeMs = s.finished && lastSplit != null ? lastSplit * 1000 : currentSectorMs;
  const bestSplit = splits.length ? Math.min(...splits) : null;

  const race = s.competing ? s.race : null;
  const speedForGap = Math.max(Math.abs(s.vel || 0), 6);
  const gapAboveSec = race && race.ahead != null ? (race.aboveSec ?? race.ahead / speedForGap) : null;
  const gapBelowSec = race && race.behind != null ? (race.belowSec ?? race.behind / speedForGap) : null;
  const playerGapSec = race ? (race.player?.gapSec ?? Math.max(0, race.gap || 0) / speedForGap) : null;

  const tour = s.assist === 'tour';
  const assists = packet.assists;
  assists.tcs = true;
  assists.tcsActive = (s.tcs || 0) > 0.14 || throttle>.5&&s.slip>.35;
  assists.abs = true;
  assists.absActive = (s.abs || 0) > 0.14 || brake>.8&&s.vel>8;
  assists.asm = tour;
  assists.asmActive = (s.hand>.12&&s.slip>.18)||tour && (Math.abs(s.yaw || 0) > 0.12 || Math.abs(s.sideVel || 0) > 1.2);
  assists.countersteer = false;
  assists.brakeBalance = clamp(Math.round((0.5 - (setup[s.carId]?.brakes ?? 0.6)) * 10), -5, 5);
  assists.fuelMap = 1;

  const tires = packet.tires;
  tires.compound = rain > 0.3 ? 'W' : wetness > 0.7 ? 'IM' : 'RH';
  tires.flTemp = tireStress(s,0); tires.frTemp = tireStress(s,1);
  tires.rlTemp = tireStress(s,2); tires.rrTemp = tireStress(s,3);
  tires.fl = tireLife(s, 0);
  tires.fr = tireLife(s, 1);
  tires.rl = tireLife(s, 2);
  tires.rr = tireLife(s, 3);

  const player = roadXZ(d, s.l || 0);
  const playerPos = packet.playerPos;
  playerPos.x = round1(player.x);
  playerPos.y = round1(player.z);
  playerPos.heading = norm((headingAt(d) + (s.yaw || 0)) * RAD);

  packet.speedKmh = s.kmh || 0;
  packet.rpm = s.rpm || 0;
  packet.maxRpm = maxRpm;
  packet.redlineRpm = maxRpm * 0.92;
  packet.gear = gear;
  packet.combat = race?.combat;
  packet.suggestedGear = race?.suggested || 0;
  packet.takedowns = s.takedowns || 0;
  packet.takedownName = s.takedownUntil && s.time < s.takedownUntil ? (s.takedownName || '') : '';
  packet.transmission = transmission;
  packet.throttle = throttle;
  packet.brake = brake;
  packet.rig=!!s.rig;
  packet.rumble=s.ride?.vibration||0;
  packet.lever=s.hand||0;
  packet.safety=!!s.safety;
  packet.boostKpa = boostKpa;
  packet.fuelPct = fuelPct;
  packet.odometerKm = odometerKm;
  packet.position = race ? race.place : 1;
  packet.totalCars = race ? race.total : 1;
  packet.lap = lap;
  packet.totalLaps = totalLaps;
  packet.lapTimeMs = race ? (race.player.finishTime ?? race.elapsed)*1000 : lapTimeMs;
  packet.totalTimeMs = race ? packet.lapTimeMs : Math.max(0, (s.time || 0) * 1000);
  packet.lastLapMs = lastSplit != null ? lastSplit * 1000 : null;
  packet.bestLapMs = bestSplit != null ? bestSplit * 1000 : null;
  packet.historyLap = splits.length || lap;
  packet.windSpeedMs = windSpeedMs;
  packet.windAngleDeg = windAngleDeg;
  packet.trackTempC = trackTempC;
  packet.airTempC = airTempC;
  packet.surfaceWetPct = surfaceWetPct;
  packet.turnLeft = steer < -0.055;
  packet.turnRight = steer > 0.055;
  packet.gapAboveSec = gapAboveSec;
  packet.gapBelowSec = gapBelowSec;
  packet.playerGapSec = playerGapSec;
  packet.fuelLapsRemaining = fuelLapsRemaining;
  packet.leaderboard = buildLeaderboard(s);
  packet.trackPoints = trackPoints(race?.finish ?? LENGTH);
  packet.remaining = race ? Math.max(0, race.finish - d) : undefined;
  packet.progressPct = race ? clamp(100 * d / race.finish, 0, 100) : undefined;
  packet.steering = clamp(steer / (setup[s.carId]?.lock || .48), -1, 1);
  packet.rivals = buildRivals(s);
  return packet;
}

export function syncGt7Hud(app) {
  const api = typeof window !== 'undefined' ? window.RacingRoyaleHUD : null;
  if (!api || typeof api.update !== 'function' || !app?.state) return;
  if (bridge.api !== api) {
    bridge = { api, imperial: undefined, blocked: null };
  }
  // Hide the in-game HUD completely behind Start, Pause/Restart, Menus and
  // Post-Race Results so menu text never collides with timers or leaderboard.
  if (typeof document !== 'undefined') {
    const host = bridge.host ??= document.getElementById('gt7-hud-root');
    const blocked = !app.ready || !!app.menu?.page || !!app.flow?.dialog?.open;
    if (host && bridge.blocked !== blocked) {
      bridge.blocked = blocked;
      host.classList.toggle('hud-hidden', blocked);
      host.style.visibility = blocked ? 'hidden' : 'visible';
      try { api.setVisible(!blocked); } catch { /* ignore */ }
    }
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
