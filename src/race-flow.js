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
    this.labels=Array.from({length:16},(_,i)=>{
      const el=element('div',this.layer,'rr-label')
      el.hidden=true
      const flag=colours[i%4].split(',')
      const stripes=flag.map((c,j)=>c+' '+j*33.333+'% '+(j+1)*33.334+'%').join(',')
      el.innerHTML='<b></b><i style="background:linear-gradient('+(i%4===2?180:90)+'deg,'+stripes+')"></i><span></span>'
      return el
    })
    const dialog=this.dialog=element('dialog',document.body,'rr-menu')
    dialog.innerHTML='<small>LAGO DI SERA &nbsp; / &nbsp; 4 KM RACE</small><h1>Racing Royale Auto</h1><form><label>Event<select name="event"><option value="race">Point-to-Point Race</option><option value="drive">Free Drive</option><option value="trial">Time Trial</option></select></label><label>Garage<select name="car"></select></label><label>Rivals<select name="bots"><option>6</option><option selected>10</option><option>12</option></select></label><button>START RACE ›</button></form><section hidden></section>'
    const form=this.form=dialog.querySelector('form')
    const {car,bots}=form.elements
    for(const [i,c] of lineup.entries())car.add(new Option(c.name+'  /  '+c.power+' hp',i))
    car.value=app.state.carId
    form.onchange=()=>{
      const mode=form.elements.event.value
      bots.disabled=mode!=='race'
      form.querySelector('button').textContent=mode==='race'?'START RACE ›':mode==='drive'?'DRIVE ›':'START TRIAL ›'
    }
    form.onsubmit=e=>{e.preventDefault();this.start()}
    dialog.oncancel=e=>e.preventDefault()
    dialog.showModal()
  }
  async start(){
    const a=this.app,s=a.state,f=this.form.elements
    if(this.busy)return
    this.busy=true
    try{
      a.audio.start()
      if(s.finished)s.started=false
      await a.select(+f.car.value)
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
        this.card.textContent=s.car.name+'   /   '+s.car.type+'   ·   '+s.car.power+' hp'
        this.card.hidden=false
        for(let i=0;i<s.traffic.length;i++)this.labels[i].lastChild.textContent=s.traffic[i].name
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
      this.card.hidden=!(s.time<r.toastUntil)
      if(!this.card.hidden)this.card.textContent='OVERTAKE   /   '+r.passed.name+'   ·   '+r.passed.car.name
    }
    const cam=g.camera,eye=cam.position
    for(let i=0;i<this.labels.length;i++){
      const t=s.traffic[i],el=this.labels[i],car=t&&g.trafficPool.get(t)
      const dist=car?eye.distanceTo(car.position):Infinity
      let show=dist<180&&!this.grid
      const v=this.point
      if(show){
        v.copy(car.position);v.y+=2.05
        const steps=Math.ceil(dist/7)
        for(let j=1;j<steps;j++){
          const u=j/steps
          const center=roadPoint(s.d+(t.d-s.d)*u,0,0,this.sample)
          const x=eye.x+(v.x-eye.x)*u-center.x,z=eye.z+(v.z-eye.z)*u-center.z
          if(center.y>eye.y+(v.y-eye.y)*u||x*x+z*z>121){show=false;break}
        }
        v.project(cam)
        show=show&&Math.abs(v.x)<1&&Math.abs(v.y)<1&&Math.abs(v.z)<1
      }
      el.hidden=!show
      if(!show)continue
      // Suppress a distant tag when another car fills the same sightline.
      for(let j=0;j<s.traffic.length;j++){
        const other=g.trafficPool.get(s.traffic[j])
        if(!other||other===car||eye.distanceToSquared(other.position)>=dist*dist)continue
        const q=this.sample.copy(other.position)
        q.y+=1.12
        q.project(cam)
        if(Math.abs(q.z)<1&&Math.abs(q.x-v.x)<1.1/Math.max(4,eye.distanceTo(other.position))&&
          Math.abs(q.y-v.y)<1.7/Math.max(4,eye.distanceTo(other.position))){
          el.hidden=true
          break
        }
      }
      if(el.hidden)continue
      const pos=t.place||r.order.find(row=>row.car===t)?.place
      if(el.rank!==pos){el.rank=pos;el.firstChild.textContent=pos}
      el.style.opacity=Math.min(1,(180-dist)/45)
      el.style.transform='translate('+((1+v.x)*innerWidth*.5)+'px,'+((1-v.y)*innerHeight*.5)+'px) translate(-50%,-100%) scale('+Math.max(.68,1-dist*.002)+')'
    }
  }
  finish(){
    const s=this.app.state,r=s.race
    this.clear()
    const panel=this.dialog.querySelector('section')
    this.form.hidden=true;panel.hidden=false
    panel.innerHTML='<small>CLASSIFIED</small><h2>P'+r.place+' / '+r.total+'</h2><p>Total time <b>'+clock(s.runTime)+'</b></p><p>Best sector <b>'+clock(Math.min(...s.sectorTimes))+'</b></p><p>Gap to winner <b>+'+r.leaderGapTime.toFixed(3)+' s</b></p><button>RACE AGAIN ›</button><button>CHANGE EVENT</button>'
    panel.firstElementChild.nextElementSibling.setAttribute('aria-live','polite')
    const [again,change]=panel.querySelectorAll('button')
    again.onclick=()=>this.start()
    change.onclick=()=>{panel.hidden=true;this.form.hidden=false}
    this.dialog.showModal()
  }
}
