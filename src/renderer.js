import {PanelDamage} from './damage.js'
import * as T from 'three'
import {boscoData} from './bosco.js'
import {handheld,SurfaceImages} from './surface-images.js'
import {prepareCoachView,beginCoachView} from './coach-lod.js'
import {collectLamps} from './lamp-field.js'
import {PhotoLens} from './lens.js'
import {orbitCamera} from './orbit.js'
import {impactView} from './incident.js'
import {BarrierMeshes} from './rail-repair.js'
import {LightRig,makeSky,common,surfaceFiles,fetchMaps,snapShadow} from './light.js'
import {loadCockpit} from './cockpit.js'
import {habitatData,Nature} from './nature.js'
import {loadCrinale} from './crinale.js'
import {loadLampGlass} from './lamp-glass.js'
import {ondaData} from './onda.js'
import {Riva} from './riva.js'
import {readRiva} from './riva-records.js'
import {profiles,renderPixelCap,screenScale,effectPlan,reflectionSchedule,effectivePixelRatio,isIntegratedGPU,capTargetSize} from './fidelity.js'
import {reflectionBand} from './reflection-band.js'
import {signage} from './signage.js'
import {surfaceMaterials} from './surface.js'
import {Landscape} from './landscape.js'
import {corridor} from './road.js'
import {RoadBands} from './road-bands.js'
import {vehicleData,Motor,lineup} from './motor.js'
import {ContactTrails} from './contact-trails.js'
import {Leaves} from './leaves.js'
import {Rainfall} from './weather.js'
import {CrashFX} from './crash-fx.js'
import {loadVillages} from './villages.js'
import {SunCache} from './sun-cache.js'
import {Optics} from './optics.js'
import {outputExtent} from './reconstruct.js'
import {loadTunnels} from './tunnels.js'
import {Rival} from './rival.js'
import {loadForte} from './forte.js'
import {loadPorto} from './porto.js'
import {fleetKey,fetchFleet} from './fleet.js'
import {loadCascata} from './cascata.js'
import {loadObservatory} from './osservatorio.js'
import {loadTiming} from './cronometro.js'
import {loadSprigs} from './sprigs.js'
import {loadIvy} from './ivy.js'
import {falesiaData} from './falesia.js'
import {pietraData} from './pietra.js'
import {argineData} from './argine.js'
import {SoilView} from './soil-view.js'
import {loadSottobosco} from './sottobosco.js'
import {loadWings} from './wings.js'
import {setCoat} from './patina.js'
import {Glance} from './glance.js'
import {loadStella} from './stella.js'
import {loadFunivia} from './funivia.js'
import {loadBridges} from './bridges.js'
import {loadBasin} from './basin.js'
import {CHUNK,roadPoint,heading,curve,grade,bank,clamp,smooth,blend,forests,mix} from './route.js'

