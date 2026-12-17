import * as T from 'three';
import {SHIPS,createSim,water,advanceWaves} from './sim.js';
import {createFleet} from './fleet.js';
import {createOcean} from './ocean.js';
import {createWeather} from './weather.js';
const {sin,cos,max,min}=Math;
const clamp=(v,lo,hi)=>max(lo,min(hi,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};

export async function createWorld(canvas,cloudSource,onProgress){
  const small=matchMedia('(pointer:coarse)').matches||innerWidth<780;
  const render=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  render.toneMapping=T.ACESFilmicToneMapping;render.toneMappingExposure=1.04;render.setClearColor(0x162735);
  render.debug.onShaderError=(gl,prog,vs,fs)=>{
    const error=[gl.getProgramInfoLog(prog),gl.getShaderInfoLog(vs),gl.getShaderInfoLog(fs)].join(' ');
    throw Error('海面着色器编译失败 '+error);
  };
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(59,innerWidth/innerHeight,.065,1560);
  const home=new T.Vector3(),dim=new T.Vector2();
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
  const fleet=createFleet(scene),ocean=createOcean(scene,clouds,s,small),weather=createWeather(scene,small);
  let phase=0,orbit=0,elev=0,zoom=1,helm=0,high=false,quiet=matchMedia('(prefers-reduced-motion:reduce)').matches;
  let limit=small?1070000:2130000,drawn=0,seconds=0;
  let dive=0,cameraState='dock',ship,shotSide=1;
  const resize=()=>{
    const w=max(1,innerWidth),h=max(1,innerHeight);
    render.setPixelRatio(min(devicePixelRatio||1,1.7,Math.sqrt(limit/(w*h))));
    render.setSize(w,h,false);render.getDrawingBufferSize(dim);
    camera.aspect=w/h;camera.updateProjectionMatrix();
  };
  addEventListener('resize',resize);resize();
  function mount(next,asPreview=false,replaying=false){
    s=next;hull=SHIPS[s.id];ship=fleet.mount(s.id);
    cameraState=asPreview?'dock':replaying?'film':'play';
    camera.clearViewOffset();
    orbit=elev=0;zoom=1;
    helm=asPreview?1.03:s.heading-(replaying?0:s.rig?.38:.23);dive=0;
    shotSide=(s.cabin?.glassSide||s.rig?.events.at(-1)?.side||1);
    weather.reset();
    if(asPreview) {s.y=water(s,0,0);s.pitch=0;s.roll=0}
  }
  function place(dt,death){
    const l=hull.length,preview=cameraState==='dock',film=cameraState==='film';
    const ancient=s.id==='galleon',tiny=s.id==='kayak',portrait=camera.aspect<.91;
    if(preview){
      s.y=water(s,0,0);s.roll=.032*sin(phase*1.63);s.pitch=.015*sin(phase*1.13);
    }
    const fov=(preview?39:ancient?68:70)+(portrait?9:0);
    // Absolute azimuth and constant framing. A crest, rudder input or
    // impact can translate the rig but cannot rotate or zoom the camera.
    // The opt-in postmortem is a separate orbit shot.
    const orbitShot=film?-shotSide*.82-.17*sin((s.t+death)*.42):0;
    const yaw=helm+orbit+orbitShot+death*.20;
    const inset=preview&&matchMedia('(orientation:portrait) and (max-aspect-ratio:10/11),(max-width:650px) and (min-height:510px)').matches;
    const chart=preview?document.getElementById('chart')?.getBoundingClientRect():null;
    const spaceX=preview&&!inset?(chart?.left||innerWidth*.65):innerWidth;
    const spaceY=preview&&inset?(chart?.top||innerHeight*.54):innerHeight;
    const span=2*Math.tan(fov*Math.PI/360);
    const wanted=preview ? l*max(ancient?1.67:1.43,1.27*innerHeight/(span*spaceX),(ancient?1.02:0)*innerHeight/(span*spaceY))
      : (tiny?l*1.62:ancient?l*1.29:(l*1.10+1.27))*(film?.84:(high?1.56:1))*(portrait?1.21:1);
    const sink=smooth(1.45,4.35,death);
    const away=wanted*zoom*(1+.18*smooth(0,1.4,death)-.5*sink);
    const cx=s.x-sin(yaw)*away,cz=s.z+cos(yaw)*away;
    const aim=preview?(ancient?.29:tiny?.095:.115)*l:(ancient?.244:tiny?.19:s.cabin?.195:.181)*l+.14;
    const lift=preview?(ancient?.46:.35)*l:.83+l*(ancient?.372:s.cabin?.272:.192)+(high&&!film?l*.44:0);
    const cy=s.y+max(.82,aim+(lift-aim)*zoom+elev*away);
    const local=death>0?water(s,cx,cz):0;
    // A broadside can put the natural wave surface tens of metres above
    // the lens. Keep the broken hull in focus while penetrating the foam.
    const height=lerp(cy,s.y-4.-6.*sink-max(0,death-4.)*1.36,sink);
    const beneath=smooth(1.97,3.50,death);
    dive=death<2?0:.035+(4.6+.15*clamp(local-height,0,12))*beneath+max(0,death-4.)*1.05;
    camera.position.set(cx,height,cz);
    home.set(s.x,lerp(s.y+aim,s.y-2.-1.18*death,sink*.73),s.z);
    if(preview)camera.setViewOffset(innerWidth,innerHeight,(innerWidth-spaceX)/2,(innerHeight-spaceY)/2,innerWidth,innerHeight);
    camera.fov=fov;camera.updateProjectionMatrix();camera.lookAt(home);
    if(!quiet&&death>0)camera.rotateZ(.19*sink);
  }
  const projected=new T.Vector3();
  function project(x,y,z){
    const v=projected.set(x,y,z).applyMatrix4(ship.matrixWorld).project(camera);
    return [clamp(50+50*v.x,13,87),clamp(50-50*v.y,24,71)];
  }
  const regular=new T.Color(0x546c7e),drowned=new T.Color(0x082337);
  const daylight=new T.Color(0xc9e4ff),blue=new T.Color(0x2b91ad);
  function frame(dt,death=0){
    phase+=dt;
    if(cameraState==='dock')advanceWaves(s,dt*.14);
    if(s.dead)advanceWaves(s,dt*.007);
    place(dt,death);
    const l=weather.tick(s,hull,camera,dt,phase,dive,death,dim.y,quiet,cameraState==='dock');
    const dark=min(1,dive*.52),flash=l.flash;
    sky.color.lerpColors(daylight,blue,dark);sky.intensity=1.39+flash*2.7+dark*.52;
    key.position.set(.32,.87,-.65);key.intensity=(2.04+flash*5.7)*(1.-dark*.78);
    rim.position.set(-.66,.48,.79);rim.intensity=(1.07+.67*flash)*(1.-dark*.22);
    scene.fog.color.lerpColors(regular,drowned,dark);scene.fog.density=.003+dark*.053;
    ocean(s,hull,camera,phase,flash,l.dir,dive,death);
    fleet.update(s,dt,(x,z)=>water(s,x,z));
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
  mount(s,true);onProgress(79,'点亮航灯');
  frame(0);
  return {mount,frame,resize,project,
    drag(dx,dy){orbit-=dx*.006;elev=clamp(elev+dy*.0035,-.25,.9)},
    scale(scroll){zoom=clamp(zoom*Math.exp(.001*scroll),.68,2.35)},
    center(){zoom=1;orbit=elev=0;helm=cameraState==='dock'?1.03:s.heading},
    wide(){high=!high;zoom=1;elev=0;return high},
    calm(){quiet=!quiet;return quiet},get reduced(){return quiet},
    info:()=>({triangles:render.info.render.triangles,calls:render.info.render.calls,dive,width:dim.x,height:dim.y,
      cam:camera.position.toArray(),aim:home.toArray(),direction:camera.quaternion.toArray(),fov:camera.fov,fracture:ship?.userData.fracture,model:ship?.children?.length,limit})
  };
}
