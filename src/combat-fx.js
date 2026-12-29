import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import * as T from 'three'
import {roadPoint,heading} from './route.js'

// Main camera only. Geometry, colours and transforms are reused across restarts.
export class CombatFX {
  constructor(scene){
    const root=this.root=new T.Group()
    scene.add(root)
    this.obj=new T.Object3D()
    this.color=new T.Color()
    this.a=new T.Vector3()
    this.b=new T.Vector3()
    const pool=(geo,n)=>{
      const m=new T.InstancedMesh(geo,new T.MeshBasicMaterial({
        transparent:true,opacity:.84,depthWrite:false,blending:T.AdditiveBlending
      }),n)
      m.instanceMatrix.setUsage(T.DynamicDrawUsage)
      m.setColorAt(0,this.color)
      m.instanceColor.setUsage(T.DynamicDrawUsage)
      m.count=0;m.frustumCulled=false
      root.add(m)
      return m
    }
    this.box=pool(new T.BoxGeometry(),192)
    this.mount=new T.Matrix4()
    this.shell=pool(new T.SphereGeometry(1,16,10),17)
    // Tile a pair of interlocking hexagons across the shield surface.
    const tile=document.createElement('canvas')
    tile.width=96;tile.height=56
    const ink=tile.getContext('2d')
    ink.strokeStyle='#fff';ink.lineWidth=3
    for(let x=0;x<=96;x+=48)for(let y=x===48?28:0;y<=56;y+=56){
      ink.beginPath()
      for(let i=0;i<6;i++)ink.lineTo(x+32*Math.cos(i*Math.PI/3),y+32*Math.sin(i*Math.PI/3))
      ink.closePath();ink.stroke()
    }
    const hex=new T.CanvasTexture(tile)
    hex.wrapS=hex.wrapT=T.RepeatWrapping
    hex.repeat.set(6,9)
    this.shell.material.map=hex
    this.ball=pool(new T.SphereGeometry(1,12,8),8)
    this.ring=pool(new T.TorusGeometry(1,.025,5,48).rotateX(Math.PI/2),2)
    const bolt=new T.BufferGeometry()
    this.path=new T.BufferAttribute(new Float32Array(66*3),3).setUsage(T.DynamicDrawUsage)
    bolt.setAttribute('position',this.path)
    const faces=[]
    for(let j=0;j<64;j+=2)faces.push(j,j+1,j+2,j+1,j+3,j+2)
    bolt.setIndex(faces)
    this.arc=new T.Mesh(bolt,new T.MeshBasicMaterial({color:0x28cdff,side:T.DoubleSide,
      depthTest:false,depthWrite:false,transparent:true,toneMapped:false}))
    this.arc.renderOrder=100
    this.arc.frustumCulled=false
    root.add(this.arc)
    const canvas=document.createElement('canvas')
    canvas.width=1024;canvas.height=96
    const ctx=canvas.getContext('2d')
    ctx.font='bold 54px Arial';ctx.textAlign='center'
    for(let i=0;i<2;i++){
      ctx.fillStyle='#071222';ctx.fillRect(i*512,0,512,96)
      ctx.fillStyle=i?'#ffbd50':'#52ffab'
      ctx.fillText(i?'BLOOD WAGER':'SAFE LINE',i*512+256,68)
    }
    const map=new T.CanvasTexture(canvas)
    map.colorSpace=T.SRGBColorSpace
    this.sign=new T.Mesh(new T.PlaneGeometry(9,.84),new T.MeshBasicMaterial({map}))
    root.add(this.sign)
    const label=canvas.cloneNode()
    const pen=label.getContext('2d')
    pen.fillStyle='#072947';pen.fillRect(0,0,1024,96)
    pen.fillStyle='#63ffff';pen.font='bold 68px Arial';pen.textAlign='center'
    pen.fillText('+2 ROCKETS  /  SHIELD',512,72)
    const tex=new T.CanvasTexture(label);tex.colorSpace=T.SRGBColorSpace
    this.pad=new T.Mesh(this.sign.geometry,new T.MeshBasicMaterial({map:tex}))
    root.add(this.pad)
    root.traverse(o=>o.layers.set(13))
    root.visible=false
  }
  put(pool,d,l,h,x,y,z,color){
    const o=this.obj
    roadPoint(d,l,h,o.position)
    o.rotation.set(0,-heading(d),0)
    o.scale.set(x,y,z)
    o.updateMatrix()
    pool.setMatrixAt(pool.count,o.matrix)
    pool.setColorAt(pool.count++,this.color.setHex(color))
  }
  ram(s,g,side){
    const p=roadPoint(s.d,s.l+side,.57,this.a),a=heading(s.d)
    for(let j=0;j<18;j++){
      const x=side*(1+j%5),z=3+j%7
      g.takedowns.spawnSpark(p.x,p.y,p.z,x*Math.cos(a)-z*Math.sin(a),1+j%4,x*Math.sin(a)+z*Math.cos(a),.3+j*.009,.05)
    }
  }
  async loadLauncher(){
    const {scene}=await new GLTFLoader().loadAsync(import.meta.env.BASE_URL+'models/weapons/bazooka.glb')
    scene.updateMatrixWorld(true)
    const pieces=[]
    scene.traverse(node=>{
      if(!node.isMesh)return
      const geo=node.geometry.clone().applyMatrix4(node.matrixWorld)
      pieces.push(geo)
      node.geometry.dispose()
      node.material.dispose()
    })
    const geo=mergeGeometries(pieces)
    for(const part of pieces)part.dispose()
    geo.computeBoundingBox()
    const bounds=geo.boundingBox
    geo.translate(-(bounds.max.x+bounds.min.x)/2,-bounds.min.y,-(bounds.max.z+bounds.min.z)/2)
    // Kenney's muzzles already point down local -Z, the Motor forward axis.
    geo.scale(.56,.56,.56)
    const metal=new T.MeshStandardMaterial({color:0x89909b,metalness:.29,roughness:.67})
    const launcher=this.launcher=new T.InstancedMesh(geo,metal,17)
    launcher.instanceMatrix.setUsage(T.DynamicDrawUsage)
    launcher.frustumCulled=false
    launcher.layers.set(13)
    launcher.count=0
    const sky=new T.HemisphereLight(0xffffff,0x88909d,3.4)
    const sun=new T.DirectionalLight(0xfffaf2,4.8)
    sun.position.set(3,7,4)
    sky.layers.set(13);sun.layers.set(13)
    this.root.add(launcher)
    // Keep the main camera light count stable throughout shader warm-up,
    // menus and gameplay. Changing it invalidates even crash/particle programs.
    this.root.parent.add(sky,sun)
    this.lastShot=0
  }
  weapon(car,flash=false){
    const m=this.mount.makeTranslation(0,car.roofHeight-.012,0).premultiply(car.shell.matrixWorld)
    this.launcher.setMatrixAt(this.launcher.count++,m)
    if(flash)for(let side=-1;side<=1;side+=2){
      m.makeScale(.077,.077,.19).setPosition(side*.168,car.roofHeight+.28,-.25).premultiply(car.shell.matrixWorld)
      this.ball.setMatrixAt(this.ball.count,m)
      this.ball.setColorAt(this.ball.count++,this.color.setHex(0xffc568))
    }
  }
  update(s,g){
    const r=s.race,c=r?.combat
    this.root.visible=!!c
    if(!c)return
    this.launcher.count=this.box.count=this.shell.count=this.ball.count=this.ring.count=0
    if(c[47]>this.lastShot)this.flashUntil=s.time+.068
    if(c[47]<this.lastShot)this.flashUntil=0
    this.lastShot=c[47]
    const flash=s.time<this.flashUntil
    if((c[30]||c[15]===2||flash)&&g.car.visible)this.weapon(g.car,flash)
    const pad=c[44]
    this.pad.visible=pad<r.finish&&pad-s.d<220
    if(this.pad.visible){
      roadPoint(pad,0,6,this.pad.position)
      this.pad.rotation.y=-heading(pad)
      this.pad.scale.y=1.75
      for(let i=-1;i<=1;i+=2)this.put(this.box,pad,i*4.5,2.75,.22,5.5,.36,0x12eeff)
      this.put(this.box,pad,0,5.35,9,.22,.36,0x13ccff)
      this.put(this.box,pad,0,.06,8,.11,2.6,0x057ccc)
    }
    if(c[45]>0)this.put(this.shell,s.d,s.l,c[7]+.8,1.3,1.1,2.56,0x489ddd)
    const gate=c[14]
    this.sign.visible=gate<=r.finish&&gate-s.d<250
    if(this.sign.visible){
      this.sign.scale.y=1.75
      roadPoint(gate,0,6,this.sign.position)
      this.sign.rotation.y=-heading(gate)
      for(let i=-1;i<=1;i++)this.put(this.box,gate,i*4.5,2.7,.22,5.4,.36,i<0?0x21ff98:0xff1934)
      this.put(this.box,gate,-2.25,5.35,4.5,.25,.36,0x21ff98)
      this.put(this.box,gate,2.25,5.35,4.5,.25,.36,0xff2539)
    }
    for(let i=1;i<r.total;i++){
      const t=r.slots[i].car
      const car=g.trafficPool.get(t)
      if(t.wrecked||!car)continue
      if(!t.bomb&&c[51+i*16]>0)this.weapon(car)
      if(t.mutation===1)this.put(this.shell,t.d,t.l,.78,1.28,1.06,2.63,0x97efff)
      if(t.mutation===2)this.put(this.box,t.d,t.l,.27,2.12,.23,4.72,0xff002b)
    }
    for(let j=320;j<576;j+=4){
      if(c[j+2]<=0||c[j]<s.d-16&&g.camIndex===0&&!g.look.enabled)continue
      const height=c[j+2]*(.15+.19*Math.abs(Math.sin(j+19*s.time)))
      for(let side=-1;side<=1;side+=2)
        this.put(this.box,c[j],c[j+1]+side*.7,c[j+3]+height/2,.36,height,2.1,c[j+2]>.7?0xff6508:0xb01a02)
    }
    if(c[42]){
      this.put(this.ball,s.d+1.24,s.l,c[7]+.8,.78,.19,.75,0xff4700)
      this.put(this.ball,s.d-2.18,s.l,c[7]+.4,.69,.19,.65,0xff8e17)
    }
    if(c[20]>0)this.put(this.ball,c[21],c[22],c[43],.19,.19,.82,c[23]?0xffb62a:0x65ffff)
    if(c[24]>0){
      const radius=c[27]*(1-c[24]/.55)
      this.put(this.ring,c[25],c[26],.32,radius,4,radius,0xffb442)
      const size=c[24]*6
      this.put(this.ball,c[25],c[26],1,size,size,size,0xff580a)
    }
    if(c[9]>.25&&!(this.landing>0)){
      const p=g.car.position
      for(let i=0;i<22;i++)g.takedowns.spawnSpark(p.x,p.y+.1,p.z,Math.sin(i)*6,2+i%4,Math.cos(i)*6,.42,.07)
    }
    this.landing=c[9]
    this.arc.visible=!!(c[12]||c[33])
    if(this.arc.visible){
      const t=c[12]?r.slots[c[10]].car:s
      const a=roadPoint(s.d+2,s.l-.5,.58,this.a)
      const b=roadPoint(t.d+(t===s?2:-2),t.l+.5,.59,this.b)
      for(let j=0;j<=32;j++){
        const f=j/32,noise=j%32?.22:0
        const x=a.x+(b.x-a.x)*f+noise*Math.sin(77*s.time+j*11)
        const y=a.y+(b.y-a.y)*f+noise*Math.cos(88*s.time+j*23)+Math.sin(f*Math.PI)*1.25
        const z=a.z+(b.z-a.z)*f
        const right=g.camera.matrixWorld.elements
        for(let k=0;k<2;k++){
          const w=(k-.5)*.125
          this.path.setXYZ(j*2+k,x+right[0]*w,y+right[1]*w,z+right[2]*w)
        }
      }
      this.path.needsUpdate=true
    }
    for(let i=0;i<5;i++){
      const m=i===4?this.launcher:this.root.children[i]
      m.visible=m.count>0
      if(m.visible){m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true}
    }
  }
}
