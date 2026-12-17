import * as T from 'three';
import {SHIPS,createSim,water,advanceWaves,floatHull} from './sim.js';
import {createFleet} from './fleet.js';
import {createOcean,lensWater} from './ocean.js';
import {createWeather} from './weather.js';
import {createCoopFleet} from './coop-fleet.js';
import {isRider} from './catalog.js';
const {sin,cos,max,min}=Math;
const clamp=(v,lo,hi)=>max(lo,min(hi,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
const lowest=-75*Math.PI/180,highest=81*Math.PI/180,pole=Math.PI/2-.006;

// Keep the original unrotated framing exactly. A vertical drag then follows
// an arc at that distance, with no singularity or vertical clamp at sea level.
export function orbitLens(away,rise,elev,out={},dock=false){
  const base=Math.atan2(rise,away);
  const pitch=clamp(base+elev,dock?-pole:lowest,dock?pole:highest);
  const d=Math.hypot(away,rise);
  out.base=base;out.pitch=pitch;
  out.away=elev?d*cos(pitch):away;
  out.rise=elev?d*sin(pitch):rise;
  return out;
}
function boardBearing(id,preview,aspect){
  if(id==='swim')return preview?-1.17:-.26-.36*smooth(.82,1.77,aspect);
  if(preview)return id==='surf'?-2.21:-1.035;
  const wide=smooth(.97,1.78,aspect);
  if(id==='panel')return -.21-.34*wide;
  return aspect<1.2?-.19:.215+.20*wide;
}
const initialBearing=(s,preview,aspect)=>isRider(s.id)?
  (preview?0:s.heading)+boardBearing(s.id,preview,aspect):preview?1.03:s.heading;

// The board and both heads need to fit even at the crest of a wave. Frame
// the tallest pose once, never change zoom, pitch or heading during a stroke.
export function boardLens(id,length,aspect,preview,high,film,slotWidth=1,slotHeight=1){
  if(!isRider(id))return null;
  const panel=id==='panel',swim=id==='swim',wide=high&&!preview&&!film;
  const fov=preview?39:72+10*(1-smooth(.5,1.55,aspect));
  const span=2*Math.tan(fov*Math.PI/360);
  // The horizon sits at 39.8% in the default level-water shot. A modest
  // asymmetric frustum leaves room for the distant creature and oncoming sea.
  const pitch=preview?(swim?.5:panel?.42:.34):Math.atan(.102*span)+(wide?.29:0);
  const shift=preview||film?0:panel?.055:swim?.04:aspect>=1.2?-.095:0;
  const d=preview?length*max(1.51,(panel||swim?1.51:1.27)/(span*slotWidth*aspect),(panel?.86:1.12)/(span*slotHeight)):
    length*max(swim?1.17:panel?.985:1.025,(swim?.98:panel?.87:.735)/(span*aspect*.54))*(wide?1.52:film?1.08:1);
  const aim=preview?(swim?.104:panel?.314:.716):(swim?.338:panel?.49:.62)+max(0,d-length)*.115;
  return {fov,aim,away:d*cos(pitch),lift:aim+d*sin(pitch),bearing:boardBearing(id,preview,aspect),shift};
}
// Move the water clock only. Re-sampling the actual five buoyancy
// stations poses a motionless hull without running damage or input logic.
export function previewPose(s,elapsed){
  advanceWaves(s,elapsed);
  floatHull(s,SHIPS[s.id],true);
}

function exhibit(s,t,quiet){
  // Dock-only motion. Sailing and replay use the measured stroke and stance.
  const beat=t*1.06;
  if(s.id==='swim'){
    const stroke=quiet?.19:t*.68%1;
    return {...s,t,stroke,lean:cos(stroke*Math.PI*2-1.11)};
  }
  return s.id==='surf'?{...s,t,stance:1,stroke:-1,lean:quiet?0:.31*sin(t*1.82)}:
    {...s,t,stroke:quiet?-1:beat%1,strokeSide:Math.floor(beat)%2?1:-1};
}

export async function createWorld(canvas,cloudSource,onProgress){
  const small=matchMedia('(pointer:coarse)').matches||innerWidth<780;
  const render=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  render.toneMapping=T.ACESFilmicToneMapping;render.toneMappingExposure=1.04;render.setClearColor(0x162735);
  render.debug.onShaderError=(gl,prog,vs,fs)=>{
    const error=[gl.getProgramInfoLog(prog),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' ');
    throw Error('海面着色器编译失败 '+error);
  };
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(59,innerWidth/innerHeight,.065,9500);
  const home=new T.Vector3(),dim=new T.Vector2(),arc={},waterView={};
  const key=new T.DirectionalLight(0xc7ddff,2.04),rim=new T.DirectionalLight(0xffe1c4,1.0);
  const sky=new T.HemisphereLight(0xc9e4ff,0x436988,1.36);
  scene.fog=new T.FogExp2(0x536676,.003);
  scene.add(key,rim,sky);
  onProgress(31,'铺设海面');
  const clouds=await new T.TextureLoader().loadAsync(cloudSource);
  const env=clouds.clone();env.colorSpace=T.SRGBColorSpace;env.mapping=T.EquirectangularReflectionMapping;
  scene.environment=env;scene.environmentIntensity=.64;
  onProgress(57,'调校船体');
  let s=createSim('speed',1248,2), hull=SHIPS.speed;
  const fleet=createFleet(scene),weather=createWeather(scene,small);
  const ocean=createOcean(scene,clouds,s,small,weather.layer);
  let phase=0,orbit=0,elev=0,zoom=1,helm=0,high=false,quiet=matchMedia('(prefers-reduced-motion:reduce)').matches;
  let limit=small?1070000:2130000,drawn=0,seconds=0;
  let dive=0,cameraState='dock',ship,shotSide=1,team,showTime=0;
  const resize=()=>{
    const w=max(1,innerWidth),h=max(1,innerHeight);
    render.setPixelRatio(min(devicePixelRatio||1,1.7,Math.sqrt(limit/(w*h))));
    render.setSize(w,h,false);render.getDrawingBufferSize(dim);
    camera.aspect=w/h;camera.updateProjectionMatrix();
  };
  addEventListener('resize',resize);resize();
  let trialScene,savedHigh;
  function extra(attach){
    if(trialScene)high=savedHigh;
    trialScene?.dispose();
    trialScene=attach?.(scene);
    if(trialScene){helm=0;savedHigh=high;high=false}
  }
  function mount(next,asPreview=false,replaying=false,watching=false){
    if(__ONLINE__&&team)team.clear(team.watch&&!watching&&!asPreview&&!replaying);
    const reuse=__ONLINE__&&!watching&&!asPreview&&!replaying&&
      (cameraState==='dock'||cameraState==='play'&&s?.waiting&&!next.waiting&&!s.dead);
    s=next;hull=SHIPS[s.id];
    if(__ONLINE__&&watching){fleet.clear();ship=null}
    else ship=fleet.mount(s.id,reuse);
    cameraState=asPreview?'dock':replaying?'film':'play';
    camera.clearViewOffset();
    orbit=elev=0;zoom=1;
    helm=isRider(s.id)&&!replaying?initialBearing(s,asPreview,camera.aspect):asPreview?1.03:s.heading-(replaying?0:s.rig?.38:.23);dive=0;
    shotSide=s.id==='surf'?-1:(s.cabin?.glassSide||s.rig?.events.at(-1)?.side||1);
    showTime=0;
    weather.reset();
    if(asPreview)previewPose(s,2.96-s._clock);
  }
  function coop(data){
    if(!data){team?.clear();return}
    if(__ONLINE__)team??=createCoopFleet(scene,canvas,camera,home);
    if(team.set(data)){orbit=elev=0;zoom=1}
    if(team.watch&&ship){fleet.clear();ship=null}
    else if(!team.watch&&!ship)ship=fleet.mount(s.id);
  }
  function place(dt,death){
    const l=hull.length,preview=cameraState==='dock',film=cameraState==='film';
    const ancient=s.id==='galleon',tiny=s.id==='kayak',portrait=camera.aspect<.91;
    // Absolute azimuth and constant framing. A crest, rudder input or
    // impact can translate the rig but cannot rotate or zoom the camera.
    // The opt-in postmortem is a separate orbit shot.
    const orbitShot=film?-shotSide*.82-.17*sin((s.t+death)*.42):0;
    const yaw=helm+orbit+orbitShot+death*.20;
    const inset=preview&&matchMedia('(orientation:portrait) and (max-aspect-ratio:10/11),(max-width:650px) and (min-height:510px)').matches;
    const chart=preview?document.getElementById('chart')?.getBoundingClientRect():null;
    const spaceX=preview&&!inset?(chart?.left||innerWidth*.65):innerWidth;
    const spaceY=preview&&inset?(chart?.top||innerHeight*.54):innerHeight;
    const lens=boardLens(s.id,l,camera.aspect,preview,high,film,spaceX/innerWidth,spaceY/innerHeight);
    const fov=lens?.fov??((preview?39:ancient?68:70)+(portrait?9:0));
    const span=2*Math.tan(fov*Math.PI/360);
    const wanted=lens?lens.away:preview ? l*max(ancient?1.67:1.43,1.27*innerHeight/(span*spaceX),(ancient?1.02:0)*innerHeight/(span*spaceY))
      : (tiny?l*1.26:ancient?l*1.048:(l*.925+.91))*(film?.84:(high?1.56:1))*(portrait?1.21:1);
    const sink=smooth(1.45,4.35,death);
    const away=wanted*zoom*(1+.18*smooth(0,1.4,death)-.5*sink);
    const aim=lens?lens.aim:preview?(ancient?.29:tiny?.095:.115)*l:(ancient?.207:tiny?.18:s.cabin?.166:.17)*l+.14;
    const lift=lens?lens.lift:preview?(ancient?.46:.35)*l:.83+l*(ancient?.283:s.cabin?.22:.155)+(high&&!film?l*.44:0);
    const above=max(s.id==='swim'?.22:.82,aim+(lift-aim)*zoom);
    orbitLens(away,above-aim,elev,arc,preview);
    const cx=s.x-sin(yaw)*arc.away,cz=s.z+cos(yaw)*arc.away;
    const cy=s.y+aim+arc.rise;
    const height=lerp(cy,s.y-4.-6.*sink-max(0,death-4.)*1.36,sink);
    camera.position.set(cx,height,cz);
    home.set(s.x,lerp(s.y+aim,s.y-2.-1.18*death,sink*.73),s.z);
    if(preview)camera.setViewOffset(innerWidth,innerHeight,(innerWidth-spaceX)/2,(innerHeight-spaceY)/2,innerWidth,innerHeight);
    else if(lens)camera.setViewOffset(innerWidth,innerHeight,lens.shift*innerWidth,0,innerWidth,innerHeight);
    camera.fov=fov;camera.updateProjectionMatrix();camera.lookAt(home);
    if(!quiet&&death>0)camera.rotateZ(.19*sink);
  }
  const projected=new T.Vector3();
  function project(x,y,z){
    if(!ship)return [50,50];
    const v=projected.set(x,y,z).applyMatrix4(ship.matrixWorld).project(camera);
    return [clamp(50+50*v.x,13,87),clamp(50-50*v.y,24,71)];
  }
  const regular=new T.Color(0x223744),drowned=new T.Color(0x031222);
  const daylight=new T.Color(0xc9e4ff),blue=new T.Color(0x185775);
  const lamp=new T.Color(0xffe1c4),bounce=new T.Color(0xa9dcea),toward=new T.Vector3();
  function frame(dt,death=0){
    phase+=dt;
    const active=__ONLINE__&&team?.active,watch=active&&team.watch;
    if(cameraState==='dock'){previewPose(s,dt*(quiet?.235:.42));showTime+=dt}
    if(s.dead&&!watch&&(!active||death>0)){advanceWaves(s,dt*.007);s._aftermath=death*.993}
    if(watch)dive=death=0;
    else place(dt,death);
    trialScene?.draw(camera,home,dt,orbit,elev,zoom,high);
    const view=active?team.prepare(s,dt,phase,quiet,{orbit,elev,zoom}):s;
    const tracked=watch?team.tracked:undefined;
    lensWater(view,camera.position,tracked,death,waterView);
    dive=waterView.dive;
    if(death>0){
      const beneath=smooth(1.97,3.50,death);
      dive=lerp(dive,4.6+.15*min(12,dive)+max(0,death-4.)*1.05,beneath);
    }
    const night=active?team.night:0;
    const l=weather.tick(view,hull,camera,dt,phase,dive,death,dim.y,quiet,cameraState==='dock');
    const dark=smooth(.015,1.64,dive),flash=l.flash;
    sky.color.lerpColors(daylight,blue,dark);sky.intensity=1.02+flash*2.68*(1-dark*.88)+dark*.23;
    scene.environmentIntensity=.64-.46*dark;
    key.position.set(.32,.87,-.65);key.intensity=(1.43+flash*5.7)*(1.-dark*.84);
    // Cold bounce on the keel keeps hull seams readable against the
    // dark water. Reuse the rim light, so entering the sea costs no pass.
    toward.subVectors(camera.position,home).normalize();
    rim.position.set(-.66,.48,.79).lerp(toward,dark*.82);
    rim.color.lerpColors(lamp,bounce,dark);
    rim.intensity=.98+.89*flash*(1-dark)+dark*.14;
    scene.fog.color.lerpColors(regular,drowned,dark);
    // The virtual lookout can sit hundreds of metres above a narrow screen.
    // Keep the deck colours legible at that extra viewing distance.
    scene.fog.density=(watch?.00091:.00482)*(1.-.55*min(1,flash))+dark*min(.053,.76/max(1,camera.position.distanceTo(home)));
    if(night){
      sky.intensity*=1-night*.22;key.intensity*=1-night*.19;rim.intensity*=1+night*.18;
    }
    ocean(view,tracked?SHIPS[tracked.ship]:hull,camera,phase,flash,l.dir,dive,death,night,watch,waterView);
    if(!watch)fleet.update(cameraState==='dock'&&isRider(s.id)?exhibit(s,showTime,quiet):s,dt,(x,z)=>water(s,x,z));
    if(active)team.paint(view,dt,quiet,dive);
    weather.paint(render,camera,dim);
    render.render(scene,camera);
    // Drop fill rate when sustained rendering falls short, without changing simulation time.
    if(dt>0&&dt<.18&&cameraState==='play'&&!s.dead){
      drawn++;seconds+=dt;
      if(seconds>=3.5){
        const fps=drawn/seconds;
        if(fps<38&&limit>550000){limit=max(540000,min(limit,dim.x*dim.y)*.70);resize()}
        else if(fps>57&&limit<1450000&&!small){limit=min(1680000,limit*1.13);resize()}
        seconds=drawn=0;
      }
    }
    return {...l,dive};
  }
  // Warm the sea, lightning, monster layer and shader variants behind the
  // opaque loading screen. The first storm should not pay that setup cost.
  onProgress(76,'点亮航灯');mount(s);weather.prime();
  if(__ONLINE__&&!small){
    team=createCoopFleet(scene,canvas,camera,home);
    team.prime(s);
  }
  await render.compileAsync?.(scene,camera);
  frame(.001);
  mount(s,true);onProgress(86,'调整镜头');frame(0);
  return {mount,frame,resize,project,extra,...(__ONLINE__?{coop}:{}),
    drag(dx,dy){
      const watch=__ONLINE__&&team?.watch;
      const base=watch?team.basePitch:arc.base;
      const dock=cameraState==='dock';
      const bottom=dock?-pole:watch&&!team.focused?.29:lowest;
      orbit-=dx*.006;
      elev=clamp(elev+dy*(dock?.005:.0035),bottom-base,(dock?pole:highest)-base);
    },
    scale(scroll){zoom=clamp(zoom*Math.exp(.001*scroll),__ONLINE__&&team?.watch&&!team.focused?.18:.68,2.35)},
    center(){zoom=1;orbit=elev=0;helm=trialScene?0:initialBearing(s,cameraState==='dock',camera.aspect)},
    wide(){high=!high;zoom=1;elev=0;return high},
    calm(){quiet=!quiet;return quiet},get reduced(){return quiet},
    info(){
      const dx=home.x-camera.position.x,dz=camera.position.z-home.z;
      const yaw=Math.atan2(dx,dz),elevation=Math.atan2(camera.position.y-home.y,Math.hypot(dx,dz));
      return {triangles:render.info.render.triangles,calls:render.info.render.calls,dive,width:dim.x,height:dim.y,
      pose:[s.y,s.pitch,s.roll,s._clock],eyeWaterDiff:waterView.eyeWaterDiff,waterY:waterView.waterY,rawWaterY:waterView.rawWaterY,
      yaw,elevation,yawDeg:yaw*180/Math.PI,elevationDeg:elevation*180/Math.PI,
      ...(__ONLINE__&&team?.active?{coop:team.info()}:{}),
      cam:camera.position.toArray(),aim:home.toArray(),direction:camera.quaternion.toArray(),fov:camera.fov,fracture:ship?.userData.fracture,model:ship?.children?.length,limit};
    }
  };
}
