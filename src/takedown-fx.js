// Pooled takedown VFX: impact sparks, thick dark engine smoke, brief fire
// glow and 8-12 tumbling car-coloured debris shards. All geometry lives in
// fixed InstancedMeshes; every particle state object is preallocated so a
// takedown causes zero per-frame GC allocations.
import * as T from 'three'
import {roadPoint, heading} from './route.js'
import {paint,colours} from './motor.js'

const SPARKS=64, SMOKE=48, DEBRIS=36, FIRE=6, EMITTERS=16
const ZERO=new T.Matrix4().makeScale(0,0,0)

export class TakedownFX{
  constructor(scene){
    this.group=new T.Group()
    this.group.name='Takedown FX'
    scene.add(this.group)
    this._m=new T.Matrix4()
    this._v=new T.Vector3()
    this._s=new T.Vector3()
    this._q=new T.Quaternion()
    this._e=new T.Euler()
    this._c=new T.Color()
    this._c2=new T.Color()
    this._p=new T.Vector3()
    this.palette=colours.map((_,i)=>paint(i))
    this._seed=0x51a7c0de
    this._smokeSeed=undefined
    this._active=0
    this._tick=0

    const make=(geo,mat,count,order)=>{
      const mesh=new T.InstancedMesh(geo,mat,count)
      mesh.frustumCulled=false
      mesh.layers.set(13) // main camera only; skipped by mirror/cube/shadow passes
      mesh.renderOrder=order
      mesh.visible=false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      for(let i=0;i<count;i++)mesh.setMatrixAt(i,ZERO)
      mesh.instanceMatrix.needsUpdate=true
      this.group.add(mesh)
      return mesh
    }

    // Sparks: tiny additive embers.
    this.sparkMesh=make(
      new T.BoxGeometry(.038,.038,.26),
      new T.MeshBasicMaterial({color:0xffcf7a,transparent:true,opacity:.96,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false}),
      SPARKS,10
    )
    this.sparks=Array.from({length:SPARKS},()=>({
      active:false,life:0,max:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,size:1,rx:0,ry:0,rz:0,dx:0,dy:0,dz:0
    }))

    // Smoke: low-poly dark puffs with per-instance tint/scale growth.
    this.smokeMesh=make(
      new T.IcosahedronGeometry(.55,1),
      new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.62,depthWrite:false,toneMapped:false}),
      SMOKE,9
    )
    this.smokeMesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(SMOKE*3).fill(1),3)
    this.smokeMesh.instanceColor.setUsage(T.DynamicDrawUsage)
    this.smoke=Array.from({length:SMOKE},()=>({
      active:false,life:0,max:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,size:.8,grow:2.2,dark:.05,vr:0
    }))

    // Debris: chunky car-coloured shards that bounce and tumble.
    this.debrisMesh=make(
      new T.BoxGeometry(.18,.07,.28),
      new T.MeshBasicMaterial({color:0xffffff,toneMapped:false}),
      DEBRIS,11
    )
    this.debrisMesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(DEBRIS*3).fill(1),3)
    this.debrisMesh.instanceColor.setUsage(T.DynamicDrawUsage)
    this.debris=Array.from({length:DEBRIS},()=>({
      active:false,life:0,max:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,gy:0,size:1,rx:0,ry:0,rz:0,dx:0,dy:0,dz:0
    }))

    // Brief additive fire glow.
    this.fireMesh=make(
      new T.IcosahedronGeometry(.34,0),
      new T.MeshBasicMaterial({color:0xff8a2a,transparent:true,opacity:.86,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false}),
      FIRE,12
    )
    this.fireMesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(FIRE*3).fill(1),3)
    this.fireMesh.instanceColor.setUsage(T.DynamicDrawUsage)
    this.fire=Array.from({length:FIRE},()=>({
      active:false,life:0,max:0,x:0,y:0,z:0,size:1
    }))

    this.emitters=Array.from({length:EMITTERS},()=>({active:false,bot:null,timer:0}))
  }

  rand(){
    let x=this._seed|0
    x=x+0x6d2b79f5|0
    let t=Math.imul(x^x>>>15,1|x)
    t=t^t>>>7
    t=Math.imul(t,61|t)^t
    this._seed=x
    return ((t^t>>>14)>>>0)/4294967296
  }

  reset(){
    for(const list of [this.sparks,this.smoke,this.debris,this.fire]){
      for(const e of list)e.active=false
      for(let i=0;i<list.length;i++){
        const mesh=list===this.sparks?this.sparkMesh:list===this.smoke?this.smokeMesh:list===this.debris?this.debrisMesh:this.fireMesh
        mesh.setMatrixAt(i,ZERO)
      }
    }
    for(const mesh of [this.sparkMesh,this.smokeMesh,this.debrisMesh,this.fireMesh]){
      mesh.visible=false
      mesh.instanceMatrix.needsUpdate=true
    }
    for(const e of this.emitters)e.active=false
  }

  addEmitter(bot){
    if(!bot)return
    for(const e of this.emitters)if(e.active&&e.bot===bot)return
    for(const e of this.emitters)if(!e.active){e.active=true;e.bot=bot;e.timer=0;return}
    this.emitters[0].bot=bot;this.emitters[0].active=true;this.emitters[0].timer=0
  }

  spawnSpark(x,y,z,vx,vy,vz,life,size){
    let slot=null
    for(const e of this.sparks)if(!e.active){slot=e;break}
    if(!slot)return
    slot.active=true;slot.life=slot.max=life;slot.x=x;slot.y=y;slot.z=z
    slot.vx=vx;slot.vy=vy;slot.vz=vz;slot.size=size
    slot.rx=this.rand()*6;slot.ry=this.rand()*6;slot.rz=this.rand()*6
    slot.dx=(this.rand()-.5)*16;slot.dy=(this.rand()-.5)*16;slot.dz=(this.rand()-.5)*16
  }

  spawnSmoke(x,y,z,vx,vy,vz,size,life,dark){
    let slot=null
    for(const e of this.smoke)if(!e.active){slot=e;break}
    if(!slot)return
    slot.active=true;slot.life=slot.max=life;slot.x=x;slot.y=y;slot.z=z
    slot.vx=vx;slot.vy=vy;slot.vz=vz;slot.size=size;slot.grow=1.4+this.rand()*1.9;slot.dark=dark
    this._c.setRGB(.055+dark*.05,.058+dark*.05,.065+dark*.06)
    this.smokeMesh.setColorAt(this.smoke.indexOf(slot),this._c)
    this.smokeMesh.instanceColor.needsUpdate=true
  }

  spawnFire(x,y,z,size,life){
    let slot=null
    for(const e of this.fire)if(!e.active){slot=e;break}
    if(!slot)return
    slot.active=true;slot.life=slot.max=life;slot.x=x;slot.y=y;slot.z=z;slot.size=size
    this._c.setRGB(1,.52+this.rand()*.2,.14)
    this.fireMesh.setColorAt(this.fire.indexOf(slot),this._c)
    this.fireMesh.instanceColor.needsUpdate=true
  }

  spawnDebris(x,y,z,gy,vx,vy,vz,base,size){
    let slot=null;let idx=-1
    for(let i=0;i<this.debris.length;i++)if(!this.debris[i].active){slot=this.debris[i];idx=i;break}
    if(!slot)return
    slot.active=true;slot.life=slot.max=1.7+this.rand()*1.1;slot.x=x;slot.y=y;slot.z=z;slot.gy=gy
    slot.vx=vx;slot.vy=vy;slot.vz=vz;slot.size=size
    slot.rx=this.rand()*6;slot.ry=this.rand()*6;slot.rz=this.rand()*6
    slot.dx=(this.rand()-.5)*13;slot.dy=(this.rand()-.5)*11;slot.dz=(this.rand()-.5)*13
    this._c.copy(base).offsetHSL(0,-.03,(this.rand()-.5)*.17)
    this.debrisMesh.setColorAt(idx,this._c)
    this.debrisMesh.instanceColor.needsUpdate=true
  }

  // Triggered once when a bot transitions to WRECKED.
  burst(d,l,yaw,tint,speed=0,bot=null){
    const a=heading(d)+yaw
    const fx=Math.sin(a),fz=-Math.cos(a),rx=Math.cos(a),rz=Math.sin(a)
    const base=this.palette[tint]||this.palette[0]
    const cy=roadPoint(d,l,0,this._p).y
    const groundY=cy
    const px=roadPoint(d,l,.68,this._p).x,py=this._p.y,pz=this._p.z
    // 10 tumbling car-coloured debris/bumper shards.
    const count=10
    for(let i=0;i<count;i++){
      const side=this.rand()<.5?-1:1
      const lateral=side*(.55+this.rand()*1.1)
      const back=-(1.1+this.rand()*3.8)-Math.min(4,speed*.07)*this.rand()
      const up=1.7+this.rand()*3.6
      this.spawnDebris(
        px+rx*lateral+fx*(this.rand()-.5)*1.8,
        Math.max(groundY+.12,py-.25+this.rand()*.55),
        pz+rz*lateral+fz*(this.rand()-.5)*1.8,
        groundY,
        fx*back+rx*side*(1.1+this.rand()*3.4),
        up,
        fz*back+rz*side*(1.1+this.rand()*3.4),
        base,.75+this.rand()*.75
      )
    }
    // 24 bright impact sparks fanning out from the collision side.
    for(let i=0;i<24;i++){
      const side=this.rand()<.5?-1:1
      const lat=side*(.45+this.rand()*.9)
      const sp=2.0+this.rand()*6.5
      this.spawnSpark(
        px+rx*lat+fx*(this.rand()-.5)*1.9,
        Math.max(groundY+.08,py-.35+this.rand()*.65),
        pz+rz*lat+fz*(this.rand()-.5)*1.9,
        fx*(-1.2-this.rand()*3.5)+rx*side*sp+fx*Math.min(6,speed*.08)*(this.rand()-.5),
        1.4+this.rand()*4.8,
        fz*(-1.2-this.rand()*3.5)+rz*side*sp+fz*Math.min(6,speed*.08)*(this.rand()-.5),
        .28+this.rand()*.42,.75+this.rand()*.9
      )
    }
    // Thick dark smoke burst + brief fire glow.
    for(let i=0;i<9;i++){
      this.spawnSmoke(
        px+fx*(this.rand()-.5)*2.4+rx*(this.rand()-.5)*1.6,
        py-.18+this.rand()*.7,
        pz+fz*(this.rand()-.5)*2.4+rz*(this.rand()-.5)*1.6,
        rx*(this.rand()-.5)*1.5+fx*(.4+this.rand()*1.2),
        .8+this.rand()*1.3,
        rz*(this.rand()-.5)*1.5+fz*(.4+this.rand()*1.2),
        .75+this.rand()*.7,1.3+this.rand()*1.3,this.rand()*.7
      )
    }
    for(let i=0;i<3;i++){
      this.spawnFire(px+fx*(this.rand()-.5)*1.5+rx*(this.rand()-.5)*1.1,py-.05+this.rand()*.5,
        pz+fz*(this.rand()-.5)*1.5+rz*(this.rand()-.5)*1.1,.8+this.rand()*.8,.22+this.rand()*.18)
    }
    this.addEmitter(bot)
  }

  emitSmoke(pos,dark=0){
    const side=this.rand()<.5?-1:1
    this.spawnSmoke(
      pos.x+(this.rand()-.5)*.75,pos.y+.35+this.rand()*.45,pos.z+(this.rand()-.5)*.75,
      side*.25+ (this.rand()-.5)*.35, .75+this.rand()*.85, (this.rand()-.5)*.55,
      .55+this.rand()*.38,1.15+this.rand()*1.15,dark+this.rand()*.25
    )
  }

  update(dt,trafficPool){
    const step=Math.min(.05,dt)
    let anySpark=false,anySmoke=false,anyDebris=false,anyFire=false
    // Sparks
    for(let i=0;i<this.sparks.length;i++){
      const e=this.sparks[i]
      if(!e.active)continue
      e.life-=step
      if(e.life<=0){e.active=false;this.sparkMesh.setMatrixAt(i,ZERO);continue}
      anySpark=true
      e.vy-=10.5*step
      e.x+=e.vx*step;e.y+=e.vy*step;e.z+=e.vz*step
      e.rx+=e.dx*step;e.ry+=e.dy*step;e.rz+=e.dz*step
      const k=Math.max(.05,e.life/e.max)
      this._e.set(e.rx,e.ry,e.rz,'XYZ');this._q.setFromEuler(this._e)
      this._v.set(e.x,e.y,e.z);this._s.set(e.size*k,e.size*k,e.size*(.6+k*.9))
      this._m.compose(this._v,this._q,this._s)
      this.sparkMesh.setMatrixAt(i,this._m)
    }
    // Smoke
    for(let i=0;i<this.smoke.length;i++){
      const e=this.smoke[i]
      if(!e.active)continue
      e.life-=step
      if(e.life<=0){e.active=false;this.smokeMesh.setMatrixAt(i,ZERO);continue}
      anySmoke=true
      e.x+=e.vx*step;e.y+=e.vy*step;e.z+=e.vz*step
      const t=1-e.life/e.max
      const scale=e.size*(1+t*e.grow)*(t>.82?(1-(t-.82)/.18):1)
      this._v.set(e.x,e.y,e.z);this._s.set(scale,scale*.86,scale)
      this._q.identity()
      this._m.compose(this._v,this._q,this._s)
      this.smokeMesh.setMatrixAt(i,this._m)
    }
    // Debris
    for(let i=0;i<this.debris.length;i++){
      const e=this.debris[i]
      if(!e.active)continue
      e.life-=step
      if(e.life<=0){e.active=false;this.debrisMesh.setMatrixAt(i,ZERO);continue}
      anyDebris=true
      e.vy-=15.5*step
      e.x+=e.vx*step;e.y+=e.vy*step;e.z+=e.vz*step
      if(e.y<e.gy+.055){
        e.y=e.gy+.055
        if(e.vy<0)e.vy=-e.vy*.32
        e.vx*=.72;e.vz*=.72
        e.dx*=.55;e.dy*=.6;e.dz*=.55
        if(Math.abs(e.vy)<.35)e.vy=0
      }
      e.rx+=e.dx*step;e.ry+=e.dy*step;e.rz+=e.dz*step
      const fade=Math.min(1,e.life/.25)
      const sc=e.size*fade
      this._e.set(e.rx,e.ry,e.rz,'XYZ');this._q.setFromEuler(this._e)
      this._v.set(e.x,e.y,e.z);this._s.set(sc,sc*.7,sc)
      this._m.compose(this._v,this._q,this._s)
      this.debrisMesh.setMatrixAt(i,this._m)
    }
    // Fire glow
    for(let i=0;i<this.fire.length;i++){
      const e=this.fire[i]
      if(!e.active)continue
      e.life-=step
      if(e.life<=0){e.active=false;this.fireMesh.setMatrixAt(i,ZERO);continue}
      anyFire=true
      const t=1-e.life/e.max
      const scale=e.size*(0.55+t*1.25)*(t>.65?(1-(t-.65)/.35):1)
      this._v.set(e.x,e.y+.18*t,e.z);this._s.set(scale,scale*1.15,scale);this._q.identity()
      this._m.compose(this._v,this._q,this._s)
      this.fireMesh.setMatrixAt(i,this._m)
    }
    // Continuous engine smoke from visible wrecked cars.
    this._tick+=step
    for(const em of this.emitters){
      if(!em.active)continue
      const bot=em.bot
      if(!bot||(!bot.wrecked&&!bot.bomb)){em.active=false;em.bot=null;continue}
      const car=trafficPool?.get(bot)
      if(!car)continue
      em.timer-=step
      if(em.timer<=0){
        em.timer=bot.wreckTime<2.2?.065:.10+this.rand()*.05
        this.emitSmoke(car.position,.15+this.rand()*.35)
        if(this.rand()<.34)this.spawnSpark(
          car.position.x+(this.rand()-.5)*1.5,car.position.y+.05,car.position.z+(this.rand()-.5)*1.5,
          (this.rand()-.5)*3.2,.5+this.rand()*2.1,(this.rand()-.5)*3.2,.2+this.rand()*.25,.55
        )
        if(bot.wreckTime<1.1&&this.rand()<.48)this.spawnFire(
          car.position.x+(this.rand()-.5)*1.1,car.position.y+.15,car.position.z+(this.rand()-.5)*1.1,
          .55+this.rand()*.55,.18+this.rand()*.12
        )
        if(em.timer<0)em.timer=.08
      }
    }
    this.sparkMesh.visible=anySpark
    this.smokeMesh.visible=anySmoke
    this.debrisMesh.visible=anyDebris
    this.fireMesh.visible=anyFire
    if(anySpark)this.sparkMesh.instanceMatrix.needsUpdate=true
    if(anySmoke)this.smokeMesh.instanceMatrix.needsUpdate=true
    if(anyDebris)this.debrisMesh.instanceMatrix.needsUpdate=true
    if(anyFire)this.fireMesh.instanceMatrix.needsUpdate=true
  }
}
