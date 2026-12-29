import assert from 'node:assert/strict'
import {preview} from 'vite'
import {chromium} from 'playwright'

const server=await preview({preview:{host:'127.0.0.1',port:4391}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  for(const flags of ['', '&takedowns=1','&combat=1']){
    const page=await browser.newPage({viewport:{width:1152,height:648}})
    const errors=[]
    let weapons=0
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',r=>{if(r.url().includes('bazooka.glb'))weapons++})
    await page.goto(server.resolvedUrls.local[0]+'?engine=wasm&diagnostics=1'+flags)
    await page.waitForSelector('.rr-menu[open]',{timeout:90000})
    await page.selectOption('[name=bots]','12')
    await page.check('[name=rig]')
    await page.click('.rr-menu form button')
    await page.waitForFunction(()=>window.state?.started,null,{timeout:60000})
    await page.keyboard.down('w')
    await page.waitForFunction(()=>state.vel>3)
    const combat=flags==='&combat=1'
    assert.equal(weapons,Number(combat))
    assert.deepEqual(await page.evaluate(()=>[
      state.race.total,!!state.race.combat,!!game.combatFX,!!game.takedowns,
      state.race.takedownsEnabled
    ]),[13,combat,combat,!!flags,!!flags])
    for(const selector of ['.rr-inventory','[data-rig="fire"]'])
      assert.equal(await page.isVisible(selector),combat,selector)
    for(const selector of ['[data-rig="lever"]','[aria-label="Tachometer, speed and gear"]','[aria-label="Live race standings"]'])
      assert.ok(await page.isVisible(selector),selector)
    assert.deepEqual(errors,[])
    console.log(flags||'standard', '12 rivals, driving and feature visibility passed')
    await page.close()
  }
}finally{
  await browser?.close()
  server.httpServer.close()
}
