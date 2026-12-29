import {Vector3} from 'three'
import {lineup} from './motor.js'
import {roadPoint} from './route.js'

const clock=t=>Math.floor(t/60)+':'+(t%60).toFixed(3).padStart(6,'0')
const colours=['#009246,#fff,#ce2b37','#0055a4,#fff,#ef4135','#000,#ed2939,#ffd600','#000,#ffe936,#ed2939']
function element(tag,parent,cls){
  const el=document.createElement(tag)
  el.className=cls
  parent.append(el)
  return el
}
export class RaceFlow{
  constructor(app){
    this.app=app
    this.point=new Vector3()
    this.sample=new Vector3()
    this.orbit={azimuth:2.7,radius:7.8,pitch:.2,fov:34,finish:true}
    this.layer=element('div',document.body,'rr-layer')
    this.fade=element('div',this.layer,'rr-fade')
    this.count=element('div',this.layer,'rr-count')
    this.card=element('div',this.layer,'rr-card')
    this.card.hidden=true
    this.card.innerHTML='<i class="rr-card-accent"></i><div class="rr-card-body">'+
      '<span class="rr-card-kicker"></span>'+
      '<div class="rr-card-line"><b class="rr-card-model"></b><span class="rr-card-badge"></span></div>'+
      '<span class="rr-card-sub"></span></div>'
    this.cardKicker=this.card.querySelector('.rr-card-kicker')
    this.cardModel=this.card.querySelector('.rr-card-model')
    this.cardBadge=this.card.querySelector('.rr-card-badge')
    this.cardSub=this.card.querySelector('.rr-card-sub')
    this.cardKey=''
    this.labels=Array.from({length:16},(_,i)=>{
      const el=element('div',this.layer,'rr-label')
      el.hidden=true
      // Three solid flag stripes instead of a hard-stop linear-gradient: the
      // first gradient rasterized on the cold compositor forces a ~200 ms
      // Skia Graphite pipeline compile right at "GO!", while solid stripes
      // hit the already-warm solid-fill pipeline.
      const flag=colours[i%4].split(',')
      const stripes=flag.map(c=>'<i style="background:'+c+'"></i>').join('')
      el.innerHTML='<b></b><span class="rr-flag">'+stripes+'</span><span></span>'
      return el
    })
    this._sx=new Float64Array(16)
    this._sy=new Float64Array(16)
    this._sd=new Float64Array(16)
    this._order=new Int32Array(16)
    this._rank=new Int32Array(16)
    this._halfWidth=new Float32Array(16)
    const dialog=this.dialog=element('dialog',document.body,'rr-menu')
    dialog.innerHTML='<small>LAGO DI SERA &nbsp; / &nbsp; 4 KM RACE</small><h1>Racing Royale Auto</h1><form><label>Event<select name="event"><option value="race">Point-to-Point Race</option><option value="drive">Free Drive</option><option value="trial">Time Trial</option></select></label><label>Garage<select name="car"></select></label><label>Rivals<select name="bots"><option>6</option><option selected>10</option><option>12</option></select></label><div class="rr-modes"><label><input type="checkbox" name="pressure" checked>Pressure</label><label><input type="checkbox" name="gyro">Gyro</label><label><input type="checkbox" name="haptics" checked>Haptics</label><label><input type="checkbox" name="rig">Cockpit rig</label></div><button>START RACE ></button></form><section hidden></section>'
    const form=this.form=dialog.querySelector('form')
    const {car,bots,gyro}=form.elements
    gyro.onchange=()=>app.input.tactile.orient(gyro)
    for(const [i,c] of lineup.entries())car.add(new Option(c.name+'  /  '+c.power+' hp',i))
    car.value=app.state.carId
    form.onchange=()=>{
      const mode=form.elements.event.value
      bots.disabled=mode!=='race'
      form.querySelector('button').textContent=mode==='race'?'START RACE >':mode==='drive'?'DRIVE >':'START TRIAL >'
    }
    form.onsubmit=e=>{e.preventDefault();this.start()}
    dialog.oncancel=e=>e.preventDefault()
    dialog.showModal()
  }
  setCard(kind,kicker,model,badge,sub){
    const key=kind+'|'+kicker+'|'+model+'|'+badge+'|'+sub
    if(this.cardKey===key){this.card.hidden=false;return}
    this.cardKey=key
    this.cardKicker.textContent=kicker
    this.cardModel.textContent=model
    this.cardBadge.textContent=badge
    this.cardSub.textContent=sub
    this.card.classList.toggle('overtake',kind==='overtake')
    this.card.hidden=false
  }
  showShowcase(car){
    this.setCard('showcase','VERONA  /  SHOWCASE',car.name.toUpperCase(),'GR.3',car.type.toUpperCase()+' · '+car.power+' HP')
  }
  showOvertake(name,car,place){
    const c=car||{}
    this.setCard('overtake','OVERTAKE',String(name||'RIVAL').toUpperCase(),'P'+(place||''),
      (c.name||'RIVAL').toUpperCase()+' · '+(c.type||'GT').toUpperCase())
  }
  async start(){
    const a=this.app,s=a.state,f=this.form.elements
    if(this.busy)return
    this.busy=true
    try{
      a.audio.start()
      a.input.tactile.pressure=f.pressure.checked
      a.input.tactile.haptics=f.haptics.checked
      s.rig=f.rig.checked
      if(s.finished)s.started=false
      await a.select(+f.car.value)
      s.takedownsEnabled=a.features.takedowns&&f.event.value==='race'
      s.combatEnabled=a.features.combat&&f.event.value==='race'&&!!a.engine?.wasm?.combat_step
      if(s.combatEnabled){
        s.combatTint=a.prefs.paints[s.carId]
        for(let i=0;i<lineup.length;i++)if(i!==s.carId&&!a.game.garage.has(i))await a.game.changeCar(i,a.prefs.paints[i])
        await a.game.changeCar(s.carId,s.combatTint)
        a.applyDesign()
      }
      s.rivalCount=+f.bots.value
      s.packEngine=a.engine
      a.restart(0,f.event.value)
      this.dialog.close()
      this.app.clearInput()
      if(s.competing){
        this.elapsed=0
        this.phase=-1
        this.grid=s.race
        a.game.camIndex=0
        this.showShowcase(s.car)
        for(let i=0;i<s.traffic.length;i++){
          this.labels[i]._badge=-1
          this.labels[i].lastChild.textContent=s.traffic[i].name
          this.labels[i].classList.remove('wrecked')
        }
      }
    }finally{this.busy=false}
  }
  tick(seconds){
    if(this.dialog.open)return true
    const a=this.app,s=a.state
    if(!this.grid)return false
    if(this.grid!==s.race){this.grid=null;this.clear();return false}
    if(a.menu.page)return true
    this.elapsed+=seconds
    const t=this.elapsed
    this.orbit.azimuth=Math.PI+(s.l>0?-1:1)*(.87-.58*Math.min(1,t/2.5))
    this.fade.style.opacity=Math.max(0,1-Math.abs(t-2.5)/.19)
    this.card.hidden=t>=2.5
    const phase=Math.min(3,Math.floor(t-2.5))
    if(phase>=0&&phase!==this.phase){
      this.phase=phase
      this.count.textContent=phase===3?'GO!':3-phase
      const ac=a.audio.ac
      if(ac&&!a.prefs.muted){
        const osc=ac.createOscillator(),gain=ac.createGain(),now=ac.currentTime
        osc.frequency.value=phase===3?1050:660
        gain.gain.setValueAtTime(.085,now)
        gain.gain.exponentialRampToValueAtTime(.0001,now+(phase===3?.48:.22))
        osc.connect(gain).connect(ac.destination)
        osc.start();osc.stop(now+.5)
      }
    }
    if(t<5.5)return true
    this.grid=null
    s.started=true;s.event('start')
    a.step=0
    return false
  }
  clear(){
    this.card.hidden=true
    this.cardKey=''
    this.count.textContent=''
    this.fade.style.opacity=0
    for(const el of this.labels)el.hidden=true
  }
  draw(){
    const {state:s,game:g,menu}=this.app,r=s.race
    if(!r||menu.page||this.dialog.open){if(this.visible)this.clear();this.visible=false;return}
    this.visible=true
    if(!this.grid){
      if(s.time>.85)this.count.textContent=''
      if(s.time<r.toastUntil&&r.passed){
        this.showOvertake(r.passed.name,r.passed.car,r.place)
      }else{
        this.card.hidden=true
      }
    }
    const cam=g.camera,eye=cam.position
    cam.updateMatrixWorld()
    const width=g.canvas.clientWidth,height=g.canvas.clientHeight
    if(!width||!height)return
    const bottom=height-(height<=590?136:165)
    const cardTop=bottom-102
    const traffic=s.traffic
    let count=0
    // Pass 1: project candidates (only 4 closest ahead/nearby survive).
    for(let i=0;i<this.labels.length;i++){
      const el=this.labels[i],t=traffic[i]
      const car=t&&g.trafficPool.get(t)
      if(this.grid||!t||!t.active||!car){el.hidden=true;continue}
      const dist=eye.distanceTo(car.position)
      if(t.wrecked||dist>160||t.d<s.d-38){el.hidden=true;continue}
      const v=this.point
      v.set(0,car.roofHeight+.75,0).applyMatrix4(car.shell.matrixWorld)
      const hijack=s.race?.combat?.[1]===t.packSlot&&!!t.packSlot
      const steps=hijack?0:Math.ceil(dist/7)
      let show=true
      for(let j=1;j<steps;j++){
        const u=j/steps
        const center=roadPoint(s.d+(t.d-s.d)*u,0,0,this.sample)
        const x=eye.x+(v.x-eye.x)*u-center.x,z=eye.z+(v.z-eye.z)*u-center.z
        if(center.y>eye.y+(v.y-eye.y)*u||x*x+z*z>121){show=false;break}
      }
      if(show){
        v.project(cam)
        show=Math.abs(v.x)<1&&Math.abs(v.y)<1&&Math.abs(v.z)<1
      }
      if(show&&!hijack){
        // Suppress a distant tag when another car fills the same sightline.
        for(let j=0;j<traffic.length;j++){
          const other=g.trafficPool.get(traffic[j])
          if(!other||other===car||eye.distanceToSquared(other.position)>=dist*dist)continue
          const q=this.sample.copy(other.position)
          q.y+=1.12;q.project(cam)
          if(Math.abs(q.z)<1&&Math.abs(q.x-v.x)<1.1/Math.max(4,eye.distanceTo(other.position))&&
            Math.abs(q.y-v.y)<1.7/Math.max(4,eye.distanceTo(other.position))){show=false;break}
        }
      }
      if(!show){el.hidden=true;continue}
      const x=(1+v.x)*width*.5,y=(1-v.y)*height*.5
      if(y<26||y>=bottom||x<52||x>width-52||x<284&&y<height-162||x>width-205&&y<210||(!this.card.hidden&&y>=cardTop&&x>width-410)){
        el.hidden=true;continue
      }
      this._sx[count]=x
      this._sy[count]=y
      this._sd[count]=hijack?0:dist
      this._order[count]=i
      let rank=t.place
      if(!rank&&r.order)for(let m=0;m<r.order.length;m++){
        const row=r.order[m]
        if(row.car===t){rank=row.place;break}
      }
      this._rank[count]=rank||1
      count++
    }
    // Keep only the 4 closest cars ahead/nearby (insertion sort, no alloc).
    count=Math.min(count,16)
    for(let i=1;i<count;i++){
      const di=this._sd[i],oi=this._order[i],xi=this._sx[i],yi=this._sy[i],ri=this._rank[i]
      let j=i-1
      while(j>=0&&this._sd[j]>di){
        this._sd[j+1]=this._sd[j];this._order[j+1]=this._order[j]
        this._sx[j+1]=this._sx[j];this._sy[j+1]=this._sy[j];this._rank[j+1]=this._rank[j]
        j--
      }
      this._sd[j+1]=di;this._order[j+1]=oi;this._sx[j+1]=xi;this._sy[j+1]=yi;this._rank[j+1]=ri
    }
    // Keep roof anchors exact. Occluded labels yield to the nearer driver.
    let shown=0
    for(let k=0;k<count;k++){
      const x=this._sx[k],y=this._sy[k]
      const rival=traffic[this._order[k]]
      const half=this._halfWidth[k]=rival.mutation||rival.bomb?85:this._sd[k]===0?65:54
      let skip=shown>=4
      for(let j=0;j<k&&!skip;j++){
        if(this._sy[j]>0&&Math.abs(x-this._sx[j])<half+this._halfWidth[j]+3&&Math.abs(y-this._sy[j])<26)skip=true
      }
      if(skip){this.labels[this._order[k]].hidden=true;this._sy[k]=-1;continue}
      shown++
      const idx=this._order[k],el=this.labels[idx],t=traffic[idx]
      const badge=t.bomb?5:s.race?.combat?.[1]===t.packSlot&&t.packSlot?4:t.mutation||0
      if(el._badge!==badge){
        el._badge=badge
        el.classList.toggle('rr-hijack',badge===4)
        el.lastChild.textContent=badge===4?'[E] HIJACK':badge===5?'ROLLING BOMB':(badge===1?'⬡ MIRROR · ':badge===2?'⚡ JUGGERNAUT · ':badge===3?'LOCKED · ':'')+t.name
      }
      el.hidden=this._sy[k]<24
      el.classList.toggle('wrecked',!!t.wrecked)
      const pos=this._rank[k]
      if(el.rank!==pos){el.rank=pos;el.firstChild.textContent=pos}
      const op=Math.min(1,(160-this._sd[k])/28)
      if(el._op!==op){el._op=op;el.style.opacity=op}
      const tf='translate3d('+this._sx[k].toFixed(1)+'px,'+this._sy[k].toFixed(1)+'px,0) translate(-50%,-100%) scale('+Math.max(.68,1-this._sd[k]*.002).toFixed(2)+')'
      if(el._tf!==tf){el._tf=tf;el.style.transform=tf}
    }
  }
  finish(){
    this.app.audio.results(true)
    const s=this.app.state,r=s.race
    this.clear()
    const panel=this.dialog.querySelector('section')
    this.form.hidden=true;panel.hidden=false
    panel.innerHTML='<small>CLASSIFIED</small><h2>P'+r.place+' / '+r.total+'</h2><p>Total time <b>'+clock(s.runTime)+'</b></p><p>Best sector <b>'+clock(Math.min(...s.sectorTimes))+'</b></p><p>Gap to winner <b>+'+r.leaderGapTime.toFixed(3)+' s</b></p>'+(s.takedowns?'<p>Takedowns <b>'+s.takedowns+'</b></p>':'')+'<button>RACE AGAIN ›</button><button>CHANGE EVENT</button>'
    panel.firstElementChild.nextElementSibling.setAttribute('aria-live','polite')
    const [again,change]=panel.querySelectorAll('button')
    again.onclick=()=>this.start()
    change.onclick=()=>{panel.hidden=true;this.form.hidden=false}
    this.dialog.showModal()
  }
}
