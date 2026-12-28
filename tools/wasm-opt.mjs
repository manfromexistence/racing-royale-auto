#!/usr/bin/env node
// Post-process the wasm-bindgen output with `wasm-opt -O3`.
//
// `strip = true` in wasm-core/Cargo.toml removes the target_features custom
// section, so wasm-pack's own wasm-opt pass cannot infer which post-MVP
// features the module uses and aborts validation. This script locates a
// wasm-opt binary (WASM_OPT env var, PATH, or the wasm-pack download cache)
// and runs it with the features rustc emits for wasm32-unknown-unknown.
// When no wasm-opt is available the wasm-bindgen output is kept as-is.
import {spawnSync} from 'node:child_process'
import {existsSync, readdirSync, renameSync, statSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const wasm=path.join(root,'public','wasm','racing_royale_core_bg.wasm')
if(!existsSync(wasm)){console.error('Missing '+wasm+'; run wasm-pack first');process.exit(1)}

function findWasmOpt(){
  if(process.env.WASM_OPT&&existsSync(process.env.WASM_OPT))return process.env.WASM_OPT
  const probe=spawnSync(process.platform==='win32'?'where':'which',['wasm-opt'],{encoding:'utf8'})
  if(probe.status===0){const p=probe.stdout.split(/\r?\n/).find(Boolean);if(p)return p.trim()}
  const cache=process.platform==='win32'?path.join(process.env.LOCALAPPDATA||'','.wasm-pack'):path.join(process.env.HOME||'','.wasm-pack')
  if(existsSync(cache)){
    for(const dir of readdirSync(cache)){
      if(!dir.startsWith('wasm-opt-'))continue
      const p=path.join(cache,dir,'bin',process.platform==='win32'?'wasm-opt.exe':'wasm-opt')
      if(existsSync(p))return p
    }
  }
  return null
}

const opt=findWasmOpt()
if(!opt){console.warn('wasm-opt not found; keeping unoptimized wasm-bindgen output');process.exit(0)}
const out=wasm+'.opt.wasm'
const args=[
  wasm,'-O3',
  '--enable-nontrapping-float-to-int','--enable-bulk-memory','--enable-sign-ext',
  '--enable-mutable-globals','--enable-reference-types',
  '-o',out
]
const before=statSync(wasm).size
const res=spawnSync(opt,args,{stdio:'inherit'})
if(res.status!==0||!existsSync(out)){
  console.warn('wasm-opt failed; keeping unoptimized wasm-bindgen output')
  process.exit(0)
}
const after=statSync(out).size
renameSync(out,wasm)
console.log(`wasm-opt -O3: ${before} -> ${after} bytes (${(100*(after-before)/before).toFixed(1)}%)`)
