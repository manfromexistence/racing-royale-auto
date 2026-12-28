import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import init from '../public/wasm/racing_royale_core.js'
import {WasmEngine} from '../src/wasm-engine.js'
import {Drive,TICK} from '../src/drive.js'
import {setChassisBackend} from '../src/chassis.js'

const wasm=await init({module_or_path:readFileSync(new URL('../public/wasm/racing_royale_core_bg.wasm',import.meta.url))})
const engine=new WasmEngine(wasm)
setChassisBackend(engine)
const s=new Drive()
s.packEngine=engine
for(const n of [6,10,12,16]){
  s.rivalCount=n
  s.reset(0,'race')
  assert.equal(s.race.place,Math.ceil(n/2)+1)
  assert.equal(s.nearby.length,n)
  s.started=true
  for(let i=0;i<1200;i++)s.tick({throttle:1})
  for(const [i,row] of s.race.order.entries()){
    assert.equal(row.place,i+1)
    assert.ok(row.d>100&&Number.isFinite(row.gapSec))
  }
}

// Exercise every timing gate with a scripted constant-speed player.
s.reset(0,'race')
const b=engine.view(),base=wasm.pack_index(),width=wasm.pack_stride()
let prompts=0
for(let tick=1;tick<=120*160;tick++){
  b[base+10]=b[base]
  b[base]=s.d+tick*TICK*34
  b[base+2]=34
  wasm.pack_step(17,TICK,0,0,tick*TICK)
  wasm.pack_rank(17,tick*TICK,TICK,0)
  if(b[base+17*width+1]){
    prompts++
    assert.ok(b[base+17*width]>=1&&b[base+17*width]<=7)
  }
}
assert.ok(prompts>0)
const places=new Set()
let winner=Infinity
for(let i=0;i<17;i++){
  const k=base+i*width
  places.add(b[k+4])
  assert.ok(b[k+3]>0)
  winner=Math.min(winner,b[k+3])
}
assert.equal(places.size,17)
assert.ok(Math.abs(b[base+3]-winner-b[base+5])<.001)
console.log('Pack grids, standings, brake zones and 17 finish times verified')
