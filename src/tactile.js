import {clamp} from './route.js'
const patterns={wall:15,slip:[8,22,8,22],curb:[5,16,5],rail:34,shift:[16,28,24],shot:[58,18,24]}

export class Tactile {
  constructor(app,canvas){
    this.app=app
    this.canvas=canvas
    this.dx=this.steer=this.tilt=this.next=this.shot=this.gear=0
    this.pressure=true
    this.gyro=this.mouse=this.hand=this.fire=this.armed=false
    this.reset()
    this.onTilt=e=>{
      const angle=screen.orientation?.angle??window.orientation??0
      const raw=angle%180?e.beta:e.gamma
      if(raw==null)return
      const value=raw*(angle===270||angle===-90||angle===180?-1:1)
      this.zero??=value
      this.tilt=clamp((value-this.zero)/27,-1,1)
    }
    document.addEventListener('pointerlockchange',()=>{
      this.mouse=document.pointerLockElement===canvas
      this.reset()
      if(!this.mouse&&this.restore!=null){
        app.state.manual=this.restore
        app.state.request=0
        this.restore=null
      }
    })
    document.addEventListener('pointerlockerror',()=>app.hud.toast('Mouse lock unavailable',2))
    addEventListener('mousemove',e=>{if(this.mouse)this.dx+=e.movementX})
    const button=e=>{
      if(!this.mouse)return
      e.preventDefault()
      const down=e.type==='mousedown'
      if(e.button===0)this.gas=down
      if(e.button===2)this.brake=down
      if(app.state.race?.combat&&(e.button===3||e.button===4)){
        if(down)app.state.combatKeys|=e.button===3?8:1
        if(e.button===3)this.fire=down
      }
    }
    addEventListener('mousedown',button)
    addEventListener('mouseup',button)
    addEventListener('contextmenu',e=>{if(this.mouse)e.preventDefault()})
    addEventListener('wheel',e=>{
      if(!this.mouse||!e.deltaY)return
      e.preventDefault()
      const s=app.state
      this.restore??=s.manual
      s.manual=true
      s.paddle(e.deltaY<0?1:-1)
    },{passive:false})
    for(const type of ['touchstart','touchmove','touchend','touchcancel'])
      addEventListener(type,e=>this.touch(e),{passive:true})
    addEventListener('pointerdown',e=>{
      const el=e.target.closest?.('[data-rig]')
      if(!el||!this.active())return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      if(el.dataset.rig==='lever'){
        this.lever=e.pointerId;this.y=e.clientY;this.hand=e.pointerType==='mouse'
      }else if(app.state.race?.combat){
        this.trigger=e.pointerId
        this.armed=true
        app.state.combatKeys|=10
        app.audio.latch()
      }
    })
    addEventListener('pointermove',e=>{
      if(this.lever===e.pointerId&&e.clientY-this.y>9)this.hand=true
    })
    const release=e=>{
      if(e.pointerId===this.lever){this.hand=false;this.lever=null}
      if(e.pointerId===this.trigger){this.armed=false;this.trigger=null}
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])addEventListener(event,release)
  }
  active(){
    const a=this.app
    return a.ready&&!a.menu.page&&!a.flow?.dialog.open&&!a.flow?.grid&&!a.state.finished
  }
  reset(){
    this.gas=this.brake=this.hand=this.fire=this.armed=this.detent=this.ratchet=false
    this.trigger=this.lever=this.finger=null
    this.dx=this.steer=this.level=this.tilt=0
    this.zero=null
  }
  lock(){
    if(this.mouse)return document.exitPointerLock()
    if(!this.active()||!this.canvas.requestPointerLock)return
    this.canvas.requestPointerLock()?.catch(()=>this.app.hud.toast('Mouse lock unavailable',2))
  }
  async orient(box){
    removeEventListener('deviceorientation',this.onTilt)
    this.gyro=false;this.tilt=0;this.zero=null
    if(!box.checked)return
    try{
      if(!window.DeviceOrientationEvent)throw Error()
      if(DeviceOrientationEvent.requestPermission&&await DeviceOrientationEvent.requestPermission()!=='granted')throw Error()
      if(!box.checked)return
      this.gyro=true
      addEventListener('deviceorientation',this.onTilt)
    }catch{box.checked=false;box.parentElement.lastChild.textContent='Gyro unavailable'}
  }
  pulse(name){
    if(!navigator.vibrate||!this.mobile||!this.haptics||document.hidden)return
    const now=performance.now()
    if(now<this.next&&name!=='shot'&&name!=='wall'&&name!=='shift')return
    this.next=now+(name==='shot'?140:name==='curb'?48:80)
    navigator.vibrate(patterns[name])
  }
  touch(e){
    if(!this.active())return
    this.mobile=true
    for(const t of e.changedTouches){
      const area=(t.radiusX||0)*(t.radiusY||0)
      if(e.type==='touchstart'&&this.finger==null&&t.target.closest?.('[data-hold="throttle"]')){
        this.finger=t.identifier;this.area=area;this.origin=t.clientY
      }
      if(t.identifier!==this.finger)continue
      if(e.type==='touchend'||e.type==='touchcancel'){
        this.finger=null;this.detent=false;continue
      }
      const force=this.area?area/this.area-1:0
      this.level=clamp(.35+Math.max(force*.85,(this.origin-t.clientY)/100),.25,1)
      if(this.pressure&&this.level>.85&&!this.detent){
        this.detent=true;this.pulse('wall');this.app.audio.latch()
      }
      if(this.level<.76)this.detent=false
    }
  }
  read(v){
    const s=this.app.state
    if(!this.active())return
    if(this.pressure&&this.finger!=null&&v.throttle&&!this.app.input.keys.has('KeyW')&&!this.app.input.keys.has('ArrowUp'))v.throttle=this.level
    if(this.mouse){
      v.throttle=this.gas?1:v.throttle
      v.brake=this.brake?1:v.brake
      const now=performance.now(),dt=(now-(this.last??now))/1000
      this.last=now
      const fn=this.app.engine?.wasm?.mouse_steer
      this.steer=fn?fn(this.steer,this.dx,s.frontSlip||0,s.rearSlip||0,dt):clamp(this.steer*Math.exp(-2*dt)+this.dx*.005,-1,1)
      this.dx=0;v.turn+=this.steer
    }else if(this.gyro)v.turn+=this.tilt
    if(this.hand)v.hand=1
    if(v.hand&&!this.ratchet)this.app.audio.latch()
    this.ratchet=!!v.hand
    if(s.race?.combat){
      if(this.armed||this.detent&&v.throttle>.76)s.combatHeld|=2
      if(this.fire)s.combatHeld|=8
    }
    s.safety=!!s.race?.combat&&!!(s.combatHeld&10||s.combatKeys&10)
    s.horizon=this.gyro&&!this.mouse?this.tilt*.065:0
  }
  sample(s){
    const shot=s.race?.combat?.[47]||0
    const shift=this.gear>0&&s.gear>this.gear&&s.time>=this.time&&s.carId===this.car
    if(shift){
      this.app.audio.thump()
      s.shiftKick=true
    }
    if(shot>this.shot)this.pulse('shot')
    else if(shift)this.pulse('shift')
    else if(s.time<s.railUntil&&s.scrape>.16)this.pulse('rail')
    else if(s.tireBuzz>.55||s.abs>.15)this.pulse('slip')
    else if(s.curb)this.pulse('curb')
    this.gear=s.gear;this.shot=shot;this.time=s.time;this.car=s.carId
  }
}
