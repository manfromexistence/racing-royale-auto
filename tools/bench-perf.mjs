#!/usr/bin/env node
// Reproducible performance benchmark for Racing Royale Auto.
//
// Measures the production build (dist/) served by `vite preview` in Chrome at
// 1280x720 with ?engine=wasm&perf=full&diagnostics=1. After the loading screen
// clears it starts the default point-to-point race, waits for the grid phase
// to finish (GO!), then holds W for a fixed window (default 18 s) while a
// wrapped PerfMeter.frame() records every presented frame plus the game's own
// physics/render timings and renderer.info counters.
//
// Usage:
//   node tools/bench-perf.mjs                      # builds nothing; expects dist/ to exist
//   node tools/bench-perf.mjs --build              # run `npm run build` first
//   node tools/bench-perf.mjs --label=after --out=tools/bench-results/after.json
//   node tools/bench-perf.mjs --runs=3 --label=after      # median of 3 cold runs
//   node tools/bench-perf.mjs --url=http://127.0.0.1:3000/   # benchmark an existing server
//   node tools/bench-perf.mjs --dist=temp/baseline/dist      # asset sizes from another build
//   node tools/bench-perf.mjs --duration=18000 --warmup=0
//
// Exit code is non-zero if the page errors, the WASM engine did not load, or
// the car never started moving.

