import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import init from '../public/wasm/racing_royale_core.js'
import {WasmEngine} from '../src/wasm-engine.js'
import {Drive,TICK} from '../src/drive.js'
import {vehicleContact} from '../src/contact.js'
import {stepRace,scoreRace} from '../src/race.js'
import {TakedownFX} from '../src/takedown-fx.js'
import {Scene} from 'three'

const w=await init({module_or_path:readFileSync(new URL('../public/wasm/racing_royale_core_bg.wasm',import.meta.url))})
const engine=new WasmEngine(w)
const fx=new TakedownFX(new Scene())
let hits=0
const s=new Drive((event,t)=>{
  if(event==='takedown'){
    hits++
    fx.burst(t.d,t.l,t.yaw,t.tint,t.speed,t.bot)
  }
})
s.packEngine=engine
s.rivalCount=12
function reset(){
  hits=0
  fx.reset()
  s.reset(0,'race')
  s.started=true
  s.time=s.race.elapsed=3
}
const b=engine.view(),k=w.pack_index()+w.pack_stride()
// Normal racing still resolves contact without entering the HP / DNF path.
reset()
const rival=s.traffic[0]
s.d=rival.d;s.l=1.4;rival.l=3.1
s.vel=rival.vel=25;s.sideVel=11
vehicleContact(s,rival)
assert.equal(w.pack_health(1),100)
assert.equal(w.pack_wrecked(1),0)
assert.equal(hits,0)
assert.ok(b[k+18]>0)
reset()
for(let i=0;i<12;i++)w.pack_collision(1,2,0,s.race.elapsed)
assert.equal(w.pack_health(1),100)
const target=s.traffic[0]
s.d=target.d;s.l=1.4;target.l=3.1
s.vel=target.vel=25;s.sideVel=42
vehicleContact(s,target)
scoreRace(s,s.d,TICK)
assert.equal(w.pack_wrecked(1),1)
assert.equal(target.wrecked,true)
assert.equal(hits,0)
reset()
w.pack_collision(1,14.9,14500,2)
b[k+1]=3.7
w.pack_step(s.race.total,TICK,1,0,3)
assert.equal(w.pack_wrecked(1),0)
reset()
w.pack_collision(1,14.9,14.9*b[k+23],3)
b[k+1]=3.71
w.pack_step(s.race.total,TICK,1,0,3)
assert.equal(w.pack_wrecked(1),1)
assert.equal(hits,0)
for(const side of [-1,1]){
  reset()
  const t=s.traffic[0]
  s.d=t.d;s.l=side*1.4;t.l=side*3.1
  s.vel=t.vel=25;s.sideVel=side*16
  vehicleContact(s,t)
  assert.equal(w.pack_wrecked(1),0)
  scoreRace(s,s.d,TICK)
  for(let i=0;i<70;i++){
    stepRace(s,TICK)
    scoreRace(s,s.d,TICK)
  }
  assert.ok(t.wrecked)
  assert.equal(hits,0)
}
s.takedownsEnabled=true
reset()
assert.equal(w.pack_apply_hit(1,1.19,2000,1,3),100)
assert.equal(w.pack_wall_hit(1,6000,1,3.2),0)
w.pack_apply_hit(1,3,3000,1,4)
assert.equal(w.pack_wall_hit(1,2199,1,4.5),0)
assert.equal(w.pack_wall_hit(1,5000,1,5.51),0)
w.pack_apply_hit(1,3,3000,1,6)
assert.equal(w.pack_wall_hit(1,2200,1,7.5),1)
for(const side of [-1,1]){
  reset()
  const t=s.traffic[0]
  s.d=t.d;s.l=side*1.4;t.l=side*3.1
  s.vel=t.vel=25;s.sideVel=side*11
  vehicleContact(s,t)
  assert.ok(b[k+18]*side>0)
  scoreRace(s,s.d,TICK)
  for(let i=0;i<1200;i++){
    stepRace(s,TICK)
    scoreRace(s,s.d,TICK)
    if(i===30){
      fx.update(TICK,null)
      assert.equal(fx.debris.filter(d=>d.active).length,10)
      for(const mesh of fx.group.children){
        assert.ok(mesh.visible)
        assert.ok(mesh.instanceMatrix.array.every(Number.isFinite))
        if(mesh.instanceColor)assert.ok(mesh.instanceColor.array.every(Number.isFinite))
      }
    }
  }
  assert.equal(hits,1)
  assert.ok(t.wrecked&&Math.abs(t.yaw)>1)
  assert.equal(t.place,13)
  assert.equal(t.speed,0)
}
reset()
for(let i=0;i<3;i++)w.pack_apply_hit(1,16,0,1,s.race.elapsed)
scoreRace(s,s.d,TICK)
scoreRace(s,s.d,TICK)
assert.equal(hits,1)
assert.equal(w.pack_health(1),0)
reset()
assert.equal(w.pack_health(1),100)
assert.equal(w.pack_wrecked(1),0)
console.log('Verified both rail directions, impulse/window limits, zero health, DNF, FX pools and restart')
