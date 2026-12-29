import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import init from '../public/wasm/racing_royale_core.js'
import {Tactile} from '../src/tactile.js'
const w=await init({module_or_path:readFileSync(new URL('../public/wasm/racing_royale_core_bg.wasm',import.meta.url))})
const steer=(front,rear,dx=60)=>w.mouse_steer(0,dx,front,rear,1/60)
assert.ok(steer(.14,0)<steer(0,0)*.4)
assert.ok(steer(0,.35,0)<0&&steer(0,-.35,0)>0)
const values=[],pad=Object.create(Tactile.prototype)
pad.app={audio:{latch(){values.push('click')}}}
pad.active=()=>true
pad.pulse=name=>values.push(name)
pad.pressure=true
pad.reset()
const finger={identifier:0,target:{closest:()=>true},radiusX:5,radiusY:6,clientY:140}
const touch=type=>pad.touch({type,changedTouches:[finger]})
touch('touchstart')
assert.equal(pad.level,.35)
finger.radiusX=10
touch('touchmove');touch('touchmove')
assert.equal(pad.level,1)
assert.deepEqual(values,['wall','click'])
touch('touchend')
assert.equal(pad.detent,false)
touch('touchstart')
finger.clientY=65
touch('touchmove')
assert.equal(pad.level,1)
assert.equal(values.length,4)
const c=new Float32Array(w.memory.buffer,w.buf_ptr(),w.buf_len())
const pack=w.pack_index(),base=w.combat_index()
w.combat_reset(2,0)
c[pack]=501
w.combat_step(2,1/120,0,0,1,0,0,false)
assert.equal(c[base+45],8)
assert.equal(c[base+30],6)
w.combat_contact(1,12)
assert.equal(c[base+29],100)
w.combat_step(2,1/120,0,8,1,0,0,false)
assert.equal(c[base+47],1)
console.log('Passed pressure, detent, slide, grip resistance, counter-steering, shield and recoil checks')
