'use client';


import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Fuel as FuelIcon,
  Gauge,
  AlertTriangle,
} from 'lucide-react';
import {
  MFD_PAGES,
  cycleMfdPage,
  type MfdPageId,
  type SpeedUnit,
  type TelemetryData,
  type TransmissionMode,
} from '@/lib/telemetry';
import { createInitialTelemetry } from '@/lib/track-data';
import {
  createSimulatorState,
  stepSimulator,
  type DemoScenarioId,
  type SimulatorState,
} from '@/lib/demo-simulator';
import { applyTelemetryToDom } from '@/lib/hud-dom-updater';
import {
  BOOST_ARC_PATH,
  FUEL_ARC_PATH,
  RPM_ARC_PATH,
  type HudDomRefs,
  type HudRuntimeCache,
} from './hud-types';
import { HudDemoControls } from './HudDemoControls';

export interface RacingRoyaleHudApi {
  update: (telemetry: Partial<TelemetryData>) => void;
  setMfdPage: (page: MfdPageId | number) => void;
  nextMfdPage: () => void;
  prevMfdPage: () => void;
  setSpeedUnit: (unit: SpeedUnit) => void;
  setVisible: (visible: boolean) => void;
  reset: () => void;
  startDemo: (scenario?: DemoScenarioId) => void;
  stopDemo: () => void;
  getSnapshot: () => TelemetryData;
}

declare global {
  interface Window {
    RacingRoyaleHUD?: RacingRoyaleHudApi;
  }
}

