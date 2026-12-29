// Run after npm run build. This synthetic overlap is deliberately more intense
// than an ordinary launch. It changes only this isolated browser session.
import {preview} from 'vite'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const server=await preview({preview:{host:'127.0.0.1',port:4382}})
let browser
try{
  browser=await chromium.launch({channel:'chrome',headless:true,
    args:process.argv.includes('--uncapped')?['--disable-frame-rate-limit','--disable-gpu-vsync']:[]})
  const viewport=process.argv.includes('--hd')?{width:1920,height:1080}:{width:960,height:540}
  const page=await browser.newPage({viewport})
  const errors=[]
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(server.resolvedUrls.local[0]+'?engine=wasm&perf=1&diagnostics=1&combat=1')
  await page.waitForSelector('.rr-menu[open]',{timeout:95000})
  await page.selectOption('[name=bots]','12')
  await page.check('[name=rig]')
  await page.click('.rr-menu form button')
  await page.waitForFunction(()=>window.state?.started,null,{timeout:60000})
  await page.keyboard.down('w')
  const report=await page.evaluate(async()=>{
    const gl=game.r.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info')
    const gpu=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown'
    const fx=game.combatFX,update=fx.update,draw=game.draw
    const r=state.race,c=r.combat
    const intervals=new Float64Array(2000)
    let count=0,hits=0,tris=0,first=0,last=0,overlap=0
    fx.update=function(s,g){
      c[12]=1200;c[10]=1;c[42]=1
      c[24]=.3;c[25]=s.d+18;c[27]=12
      c[20]=.25;c[21]=s.d+22;c[23]=-1;c[43]=1
      for(let i=1;i<r.total;i++)r.slots[i].car.mutation=1+i%2
      for(let j=320;j<576;j+=4){c[j]=s.d+(j-320)/4;c[j+2]=1}
      if(hits++%20===0)g.takedowns.burst(s.d+15,1,0,0,35,null)
      update.call(this,s,g)
      if(this.box.count>=128&&this.arc.visible&&this.ring.count&&this.ball.count&&this.shell.count)overlap++
    }
    game.draw=function(){
      draw.apply(this,arguments)
      if(hits<60)return
      const now=performance.now()
      if(!first)first=now
      if(last)intervals[count++]=now-last
      last=now
      tris=Math.max(tris,game.r.info.render.triangles)
    }
    await new Promise(resolve=>setTimeout(resolve,9000))
    game.draw=draw;fx.update=update
    const times=intervals.slice(0,count).sort()
    return {gpu,engine:app.engineName,cars:r.total,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,
      scene:[game.mainTarget.width,game.mainTarget.height],longFrames:times.filter(ms=>ms>25).length,
      frames:count,overlap,metres:state.d,fps:count*1000/(last-first),p99ms:times[Math.floor(.99*count)],
      worstMs:times.at(-1),peakTriangles:tris}
  })
  console.log(report)
  assert.equal(report.engine,'WASM')
  assert.equal(report.cars,13)
  assert.ok(report.frames>0&&report.overlap>0)
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  server.httpServer.close()
}
