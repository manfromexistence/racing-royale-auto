// Zero-React DOM performance overlay. Enable with ?perf=1 or toggle with F3.
// Updates text at ~4 Hz from ring buffers so the overlay itself stays cheap.
const FRAME_WINDOW = 240;
const STAT_WINDOW = 120;
const PAINT_MS = 250;

const round = (v, d = 1) => {
  if (!Number.isFinite(v)) return '--';
  const p = 10 ** d;
  return String(Math.round(v * p) / p);
};

function percentileSorted(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export class PerfMeter {
  constructor({ enabled = false, perf = null } = {}) {
    this.full = typeof window !== 'undefined' && new URLSearchParams(window.location?.search).get('perf') === 'full';
    this.perf = perf;
    this.visible = Boolean(enabled);
    this.frames = new Float32Array(FRAME_WINDOW);
    this.frameCount = 0;
    this.frameIndex = 0;
    this.physics = new Float32Array(STAT_WINDOW);
    this.render = new Float32Array(STAT_WINDOW);
    this.statCount = 0;
    this.statIndex = 0;
    this.lastNow = 0;
    this.lastPaint = 0;
    this.el = null;
    this.onKey = e => {
      if (e.code !== 'F3') return;
      e.preventDefault();
      if(e.repeat)return;
      this.full=!this.full;
      this.toggle(true);
    };
  }

  attach() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    window.addEventListener('keydown', this.onKey);
    this.el = document.createElement('pre');
    this.el.id = 'perf-meter';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.style.cssText = [
      'position:fixed',
      'right:16px', 'top:8px',
      'z-index:20',
      'margin:0',
      'padding:2px 8px',
      'pointer-events:none',
      'white-space:pre',
      'font:11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace',
      'color:#e7f7ff',
      'background:rgba(4,9,13,.72)',
      'border:1px solid rgba(255,255,255,.18)',
      'border-radius:10px',
      'text-shadow:0 1px 2px rgba(0,0,0,.9)',
      'letter-spacing:.01em',
    ].join(';');
    this.el.hidden = !this.visible;
    document.body.appendChild(this.el);
  }

  toggle(force) {
    this.visible = typeof force === 'boolean' ? force : !this.visible;
    if (this.el) this.el.hidden = !this.visible;
    this.lastNow = 0;
    this.lastPaint = 0;
    if (this.visible) {
      this.frameCount = 0;
      this.frameIndex = 0;
      this.statCount = 0;
      this.statIndex = 0;
    }
  }

  // Called once at the top of every requestAnimationFrame callback.
  frame(now, physicsMs, renderMs, app) {
    if (!this.visible) {
      this.lastNow = 0;
      return;
    }
    if (this.lastNow) {
      const dt = now - this.lastNow;
      if (dt > 0 && dt < 5000) {
        this.frames[this.frameIndex] = dt;
        this.frameIndex = (this.frameIndex + 1) % FRAME_WINDOW;
        if (this.frameCount < FRAME_WINDOW) this.frameCount++;
      }
    }
    this.lastNow = now;
    this.physics[this.statIndex] = physicsMs;
    this.render[this.statIndex] = renderMs;
    this.statIndex = (this.statIndex + 1) % STAT_WINDOW;
    if (this.statCount < STAT_WINDOW) this.statCount++;
    if (!this.el) return;
    if (now - this.lastPaint < PAINT_MS) return;
    this.lastPaint = now;
    this.paint(app);
  }

  paint(app) {
    const n = this.frameCount;
    const frame = this.frames.subarray(0, n);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += frame[i];
    const avg = n ? sum / n : 0;
    const fps = avg > 0 ? 1000 / avg : 0;

    this.el.style.color=this.full?'#e7f7ff':fps>=57?'#80ffad':fps>=40?'#ffda6b':'#ff746c';
    if(!this.full){this.el.textContent=Math.round(fps)+' FPS';return}
    const sorted = Array.from(frame).sort((a, b) => a - b);
    const p99 = percentileSorted(sorted, 99);
    const lowCount = Math.max(1, Math.ceil(sorted.length * 0.01));
    let lowSum = 0;
    for (let i = 0; i < lowCount; i++) lowSum += sorted[sorted.length - 1 - i];
    const lowFps = lowSum > 0 ? (1000 * lowCount) / lowSum : 0;

    const sn = this.statCount;
    let physSum = 0, renSum = 0;
    for (let i = 0; i < sn; i++) {
      physSum += this.physics[i];
      renSum += this.render[i];
    }
    const physAvg = sn ? physSum / sn : 0;
    const renAvg = sn ? renSum / sn : 0;

    const r = app?.game?.r;
    const info = r?.info;
    const calls = info?.render?.calls ?? 0;
    const triangles = info?.render?.triangles ?? 0;
    const textures = info?.memory?.textures ?? 0;
    const geometries = info?.memory?.geometries ?? 0;

    const mem = this.perf?.memory?.usedJSHeapSize;
    const heap = Number.isFinite(mem) ? ` | JS heap ${round(mem / 1048576, 1)} MB` : '';
    const engine = app?.engineName || 'JS';
    const mode = app?.engineFallback ? `${engine} (fallback: ${app.engineFallback})` : engine;
    const canvas = app?.game?.canvas;
    const res = canvas ? ` | buffer ${canvas.width}x${canvas.height}` : '';
    const dpr = app?.game?.pixelRatio ? ` | dpr ${round(app.game.pixelRatio, 2)}` : '';

    this.el.textContent =
      `PERF  FPS ${round(fps, 1)} | frame ${round(avg, 2)} ms avg` +
      ` | p99 ${round(p99, 2)} ms | 1% low ${round(lowFps, 1)} FPS\n` +
      `Physics ${round(physAvg, 2)} ms | Render ${round(renAvg, 2)} ms | Engine ${mode}\n` +
      `Draw calls ${calls} | Triangles ${triangles} | Textures ${textures} | Geometries ${geometries}${heap}${res}${dpr}`;
  }
}

export function isPerfEnabled(params) {
  return ['1','full'].includes(params?.get?.('perf'));
}
