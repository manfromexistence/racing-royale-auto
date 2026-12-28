// Physics engine selection: ?engine=js or ?engine=wasm (default wasm once
// built), with automatic graceful fallback to the JS solver when WASM cannot
// load or in Node/linkedom tests.
import { setChassisBackend } from './chassis.js';
import { WasmEngine } from './wasm-engine.js';

let activeEngine = null;
let engineName = 'JS';
let engineFallback = null;

export function getActiveEngine() {
  return activeEngine;
}

export function getEngineName() {
  return engineName;
}

export function getEngineFallback() {
  return engineFallback;
}

async function bootWasm(init, base) {
  // wasm-bindgen web target: init() resolves the .wasm next to the glue JS
  // via import.meta.url. Fall back to an explicit URL if that fails.
  try {
    return await init();
  } catch (first) {
    try {
      return await init({ module_or_path: new URL('racing_royale_core_bg.wasm', base).href });
    } catch (second) {
      throw first;
    }
  }
}

export async function initEngine(params) {
  const choice = (params?.get?.('engine') || 'wasm').toLowerCase();
  engineFallback = null;

  if (choice === 'js') {
    activeEngine = null;
    engineName = 'JS';
    setChassisBackend(null);
    return { name: 'JS', engine: null, fallback: null };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof WebAssembly === 'undefined') {
    activeEngine = null;
    engineName = 'JS';
    engineFallback = 'no browser WebAssembly';
    setChassisBackend(null);
    return { name: 'JS', engine: null, fallback: engineFallback };
  }

  try {
    const base = new URL('./wasm/', document.baseURI).href;
    const mod = await import(/* @vite-ignore */ `${base}racing_royale_core.js`);
    const init = mod.default;
    if (typeof init !== 'function') throw new Error('WASM glue missing default init');
    const wasm = await bootWasm(init, base);
    if (!wasm || typeof wasm.step !== 'function' || typeof wasm.buf_ptr !== 'function') {
      throw new Error('WASM core missing required exports');
    }
    const engine = new WasmEngine(wasm);
    activeEngine = engine;
    engineName = 'WASM';
    setChassisBackend(engine);
    return { name: 'WASM', engine, fallback: null };
  } catch (error) {
    console.warn('Racing Royale Auto: WASM engine unavailable, using JS fallback:', error?.message || error);
    activeEngine = null;
    engineName = 'JS';
    engineFallback = 'wasm load failed';
    setChassisBackend(null);
    return { name: 'JS', engine: null, fallback: engineFallback };
  }
}
