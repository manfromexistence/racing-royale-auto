// Run against the last production build. Validate actual CSS rectangles at
// desktop and compact sizes, and independently reproject every visible label.
import assert from 'node:assert/strict'
import {preview} from 'vite'
import {chromium} from 'playwright'
const server=await preview({preview:{host:'127.0.0.1',port:4386}})
let browser
try{
  browser=await chromium.launch({channel:'chrome',headless:true})
  const page=await browser.newPage({viewport:{width:1152,height:648}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  const shot=async name=>{
    if(process.env.TEMP)await page.screenshot({path:process.env.TEMP+'/rr-'+name+'.png'})
  }
  await page.goto(server.resolvedUrls.local[0]+'?engine=wasm&perf=1&diagnostics=1&combat=1')
  await page.waitForSelector('.rr-menu[open]',{timeout:95000})
  await page.waitForTimeout(500)
  await shot('start')
  for(const [width,height] of [[390,844],[960,540],[1152,648]]){
    await page.setViewportSize({width,height})
    assert.ok(await page.locator('.rr-menu select').evaluateAll(nodes=>nodes.length===3&&nodes.every(el=>{
      const css=getComputedStyle(el),box=el.getBoundingClientRect()
      return parseFloat(css.paddingRight)>=40&&css.backgroundImage.includes('svg')&&box.right<=innerWidth&&box.left>=0
    })))
    if(width===390)await shot('mobile-menu')
  }
  await page.selectOption('[name=bots]','12')
  await page.click('.rr-menu form button')
  await page.waitForFunction(()=>window.state?.started,null,{timeout:60000})
  await page.keyboard.down('w')
  const check=async()=>{
    const result=await page.evaluate(()=>{
      const issues=new Set()
      let checked=0,error=0
      const canvas=game.canvas,cam=game.camera,flow=app.flow
      const selectors=['[aria-label="Total session time"]','.rr-inventory','[aria-label="Tachometer, speed and gear"]','.rr-card','[aria-label="Live race standings"]']
      function intersect(a,b){
        return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top
      }
      function sample(){
        const rects=selectors.map(sel=>document.querySelector(sel).getBoundingClientRect())
        for(let i=0;i<rects.length;i++){
          const r=rects[i]
          if(r.left<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)issues.add(selectors[i]+' clipped')
          for(let j=0;j<i;j++)if(intersect(r,rects[j]))issues.add(selectors[i]+' vs '+selectors[j])
        }
        for(let i=0;i<flow.labels.length;i++){
          const el=flow.labels[i]
          if(el.hidden)continue
          const car=game.trafficPool.get(state.traffic[i])
          if(!car)continue
          const v=car.position.clone().set(0,car.roofHeight+.75,0).applyMatrix4(car.shell.matrixWorld).project(cam)
          const r=el.getBoundingClientRect()
          error=Math.max(error,Math.abs((r.left+r.right)/2-(1+v.x)*canvas.clientWidth/2),Math.abs(r.bottom-(1-v.y)*canvas.clientHeight/2))
          for(const other of rects)if(intersect(other,r))issues.add('label collision')
          rects.push(r)
          checked++
        }
      }
      return new Promise(resolve=>{
        let frames=0
        const loop=()=>{
          sample()
          if(++frames<45)requestAnimationFrame(loop)
          else resolve({checked,error,issues:[...issues],triangles:game.combatFX.launcher.geometry.index.count/3})
        }
        requestAnimationFrame(loop)
      })
    })
    console.log(page.viewportSize(),result)
    if(result.error>.25||!result.checked||result.triangles!==876||result.issues.length)errors.push(JSON.stringify(result))
  }
  await page.waitForTimeout(1150)
  await check()
  await shot('grid')
  await page.keyboard.up('w')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(350)
  await shot('pause')
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:960,height:540})
  await page.waitForTimeout(300)
  await check()
  await shot('small')
  await page.evaluate(()=>{state.d=3999;state.vel=30;state.l=0;state.sector=3;state.wrecked=false;state.sectorTimes=[1,1,1]})
  await page.waitForSelector('.rr-menu[open]',{timeout:12000})
  await shot('result')
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  server.httpServer.close()
}