import {spawn, spawnSync} from 'node:child_process'
import {existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const argv=process.argv.slice(2)
const arg=(name,fallback)=>{
  const hit=argv.find(a=>a===`--${name}`||a.startsWith(`--${name}=`))
  if(!hit)return fallback
  return hit.includes('=')?hit.slice(hit.indexOf('=')+1):true
}
const label=String(arg('label','run'))
const duration=Number(arg('duration',18000))
const warmup=Number(arg('warmup',0))
const outFile=arg('out',null)
const build=!!arg('build',false)
const externalUrl=arg('url',null)
const port=Number(arg('port',4173))
const runs=Math.max(1,Number(arg('runs',1)))
const distOverride=arg('dist',null)
const gzipLevel=9

function bytes(p){return statSync(p).size}
function gz(p){return gzipSync(readFileSync(p),{level:gzipLevel}).length}
function walk(dir){
  const out=[]
  for(const name of readdirSync(dir)){
    const p=path.join(dir,name)
    const s=statSync(p)
    if(s.isDirectory())out.push(...walk(p))
    else out.push({path:p,size:s.size})
  }
  return out
}
function assetMetrics(){
  const dist=distOverride?(path.isAbsolute(String(distOverride))?String(distOverride):path.join(root,String(distOverride))):path.join(root,'dist')
  const publicDir=path.join(root,'public')
  const result={}
  if(existsSync(dist)){
    const files=walk(dist)
    result.distBytes=files.reduce((n,f)=>n+f.size,0)
    result.distFiles=files.length
    const js=files.filter(f=>f.path.endsWith('.js')).sort((a,b)=>b.size-a.size)
    const css=files.filter(f=>f.path.endsWith('.css')).sort((a,b)=>b.size-a.size)
    if(js[0]){
      result.jsBundle={file:path.relative(dist,js[0].path),raw:js[0].size,gzip:gz(js[0].path)}
      result.jsTotalRaw=js.reduce((n,f)=>n+f.size,0)
      result.jsTotalGzip=js.reduce((n,f)=>n+gz(f.path),0)
    }
    if(css[0]){
      result.cssBundle={file:path.relative(dist,css[0].path),raw:css[0].size,gzip:gz(css[0].path)}
    }
    const wasmInDist=files.filter(f=>f.path.endsWith('.wasm')).sort((a,b)=>b.size-a.size)[0]
    if(wasmInDist){
      result.wasm={file:path.relative(dist,wasmInDist.path),raw:wasmInDist.size,gzip:gz(wasmInDist.path)}
    }
  }
  const publicWasm=path.join(publicDir,'wasm')
  if(existsSync(publicWasm)){
    const wasm=readdirSync(publicWasm).filter(f=>f.endsWith('.wasm')).sort()[0]
    if(wasm){
      const p=path.join(publicWasm,wasm)
      result.wasmSource={file:path.relative(root,p),raw:bytes(p),gzip:gz(p)}
    }
  }
  return result
}

function percentile(sorted,p){
  if(!sorted.length)return 0
  const i=Math.min(sorted.length-1,Math.max(0,Math.ceil((p/100)*sorted.length)-1))
  return sorted[i]
}
const round=(v,d=2)=>Number.isFinite(v)?Number(v.toFixed(d)):null

function summarize(samples,extra){
  const frames=samples.filter(s=>s.dt>0)
  const dts=frames.map(s=>s.dt).sort((a,b)=>a-b)
  const sum=dts.reduce((a,b)=>a+b,0)
  const meanMs=dts.length?sum/dts.length:0
  const p50=percentile(dts,50),p95=percentile(dts,95),p99=percentile(dts,99),max=dts.at(-1)||0
  const lowCount=Math.max(1,Math.ceil(dts.length*.01))
  let lowSum=0
  for(let i=0;i<lowCount;i++)lowSum+=dts[dts.length-1-i]
  const mean=(key)=>frames.length?frames.reduce((n,s)=>n+s[key],0)/frames.length:0
  const maxOf=(key)=>frames.reduce((n,s)=>Math.max(n,s[key]),0)
  const stutter=(ms)=>frames.filter(s=>s.dt>ms).length
  // Locate every hitch (>25 ms) relative to the start of the measured window so
  // regressions can be traced to a specific moment of the race sequence.
  let cursor=0
  const stalls=[]
  for(const s of samples){
    if(s.dt>25)stalls.push({atMs:round(cursor,0),dtMs:round(s.dt,1),renderMs:round(s.ren,2),physicsMs:round(s.phys,2),calls:s.calls})
    cursor+=s.dt
  }
  return {
    label,
    windowMs:extra.windowMs,
    frames:dts.length,
    avgFps:round(dts.length?1000/meanMs:0,2),
    low1Fps:round(p99?1000/p99:0,2),
    low1MeanFps:round(lowSum?1000*lowCount/lowSum:0,2),
    avgFrameMs:round(meanMs,2),
    p50FrameMs:round(p50,2),
    p95FrameMs:round(p95,2),
    p99FrameMs:round(p99,2),
    maxFrameMs:round(max,2),
    stuttersOver33ms:stutter(33.4),
    stuttersOver50ms:stutter(50),
    hangsOver100ms:stutter(100),
    physicsMs:round(mean('phys'),3),
    physicsP95Ms:round(percentile(frames.map(s=>s.phys).sort((a,b)=>a-b),95),3),
    physicsMaxMs:round(maxOf('phys'),3),
    renderMs:round(mean('ren'),3),
    renderP95Ms:round(percentile(frames.map(s=>s.ren).sort((a,b)=>a-b),95),3),
    renderMaxMs:round(maxOf('ren'),3),
    drawCalls:round(mean('calls'),1),
    drawCallsMax:maxOf('calls'),
    triangles:Math.round(mean('tris')),
    trianglesMax:maxOf('tris'),
    geometries:round(mean('geos'),1),
    textures:round(mean('tex'),1),
    jsHeapStartMB:extra.heapStartMB,
    jsHeapEndMB:extra.heapEndMB,
    jsHeapDeltaMB:round(extra.heapEndMB-extra.heapStartMB,2),
    jsHeapPeakMB:round(maxOf('heap')/1048576,2),
    initialLoadMs:extra.loadMs,
    readyToGoMs:extra.readyToGoMs,
    autoScaleMin:round(Math.min(...frames.map(s=>s.scale)),3),
    autoScaleAvg:round(mean('scale'),3),
    autoScaleMax:round(Math.max(...frames.map(s=>s.scale)),3),
    canvasMin:`${Math.min(...frames.map(s=>s.cw))}x${Math.min(...frames.map(s=>s.ch))}`,
    canvasMax:`${Math.max(...frames.map(s=>s.cw))}x${Math.max(...frames.map(s=>s.ch))}`,
    engine:extra.engine,
    gpu:extra.gpu,
    speedKmhEnd:extra.speedKmhEnd,
    distanceEndM:extra.distanceEndM,
    car:extra.car,
    rivals:extra.rivals,
    stalls,
    longTasks:extra.longTasks||[],
    pageErrors:extra.pageErrors,
    ...extra.assets,
  }
}

async function waitForServer(url,timeoutMs=30000){
  const start=Date.now()
  while(Date.now()-start<timeoutMs){
    try{
      const res=await fetch(url,{method:'GET'})
      if(res.ok)return true
    }catch{}
    await new Promise(r=>setTimeout(r,150))
  }
  return false
}

async function runOnce(url){
  const t0=Date.now()
  const target=`${url}${url.includes('?')?'&':'?'}engine=wasm&perf=full&diagnostics=1`
  const browser=await chromium.launch({
    channel:'chrome',headless:true,
    args:[
      '--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11',
      '--disable-background-timer-throttling','--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows','--enable-precise-memory-info',
      '--autoplay-policy=no-user-gesture-required'
    ]
  })
  const pageErrors=[]
  let result
  try{
    const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1})
    const page=await context.newPage()
    page.on('pageerror',e=>pageErrors.push('pageerror: '+e.message))
    page.on('console',m=>{if(m.type()==='error')pageErrors.push('console: '+m.text())})
    const tNav=Date.now()
    await page.goto(target,{waitUntil:'domcontentloaded',timeout:120000})
    await page.waitForFunction(()=>window.ready===true,null,{timeout:120000})
    const loadMs=await page.evaluate(()=>performance.now())
    const gpu=await page.evaluate(()=>{
      const gl=window.game?.r?.getContext?.()
      if(!gl)return 'unknown'
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
    })
    await page.waitForFunction(()=>!!document.querySelector('dialog[open]'),null,{timeout:30000})
    // Let the first idle frames settle so heapStart is not inflated by load temporaries.
    await page.waitForTimeout(1200)
    const heapStart=await page.evaluate(()=>performance.memory?.usedJSHeapSize??0)
    // Hook PerfMeter.frame(): called once at the top of every game frame with the
    // previous frame's physics/render timings, before renderer.info is reset.
    await page.evaluate(()=>{
      const app=window.app
      const perf=app.perf
      const b=window.__bench={on:false,samples:[],longTasks:[]}
      try{
        new PerformanceObserver(list=>{
          if(!b.on)return
          for(const e of list.getEntries())b.longTasks.push({atMs:Math.round(e.startTime-b.t0),ms:Math.round(e.duration)})
        }).observe({entryTypes:['longtask']})
      }catch{}
      const orig=perf.frame
      perf.frame=function(now,phys,ren,a){
        if(b.on){
          const info=a?.game?.r?.info
          const prev=b.lastNow
          b.samples.push({
            now,dt:prev?now-prev:0,phys,ren,
            calls:info?.render?.calls??0,tris:info?.render?.triangles??0,
            geos:info?.memory?.geometries??0,tex:info?.memory?.textures??0,
            heap:performance.memory?.usedJSHeapSize??0,
            scale:a.autoScale??0,cw:a.game?.canvas?.width??0,ch:a.game?.canvas?.height??0
          })
        }
        b.lastNow=now
        return orig.call(this,now,phys,ren,a)
      }
    })
    const tClick=Date.now()
    await page.click('dialog button')
    await page.waitForFunction(()=>window.app?.flow&&window.app.flow.grid===null&&window.state.started===true,null,{timeout:45000})
    const readyToGoMs=Date.now()-tClick
    if(warmup>0){
      await page.keyboard.down('w')
      await page.waitForTimeout(warmup)
      await page.keyboard.up('w')
    }
    await page.evaluate(()=>{const b=window.__bench;b.samples.length=0;b.lastNow=0;b.on=true;b.t0=performance.now()})
    await page.keyboard.down('w')
    await page.waitForTimeout(duration)
    await page.keyboard.up('w')
    const end=await page.evaluate(()=>{
      const b=window.__bench;b.on=false
      const a=window.app,s=window.state
      return {
        windowMs:performance.now()-b.t0,
        samples:b.samples,
        longTasks:b.longTasks,
        heapEnd:performance.memory?.usedJSHeapSize??0,
        engine:a.engineName,car:s.car?.name,rivals:s.traffic?.length??0,
        speedKmh:s.kmh??0,distance:s.d??0
      }
    })
    result=summarize(end.samples,{
      windowMs:round(end.windowMs,1),
      heapStartMB:round(heapStart/1048576,2),
      heapEndMB:round(end.heapEnd/1048576,2),
      loadMs:Math.round(loadMs),
      readyToGoMs,
      engine:end.engine,gpu,
      speedKmhEnd:round(end.speedKmh,1),distanceEndM:round(end.distance,1),
      car:end.car,rivals:end.rivals,longTasks:end.longTasks,
      pageErrors,assets:assetMetrics()
    })
    result.wallMs=Date.now()-t0
    result.timing={loadMs:Math.round(loadMs),readyToGoMs}
    if(end.engine!=='WASM')throw new Error(`expected WASM engine, got ${end.engine}`)
    if(end.speedKmh<5)throw new Error(`car did not accelerate during benchmark (speed ${end.speedKmh})`)
    if(pageErrors.length)throw new Error('page errors: '+pageErrors.join(' | '))
  }finally{
    await browser.close().catch(()=>{})
  }
  return result
}