const V=T.Vector3, M=T.Matrix4
const defaultViews=[
  {z:5.39,y:2.067,tilt:.147,fov:49.4},
  {z:7.8,y:3.34,tilt:.204,fov:54},
  {z:-.68,y:1.137,tilt:.039,fov:64},
  {z:-2.34,y:.76,tilt:.038,fov:65},
  {z:.18,y:1.105,tilt:.054,fov:64}
]
function target(width,height,depth=false,mips=false,samples=0){
  return new T.WebGLRenderTarget(width,height,{
    generateMipmaps:mips,
    minFilter:mips?T.LinearMipmapLinearFilter:T.LinearFilter,
    depthBuffer:true,
    depthTexture:depth?new T.DepthTexture(width,height,T.UnsignedIntType):null,
    samples
  })
}
function release(g){
  g.removeFromParent()
  g.traverse(o=>{if(o.userData.own)o.geometry.dispose()})
}
export class Renderer {
  constructor(canvas,report,options={}){
    this.canvas=canvas
    this.enableCombat=!!options.combat
    this.enableTakedowns=!!options.takedowns||this.enableCombat
    this.report=report
    this.r=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance',alpha:false,stencil:false})
    this.r.info.autoReset=false
    this.r.setClearColor(0x89949e)
    // VRAM/fill-rate guard for integrated GPUs: detect the shared-memory
    // adapter, cap the effective pixel ratio at 1.0 (unless ?dpr= overrides),
    // and clamp heavy reflection/shadow targets. All buffer sizes are passed
    // to Three in device pixels, so the internal WebGLRenderer ratio stays 1.
    this.integrated=isIntegratedGPU(this.r.getContext())
    this.dprOverride=options.dprOverride??null
    this.pixelRatio=effectivePixelRatio(globalThis.devicePixelRatio||1,{integrated:this.integrated,override:this.dprOverride})
    // Integrated GPUs cap the effective ratio at min(devicePixelRatio, 1.0);
    // ?dpr= overrides for experimentation. Buffers below are sized in device
    // pixels, so setSize receives logical size (outW / pixelRatio).
    this.r.setPixelRatio(this.pixelRatio)
    this.scratch={
      sunDir:new V(),anchor:new V(),mirrorDir:new V(),mirrorLateral:new V(),
      mirrorNormal:new V(),mirrorPlane:new V(),mirrorOffset:new V(),mirrorLook:new V()
    }
    this.scene=new T.Scene()
    // Transform dynamic objects once, then reuse the results for every
    // shadow, paint, glass and asphalt pass in the same frame.
    this.scene.matrixWorldAutoUpdate=false
    this.camera=new T.PerspectiveCamera(51,1.77,.222,6600)
    this.camera.layers.enable(1)
    this.camera.layers.enable(2)
    this.camera.layers.enable(3)
    this.camera.layers.enable(4)
    this.camera.layers.enable(5)
    this.camera.layers.enable(6)
    this.camera.layers.enable(7)
    this.camera.layers.enable(13) // Takedown FX (main view only, not cube/mirror passes)
    if(!this.integrated)this.camera.layers.enable(9) // Opaque foreground depth, main camera only
    this.stage=new T.Group()
    this.scene.add(this.stage)
    this.chunks=new Map()
    this.pendingRoad=[]
    this.uploadBudget={left:2}
    this.bands=new RoadBands(this.stage)
    this.barriers=new BarrierMeshes()
    this.scale=1
    this.adaptive=false
    this.mirrorScale=.712
    this.frame=0
    this.roadFrame=this.paintFrame=-5
    this.probeMark=-Infinity
    this.nextFace=0
    this.lightMark=-Infinity
    this.camIndex=0
    this.look=new Glance()
    this.view=profiles[0]
    this.data={}
    this.garage=new Map()
    this.partners=new Map()
    this.models=new Map()
    this.position=0
    this.lens=new PhotoLens()
    this.fxLast=null
  }
  async prepare(index=0,redraw){
    this.handheld=handheld(globalThis.matchMedia?.('(pointer:coarse)').matches,this.canvas.clientWidth,this.canvas.clientHeight)
    // Bound source texture dimensions on shared-memory GPUs (4096 max edge);
    // desktop dGPUs stay at 8192 so no loader exceeds the 8K atlas budget.
    const maxSide=Math.min(this.r.capabilities.maxTextureSize,this.integrated?4096:8192)
    const images=this.images=new SurfaceImages(this.handheld,index,maxSide,redraw)
    this.landscape=new Landscape()
    this.landscape.warm(0)
    let count=0
    const notify=()=>this.report?.(++count/(surfaceFiles.length+26))
    const [maps,data,habitat,lite,loam,windTable]=await Promise.all([
      fetchMaps([...surfaceFiles,'botany.webp'],notify,images),
      vehicleData(0).then(v=>{notify();return v}),habitatData(),
      fetchFleet(vehicleData),boscoData().then(t=>{notify();return t}),ondaData().then(t=>{notify();return t})
    ])
    maps.bosco={value:loam}
    maps.onda={value:windTable}
    this.trafficData=lite
    this.rival=new Rival(this.scene,lite)
    this.trafficPool=new Map()
    this.localCars=[]
    this.standby=lite.map(()=>[])
    this.trafficLookup=t=>this.trafficPool.get(t)
    maps.signs={value:signage()}
    this.preloadMaps=Object.keys(maps)
    this.rig=new LightRig(maps)
    this.u=this.rig.u
    this.soil=new SoilView(this.u)
    this.sky=makeSky(this.u)
    this.scene.add(this.sky)
    this.trails=new ContactTrails(this.scene,this.u)
    this.leaves=new Leaves(this.scene,this.u)
    this.precipitation=new Rainfall(this.scene,this.u)
    this.crashes=new CrashFX(this.scene,this.u)
    this.u.crashLight={value:this.crashes.heat}
    const [villages,bridges,basin,cockpit,tunnels,funivia,stella,forte,wings,porto,ivy,sprigs,cascade,observatory,timing,understory,relief,strata,bankBeds,crinale,lampGlass,coast]=await Promise.all([
      loadVillages(this.u,this.r,images),loadBridges(this.u,images),loadBasin(this.u),loadCockpit(this.u),
      loadTunnels(this.u,images),loadFunivia(this.u),loadStella(this.u,images),loadForte(this.u,images),loadWings(this.u),loadPorto(this.u),loadIvy(this.u),loadSprigs(this.u,habitat),loadCascata(this.u),loadObservatory(this.u),loadTiming(this.u),loadSottobosco(this.u),falesiaData(),pietraData(),argineData(),loadCrinale(this.u),loadLampGlass(this.u),readRiva()
    ].map(pending=>Promise.resolve(pending).then(result=>{notify();return result})))
    this.crinale=crinale
    this.lampGlass=lampGlass
    this.scene.add(crinale.root,lampGlass.root)
    this.forte=forte
    this.wings=wings
    this.porto=porto
    this.understory=understory
    this.ivy=ivy
    this.sprigs=sprigs
    this.cascade=cascade
    this.observatory=observatory
    this.timing=timing
    this.scene.add(observatory.root,timing.root)
    basin.root.add(forte.root,wings.root,porto.root)
    this.stella=stella
    this.funivia=funivia
    this.villages=villages
    this.bridges=bridges
    this.tunnels=tunnels
    this.basin=basin
    basin.crossings=bridges.root
    this.cockpit=cockpit
    this.scene.add(villages.root,bridges.root,basin.root,cockpit.root,tunnels.root,funivia.root,stella.root)
    this.materials=surfaceMaterials(this.u)
    this.nature=new Nature(habitat,this.u,this.landscape,relief,strata,bankBeds)
    this.nature.view=this.view
    this.nature.density=this.view.density
    this.u.sight.value=this.view.sight
    this.landscape.configure(this.view)
    this.riva=new Riva(habitat,this.u,coast)
    this.scene.add(this.riva.root,this.nature.root,ivy.root,sprigs.root,cascade.root,understory.root)
    this.shadowCamera=new T.OrthographicCamera(-55,55,33,-33,1,238)
    this.sunCache=new SunCache()
    this.shadowDepth=new T.MeshDepthMaterial({side:T.DoubleSide})
    this.shadowDepth.colorWrite=false
    this.mirrorTex=target(720,405,false,true)
    this.mirrorCamera=new T.PerspectiveCamera()
    this.mirrorCamera.layers.enable(3)
    this.mirrorCamera.layers.enable(4)
    this.mirrorCamera.layers.enable(5)
    this.mirrorCamera.layers.enable(8)
    // The hill silhouettes baked into the sky are sufficient in shallow puddles.
    this.u.mirrorMap.value=this.mirrorTex.texture
    this.cubeTarget=new T.WebGLCubeRenderTarget(256,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
    this.cubeCam=new T.CubeCamera(.11,1300,this.cubeTarget)
    this.u.probe.value=this.cubeTarget.texture
    this.cubeCam.layers.enable(1)
    this.cubeCam.layers.enable(3)
    this.buildEnvironment()
    if(this.enableCombat){
      const {CombatFX}=await import('./combat-fx.js')
      this.combatFX=new CombatFX(this.scene)
      await this.combatFX.loadLauncher()
    }
    if(this.enableTakedowns){
      const {TakedownFX}=await import('./takedown-fx.js')
      this.takedowns=new TakedownFX(this.scene)
    }
    this.data[0]=data
    await this.changeCar(0)
    this.setupPost()
    // Bound texture anisotropy to a cheap value on every scene material
    // (mipmaps/filters are already chosen by the texture builders). Keeps
    // sampler cost predictable on integrated GPUs.
    this.boundSceneTextures()
    this.resize()
    this.stream(0,true)
    notify()
  }
  buildEnvironment(){
    // Crisp procedural equirectangular sky + sun + dark ground bounce.
    const W=512,H=256,data=new Float32Array(W*H*4)
    const az=-.536,el=.34
    const sx=Math.sin(az)*Math.cos(el),sy=Math.sin(el),sz=-Math.cos(az)*Math.cos(el)
    for(let y=0;y<H;y++){
      const v=(y+.5)/H, elev=(v-.5)*Math.PI, dy=Math.sin(elev), ce=Math.cos(elev)
      for(let x=0;x<W;x++){
        const u=(x+.5)/W, a=(u-.5)*Math.PI*2
        const dx=ce*Math.cos(a), dz=ce*Math.sin(a)
        let r,g,b
        if(dy>=0){
          const h=Math.pow(1-dy,2.6)
          r=.10+.78*h; g=.26+.68*h; b=.62+.34*h
          const d=Math.max(0,dx*sx+dy*sy+dz*sz)
          const sun=Math.pow(d,900)*3.2+Math.pow(d,72)*.72+Math.pow(d,9)*.18
          r+=sun;g+=sun*.94;b+=sun*.82
          // Bright horizon haze band.
          const band=Math.exp(-Math.abs(dy)*22)*.32
          r+=band;g+=band*.96;b+=band*.9
        }else{
          // Darker ground bounce with a faint warm horizon lift.
          const lift=Math.exp(dy*5.2)
          r=.038+.13*lift; g=.041+.135*lift; b=.047+.145*lift
        }
        const i=(y*W+x)*4
        data[i]=Math.max(0,r);data[i+1]=Math.max(0,g);data[i+2]=Math.max(0,b);data[i+3]=1
      }
    }
    const envTex=new T.DataTexture(data,W,H,T.RGBAFormat,T.FloatType)
    envTex.mapping=T.EquirectangularReflectionMapping
    envTex.minFilter=T.LinearFilter;envTex.magFilter=T.LinearFilter
    envTex.needsUpdate=true
    // Filter once. Both PBR and custom body shaders sample this same atlas.
    const pmrem=new T.PMREMGenerator(this.r)
    try{
      const rt=this.pmremRT=pmrem.fromEquirectangular(envTex)
      this.scene.environment=this.u.skyProbe.value=rt.texture
      this.u.skyAtlas.value.set(1/rt.width,1/rt.height,Math.log2(rt.height/4))
      this.scene.environmentIntensity=.72
    }catch(error){
      console.warn('PMREM environment unavailable',error)
    }finally{
      pmrem.dispose()
      envTex.dispose()
    }
  }
  boundSceneTextures(){
    const max=Math.min(4,this.r.capabilities.getMaxAnisotropy?.()||1)
    const seen=new Set()
    const cap=t=>{
      if(!t?.isTexture||seen.has(t))return
      seen.add(t)
      if(t.anisotropy>max)t.anisotropy=max
    }
    this.scene.traverse(o=>{
      const mats=Array.isArray(o.material)?o.material:(o.material?[o.material]:[])
      for(const m of mats)for(const key in m)cap(m[key])
    })
  }
  model(id){
    if(this.data[id])return Promise.resolve(this.data[id])
    if(!this.models.has(id))this.models.set(id,vehicleData(id).then(model=>this.data[id]=model)
      .finally(()=>this.models.delete(id)))
    return this.models.get(id)
  }
  async changeCar(id,tint=lineup[id].tint){
    if(!this.data[id])await this.model(id)
    prepareCoachView(this.data[id])
    this.crashes?.reset()
    this.cockpit?.repair?.()
    if(this.car){
      this.crashes?.prepareBodies?.([this.data[id]])
      this.car.removeFromParent()
      this.reflector.removeFromParent()
    }
    // Keep at most one pair per model. Disposing the last owner of the
    // full paint program used to make the driver relink the whole glass
    // and wheel shader during the first frame of every garage change.
    // CrashFX still owns and detaches the per-run deformed shell.
    let pair=this.garage.get(id)
    if(!pair){
      const car=new Motor(this.data[id],this.u,common,tint,this.data[0])
      // Keep the detailed body and steering rig, share the lite wheel buffers.
      if(this.integrated)for(const wheel of car.rims)wheel.geometry=this.trafficData[id].wheel
      car.traverse(o=>o.layers.set(2))
      car.renderOrder=-40
      // Match the exact shell projection, but run no paint, light or
      // cabin shader behind the outer skin. The bias accommodates independent
      // depth rounding in the colour program. Dented cars bypass this pass.
      const z=new T.Mesh(car.shell.geometry,new T.ShaderMaterial({
        side:T.DoubleSide,colorWrite:false,uniforms:car.params,
        polygonOffset:true,polygonOffsetFactor:.23,polygonOffsetUnits:8,
        vertexShader:car.material.vertexShader,
        fragmentShader:'void main(){gl_FragColor=vec4(0.);}'
      }))
      z.layers.set(9);z.visible=false;z.renderOrder=-35
      z.name='Shell depth'
      car.shell.add(z)
      car.cover=z
      // The puddle pass only needs a lighter silhouette.
      const reflector=new Motor(this.trafficData[id],this.u,common,tint)
      reflector.traverse(o=>o.layers.set(8))
      reflector.renderOrder=-38
      pair={car,reflector}
      this.garage.set(id,pair)
    }
    this.car=pair.car
    this.reflector=pair.reflector
    this.car.setPaint(tint)
    this.reflector.setPaint(tint)
    this.scene.add(this.car,this.reflector)
    this.trails.reset()
    this.force=true
  }
  // ANGLE can defer backend pipeline creation until the first real draw.
  // Exercise the actual instance layouts against the driving target before
  // the loader clears. No simulation ticks, particles or camera cuts.
  primeImpacts(){
    const {r,camera,mainTarget}=this
    const target=r.getRenderTarget(),mask=camera.layers.mask
    const saved=[]
    // A linked impact shader still lacks the damaged vertex layout until
    // the first collision. Use the same lightweight shell as race traffic.
    const panel=new PanelDamage(this.reflector,this.crashes.wear,this.crashes.heat)
    const body=new T.Mesh(panel.geometry,panel.material)
    this.scene.add(body)
    try{
      camera.layers.set(13)
      for(const root of [this.combatFX?.root,this.takedowns?.group,this.crashes.root,body]){
        if(!root)continue
        root.traverse(o=>{
          const geo=o.geometry
          saved.push([o,o.visible,o.layers.mask,o.frustumCulled,o.count,geo?.instanceCount])
          o.visible=true
          if(!o.isMesh)return
          o.layers.set(13)
          o.frustumCulled=false
          if(o.isInstancedMesh)o.count=1
          if(geo.isInstancedBufferGeometry)geo.instanceCount=1
        })
      }
      r.setRenderTarget(mainTarget)
      r.render(this.scene,camera)
    }finally{
      for(const [o,visible,layers,cull,count,instances] of saved){
        o.visible=visible
        o.layers.mask=layers
        o.frustumCulled=cull
        if(o.isInstancedMesh)o.count=count
        if(o.geometry?.isInstancedBufferGeometry)o.geometry.instanceCount=instances
      }
      body.removeFromParent()
      panel.dispose()
      camera.layers.mask=mask
      r.setRenderTarget(target)
    }
  }
  setFidelity(view,scale,mirrorScale,adaptive=false){
    if(this.integrated){
      if(this.sourceView!==view){
        this.sourceView=view
        this.compactView={...view,compact:true,ahead:164,back:100,road:3,rear:2,sight:149,
          forest:134,crown:18,limbs:3,stone:29,verge:.30,density:.32,shadow:512}
      }
      view=this.compactView
    }
    if(view!==this.view){
      this.view=view
      this.nature.view=view
      this.nature.density=view.density
      this.u.sight.value=view.sight
      this.landscape.configure(view)
      this.index=undefined
      this.force=true
    }
    if(!adaptive&&this.adaptive&&this.sunCache.resolution!==view.shadow)this.force=true
    this.adaptive=adaptive
    let {paint:size,atlas}=effectPlan(view,scale,adaptive)
    if(this.integrated){
      // Shared-memory iGPU: cap probe cube and sun shadow atlas resolution.
      size=Math.min(size,128)
      atlas=Math.min(atlas,512)
    }
    this.sunCache.resolution=atlas
    if(this.cubeTarget.width!==size){
      this.cubeTarget.setSize(size,size)
      this.probeMark=-Infinity
    }
    this.scale=scale
    this.mirrorScale=mirrorScale
    this.resize()
  }
  resize(exportPixels=0){
    this.width=Math.max(2,this.canvas.clientWidth);this.height=Math.max(2,this.canvas.clientHeight)
    const ratio=this.width/this.height
    // Refresh the effective DPR in case the window moved between displays
    // or the user changed ?dpr=. Integrated GPUs stay capped at 1.0.
    const nextRatio=effectivePixelRatio(globalThis.devicePixelRatio||1,{integrated:this.integrated,override:this.dprOverride})
    if(nextRatio!==this.pixelRatio){
      this.pixelRatio=nextRatio
      this.r.setPixelRatio(this.pixelRatio)
    }
    const factor=exportPixels?Math.min(4096/Math.max(this.width,this.height),Math.sqrt(exportPixels/(this.width*this.height))):
      screenScale(this.width,this.height,this.pixelRatio,this.scale,renderPixelCap(this.sourceView??this.view,this.handheld))
    const w=Math.max(2,Math.round(this.width*factor)),h=Math.max(2,Math.round(this.height*factor))
    this.camera.aspect=ratio
    this.camera.updateProjectionMatrix()
    const reconstruct=this.reconstruct!==false&&this.adaptive&&(this.sourceView??this.view)!==profiles[1]&&!exportPixels
    const [outW,outH]=outputExtent(w,h,this.width,this.height,this.pixelRatio,reconstruct)
    // Three multiplies setSize by the WebGLRenderer pixel ratio; pass logical
    // size so the drawing buffer lands on the exact outW x outH device pixels.
    const logicalW=outW/this.pixelRatio,logicalH=outH/this.pixelRatio
    if(this.canvas.width!==outW||this.canvas.height!==outH)this.r.setSize(logicalW,logicalH,false)
    this.mainTarget.setSize(w,h)
    const {detail:density}=effectPlan(this.view,this.scale,this.adaptive,exportPixels)
    this.optics.resize(w,h,density,outW,outH)
    // Resolve subpixel rails and wires while stopped. During a drive the
    // temporal resolve and the dynamic resolution budget share this work.
    const ms=exportPixels?Math.max(.748,this.mirrorScale):this.mirrorScale
    let mirrorW=Math.max(144,Math.round(ms*w)),mirrorH=Math.max(108,Math.round(ms*h))
    if(this.integrated&&!exportPixels){
      // Wet-road mirror: keep the fill-rate heavy pass inside 1024 px edge.
      const capped=capTargetSize(mirrorW,mirrorH,1024)
      mirrorW=capped.width;mirrorH=capped.height
    }
    this.mirrorTex.setSize(mirrorW,mirrorH)
    // A resolution change needs a fresh road mirror. It leaves the actual
    // positions of the sun, probe and vehicle unchanged. Preserve those
    // maps rather than rebuilding the entire cube on the first throttle.
    this.mirrorMark=-Infinity
    this.optics.valid=false
  }
  stream(d,jump=false){
    const c=Math.floor(d/CHUNK)
    if(this.index===c&&!jump)return
    this.index=c
    this.landscape.warm(c)
    const {road,rear}=this.view
    for(const [k,g] of this.chunks)if(k<c-rear||k>c+road){
      this.chunks.delete(k)
      g.userData.retired=true
      release(g)
    }
    for(let i=c-rear;i<=c+road;i++)if(!this.chunks.has(i)){
      const g=corridor(i*CHUNK,this.materials,this.landscape.get('road',i))
      // Stage incoming edge geometry while still outside the fog.
      if(!jump&&!this.force&&Math.abs(i-c)>=2){
        for(const mesh of g.children)if(mesh.userData.own){
          mesh.visible=false
          this.pendingRoad.push(mesh)
        }
      }
      // The compact sun pass casts from rail geometry only. Terrain is
      // already shaded by the baked horizon and the road light textures.
      if(this.integrated)g.getObjectByName('hard')?.layers.enable(11)
      this.chunks.set(i,g)
      this.stage.add(g)
      g.updateMatrixWorld(true)
      g.traverse(node=>{node.matrixAutoUpdate=false;node.matrixWorldAutoUpdate=false})
    }
    if(!this.integrated)this.bands.sync(this.chunks,c,road)
  }
  visible(d,back,ahead){
    for(const [i,g] of this.chunks){
      const offset=i*CHUNK-d
      g.visible=offset<ahead&&offset+CHUNK> -back
      const {panel,farCount,works,worksCount,bankDepth}=g.userData
      if(bankDepth){
        // Resolve the hill mesh once per chunk instead of walking the
        // subtree on every visible() call (main, shadow, probe and mirror).
        const hill=g.userData.hill??=g.getObjectByName("hill")
        bankDepth.visible=g.visible&&hill?.visible&&offset>=-223&&offset<203
      }
      const far=this.integrated&&Math.abs(offset+40)>70||offset>71*this.view.verge||offset< -153*this.view.verge
      if(g.visible&&panel)panel.drawRange.count=far?farCount:Infinity
      if(g.visible&&works){
        const {contour,worksFull}=g.userData
        const distant=contour&&(this.integrated&&Math.abs(offset+40)>60||this.adaptive&&this.longRails!==false&&Math.abs(offset)>230&&
          works.boundingSphere.distanceToPoint(this.camera.position)>Math.max(156,this.mainTarget.height*.225))
        works.drawRange.start=distant?worksFull:0
        works.drawRange.count=distant?contour:far?worksCount:worksFull
      }
    }
  }
  setupPost(){
    this.mainTarget=target(1,1,true)
    this.optics=new Optics(this.mainTarget,this.u)
    this.motion=true
  }
  updateCar(s,shutter=false){
    const {d,l,vel}=s
    const a=heading(d)+(s.yaw||0)
    roadPoint(d,l,-.00117*l*l+.009,this.car.position)
    this.car.rotation.set(Math.atan(grade(d)),-a,Math.atan(bank(d)),'YXZ')
    const brake=s.brakeLight??s.brake??0,light=Math.max(this.u.under.value,s.lamps||0,this.u.dusk.value*.62,this.u.rainCloud.value*.895)
    this.car.pose(s.rearWheel??s.wheel??0,s.steer||0,s.pitch||0,s.roll||0,s.heave||0,brake,light,s.reverseLight,s.frontWheel,s.ride,shutter?s:null)
    setCoat(this.car.params,s)
    this.car.updateAero?.(s)
    const c=s.race?.combat
    if(c){
      this.car.position.y+=c[7]-.12*Math.sin(c[9]*Math.PI/.3)
      this.car.rotateZ(c[6])
    }
    this.car.updateMatrixWorld()
    const buddy=this.reflector
    buddy.position.copy(this.car.position)
    buddy.quaternion.copy(this.car.quaternion)
    buddy.params.paintRGB.value.copy(this.car.params.paintRGB.value)
    buddy.params.coachFinish.value.copy(this.car.params.coachFinish.value)
    buddy.pose(s.rearWheel??s.wheel??0,s.steer||0,s.pitch||0,s.roll||0,s.heave||0,brake,light,s.reverseLight,s.frontWheel,s.ride,shutter?s:null)
    buddy.updateMatrixWorld()
    const u=this.u
    u.playerPos.value.copy(this.car.position);u.playerDir.value.set(Math.sin(a),0,-Math.cos(a))
    u.brakePower.value=brake;u.lampsOn.value=light
    u.forest.value=blend(d,forests,76)
  }
  // A second driver has the same bodywork and deformation mesh as the
  // local car. Both can select the same model: their paint, wheel frames,
  // glass and damage must still be independent. Reuse prepared geometry.
  partner(t){
    const id=t.id
    if(!this.data[id]){
      if(!t.requested){
        t.requested=true
        this.model(id).catch(()=>{}) // retain the small model on a failed transfer
      }
      return null
    }
    if(!this.partners.has(id)){
      const own={...this.u,playerPos:{value:new V()},playerDir:{value:new V(0,0,-1)},odometer:{value:t.d}}
      const car=new Motor(this.data[id],own,common,t.tint,this.data[0])
      car.params.surfaceTag.value=.78
      this.partners.set(id,car)
    }
    return this.partners.get(id)
  }
  updateTraffic(s,orbit,shutter=false){
    const cars=this.trafficPool,lights=this.u.cars.value,axes=this.u.axes.value
    const list=s.nearby??[]
    const back=this.look.enabled||this.incident?278:this.camIndex===4?146:26
    const visible=t=>t.active&&Math.abs(t.d-s.d)<278&&(t.d>s.d-back||orbit)
    for(const [t,car] of cars)if(!visible(t)||!list.includes(t)||t.swapVisual){
      t.swapVisual=false
      if(car.data.lite)this.standby[car.data.variant??t.id].push(car)
      car.removeFromParent()
      cars.delete(t)
    }
    let count=0
    for(const t of list){
      if(!visible(t))continue
      let car=cars.get(t)
      const close=Math.abs(t.d-s.d)<(car&&!car.data.lite?65:60)
      if(!close&&car&&!car.data.lite&&!car.panelDamage){
        car.removeFromParent()
        car=null
      }
      const partner=t.remote&&close?this.partner(t):null
      if(partner&&car?.data.lite&&!car.panelDamage){
        car.removeFromParent()
        this.standby[t.id].push(car)
        car=null
      }
      if(!car){
        const index=fleetKey(t)
        car=partner||this.standby[index].pop()||new Motor(this.trafficData[index],this.u,common,t.tint,undefined,{instancedWheels:true})
        car.compactWheels=this.integrated
        car.setPaint(t.tint)
        car.traverse(o=>o.layers.set(5))
        this.scene.add(car)
        cars.set(t,car)
      }
      const a=heading(t.d)+(t.sign<0?Math.PI:0)+t.yaw
      roadPoint(t.d,t.l,-.00117*t.l*t.l+.009,car.position)
      car.rotation.set(Math.atan(grade(t.d))*t.sign,-a,Math.atan(bank(t.d))*t.sign,'YXZ')
      if(!car.data.lite){
        car.params.playerPos.value.copy(car.position)
        car.params.playerDir.value.set(Math.sin(a),0,-Math.cos(a))
        car.params.odometer.value=t.d
        setCoat(car.params,s)
        car.updateAero?.({time:t.time,vel:t.speed,brake:t.brake,ride:t.visualRide})
      }
      car.poseTraffic(t,this.u.lampsOn.value,shutter)
      // Wheels are only a couple of pixels wide beyond ~85 m; skip their
      // instanced draw (and triangles) for distant traffic.
      if(car.wheelInst)car.wheelInst.visible=Math.abs(t.d-s.d)<(this.integrated?52:85)
      car.updateMatrixWorld()
      if(count<lights.length){
        this.localCars[count]=car
        lights[count].set(car.position.x,car.position.y,car.position.z,car.params.brake.value)
        axes[count].set(Math.sin(a),0,-Math.cos(a))
        count++
      }
    }
    this.localCars.length=count
    while(count<lights.length)lights[count++].set(1e4,0,1e4,0)
  }
  positionCamera(s,orbit){
    const {d,l,vel}=s
    const cam=this.camera,aspect=cam.aspect
    const v=defaultViews[this.camIndex]
    const glance=this.look.enabled&&!orbit
    const cutaway=!orbit&&!glance&&impactView(s)
    this.incident=!!cutaway
    if(cutaway)orbit=cutaway
    const seated=orbit?.seat?orbit:null
    const driving=!!seated||this.camIndex===4&&!orbit&&!this.look.rear
    cam.near=driving?.077:.222
    const g=grade(d)
    const a=heading(d)
    const speed=smooth(2,70,Math.abs(vel))
    const relAspect=clamp(1.57/aspect,1,2.4)
    if(cam.view?.enabled)cam.clearViewOffset()
    if(orbit&&!seated){
      orbitCamera(cam,s,this.car.position,orbit)
    }else if(glance&&!driving){
      this.look.position(cam,s,this.car.position,this.camIndex)
    }else{
      const look=this.camIndex>=2
      const lead=heading(d+12+speed*8)-a
      const rot=a+(s.camYaw??s.yaw??0)*(look?.87:.42)
      const z=v.z+(look?0:(relAspect-1)*1.13+speed*.28)
      const y=v.y+(!look?(relAspect-1)*.52:0)
      const da=rot+(look?.04:.196)*lead
      cam.position.copy(this.car.position)
      cam.position.x-=Math.sin(rot)*z
      cam.position.z+=Math.cos(rot)*z
      cam.position.y+=y-g*z+(s.shake||0)
      cam.fov=v.fov+(relAspect-1)*(look?8:14)+speed*6
      cam.rotation.set(Math.atan(g)-v.tilt+(s.pitch||0)*.32,-da,(s.camRoll||0)+bank(d)*.48,'YXZ')
    }
    // Takedown camera trauma punch + brief FOV kick (no per-frame allocation).
    const trauma=clamp(s.trauma||0,0,1)
    if(trauma>0&&!orbit){
      const t=performance.now()*.001
      cam.position.x+=Math.sin(t*79.3)*.13*trauma
      cam.position.y+=Math.sin(t*61.7+1.3)*.09*trauma
      cam.position.z+=Math.sin(t*71.9+.7)*.07*trauma
    }
    const combat=s.race?.combat
    if(combat&&!orbit&&!glance){
      if(combat[6]){
        cam.position.y+=(Math.cos(combat[6])-1)*2.12
        cam.rotateZ(combat[6])
      }
      if(combat[3]){
        const whip=Math.sin(Math.PI*combat[3]/.35)
        cam.translateX(whip*1.9)
        cam.rotateY(whip*.23)
        cam.fov+=whip*12
      }
    }
    if(!orbit&&s.horizon)cam.rotateZ(s.horizon)
    if(s.shiftKick){
      if(!orbit){
        cam.rotateX(-4*Math.tan(cam.fov*Math.PI/360)/Math.max(1,this.height))
        cam.fov+=.45
      }
      s.shiftKick=false
    }
    cam.fov+=(s.fovKick||0)*6.5+trauma*1.2
    cam.updateProjectionMatrix();cam.updateMatrixWorld()
    this.u.eyePos.value.copy(cam.position)
    this.car.visible=!driving&&(!!orbit||glance||this.camIndex<3)
    this.cockpit.root.visible=driving
    if(driving)this.cockpit.update(s,cam,this.car,seated,glance?this.look.angle:0)
  }
  shadow(plan){
    const u=this.u,c=this.shadowCamera
    this.shadowTex=plan.target
    if(plan.first){
      const sc=this.scratch
      const center=roadPoint(plan.anchor+28,0,3.8,sc.anchor)
      const dir=sc.sunDir.copy(u.sun.value)
      dir.y=mix(.537,.354,u.dusk.value)
      c.position.copy(center).addScaledVector(dir,116)
      c.lookAt(center);c.updateMatrixWorld()
      snapShadow(c,this.shadowTex.width,this.shadowTex.height)
      plan.vp.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse)
    }
    const old=this.scene.overrideMaterial,now=u.clock.value
    this.scene.overrideMaterial=this.shadowDepth
    this.sky.visible=false
    u.clock.value=plan.phase
    this.r.setRenderTarget(this.shadowTex)
    this.visible(plan.anchor,this.integrated?18:77,this.integrated?64:162)
    c.layers.set(this.integrated?11:0)
    this.r.render(this.scene,c)
    c.layers.set(3)
    this.nature.selectPass(3)
    this.scene.overrideMaterial=this.nature.depth
    this.r.autoClear=false
    if(!this.integrated)this.r.render(this.scene,c)
    this.r.autoClear=true
    u.clock.value=now
    this.scene.overrideMaterial=old
    this.sky.visible=true
    if(plan.complete(u))this.lightMark=plan.anchor
  }
  reflections(d){
    this.u.passId.value=2
    this.visible(d,this.integrated?18:106,this.integrated?38:144)
    const cube=this.cubeCam
    if(this.integrated){
      this.sky.layers.enable(10)
      cube.layers.set(10)
      cube.layers.enable(1)
      cube.layers.enable(3)
      for(const face of cube.children)face.layers.mask=cube.layers.mask
    }
    cube.position.copy(this.car.position);cube.position.y+=1.224
    this.nature.selectPass(2)
    if(this.force||!this.integrated&&Math.abs(this.probeMark-d)>10){
      cube.update(this.r,this.scene)
      this.nextFace=0
    }else{
      const k=[2,4,0,5,2,1,4,3][this.nextFace]
      cube.updateMatrixWorld()
      this.r.setRenderTarget(this.cubeTarget,k)
      this.r.render(this.scene,cube.children[k])
      this.nextFace=(this.nextFace+1)%8
    }
    this.probeMark=d
    this.u.passId.value=0
  }
  mirror(d){
    const u=this.u,cam=this.camera,c=this.mirrorCamera,sc=this.scratch
    const dir=sc.mirrorDir.set(Math.sin(heading(d)),0,-Math.cos(heading(d)))
    const lateral=sc.mirrorLateral.set(-dir.z,0,dir.x)
    const normal=sc.mirrorNormal.set(0,1,0).addScaledVector(dir,-grade(d)).addScaledVector(lateral,-bank(d)).normalize()
    const plane=roadPoint(d,0,0,sc.mirrorPlane)
    const h=sc.mirrorOffset.copy(cam.position).sub(plane).dot(normal)
    c.position.copy(cam.position).addScaledVector(normal,-2*h)
    c.up.set(0,1,0).applyQuaternion(cam.quaternion).reflect(normal)
    c.lookAt(cam.getWorldDirection(sc.mirrorLook).reflect(normal).add(c.position))
    c.fov=cam.fov+4;c.aspect=cam.aspect;c.near=cam.near;c.far=cam.far
    c.view=cam.view
    c.updateProjectionMatrix();c.updateMatrixWorld()
    u.mirrorVP.value.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse)
    u.passId.value=1
    this.visible(d,this.integrated?30:this.look.enabled||this.incident?267:this.cockpit.root.visible?155:79,this.integrated?65:267)
    this.nature.selectPass(1)
    if(this.integrated){
      this.sky.layers.enable(10)
      c.layers.set(10)
      c.layers.enable(8)
    }
    const target=this.mirrorTex
    const rows=this.adaptive&&this.reflectionCrop!==false&&!this.look.enabled&&!this.incident?
      reflectionBand(this.chunks,u.mirrorVP.value,target.height):target.height
    target.scissor.set(0,0,target.width,rows)
    target.scissorTest=rows!==target.height
    this.r.setRenderTarget(target)
    this.r.render(this.scene,c)
    u.passId.value=0
  }
  // Reuse the same simulation instant, shadow map, mirrors and world
  // transforms for subsequent samples at rest or in Photo.
  refine(s,sample){
    this.r.info.reset()
    this.lens.sample(this.camera,sample)
    if(this.cockpit.root.visible&&this.lens.radius)this.cockpit.moveEye(this.camera)
    this.u.eyePos.value.copy(this.camera.position)
    this.optics.expose(this.camera,this.car,s.time,false,true,false,sample,this.lens)
    this.r.setRenderTarget(this.mainTarget)
    this.r.render(this.scene,this.camera)
    this.optics.finish(this.r)
  }
  draw(s,time,orbit,still=false){
    this.r.info.reset()
    const d=s.d
    this.stream(d)
    const budget=this.uploadBudget
    budget.left=2
    while(budget.left&&this.pendingRoad.length){
      const mesh=this.pendingRoad.shift()
      if(mesh.parent.userData.retired)continue
      mesh.visible=true
      budget.left--
    }
    this.barriers.apply(s.rails,this.chunks,this.index)
    this.rig.update(d,time)
    this.u.timedRun.value=Number(!!(s.racing||s.competing))
    this.forte.update(d,time)
    this.cascade.update(d,this.nature.density)
    this.observatory.update(d,time)
    this.timing.update(s)
    this.porto.update(d,time)
    this.wings.update(d,time)
    this.villages.update(d,budget)
    this.funivia.update(d,time)
    this.stella.update(d,time)
    const shutter=this.motion&&!still&&!orbit
    this.updateCar(s,shutter)
    this.cockpit.depthEnabled=this.cabinDepth!==false&&this.adaptive&&!still&&!orbit
    this.positionCamera(s,orbit)
    this.lens.set(this.camera,this.car,orbit,this.cockpit)
    this.updateTraffic(s,orbit,shutter)
    this.combatFX?.update(s,this)
    this.rival.update(s,orbit,this.look.rear)
    this.precipitation.update(s,this.camera,this.mainTarget.height)
    this.leaves.update(s,this.camera.position)
    this.trails.update(s,this.car,this.trafficPool)
    this.crashes.update(s,this.car,this.trafficLookup)
    this.lampGlass.update(this.car,s,!this.cockpit.root.visible&&!this.crashes.player?.damaged)
    collectLamps(this.u.lampOutput.value,this.car,this.localCars,this.reflector)
    const fxDt=this.fxLast==null?0:Math.max(0,Math.min(.05,time-this.fxLast))
    this.fxLast=time
    this.takedowns?.update(fxDt,this.trafficPool)
    this.scene.updateMatrixWorld()
    const around=!!orbit||this.look.enabled||this.incident
    this.crinale.update(d,this.view,around)
    this.bridges.update(d,this.view,around)
    this.tunnels.update(d,this.view,around,budget)
    this.nature.populate(d,this.force,around,this.cockpit.root.visible,this.camera)
    this.soil.update(this.landscape,d)
    this.ivy.update(this.nature,d,around)
    this.sprigs.update(this.nature,around,this.force)
    this.understory.update(this.nature,around,this.force,this.camera)
    this.riva.update(this.nature,around,this.force,this.camera)
    const request=this.sunCache.begin(d,this.lightMark,this.scale,this.u.clock.value,this.force,still||!!orbit)
    this.sunCache.advance(this.u,d,this.u.clock.value,!!request)
    if(request)this.shadow(request)
    this.basin.update(this.r,this.camera,this.force||this.prevView!==this.camIndex,!!orbit,this.view)
    // Puddles keep their world-space projection between refreshes.
    // Always refresh on cuts and every time the viewpoint changes abruptly.
    const reframe=this.force||this.prevView!==this.camIndex||!!orbit!==this.hadOrbit||
      this.look.cut||this.incident!==this.wasIncident||this.camIndex>=2&&this.look.enabled!==this.wasLooking
    const skip=this.scale<.932&&!reframe&&!orbit&&time>0
    const moving=this.adaptive&&skip&&this.scale<.842&&this.interleave!==false
    const schedule=reflectionSchedule(this.frame,skip,moving,!!request,
      Math.abs(this.mirrorMark-d),Math.abs(s.yaw-this.mirrorYaw),Math.abs(this.probeMark-d),
      this.frame-this.roadFrame,this.frame-this.paintFrame)
    const now=performance.now()
    // Shared-memory iGPUs refresh the probe cube and wet-road mirror at 15 Hz
    // and never in the same frame: a single frame carrying main scene, mirror
    // and probe work used to overrun the 16.7 ms budget and drop a vblank.
    const gap=this.integrated?66:50
    let probeDue=this.force||((schedule&2)!==0&&(!this.integrated||now-(this.lastProbe??-Infinity)>=gap))
    let wetDue=reframe||((schedule&1)!==0&&this.u.damp.value>.001&&(!this.integrated||now-(this.lastWet??-Infinity)>=gap))
    if(this.integrated&&probeDue&&wetDue&&!this.force&&!reframe){
      // Wet roads matter more than the body-colour probe; take turns. The
      // probe stays due and runs on the next frame (mirror is then on cooldown).
      probeDue=false
    }
    if(probeDue){
      this.lastProbe=now
      this.reflections(d)
      this.paintFrame=this.frame
    }
    if(wetDue){
      this.lastWet=now
      this.roadFrame=this.frame
      this.mirror(d)
      this.mirrorMark=d
      this.mirrorYaw=s.yaw
    }
    this.hadOrbit=!!orbit
    this.wasLooking=this.look.enabled
    this.wasIncident=this.incident
    if(this.cockpit.root.visible){
      this.visible(d,165,102)
      this.nature.selectPass(1)
      this.cockpit.reflect(this.r,this.scene,s,this.car,reframe)
      // Auto's zero is a request for the adaptive atlas, not unlit trim.
      const sunWidth=this.view.shadow||this.shadowTex?.width||0
      this.cockpit.sunMap.update(this.r,moving?Math.min(2048,sunWidth):sunWidth,!!orbit,reframe,moving)
    }
    this.nature.selectPass(0)
    // Hold the pixel grid steady at rest. Keep race time, traffic, weather
    // and history running, then ease temporal sampling back in at low speed.
    const jitterScale=smooth(.25,2,Math.max(Math.abs(s.vel),Math.abs(s.sideVel||0)))
    this.optics.expose(this.camera,this.car,time,reframe,still||!!orbit||time===0,this.motion,0,this.lens,jitterScale)
    this.prevView=this.camIndex
    this.force=false
    this.visible(d,around?this.view.back:this.integrated?32:74,this.view.ahead)
    this.r.setRenderTarget(this.mainTarget)
    // Bracket the chase draw only. Damage, photo mode and collision queries
    // retain the full shell. Reuse the already posed reflection model.
    const compactBody=this.integrated&&s.competing&&!around&&!still&&this.camIndex<2
    const shell=this.car.shell,geometry=shell.geometry,material=shell.material
    if(compactBody){
      shell.geometry=this.reflector.shell.geometry
      shell.material=this.reflector.shell.material
    }
    const restore=beginCoachView(this.car,this.camera,!compactBody&&!around&&this.camIndex<2&&!still,this.crashes.player)
    const cover=this.car.cover
    if(cover){
      cover.geometry=this.car.shell.geometry
      cover.visible=!!(!this.integrated&&this.bodyDepth!==false&&restore)
    }
    const combined=!this.integrated&&this.mergeStrips!==false&&this.adaptive&&!around&&!still
    if(combined)this.bands.begin(this.camera)
    try{
      this.r.render(this.scene,this.camera)
    }finally{
      if(combined)this.bands.end()
      if(compactBody){
        shell.geometry=geometry
        shell.material=material
      }
      restore?.()
      if(cover)cover.visible=false
    }
    this.optics.finish(this.r)
    this.frame++
  }
}
