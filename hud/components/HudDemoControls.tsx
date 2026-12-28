'use client';

import { useState } from 'react';
import {
  Play,
  Pause,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Check,
  X,
  Eye,
  EyeOff,
} from 'lucide-react';
import { DEMO_SCENARIOS, type DemoScenarioId } from '@/lib/demo-simulator';
import type { SpeedUnit, TransmissionMode } from '@/lib/telemetry';

interface HudDemoControlsProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  scenario: DemoScenarioId;
  onChangeScenario: (id: DemoScenarioId) => void;
  speedUnit: SpeedUnit;
  onToggleSpeedUnit: () => void;
  transmission: TransmissionMode;
  onToggleTransmission: () => void;
  showAsphaltBg: boolean;
  onToggleAsphaltBg: () => void;
}

const INTEGRATION_SNIPPET = `// Strada src/drive.js — push telemetry every frame (60 FPS, zero React re-renders)
window.RacingRoyaleHUD?.update({
  speedKmh: car.speed * 3.6,
  rpm: car.rpm,
  maxRpm: car.maxRpm,
  redlineRpm: car.redlineRpm,
  gear: car.gear,               // 1..8 | 'R' | 'N'
  transmission: 'AT',           // 'AT' | 'MT'
  throttle: input.throttle,     // 0..1
  brake: input.brake,           // 0..1
  boostKpa: car.boostKpa,       // -100..200
  fuelPct: car.fuelPct,         // 0..100
  odometerKm: car.odometerKm,
  position: race.playerRank,
  totalCars: race.gridSize,
  lap: race.lap,
  totalLaps: race.totalLaps,
  lapTimeMs: race.lapTimeMs,
  windSpeedMs: weather.windMs,
  windAngleDeg: weather.windDeg,
  tires: { fl: 86, fr: 83, rl: 89, rr: 87, compound: 'RH' },
  leaderboard: race.standings,  // [{ position, name, country, gapSec, isPlayer }]
  trackPoints: track.spline2D,  // [{ x, y }, ...]
  playerPos: { x: car.x, y: car.z, heading: car.headingDeg },
  rivals: race.aiCars.map(c => ({ x: c.x, y: c.z, heading: c.headingDeg, position: c.rank })),
});`;

export function HudDemoControls({
  isPlaying,
  onTogglePlay,
  scenario,
  onChangeScenario,
  speedUnit,
  onToggleSpeedUnit,
  transmission,
  onToggleTransmission,
  showAsphaltBg,
  onToggleAsphaltBg,
}: HudDemoControlsProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showApiModal, setShowApiModal] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(INTEGRATION_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted sandboxes
    }
  };

  return (
    <>
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-auto flex flex-col items-center">
        {collapsed ? (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="flex items-center gap-1.5 px-3 py-1 bg-[#11151d]/90 hover:bg-[#19202c] border border-white/20 text-[11px] font-semibold tracking-[0.06em] text-white/90 rounded-[3px] shadow-lg transition-colors whitespace-nowrap"
            aria-label="Expand demo simulator controls"
          >
            <span>Demo Controls</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        ) : (
          <div className="flex flex-nowrap items-center justify-center gap-1 px-2 py-1 bg-[#0f131b]/92 border border-white/15 rounded-[4px] shadow-[0_6px_24px_rgba(0,0,0,0.55)] font-[family-name:var(--font-hud)] max-w-[96vw] overflow-x-auto">
            <span className="text-[10px] font-bold tracking-[0.08em] text-white/75 pr-1.5 border-r border-white/15 whitespace-nowrap shrink-0">
              RACING ROYALE SIM
            </span>

            <button
              type="button"
              onClick={onTogglePlay}
              className="flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded-[2px] transition-colors whitespace-nowrap shrink-0"
              aria-label={isPlaying ? 'Pause simulation' : 'Resume simulation'}
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <div className="flex items-center gap-0.5 bg-black/35 p-0.5 rounded-[2px] shrink-0">
              {DEMO_SCENARIOS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onChangeScenario(s.id)}
                  className={`px-1.5 py-0.5 text-[11px] font-semibold rounded-[2px] transition-colors whitespace-nowrap shrink-0 ${
                    scenario === s.id
                      ? 'bg-white text-[#11151d]'
                      : 'text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleSpeedUnit}
              className="px-2 py-1 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded-[2px] transition-colors whitespace-nowrap"
              aria-label="Toggle speed unit"
            >
              {speedUnit}
            </button>

            <button
              type="button"
              onClick={onToggleTransmission}
              className="px-2 py-1 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded-[2px] transition-colors whitespace-nowrap"
              aria-label="Toggle transmission mode"
            >
              {transmission}
            </button>

            <button
              type="button"
              onClick={onToggleAsphaltBg}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded-[2px] transition-colors whitespace-nowrap"
              aria-label={showAsphaltBg ? 'Switch to transparent overlay' : 'Show dark asphalt backdrop'}
            >
              {showAsphaltBg ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>{showAsphaltBg ? 'Asphalt' : 'Transparent'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowApiModal(true)}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#c81820]/90 hover:bg-[#dc2626] text-white rounded-[2px] transition-colors whitespace-nowrap"
              aria-label="View Strada integration API"
            >
              <Code2 className="w-3 h-3" />
              <span>API</span>
            </button>

            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="p-1 text-white/60 hover:text-white transition-colors"
              aria-label="Collapse demo simulator controls"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {showApiModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4 pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Strada Telemetry Integration API"
        >
          <div className="w-full max-w-2xl bg-[#10141c] border border-white/20 rounded-[4px] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="font-[family-name:var(--font-hud)]">
                <h2 className="text-base font-bold text-white tracking-[0.04em]">
                  Racing Royale Auto — Strada HUD API
                </h2>
                <p className="text-xs text-white/60">
                  Direct DOM/SVG updates with zero React re-render overhead.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowApiModal(false)}
                className="p-1.5 text-white/60 hover:text-white rounded-[2px] hover:bg-white/10 transition-colors"
                aria-label="Close API dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4">
              <pre className="p-3 bg-[#090c11] border border-white/10 rounded-[3px] text-[12px] leading-relaxed text-slate-200 font-[family-name:var(--font-mono)] overflow-x-auto max-h-[360px]">
                {INTEGRATION_SNIPPET}
              </pre>
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-white/60">
                  Default view is 100% transparent. Append <code className="text-white/90">?demo=1</code> to preview with simulator.
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-[#10141c] hover:bg-slate-200 text-xs font-bold rounded-[2px] transition-colors whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Snippet'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