const MEDIAN_KEYS=['avgFps','low1Fps','low1MeanFps','avgFrameMs','p50FrameMs','p95FrameMs','p99FrameMs','maxFrameMs',
  'stuttersOver33ms','stuttersOver50ms','hangsOver100ms','physicsMs','physicsP95Ms','physicsMaxMs','renderMs',
  'renderP95Ms','renderMaxMs','drawCalls','drawCallsMax','triangles','trianglesMax','geometries','textures',
  'jsHeapStartMB','jsHeapEndMB','jsHeapDeltaMB','jsHeapPeakMB','initialLoadMs','readyToGoMs','autoScaleAvg','wallMs']
const INTEGER_KEYS=new Set(['triangles','trianglesMax','drawCallsMax','stuttersOver33ms','stuttersOver50ms','hangsOver100ms','initialLoadMs','readyToGoMs'])

function medianOf(values){
  const a=[...values].sort((x,y)=>x-y)
  const m=Math.floor(a.length/2)
  return a.length%2?a[m]:(a[m-1]+a[m])/2
}

async function main(){
  let preview=null
  let url=externalUrl
  if(build){
    const r=spawnSync(process.platform==='win32'?'npm.cmd':'npm',['run','build'],{cwd:root,stdio:'inherit',shell:process.platform==='win32'})
    if(r.status!==0)throw new Error('npm run build failed')
  }
  if(!url){
    url=`http://127.0.0.1:${port}/`
    const viteBin=path.join(root,'node_modules','vite','bin','vite.js')
    preview=spawn(process.execPath,[viteBin,'preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:root,stdio:['ignore','pipe','pipe']})
    preview.stderr.on('data',d=>{const s=String(d);if(!/^$/.test(s))process.stderr.write('[preview] '+s)})
    if(!await waitForServer(url))throw new Error(`vite preview did not start on ${url}`)
  }
  const results=[]
  try{
    for(let i=0;i<runs;i++){
      console.log(`[bench] ${label} run ${i+1}/${runs}`)
      const r=await runOnce(url)
      results.push(r)
      console.log(`[bench] run ${i+1}: fps=${r.avgFps} low1=${r.low1Fps} frame=${r.avgFrameMs}ms p99=${r.p99FrameMs}ms max=${r.maxFrameMs}ms render=${r.renderMs}ms physics=${r.physicsMs}ms calls=${r.drawCalls} tris=${r.triangles} tex=${r.textures} load=${r.initialLoadMs}ms heap=${r.jsHeapStartMB}->${r.jsHeapEndMB}MB stalls=${r.stalls.length}`)
    }
  }finally{
    if(preview){try{preview.kill()}catch{}}
  }
  const median={...results[results.length-1]}
  if(results.length>1){
    for(const k of MEDIAN_KEYS){
      const vals=results.map(r=>r[k]).filter(v=>typeof v==='number'&&Number.isFinite(v))
      if(vals.length)median[k]=round(medianOf(vals),INTEGER_KEYS.has(k)?0:3)
    }
    median.stalls=results.flatMap(r=>r.stalls)
    median.longTasks=results.flatMap(r=>r.longTasks)
    median.runs=results.length
  }else median.runs=1
  const out={label,runs:results.length,median,results}
  const text=JSON.stringify(out,null,2)
  if(outFile){
    const abs=path.isAbsolute(outFile)?outFile:path.join(root,outFile)
    mkdirSync(path.dirname(abs),{recursive:true})
    writeFileSync(abs,text+'\n')
  }
  console.log('\n=== BENCH '+label+' (median of '+results.length+' run'+(results.length>1?'s':'')+') ===')
  console.log(JSON.stringify(median,null,2))
  return median
}

main().catch(e=>{console.error('BENCH FAILED:',e?.stack||e);process.exit(1)})