export function RacingRoyaleHUD({
  initialDemoMode = false,
  embedGame = false,
}: {
  initialDemoMode?: boolean;
  embedGame?: boolean;
}) {
  const [mfdIndex, setMfdIndex] = useState(0);
  // Start hidden while Strada's loading plates play; Strada's bridge enables visibility once ready
  const [hudVisible, setHudVisible] = useState(!embedGame);
  const [isDemoMode, setIsDemoMode] = useState(initialDemoMode);
  const [demoPlaying, setDemoPlaying] = useState(initialDemoMode);
  const [scenario, setScenario] = useState<DemoScenarioId>('qualifying');
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>('km/h');
  const [transmission, setTransmission] = useState<TransmissionMode>('AT');
  const [showAsphaltBg, setShowAsphaltBg] = useState(true);

  const refs = useRef<HudDomRefs>({
    root: null,
    positionValue: null,
    totalCarsValue: null,
    lapValue: null,
    totalLapsValue: null,
    leaderboardContainer: null,
    topLapTimer: null,
    fullTrackOutline: null,
    fullTrackPath: null,
    fullTrackRivals: null,
    rig:null, heat:null, inventory:null, wager:null, finishFlag:null, steeringDot:null, progressLabel:null,
    takedownBanner:null, takedownName:null, takedownCounter:null,
    fullTrackPlayer: null,
    windArrow: null,
    windSpeedValue: null,
    historyLapBadge: null,
    historyLapTime: null,
    bottomTimeValue: null,
    tireCompoundTop: null,
    tireCompoundBottom: null,
    tireFlFill: null,
    tireFrFill: null,
    tireRlFill: null,
    tireRrFill: null,
    fuelArcFill: null,
    fuelIconWrap: null,
    odometerValue: null,
    brakeBalanceMarker: null,
    assistAbsLeft: null,
    assistTcsLeft: null,
    assistAsmLeft: null,
    assistCountersteerLeft: null,
    tachHousing: null,
    rpmWhiteFill: null,
    rpmRedFill: null,
    rpmRedlineGlow: null,
    rpmShiftDot: null,
    speedValue: null,
    speedUnitLabel: null,
    suggestedGear: null,
    gearValue: null,
    transmissionLabel: null,
    turnLeftArrow: null,
    turnRightArrow: null,
    throttleBarFill: null,
    brakeBarFill: null,
    assistTcsRight: null,
    assistAbsRight: null,
    assistAsmRight: null,
    assistWarnRight: null,
    boostNeedleGroup: null,
    boostActiveArc: null,
    mfdRoadOutline: null,
    mfdRoadPath: null,
    mfdRivalsGroup: null,
    mfdRadarRivalsGroup: null,
    mfdRadarAlertRing: null,
    mfdFuelBarFill: null,
    mfdFuelPctText: null,
    mfdFuelLapsText: null,
    mfdFuelMapText: null,
    mfdFuelOdoText: null,
    mfdWeatherArrow: null,
    mfdWeatherWindSpeed: null,
    mfdWeatherTrackTemp: null,
    mfdWeatherAirTemp: null,
    mfdWeatherWetFill: null,
    mfdWeatherWetText: null,
  });

  const cacheRef = useRef<HudRuntimeCache>({
    lastTrackSignature: '',
    lastTowerSignature: '',
    trackBounds: null,
    speedUnit: 'km/h',
    rpmPathLength: 300,
    fuelArcLength: 132,
    boostArcLength: 122,
    lastTelemetry: createInitialTelemetry(),
  });

  const simRef = useRef<SimulatorState>(createSimulatorState('qualifying', 'AT'));
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);

  // High-frequency telemetry NEVER goes through React state. Game frames write
  // into this pending object (useRef), and a single requestAnimationFrame
  // callback flushes the merged packet straight into the DOM/SVG refs.
  const pendingRef = useRef<Partial<TelemetryData>>({});
  const flushRef = useRef<number | null>(null);
  const pushTelemetry = useCallback((incoming: Partial<TelemetryData>) => {
    const pending = pendingRef.current;
    Object.assign(pending, incoming);
    if (flushRef.current !== null) return;
    flushRef.current = requestAnimationFrame(() => {
      flushRef.current = null;
      const packet = pendingRef.current;
      applyTelemetryToDom(refs.current, cacheRef.current, packet, performance.now());
    });
  }, []);

  // Initialize SVG path lengths, initial telemetry paint, ?demo=1 detection, and global API
  useEffect(() => {
    const r = refs.current;
    const c = cacheRef.current;

    if (r.rpmWhiteFill) {
      const len = r.rpmWhiteFill.getTotalLength();
      c.rpmPathLength = len;
      r.rpmWhiteFill.style.strokeDasharray = `${len}`;
      r.rpmWhiteFill.style.strokeDashoffset = `${len}`;
    }
    if (r.fuelArcFill) {
      const len = r.fuelArcFill.getTotalLength();
      c.fuelArcLength = len;
      r.fuelArcFill.style.strokeDasharray = `${len}`;
    }
    if (r.boostActiveArc) {
      const len = r.boostActiveArc.getTotalLength();
      c.boostArcLength = len;
      r.boostActiveArc.style.strokeDasharray = `${len}`;
    }

    // Immediate first-paint matching screenshot defaults (zero flash)
    const initial = createInitialTelemetry();
    c.lastTelemetry = initial;
    applyTelemetryToDom(r, c, initial);

    // Expose global imperative API for Strada's src/drive.js
    const api: RacingRoyaleHudApi = {
      update: (telemetry) => {
        pushTelemetry(telemetry);
      },
      setMfdPage: (page) => {
        if (typeof page === 'number') {
          setMfdIndex(((page % MFD_PAGES.length) + MFD_PAGES.length) % MFD_PAGES.length);
        } else {
          const found = MFD_PAGES.findIndex((p) => p.id === page);
          if (found >= 0) setMfdIndex(found);
        }
      },
      nextMfdPage: () => setMfdIndex((idx) => cycleMfdPage(idx, 1)),
      prevMfdPage: () => setMfdIndex((idx) => cycleMfdPage(idx, -1)),
      setSpeedUnit: (unit) => {
        cacheRef.current.speedUnit = unit;
        setSpeedUnit(unit);
        pushTelemetry({});
      },
      setVisible: (visible) => setHudVisible(Boolean(visible)),
      reset: () => {
        pendingRef.current = {};
        const fresh = createInitialTelemetry();
        cacheRef.current.lastTowerSignature = '';
        cacheRef.current.lastTrackSignature = '';
        cacheRef.current.lastTelemetry = fresh;
        applyTelemetryToDom(refs.current, cacheRef.current, fresh, performance.now());
      },
      startDemo: (nextScenario) => {
        if (nextScenario) {
          simRef.current = createSimulatorState(nextScenario, simRef.current.transmission);
          setScenario(nextScenario);
        }
        setIsDemoMode(true);
        setDemoPlaying(true);
      },
      stopDemo: () => {
        setIsDemoMode(false);
        setDemoPlaying(false);
      },
      getSnapshot: () => ({
        ...cacheRef.current.lastTelemetry,
        ...(pendingRef.current ?? {}),
      }),
    };

    window.RacingRoyaleHUD = api;

    return () => {
      if (flushRef.current !== null) {
        cancelAnimationFrame(flushRef.current);
        flushRef.current = null;
      }
      if (window.RacingRoyaleHUD === api) {
        delete window.RacingRoyaleHUD;
      }
    };
  }, [pushTelemetry]);

  // Keyboard shortcuts for MFD cycling & speed unit toggle
  // Keep WASD, Arrow keys, C, R, Esc, and M completely free for Strada driving controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === ']') {
        setMfdIndex((i) => cycleMfdPage(i, 1));
      } else if (e.key === '[') {
        setMfdIndex((i) => cycleMfdPage(i, -1));
      } else if (e.key === 'u' || e.key === 'U') {
        setSpeedUnit((prev) => {
          const next = prev === 'km/h' ? 'mph' : 'km/h';
          cacheRef.current.speedUnit = next;
          pushTelemetry({});
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pushTelemetry]);

  // 60 FPS Telemetry Simulator loop (active ONLY when ?demo=1 and playing)
  useEffect(() => {
    if (!isDemoMode || !demoPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    lastFrameRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;
      const frame = stepSimulator(simRef.current, dt);
      applyTelemetryToDom(refs.current, cacheRef.current, frame, now);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isDemoMode, demoPlaying]);

  const handleScenarioChange = useCallback((nextId: DemoScenarioId) => {
    setScenario(nextId);
    simRef.current = createSimulatorState(nextId, simRef.current.transmission);
    const frame = stepSimulator(simRef.current, 0.016);
    pushTelemetry(frame);
  }, [pushTelemetry]);

  const handleToggleSpeedUnit = useCallback(() => {
    setSpeedUnit((prev) => {
      const next = prev === 'km/h' ? 'mph' : 'km/h';
      cacheRef.current.speedUnit = next;
      pushTelemetry({});
      return next;
    });
  }, [pushTelemetry]);

  const handleToggleTransmission = useCallback(() => {
    setTransmission((prev) => {
      const next: TransmissionMode = prev === 'AT' ? 'MT' : 'AT';
      simRef.current.transmission = next;
      pushTelemetry({ transmission: next });
      return next;
    });
  }, [pushTelemetry]);

  const activeMfd = MFD_PAGES[mfdIndex];

  return (
    <div
      className={`fixed inset-0 w-screen h-screen overflow-hidden ${
        embedGame ? 'pointer-events-auto bg-[#131818]' : 'pointer-events-none'
      }`}
      data-demo-mode={isDemoMode ? 'true' : 'false'}
      data-demo-bg={isDemoMode && showAsphaltBg ? 'asphalt' : 'transparent'}
      data-game-embedded={embedGame ? 'true' : 'false'}
    >
      <div className="rr-combat">
        <div ref={el=>{refs.current.wager=el}} />
      </div>
      {embedGame && (
        <iframe
          src="/game/index.html?gt7=1"
          title="Racing Royale Auto"
          className="fixed inset-0 w-screen h-screen border-0 bg-[#131818]"
          allow="fullscreen; autoplay; gamepad"
        />
      )}

      {/* CSS-only Dark Asphalt Placeholder Backdrop — strictly shown ONLY when ?demo=1 */}
      {isDemoMode && showAsphaltBg && (
        <div
          className="fixed inset-0 demo-asphalt-backdrop pointer-events-none"
          aria-hidden="true"
        >
          {/* Horizon glow */}
          <div className="absolute inset-x-0 top-[42.8%] h-[1px] bg-white/15" />
          {/* Perspective tarmac surface */}
          <div className="absolute inset-x-0 top-[43%] bottom-0 overflow-hidden">
            <div className="absolute inset-0 demo-kerb-left" />
            <div className="absolute inset-0 demo-kerb-right" />
            <div className="absolute inset-0 demo-road-perspective">
              <div className="absolute inset-0 demo-road-texture" />
              <div
                className={`absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-[6px] opacity-60 ${
                  demoPlaying ? 'demo-road-stripes-animated' : 'demo-road-stripes-paused'
                }`}
              />
            </div>
            {/* Subtle roadside dark vignette */}
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_65%_at_50%_60%,transparent_25%,rgba(8,10,15,0.68)_100%)]" />
          </div>
          {/* Quiet dark treeline silhouette framing the horizon */}
          <div className="absolute inset-x-0 top-[24%] h-[19.5%] bg-[linear-gradient(180deg,transparent_0%,rgba(12,16,22,0.55)_65%,rgba(14,18,24,0.92)_100%)]" />
        </div>
      )}

      {/* Subtle Demo Controls — strictly shown ONLY when ?demo=1 */}
      {isDemoMode && (
        <HudDemoControls
          isPlaying={demoPlaying}
          onTogglePlay={() => setDemoPlaying((p) => !p)}
          scenario={scenario}
          onChangeScenario={handleScenarioChange}
          speedUnit={speedUnit}
          onToggleSpeedUnit={handleToggleSpeedUnit}
          transmission={transmission}
          onToggleTransmission={handleToggleTransmission}
          showAsphaltBg={showAsphaltBg}
          onToggleAsphaltBg={() => setShowAsphaltBg((b) => !b)}
        />
      )}

      {/* 100% Transparent, pointer-events: none GT7 Full-Viewport HUD Overlay */}
      <main
        ref={(el) => {
          refs.current.root = el;
        }}
        className={`fixed inset-0 w-screen h-screen pointer-events-none font-[family-name:var(--font-hud)] transition-opacity duration-200 ${
          hudVisible ? 'opacity-100' : 'opacity-0'
        }`}
        aria-label="Racing Royale Auto HUD Telemetry Overlay"
      >
        {/* Subtle bottom gradient scrim so lower gauges stay readable over bright tarmac */}
        <div
          className="absolute inset-x-0 bottom-0 h-[155px] hud-bottom-scrim pointer-events-none"
          aria-hidden="true"
        />

        {/* Takedown banner + running counter (zero-re-render refs) */}
        <div
          ref={(el) => { refs.current.takedownBanner = el; }}
          data-testid="hud-takedown-banner"
          className="takedown-banner"
          hidden
        >
          <span className="takedown-kicker">TAKEDOWN</span>
          <span ref={(el) => { refs.current.takedownName = el; }} className="takedown-name" />
        </div>
        <div
          ref={(el) => { refs.current.takedownCounter = el; }}
          data-testid="hud-takedowns"
          className="takedown-counter"
          hidden
        >
          TAKEDOWNS: 0
        </div>

        {/* ============================================================
            1. TOP-LEFT: Position & Lap Counter
            ============================================================ */}
        <section
          className="absolute top-3.5 left-4 sm:top-5 sm:left-5 flex items-center gap-3 sm:gap-4"
          aria-label="Race position and lap"
        >
          <div className="w-[46px] h-[46px] sm:w-[54px] sm:h-[54px] hud-panel border border-white/15 flex items-center justify-center">
            <span
              ref={(el) => {
                refs.current.positionValue = el;
              }}
              data-testid="hud-position"
              className="font-[family-name:var(--font-hud)] text-[32px] sm:text-[38px] font-bold leading-none text-white hud-tabular hud-text-shadow-strong"
            >
              7
            </span>
          </div>

          <div className="flex flex-col leading-none hud-text-shadow">
            <span className="text-[10px] sm:text-[11px] font-semibold tracking-[0.14em] text-white/90 uppercase">
              POSITION
            </span>
            <span
              ref={(el) => {
                refs.current.totalCarsValue = el;
              }}
              className="mt-1 text-[18px] sm:text-[21px] font-semibold text-white/95 hud-tabular tracking-[0.04em]"
            >
              / 20
            </span>
          </div>

          <div className="ml-1 sm:ml-3 flex flex-col leading-none hud-text-shadow">
            <span className="text-[10px] sm:text-[11px] font-semibold tracking-[0.14em] text-white/90 uppercase">
              <span ref={el=>{refs.current.progressLabel=el}}>LAP</span>
            </span>
            <div className="mt-1 flex items-baseline gap-0.5 text-[18px] sm:text-[21px] font-semibold text-white hud-tabular tracking-[0.03em]">
              <span
                ref={(el) => {
                  refs.current.lapValue = el;
                }}
                data-testid="hud-lap"
              >
                1
              </span>
              <span
                ref={(el) => {
                  refs.current.totalLapsValue = el;
                }}
                className="text-white/85"
              >
                /3
              </span>
            </div>
          </div>
        </section>

        {/* ============================================================
            2. MID-LEFT: Live Timing Tower (Leaderboard)
            ============================================================ */}
        <aside
          className="hidden sm:flex absolute left-4 sm:left-5 top-[102px] sm:top-[116px] flex-col gap-[2px]"
          aria-label="Live race standings"
        >
          <div
            ref={(el) => {
              refs.current.leaderboardContainer = el;
            }}
            data-testid="hud-leaderboard"
            className="flex flex-col gap-[2px]"
          />
        </aside>

        {/* ============================================================
            3. TOP-CENTER: Live Lap Timer Pill
            ============================================================ */}
        <section
          className={`absolute left-1/2 -translate-x-1/2 transition-all ${
            isDemoMode ? 'top-[14%] sm:top-[16%]' : 'top-[3%]'
          }`}
          aria-label="Race clock"
        >
          <div className="hud-timer-pill px-4 sm:px-6 py-1 sm:py-1.5 border border-white/15 rounded-[2px]">
            <span
              ref={(el) => {
                refs.current.topLapTimer = el;
              }}
              data-testid="hud-lap-timer"
              className="block font-[family-name:var(--font-display)] text-[18px] sm:text-[24px] font-semibold tracking-[0.08em] text-white hud-tabular hud-text-shadow-strong leading-none whitespace-nowrap"
            >
              2:35.650
            </span>
          </div>
        </section>

        {/* ============================================================
            4. TOP-RIGHT: Full Track Outline, Wind & Lap History
            ============================================================ */}
        <section
          className="absolute top-3 right-3.5 sm:top-4 sm:right-5 flex flex-col items-end gap-1.5"
          aria-label="Circuit map, wind and lap history"
        >
          <svg
            viewBox="0 0 118 124"
            className="w-[82px] h-[86px] sm:w-[118px] sm:h-[124px] overflow-visible"
            aria-label="Full circuit minimap"
          >
            <path
              ref={(el) => {
                refs.current.fullTrackOutline = el;
              }}
              fill="none"
              stroke="rgba(10, 14, 20, 0.72)"
              strokeWidth="4.6"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              ref={(el) => {
                refs.current.fullTrackPath = el;
              }}
              fill="none"
              stroke="rgba(255, 255, 255, 0.94)"
              strokeWidth="2.1"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <g ref={el=>{refs.current.finishFlag=el}}>
              <path d="M0 0V-10" stroke="white"/>
              {Array.from({length:15},(_,i)=><rect key={i} x={i%5*2} y={-10+Math.floor(i/5)*2} width="2" height="2" fill={i%2?'white':'black'}/>)}
            </g>
            <g
              ref={(el) => {
                refs.current.fullTrackRivals = el;
              }}
            />
            <g
              ref={(el) => {
                refs.current.fullTrackPlayer = el;
              }}
            >
              <polygon
                points="0,-5.4 4.2,4.2 0,2.2 -4.2,4.2"
                fill="#ef4444"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            </g>
          </svg>

          {/* Wind direction arrow & speed */}
          <div className="flex items-center gap-1.5 pr-1 hud-text-shadow">
            <svg viewBox="0 0 20 20" className="w-[18px] h-[18px]" aria-label="Wind direction">
              <g
                ref={(el) => {
                  refs.current.windArrow = el;
                }}
                transform="rotate(28 10 10)"
              >
                <polygon
                  points="10,2 15.5,14.5 10,11.8 4.5,14.5"
                  fill="#ffffff"
                  stroke="rgba(0,0,0,0.65)"
                  strokeWidth="0.9"
                />
              </g>
            </svg>
            <div className="flex items-baseline gap-1">
              <span
                ref={(el) => {
                  refs.current.windSpeedValue = el;
                }}
                className="text-[17px] sm:text-[19px] font-bold text-white hud-tabular leading-none"
              >
                3.6
              </span>
              <span className="text-[11px] sm:text-[12px] font-semibold text-white/85 leading-none">
                m/s
              </span>
            </div>
          </div>

          {/* Sector / Lap history row */}
          <div className="flex items-center gap-2 pr-1 mt-1">
            <div
              ref={(el) => {
                refs.current.historyLapBadge = el;
              }}
              className="w-[22px] h-[20px] bg-white/85 text-[#141820] text-[12px] font-bold flex items-center justify-center hud-tabular rounded-[1px] shadow-sm"
            >
              1
            </div>
            <span
              ref={(el) => {
                refs.current.historyLapTime = el;
              }}
              className="font-[family-name:var(--font-display)] text-[13px] font-semibold tracking-[0.06em] text-white/95 hud-tabular hud-text-shadow"
            >
              --:--.---
            </span>
          </div>
        </section>

        {/* ============================================================
            5. BOTTOM-LEFT: Total / Current Time
            ============================================================ */}


        {/* ============================================================
            BOTTOM INSTRUMENT CLUSTER (Zones 6, 7, 8)
            Anchored symmetrically across bottom center
            ============================================================ */}
        <section
          className="hidden md:block absolute left-5 bottom-4"
          aria-label="Total session time"
        >
          <span
            ref={(el) => {
              refs.current.bottomTimeValue = el;
            }}
            className="font-[family-name:var(--font-display)] text-[20px] font-semibold tracking-[0.08em] text-white/95 hud-tabular hud-text-shadow-strong leading-none whitespace-nowrap"
          >
            2:35.650
          </span>
        </section>
      <div className="rr-rig" ref={el=>{refs.current.rig=el}} hidden>
        <svg viewBox="0 0 100 100" aria-label="Steering and shift lights">
          <defs><pattern id="rr-carbon" width="6" height="6" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill="#27272a"/><path d="M0 0L6 6M0 6L6 0" stroke="#52525b" strokeWidth="1.4"/>
          </pattern></defs>
          <circle cx="50" cy="50" r="40" stroke="#d4d4d8" strokeWidth="15" fill="none"/>
          <circle cx="50" cy="50" r="40" stroke="url(#rr-carbon)" strokeWidth="13" fill="none"/>
          <path d="M10 43H90L59 60L55 90H45L41 60Z" fill="url(#rr-carbon)" stroke="#b1c7d6"/>
          <circle cx="50" cy="50" r="12" fill="#0b1521" stroke="#a0b3cd"/>
          <path d="M50 3V16" stroke="white" strokeWidth="4"/>
          <g>{Array.from({length:9},(_,i)=><circle key={i} cx={22+7*i} cy={20+Math.pow(i-4,2)*.6} r="2.8" fill={i<4?'#52ffc6':i<7?'#ffd054':'#ff3434'}/>)}</g>
        </svg>
        <i aria-label="Brake"/><i aria-label="Throttle"/>
        <button type="button" data-rig="lever" aria-label="Pull down to drift"><span/>DRIFT</button>
        <button type="button" data-rig="fire" hidden aria-label="Fire rocket and hold for overdrive"><span/>FIRE</button>
      </div>
        <div className="absolute inset-x-0 bottom-2 sm:bottom-3.5 flex items-end justify-center gap-2.5 sm:gap-5 px-2">
          {/* ==========================================================
              6. BOTTOM-CENTER-LEFT: Tire Wear, Fuel Arc, Odometer, Assists
              ========================================================== */}
          <section
            className="hidden lg:flex items-end gap-3.5 mb-0.5"
            aria-label="Tire wear, fuel, odometer and driving assists"
          >
            {/* Left vertical brake-balance bracket gauge */}
            <div className="flex flex-col items-center h-[88px] justify-between opacity-75">
              <div className="w-2.5 h-[1px] bg-white/80" />
              <div className="relative flex-1 w-[1px] bg-white/40 my-0.5">
                <div
                  ref={(el) => {
                    refs.current.brakeBalanceMarker = el;
                  }}
                  className="absolute -left-[3px] top-1/2 -translate-y-1/2 w-[7px] h-[3px] bg-white shadow-[0_0_4px_rgba(255,255,255,0.8)]"
                />
              </div>
              <div className="w-2.5 h-[1px] bg-white/80" />
            </div>

            {/* 4-Wheel Tire Diagram around Top-Down Car Silhouette */}
            <div className="flex flex-col items-center gap-0.5">
              <span
                ref={(el) => {
                  refs.current.tireCompoundTop = el;
                }}
                className="text-[10px] font-bold tracking-[0.12em] text-white/90 hud-text-shadow leading-none"
              >
                RH
              </span>
              <div className="relative flex items-center justify-center w-[74px] h-[74px]">
                {/* FL bar */}
                <div className="absolute left-0 top-1.5 w-[9px] h-[27px] bg-black/50 border border-white/55 overflow-hidden">
                  <div
                    ref={(el) => {
                      refs.current.tireFlFill = el;
                    }}
                    className="w-full h-full origin-bottom bg-[#f4f6fa] transition-colors duration-150"
                  />
                </div>
                {/* FR bar */}
                <div className="absolute right-0 top-1.5 w-[9px] h-[27px] bg-black/50 border border-white/55 overflow-hidden">
                  <div
                    ref={(el) => {
                      refs.current.tireFrFill = el;
                    }}
                    className="w-full h-full origin-bottom bg-[#f4f6fa] transition-colors duration-150"
                  />
                </div>
                {/* RL bar */}
                <div className="absolute left-0 bottom-1.5 w-[9px] h-[27px] bg-black/50 border border-white/55 overflow-hidden">
                  <div
                    ref={(el) => {
                      refs.current.tireRlFill = el;
                    }}
                    className="w-full h-full origin-bottom bg-[#f4f6fa] transition-colors duration-150"
                  />
                </div>
                {/* RR bar */}
                <div className="absolute right-0 bottom-1.5 w-[9px] h-[27px] bg-black/50 border border-white/55 overflow-hidden">
                  <div
                    ref={(el) => {
                      refs.current.tireRrFill = el;
                    }}
                    className="w-full h-full origin-bottom bg-[#f4f6fa] transition-colors duration-150"
                  />
                </div>

                {/* Top-down car silhouette */}
                <svg viewBox="0 0 42 74" className="w-[38px] h-[66px] opacity-80" aria-hidden="true">
                  <rect x="6" y="4" width="30" height="66" rx="10" fill="rgba(20,24,32,0.5)" stroke="rgba(255,255,255,0.68)" strokeWidth="1.5" />
                  {/* Windshield */}
                  <path d="M10 24 Q21 19 32 24 L29 34 Q21 31 13 34 Z" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.5)" strokeWidth="0.8" />
                  {/* Roof & rear glass */}
                  <path d="M12 36 L30 36 L28 53 L14 53 Z" fill="rgba(255,255,255,0.1)" stroke="rgba(255,255,255,0.4)" strokeWidth="0.7" />
                  {/* Rear GT wing */}
                  <rect x="4" y="61" width="34" height="4" rx="1" fill="rgba(255,255,255,0.52)" />
                  {/* Side mirrors */}
                  <rect x="2" y="25" width="4" height="6" rx="1" fill="rgba(255,255,255,0.65)" />
                  <rect x="36" y="25" width="4" height="6" rx="1" fill="rgba(255,255,255,0.65)" />
                </svg>
              </div>
              <span
                ref={(el) => {
                  refs.current.tireCompoundBottom = el;
                }}
                className="text-[10px] font-bold tracking-[0.12em] text-white/90 hud-text-shadow leading-none"
              >
                RH
              </span>
            </div>

            {/* Fuel Arc Gauge + Digital Odometer */}
            <div className="flex flex-col items-center">
              <div className="relative w-[72px] h-[54px] flex items-center justify-center">
                <svg viewBox="0 0 72 56" className="w-[72px] h-[56px] overflow-visible">
                  {/* Outer guide ticks */}
                  <path
                    d={FUEL_ARC_PATH}
                    fill="none"
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="6"
                    strokeLinecap="butt"
                  />
                  {/* Active fuel fill arc */}
                  <path
                    ref={(el) => {
                      refs.current.fuelArcFill = el;
                    }}
                    d={FUEL_ARC_PATH}
                    fill="none"
                    stroke="#f8fafc"
                    strokeWidth="5.2"
                    strokeLinecap="butt"
                  />
                  <text x="5" y="54" fill="rgba(255,255,255,0.85)" fontSize="9" fontWeight="700">
                    E
                  </text>
                  <text x="61" y="54" fill="rgba(255,255,255,0.85)" fontSize="9" fontWeight="700">
                    F
                  </text>
                </svg>
                <div
                  ref={(el) => {
                    refs.current.fuelIconWrap = el;
                  }}
                  className="absolute bottom-[6px] left-1/2 -translate-x-1/2 text-white"
                >
                  <FuelIcon className="w-5 h-5" strokeWidth={1.8} />
                </div>
              </div>
              <span
                ref={(el) => {
                  refs.current.odometerValue = el;
                }}
                className="mt-1 font-[family-name:var(--font-mono)] text-[11px] font-medium tracking-[0.06em] text-white/90 hud-tabular hud-text-shadow leading-none"
              >
                000037.3
              </span>
            </div>

            {/* Compact 2x2 Circular Assist Indicators */}
            <div className="grid grid-cols-2 gap-1.5 mb-2.5">
              <div
                ref={(el) => {
                  refs.current.assistAbsLeft = el;
                }}
                data-state="on"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center text-[7px] font-bold tracking-tight transition-colors data-[state=active]:bg-amber-400 data-[state=active]:text-black data-[state=active]:border-amber-300 data-[state=on]:bg-black/45 data-[state=on]:text-white data-[state=off]:bg-black/25 data-[state=off]:opacity-40 data-[state=off]:text-white/60"
                title="ABS"
              >
                ABS
              </div>
              <div
                ref={(el) => {
                  refs.current.assistTcsLeft = el;
                }}
                data-state="on"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center text-[7px] font-bold tracking-tight transition-colors data-[state=active]:bg-amber-400 data-[state=active]:text-black data-[state=active]:border-amber-300 data-[state=on]:bg-black/45 data-[state=on]:text-white data-[state=off]:bg-black/25 data-[state=off]:opacity-40 data-[state=off]:text-white/60"
                title="TCS"
              >
                TCS
              </div>
              <div
                ref={(el) => {
                  refs.current.assistAsmLeft = el;
                }}
                data-state="on"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center text-[7px] font-bold tracking-tight transition-colors data-[state=active]:bg-amber-400 data-[state=active]:text-black data-[state=active]:border-amber-300 data-[state=on]:bg-black/45 data-[state=on]:text-white data-[state=off]:bg-black/25 data-[state=off]:opacity-40 data-[state=off]:text-white/60"
                title="ASM"
              >
                ASM
              </div>
              <div
                ref={(el) => {
                  refs.current.assistCountersteerLeft = el;
                }}
                data-state="off"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center transition-colors data-[state=on]:bg-black/45 data-[state=on]:text-white data-[state=off]:bg-black/25 data-[state=off]:opacity-40 data-[state=off]:text-white/60"
                title="Countersteer Assist"
              >
                <Gauge className="w-3 h-3" />
              </div>
            </div>
          </section>

          {/* ==========================================================
              7. BOTTOM-CENTER: Primary GT7 Curved RPM Tach, Speed & Gear
              ========================================================== */}
          <section
            ref={(el) => {
              refs.current.tachHousing = el;
            }}
            className="relative flex flex-col items-center w-[320px] sm:w-[380px] pb-1 pt-2 px-3"
            aria-label="Tachometer, speed and gear"
          >
            {/* Dark arched instrument housing */}
            <div
              className="absolute inset-x-0 top-[14px] bottom-0 rounded-t-[160px_28px] bg-[linear-gradient(180deg,rgba(14,16,22,0.84)_0%,rgba(10,12,16,0.72)_65%,rgba(10,12,16,0.28)_100%)] pointer-events-none"
              aria-hidden="true"
            />

            {/* Curved Horizontal RPM Bar */}
            <svg
              viewBox="0 0 320 62"
              className="relative w-full h-[52px] sm:h-[60px] overflow-visible -mb-2"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="rr-tach" x1="0" x2="1">
                  <stop stopColor="#f8fafc"/>
                  <stop offset=".72" stopColor="#ffffff"/>
                  <stop offset=".9" stopColor="#ff5964"/>
                  <stop offset="1" stopColor="#ff1f2e"/>
                </linearGradient>
                <linearGradient id="rr-shift-grad" x1="0" x2="1">
                  <stop stopColor="#ff3644"/>
                  <stop offset=".5" stopColor="#fff1f2"/>
                  <stop offset="1" stopColor="#ff2635"/>
                </linearGradient>
              </defs>
              {/* Full-width bright shift bar flashes at 92%+ RPM */}
              <rect className="rr-shift" x="12" y="1" width="296" height="7" rx="2.5" fill="url(#rr-shift-grad)"/>
              {/* Peak shift-flash dot right above the crest */}
              <circle
                ref={(el) => {
                  refs.current.rpmShiftDot = el;
                }}
                data-rpm-shift-dot="true"
                cx="160"
                cy="11"
                r="3.4"
                fill="#ff1f2e"
                style={{ opacity: 0.75 }}
              />
              <path ref={el=>{refs.current.heat=el}} d={RPM_ARC_PATH} transform="translate(0 -9)" pathLength="100" strokeDasharray="0 100" stroke="#ff540e" strokeWidth="4" fill="none" className="rr-heat"/>
              {/* Background track */}
              <path
                d={RPM_ARC_PATH}
                fill="none"
                stroke="rgba(255,255,255,0.26)"
                strokeWidth="9.4"
                strokeLinecap="butt"
              />
              {/* Seamless redline zone guide on the EXACT same curve */}
              <path
                ref={(el) => {
                  refs.current.rpmRedlineGlow = el;
                }}
                data-rpm-redline-glow="true"
                d={RPM_ARC_PATH}
                fill="none"
                stroke="#ff2330"
                strokeWidth="9.4"
                strokeLinecap="butt"
              />
              {/* Crisp white RPM fill */}
              <path
                ref={(el) => {
                  refs.current.rpmWhiteFill = el;
                }}
                d={RPM_ARC_PATH}
                fill="none"
                stroke="url(#rr-tach)"
                strokeWidth="9.4"
                strokeLinecap="butt"
              />
              {/* Vibrant crimson redline RPM fill */}
              <path
                ref={(el) => {
                  refs.current.rpmRedFill = el;
                }}
                d={RPM_ARC_PATH}
                fill="none"
                stroke="#ff1f2e"
                strokeWidth="9.8"
                strokeLinecap="butt"
              />
              {Array.from({length:41},(_,i)=>{
                const t=i/40,x=14+292*t,y=48-84*t*(1-t);
                return <line key={i} x1={x} x2={x} y1={y-5.6} y2={y+5.6} stroke={i%5===0?'rgba(7,11,17,.92)':'rgba(7,11,17,.68)'} strokeWidth={i%5===0?2.1:1.15}/>
              })}
            </svg>

            {/* Primary Speed | Gear Readout */}
            <div className="relative flex items-center justify-center w-full mt-0.5">
              {/* Left turn chevron */}
              <svg
                ref={(el) => {
                  refs.current.turnLeftArrow = el;
                }}
                viewBox="0 0 16 16"
                className="w-4 h-4 text-white/90 mr-2 sm:mr-3 transition-opacity"
                style={{ opacity: 0.18 }}
                aria-hidden="true"
              >
                <polygon points="12,3 3,8 12,13" fill="currentColor" />
              </svg>

              {/* Speed */}
              <div className="flex flex-col items-end pr-3 sm:pr-4 min-w-[100px] sm:min-w-[116px]">
                <span
                  ref={(el) => {
                    refs.current.speedValue = el;
                  }}
                  data-testid="hud-speed"
                  className="font-[family-name:var(--font-display)] text-[38px] sm:text-[46px] font-bold leading-none text-white hud-tabular tracking-[0.02em] hud-text-shadow-strong"
                >
                  234
                </span>
                <span
                  ref={(el) => {
                    refs.current.speedUnitLabel = el;
                  }}
                  data-testid="hud-speed-unit"
                  className="mt-0.5 text-[11px] sm:text-[12px] font-semibold tracking-[0.08em] text-white/85 leading-none"
                >
                  km/h
                </span>
              </div>

              {/* Thin Vertical Hairline Divider */}
              <div className="w-[1px] h-[44px] sm:h-[52px] bg-white/45 shrink-0" />

              {/* Gear + AT/MT */}
              <div className="flex items-end pl-3 sm:pl-4 min-w-[82px] sm:min-w-[96px]">
                <span
                  ref={(el) => {
                    refs.current.gearValue = el;
                  }}
                  data-testid="hud-gear"
                  className="font-[family-name:var(--font-display)] text-[44px] sm:text-[54px] font-bold leading-[0.9] text-white hud-tabular hud-text-shadow-strong"
                >
                  5
                </span>
                <span hidden className="rr-brake" aria-label="Suggested gear" ref={el=>{refs.current.suggestedGear=el}} />
                <span
                  ref={(el) => {
                    refs.current.transmissionLabel = el;
                  }}
                  data-testid="hud-transmission"
                  className="ml-2 mb-1 text-[10px] sm:text-[11px] font-bold tracking-[0.12em] text-white/80 leading-none"
                >
                  AT
                </span>
              </div>

              {/* Right turn chevron */}
              <svg
                ref={(el) => {
                  refs.current.turnRightArrow = el;
                }}
                viewBox="0 0 16 16"
                className="w-4 h-4 text-white/90 ml-2 sm:ml-3 transition-opacity"
                style={{ opacity: 0.18 }}
                aria-hidden="true"
              >
                <polygon points="4,3 13,8 4,13" fill="currentColor" />
              </svg>
            </div>
            <div className="rr-steer"><i ref={el=>{refs.current.steeringDot=el}}/></div>
          </section>

          {/* ==========================================================
              8. BOTTOM-CENTER-RIGHT: Pedal Inputs, Assists & Turbo Boost
              ========================================================== */}
          <section
            className="hidden md:flex items-end gap-3.5 mb-0.5"
            aria-label="Throttle, brake and turbo boost"
          >
            {/* Vertical Throttle (white) & Brake (red) Input Bars */}
            <div className="flex items-center gap-1.5 h-[78px] px-1.5 py-1 border-l border-r border-white/35 bg-black/25">
              {/* Brake Bar (Red) */}
              <div
                className="relative w-[8px] h-full bg-white/15 overflow-hidden"
                aria-label="Brake input"
              >
                <div
                  ref={(el) => {
                    refs.current.brakeBarFill = el;
                  }}
                  data-testid="hud-brake"
                  className="w-full h-full bg-[#e11d2a] origin-bottom"
                  style={{ transform: 'scaleY(0)' }}
                />
              </div>
              {/* Throttle Bar (White) */}
              <div
                className="relative w-[8px] h-full bg-white/15 overflow-hidden"
                aria-label="Throttle input"
              >
                <div
                  ref={(el) => {
                    refs.current.throttleBarFill = el;
                  }}
                  data-testid="hud-throttle"
                  className="w-full h-full bg-[#f8fafc] origin-bottom"
                  style={{ transform: 'scaleY(0.94)' }}
                />
              </div>
            </div>

            {/* Right 2x2 Circular Assist Indicators */}
            <div className="hidden xl:grid grid-cols-2 gap-1.5 mb-2.5">
              <div
                ref={(el) => {
                  refs.current.assistTcsRight = el;
                }}
                data-state="on"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center text-[7px] font-bold transition-colors data-[state=active]:bg-amber-400 data-[state=active]:text-black data-[state=on]:bg-black/45 data-[state=on]:text-white data-[state=off]:bg-black/25 data-[state=off]:opacity-40"
              >
                TCS
              </div>
              <div
                ref={(el) => {
                  refs.current.assistAbsRight = el;
                }}
                data-state="on"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center text-[7px] font-bold transition-colors data-[state=active]:bg-amber-400 data-[state=active]:text-black data-[state=on]:bg-black/45 data-[state=on]:text-white data-[state=off]:bg-black/25 data-[state=off]:opacity-40"
              >
                ABS
              </div>
              <div
                ref={(el) => {
                  refs.current.assistAsmRight = el;
                }}
                data-state="on"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center text-[7px] font-bold transition-colors data-[state=active]:bg-amber-400 data-[state=active]:text-black data-[state=on]:bg-black/45 data-[state=on]:text-white data-[state=off]:bg-black/25 data-[state=off]:opacity-40"
              >
                ASM
              </div>
              <div
                ref={(el) => {
                  refs.current.assistWarnRight = el;
                }}
                data-state="off"
                className="w-[24px] h-[24px] rounded-full border border-white/60 flex items-center justify-center transition-colors data-[state=active]:bg-red-600 data-[state=active]:border-red-400 data-[state=active]:text-white data-[state=on]:bg-amber-500/35 data-[state=on]:text-amber-300 data-[state=off]:bg-black/25 data-[state=off]:opacity-40 data-[state=off]:text-white/60"
                title="Warning"
              >
                <AlertTriangle className="w-3 h-3" />
              </div>
            </div>

            {/* Circular Turbo / Boost Pressure Dial (-1 to 2 x100 kPa) */}
            <div className="relative w-[84px] h-[84px] shrink-0">
              <svg viewBox="0 0 84 84" className="w-full h-full overflow-visible">
                {/* Base dial disc */}
                <circle
                  cx="42"
                  cy="42"
                  r="33"
                  fill="rgba(14, 18, 26, 0.56)"
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="1"
                />
                {/* Background arc track */}
                <path
                  d={BOOST_ARC_PATH}
                  fill="none"
                  stroke="rgba(255,255,255,0.24)"
                  strokeWidth="4.4"
                  strokeLinecap="butt"
                />
                {/* Active boost fill arc */}
                <path
                  ref={(el) => {
                    refs.current.boostActiveArc = el;
                  }}
                  d={BOOST_ARC_PATH}
                  fill="none"
                  stroke="#f8fafc"
                  strokeWidth="4.4"
                  strokeLinecap="butt"
                />
                {/* Scale labels (-1, 0, 1, 2) positioned symmetrically around the arc */}
                <text x="17" y="72" fill="rgba(255,255,255,0.92)" fontSize="8" fontWeight="700" textAnchor="middle">
                  -1
                </text>
                <text x="8" y="45" fill="rgba(255,255,255,0.92)" fontSize="8" fontWeight="700" textAnchor="middle">
                  0
                </text>
                <text x="42" y="10" fill="rgba(255,255,255,0.92)" fontSize="8" fontWeight="700" textAnchor="middle">
                  1
                </text>
                <text x="76" y="45" fill="rgba(255,255,255,0.92)" fontSize="8" fontWeight="700" textAnchor="middle">
                  2
                </text>
                {/* Unit label centered neatly in lower dial cavity */}
                <text x="42" y="59" fill="rgba(255,255,255,0.88)" fontSize="7" fontWeight="700" textAnchor="middle">
                  x100
                </text>
                <text x="42" y="67" fill="rgba(255,255,255,0.72)" fontSize="6.5" fontWeight="600" textAnchor="middle">
                  kPa
                </text>
                {/* Rotating needle */}
                <g
                  ref={(el) => {
                    refs.current.boostNeedleGroup = el;
                  }}
                  transform="rotate(61 42 42)"
                >
                  <line
                    x1="42"
                    y1="47"
                    x2="42"
                    y2="18"
                    stroke="#ffffff"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                  />
                </g>
                <circle cx="42" cy="42" r="3.2" fill="#f1f5f9" stroke="#111827" strokeWidth="1" />
              </svg>
            </div>
          </section>
        </div>
      <div className="rr-inventory" hidden ref={el=>{refs.current.inventory=el}} aria-label="Combat equipment">
        {['M12 21L4 13Q0 3 8 4L12 7L16 4Q24 3 20 13Z','M14 2L4 14H11L9 22L20 9H13Z','M12 2Q21 11 19 16Q12 26 5 16Q3 12 8 8L10 13Z','M12 2L21 6V12Q20 18 12 22Q4 18 3 12V6Z','M5 17L14 5L21 3L19 10L8 20L3 21Z'].map((path,i)=>
          <span key={path}><svg viewBox="0 0 24 24"><path d={path}/></svg><b>{['HP','N₂O','HEAT','SHIELD','[F]'][i]}</b><strong/><i/></span>)}
      </div>
        <section
          className="hidden sm:flex absolute right-4 sm:right-5 bottom-3 flex-col items-center w-[150px]"
          aria-label="Multi-function display"
        >
          {/* Active MFD viewport */}
          <div className="relative w-[144px] h-[112px] overflow-hidden">
            {/* Page 1: Heading-Up Zoomed Track Map */}
            <div
              className={`absolute inset-0 transition-opacity duration-150 ${
                activeMfd.id === 'track' ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <svg viewBox="0 0 140 112" className="w-full h-full">
                {/* Crosshair reference grid */}
                <line x1="0" y1="62" x2="140" y2="62" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" />
                <line x1="70" y1="0" x2="70" y2="112" stroke="rgba(255,255,255,0.28)" strokeWidth="0.8" />
                {/* Road ribbon */}
                <path
                  ref={(el) => {
                    refs.current.mfdRoadOutline = el;
                  }}
                  fill="none"
                  stroke="rgba(12, 16, 24, 0.72)"
                  strokeWidth="7.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <path
                  ref={(el) => {
                    refs.current.mfdRoadPath = el;
                  }}
                  fill="none"
                  stroke="rgba(240, 244, 248, 0.9)"
                  strokeWidth="4.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {/* Rival dots */}
                <g
                  ref={(el) => {
                    refs.current.mfdRivalsGroup = el;
                  }}
                />
                {/* Centered blue player arrow pointing straight up */}
                <polygon
                  points="70,54 75.5,67 70,64 64.5,67"
                  fill="#0ea5e9"
                  stroke="#ffffff"
                  strokeWidth="1.2"
                />
              </svg>
            </div>

            {/* Page 2: Proximity Radar */}
            <div
              className={`absolute inset-0 flex items-center justify-center transition-opacity duration-150 ${
                activeMfd.id === 'radar' ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <svg viewBox="0 0 140 112" className="w-full h-full">
                <circle
                  ref={(el) => {
                    refs.current.mfdRadarAlertRing = el;
                  }}
                  cx="70"
                  cy="56"
                  r="44"
                  fill="rgba(12, 16, 24, 0.42)"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="1.4"
                />
                <circle cx="70" cy="56" r="28" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="0.9" strokeDasharray="3 3" />
                <circle cx="70" cy="56" r="14" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="0.8" />
                <line x1="26" y1="56" x2="114" y2="56" stroke="rgba(255,255,255,0.18)" strokeWidth="0.7" />
                <line x1="70" y1="12" x2="70" y2="100" stroke="rgba(255,255,255,0.18)" strokeWidth="0.7" />
                <g
                  ref={(el) => {
                    refs.current.mfdRadarRivalsGroup = el;
                  }}
                />
                {/* Player car marker */}
                <rect x="66.5" y="49" width="7" height="14" rx="2" fill="#0ea5e9" stroke="#ffffff" strokeWidth="1" />
              </svg>
            </div>

            {/* Page 3: Fuel Management */}
            <div
              className={`absolute inset-0 p-2.5 flex flex-col justify-center gap-2 hud-panel border border-white/15 rounded-[2px] transition-opacity duration-150 ${
                activeMfd.id === 'fuel' ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <div className="flex items-baseline justify-between">
                <span className="text-[10px] font-bold tracking-[0.1em] text-white/75">FUEL</span>
                <span
                  ref={(el) => {
                    refs.current.mfdFuelPctText = el;
                  }}
                  className="text-[17px] font-bold text-white hud-tabular leading-none"
                >
                  82%
                </span>
              </div>
              <div className="w-full h-2 bg-white/15 overflow-hidden">
                <div
                  ref={(el) => {
                    refs.current.mfdFuelBarFill = el;
                  }}
                  className="w-full h-full bg-white origin-left"
                  style={{ transform: 'scaleX(0.82)' }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className="text-white/70">LAPS REM</span>
                <span
                  ref={(el) => {
                    refs.current.mfdFuelLapsText = el;
                  }}
                  className="text-white hud-tabular"
                >
                  4.8
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-semibold border-t border-white/10 pt-1">
                <span
                  ref={(el) => {
                    refs.current.mfdFuelMapText = el;
                  }}
                  className="text-white/90"
                >
                  MAP 1
                </span>
                <span
                  ref={(el) => {
                    refs.current.mfdFuelOdoText = el;
                  }}
                  className="font-[family-name:var(--font-mono)] text-[10px] text-white/75 hud-tabular"
                >
                  000037.3
                </span>
              </div>
            </div>

            {/* Page 4: Weather & Surface */}
            <div
              className={`absolute inset-0 p-2 flex flex-col justify-between hud-panel border border-white/15 rounded-[2px] transition-opacity duration-150 ${
                activeMfd.id === 'weather' ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <div className="flex items-center gap-2">
                <svg viewBox="0 0 56 56" className="w-[46px] h-[46px] shrink-0">
                  <circle cx="28" cy="28" r="24" fill="rgba(0,0,0,0.35)" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
                  <text x="28" y="10" fill="rgba(255,255,255,0.75)" fontSize="6.5" fontWeight="700" textAnchor="middle">
                    N
                  </text>
                  <g
                    ref={(el) => {
                      refs.current.mfdWeatherArrow = el;
                    }}
                    transform="rotate(28 28 28)"
                  >
                    <polygon points="28,13 35,36 28,31.5 21,36" fill="#ffffff" />
                  </g>
                </svg>
                <div className="flex flex-col leading-tight">
                  <span className="text-[9px] font-bold tracking-[0.1em] text-white/65">WIND</span>
                  <span
                    ref={(el) => {
                      refs.current.mfdWeatherWindSpeed = el;
                    }}
                    className="text-[14px] font-bold text-white hud-tabular"
                  >
                    3.6 m/s
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between text-[10px] font-semibold border-t border-white/10 pt-1">
                <span className="text-white/65">
                  TRK{' '}
                  <strong
                    ref={(el) => {
                      refs.current.mfdWeatherTrackTemp = el;
                    }}
                    className="text-white hud-tabular"
                  >
                    31.4°C
                  </strong>
                </span>
                <span className="text-white/65">
                  AIR{' '}
                  <strong
                    ref={(el) => {
                      refs.current.mfdWeatherAirTemp = el;
                    }}
                    className="text-white hud-tabular"
                  >
                    22.8°C
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-bold text-white/65">WET</span>
                <div className="flex-1 h-1.5 bg-white/15 overflow-hidden">
                  <div
                    ref={(el) => {
                      refs.current.mfdWeatherWetFill = el;
                    }}
                    className="w-full h-full bg-sky-400 origin-left"
                    style={{ transform: 'scaleX(0.04)' }}
                  />
                </div>
                <span
                  ref={(el) => {
                    refs.current.mfdWeatherWetText = el;
                  }}
                  className="text-[10px] font-bold text-white hud-tabular"
                >
                  4%
                </span>
              </div>
            </div>
          </div>

          {/* Clickable MFD Pagination Row: ◀ Track Map ▶ / • • • • */}
          <div className="mt-1 flex flex-col items-center gap-1 pointer-events-auto">
            <div className="flex items-center justify-between w-[144px]">
              <button
                type="button"
                onClick={() => setMfdIndex((i) => cycleMfdPage(i, -1))}
                className="w-5 h-5 flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/15 transition-colors"
                aria-label="Previous MFD page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span
                data-testid="mfd-page-label"
                className="text-[12px] font-semibold tracking-[0.04em] text-white hud-text-shadow whitespace-nowrap"
              >
                {activeMfd.label}
              </span>
              <button
                type="button"
                onClick={() => setMfdIndex((i) => cycleMfdPage(i, 1))}
                className="w-5 h-5 flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/15 transition-colors"
                aria-label="Next MFD page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1.5" role="tablist" aria-label="MFD pages">
              {MFD_PAGES.map((page, idx) => (
                <button
                  key={page.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === mfdIndex}
                  aria-label={`Show ${page.label}`}
                  onClick={() => setMfdIndex(idx)}
                  className={`w-[7px] h-[7px] rounded-full transition-colors ${
                    idx === mfdIndex
                      ? 'bg-white shadow-[0_0_5px_rgba(255,255,255,0.8)]'
                      : 'bg-white/35 hover:bg-white/65'
                  }`}
                />
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
