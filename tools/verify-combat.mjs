import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import init from '../public/wasm/racing_royale_core.js'
import {WasmEngine} from '../src/wasm-engine.js'
import {Drive} from '../src/drive.js'
import {stepRace} from '../src/race.js'
const w=await init({module_or_path:readFileSync(new URL('../public/wasm/racing_royale_core_bg.wasm',import.meta.url))})
const engine=new WasmEngine(w),view=engine.view()
const p=view.subarray(w.pack_index()),c=view.subarray(w.combat_index()),k=w.pack_stride()
function reset(seed=0){
  p.fill(0)
  p[2]=40;p[k]=6;p[k+2]=40;p[k+12]=100;p[k+23]=1400
  w.combat_reset(2,seed)
}
function run(keys,frames=1,turn=0){
  for(let i=0;i<frames;i++)w.combat_step(2,1/120,i/120,keys,1,turn,.98,false)
}
reset()
run(0,52)
assert.equal(c[12],1200)
assert.ok(p[2]>40&&p[k+2]<40&&c[31]>25)
p[k+1]=3;run(0);assert.equal(c[12],0)
run(1);assert.equal(c[0],1);assert.equal(c[68],3.5)
p[0]=50;run(0,421);assert.equal(p[k+25],5)
p[k+22]=9;run(0);assert.equal(c[69],3)
p[k]=55;run(1);assert.ok(c[33]>0&&c[0]===1)
reset();run(2,480);assert.equal(c[19],1);assert.equal(p[k+25],4)
reset();run(2,479);run(3);run(0);assert.equal(c[27],15);assert.equal(c[19],0)
reset();p[0]=1490;run(4,70,1);assert.ok(c[7]>5)
p[0]=1648;run(0,50);assert.ok(c[9]>0&&c[6]===0)
reset();run(8,4);assert.equal(p[k+25],2)
p[k+22]=9;run(0);assert.equal(c[69],1)
p[k]=10;run(0,65);run(8,7);assert.equal(c[23],0)
run(0,10);assert.equal(c[20],0)
reset();p[k+13]=1;p[k+25]=1;p[k+22]=9;run(0)
assert.equal(p[k+23],2100);w.combat_contact(1,3);assert.equal(c[29],82)
const mods=new Set()
for(let seed=0;seed<12;seed++){
  reset(seed);p[0]=2500;run(0);mods.add(c[15])
  run(0,2401);assert.ok(c[17]>0&&c[18]>9)
}
assert.equal(mods.size,3)
reset();p[0]=2500;p[1]=-1;c[29]=68;run(0);assert.equal(c[29],78)
const s=new Drive(()=>{})
s.packEngine=engine;s.combatEnabled=true;s.rivalCount=12;s.reset(0,'race')
s.started=true;s.vel=35;s.combatKeys=1
p[k]=s.d+5;p[k+1]=s.l
const model=s.race.slots[1].carId
stepRace(s,1/120)
assert.equal(s.carId,model);assert.equal(s.race.combat[0],1)
console.log('Verified combat ABI at',w.combat_index(),'with',c.length,'floats, swaps, bombs, heat, ceiling, siphon, counters and all wagers')
c[15]=1
engine.step(s,{brake:1,hand:1},1/120)
assert.equal(s.brake,0)
assert.equal(s.hand,0)
c[15]=0
engine.step(s,{brake:1,hand:1},1/120)
assert.ok(s.brake>0&&s.hand>0)
reset()
run(2,120)
assert.ok(Math.abs(c[4]-25)<.01)
run(0,60)
assert.ok(Math.abs(c[4]-5)<.01)
reset()
p[0]=1500;p[k]=1540
run(4,65,-1);run(8)
assert.ok(c[43]<c[7]&&c[43]>1)
reset()
p[0]=100;p[k]=98
run(2,60)
assert.ok(p[k+12]<100)
console.log('Verified brake lock, heat decay, ceiling launch and trail damage')
