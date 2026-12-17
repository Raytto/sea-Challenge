import * as T from 'three';
import {SHIPS,createSim,water,advanceWaves} from './sim.js';
import {createFleet} from './fleet.js';
import {createOcean} from './ocean.js';
import {createWeather} from './weather.js';
const {sin,cos,abs,max,min,atan2}=Math;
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
  let phase=0,orbit=0,elev=0,zoom=1,rest=0,helm=0,high=false,held=false,quiet=matchMedia('(prefers-reduced-motion:reduce)').matches;
  let limit=small?1070000:2130000,drawn=0,seconds=0,distance=0;
  let dive=0,depthAdjust=0,cameraState='dock',ship;
  const resize=()=>{
    const w=max(1,innerWidth),h=max(1,innerHeight);
    render.setPixelRatio(min(devicePixelRatio||1,1.7,Math.sqrt(limit/(w*h))));
    render.setSize(w,h,false);render.getDrawingBufferSize(dim);
    camera.aspect=w/h;camera.updateProjectionMatrix();
  };
  addEventListener('resize',resize);resize();
  function mount(next,asPreview=false){
    s=next;hull=SHIPS[s.id];ship=fleet.mount(s.id);
    cameraState=asPreview?'dock':'play';
    camera.clearViewOffset();
    orbit=elev=rest=0;zoom=1;helm=s.heading;
    distance=depthAdjust=dive=0;held=false;
    weather.reset();
    if(asPreview) {s.y=water(s,0,0);s.pitch=0;s.roll=0}
  }
  function place(dt,death){
    const l=hull.length,preview=cameraState==='dock';
    const tall=s.id==='sail',tiny=s.id==='kayak',portrait=camera.aspect<.91;
    if(!held&&rest>0)rest-=dt;
    if(!preview&&!held&&rest<=0&&death===0){orbit*=Math.exp(-dt*3);elev*=Math.exp(-dt*3)}
    if(preview){
      // Waterline preview. The right or bottom part of the frame is reserved for the selection sheet.
      helm=1.03+sin(phase*.21)*.32;
      s.y=water(s,0,0);s.roll=.032*sin(phase*1.63);s.pitch=.015*sin(phase*1.13);
    }else {
      const delta=atan2(sin(s.heading-helm),cos(s.heading-helm));
      helm+=delta*(1-Math.exp(-dt*5.4));
    }
    const speed=abs(s.speed)/hull.maxSpeed;
    const fov=(preview?39:60+speed*9+(high?4:0))+(portrait?11:0);
    const yaw=helm+orbit+death*.20;
    let aimX=sin(yaw),aimZ=-cos(yaw);
    const inset=preview&&matchMedia('(orientation:portrait) and (max-aspect-ratio:10/11),(max-width:650px) and (min-height:510px)').matches;
    const chart=preview?document.getElementById('chart')?.getBoundingClientRect():null;
    const spaceX=preview&&!inset?(chart?.left||innerWidth*.65):innerWidth;
    const spaceY=preview&&inset?(chart?.top||innerHeight*.54):innerHeight;
    const span=2*Math.tan(fov*Math.PI/360);
    const wanted=preview ? l*Math.max(tall?2.36:1.43,1.27*innerHeight/(span*spaceX),tall?1.62*innerHeight/(span*spaceY):0)
      : (tiny?l*1.75:(l*1.18+1.35))*(high?1.56:1.0)*(portrait?1.21:1.0)+speed*1.28;
    if(!distance)distance=wanted*zoom;
    distance=lerp(distance,wanted*zoom,1.-Math.exp(-dt*5));
    const sink=smooth(1.45,4.35,death);
    const away=distance*(1+.18*smooth(0,1.4,death)-.5*sink);
    const cx=s.x-aimX*away,cz=s.z-aimZ*away;
    const aimHeight=preview?(tall?.56:tiny?.095:.115)*l:((tall?.18:tiny?.145:.098)*l+.12);
    let lift=preview?(tall?.54:.35)*l:.83+l*(tall?.35:.195)+(high?l*.44:0);
    lift+=elev*away;
    if(!preview)lift+=.23*away*max(0,-sin(s.pitch))+.115*away*abs(sin(s.roll));
    // Keep an unbroken sight line to the stern even on the back face of a breaking wave.
    let guard=-99;
    const local=water(s,cx,cz),base=s.y+aimHeight;
    for(let i=1;i<=7;i++){
      const k=i/7;
      const floor=water(s,s.x+(cx-s.x)*k,s.z+(cz-s.z)*k)+.18+k*.63;
      guard=max(guard,(floor-base)/k+aimHeight);
    }
    // A crushed hull can be under the surface. In that case, do not chase
    // an impossible line of sight and catapult the camera hundreds of metres up.
    const margin=max(0,local+.85-s.y-lift,min(guard-lift,away*.87));
    depthAdjust=max(margin,lerp(depthAdjust,margin,1.-Math.exp(-dt*5.7)));
    const near=s.y+lift+depthAdjust;
    const cy=lerp(near,min(local-.78,s.y)-3.5-6.*sink-max(0,death-4.)*1.36,sink);
    dive=max(0,local-cy);camera.position.set(cx,cy,cz);
    const sway=quiet?0:(s.hit*.054+(s.dead?.014:0))*Math.exp(-death);
    camera.position.x+=sin(phase*62)*sway;
    // Cinematic camera offset places the boat low in the frame without hiding the approaching crest.
    const target=base+(preview?0:away*(.109+.106*smooth(.2,.9,s.intensity)))+max(0,s.pitch)*l*.15;
    home.set(s.x,lerp(target,s.y-2.-1.18*death,sink*.73),s.z);
    if(preview){
      // Use an off-axis frustum for the visible patch of ocean. No parallax
      // error while inspecting the bow or stern by dragging the viewport.
      camera.setViewOffset(innerWidth,innerHeight,(innerWidth-spaceX)/2,(innerHeight-spaceY)/2,innerWidth,innerHeight);
    }
    camera.fov=fov+sway*31;camera.updateProjectionMatrix();
    camera.lookAt(home);
    if(!quiet)camera.rotateZ(s.roll*.086+s.yawRate*.047+sin(phase*51)*sway*.19+.19*sink);
  }
  const regular=new T.Color(0x546c7e),drowned=new T.Color(0x082337);
  const daylight=new T.Color(0xc9e4ff),blue=new T.Color(0x2b91ad);
  function frame(dt,death=0){
    phase+=dt;
    if(cameraState==='dock')advanceWaves(s,dt*.14);
    if(s.dead)advanceWaves(s,dt*.007);
    place(dt,death);
    const l=weather.tick(s,hull,camera,dt,phase,dive,death,dim.y,quiet);
    const dark=min(1,dive*.52),flash=l.flash;
    sky.color.lerpColors(daylight,blue,dark);sky.intensity=1.39+flash*2.7;
    key.position.set(.32,.87,-.65);key.intensity=(2.04+flash*5.7)*(1.-dark*.78);
    rim.position.set(-.66,.48,.79);rim.intensity=(1.07+.67*flash)*(1.-dark*.84);
    scene.fog.color.lerpColors(regular,drowned,dark);scene.fog.density=.003+dark*.078;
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
  return {mount,frame,resize,
    drag(dx,dy){orbit-=dx*.006;elev=clamp(elev+dy*.0035,-.24,.9);rest=2.45},
    grip(grab){held=grab;rest=2.2},
    scale(scroll){zoom=clamp(zoom*Math.exp(.001*scroll),.68,2.35)},
    wide(){high=!high;zoom=1;orbit=elev=rest=0;return high},
    calm(){quiet=!quiet;return quiet},get reduced(){return quiet},
    info:()=>({triangles:render.info.render.triangles,calls:render.info.render.calls,dive,width:dim.x,height:dim.y,
      cam:camera.position.toArray(),model:ship?.children?.length,limit})
  };
}
