import {chromium} from 'playwright'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const server=await preview({preview:{host:'127.0.0.1',port:4393}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1214,height:896}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(server.resolvedUrls.local[0]+'?engine=wasm&perf=1&diagnostics=1')
  await page.waitForSelector('.rr-menu[open]',{timeout:90000})
  await page.click('.rr-menu form button')
  await page.waitForFunction(()=>window.state?.started,null,{timeout:60000})
  await page.evaluate(()=>{state.d=3035;state.l=0;state.vel=0;state.sector=3;game.force=true})
  await page.waitForTimeout(2000)
  const result=await page.evaluate(async()=>{
    const projection=new Set(),pose=new Set()
    const start=state.time
    for(let i=0;i<120;i++){
      await new Promise(requestAnimationFrame)
      projection.add(game.camera.projectionMatrix.elements.join())
      pose.add(game.camera.matrixWorld.elements.map(x=>x.toFixed(5)).join())
    }
    return {d:state.d,speed:state.vel,elapsed:state.time-start,projection:projection.size,pose:pose.size}
  })
  console.log(result)
  assert.equal(result.projection,1)
  assert.equal(result.pose,1)
  assert.ok(result.elapsed>0&&Math.abs(result.d-3035)<1)
  await page.keyboard.down('w')
  await page.waitForFunction(()=>state.vel>3)
  assert.ok(await page.evaluate(async()=>{
    const cycle=game.optics.cycle
    await new Promise(resolve=>setTimeout(resolve,300))
    return game.optics.cycle>cycle
  }))
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  server.httpServer.close()
}
