import * as T from 'three';
import {oldOnes} from './cthulhu.js';
import {water,breakerAt} from './sim.js';
const {sin,cos,min,max,abs,random:r}=Math;
function softDot(){
  const c=document.createElement('canvas');c.width=c.height=64;
  const ctx=c.getContext('2d'),g=ctx.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'white');g.addColorStop(.28,'rgba(255,255,255,.78)');
  g.addColorStop(.55,'rgba(255,255,255,.32)');g.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);return new T.CanvasTexture(c);
}

function thunderbolt(scene){
  const group=new T.Group();scene.add(group);
  const material=new T.MeshBasicMaterial({color:0xd6f5ff,transparent:true,fog:false,blending:T.AdditiveBlending,depthWrite:false});
  const light=new T.MeshBasicMaterial({color:0x669dfe,transparent:true,fog:false,blending:T.AdditiveBlending,depthWrite:false});
  // Two persistent triangle buffers cover the trunk, branches and glow.
  // Never allocate/dispose dozens of TubeGeometry meshes on the flash frame.
  function streak(capacity,mat){
    const g=new T.BufferGeometry(),v=new T.BufferAttribute(new Float32Array(capacity*36),3);
    v.setUsage(T.DynamicDrawUsage);g.setAttribute('position',v);
    const mesh=new T.Mesh(g,mat);mesh.frustumCulled=false;group.add(mesh);
    let p=0;
    mat.side=T.DoubleSide;mat.forceSinglePass=true;
    const strip=(x,y,z,X,Y,Z,w,u)=>{
      v.setXYZ(p++,x-w,y,z-u);v.setXYZ(p++,x+w,y,z+u);v.setXYZ(p++,X+w,Y,Z+u);
      v.setXYZ(p++,x-w,y,z-u);v.setXYZ(p++,X+w,Y,Z+u);v.setXYZ(p++,X-w,Y,Z-u);
    };
    return {append(x,y,z,X,Y,Z,w){
      strip(x,y,z,X,Y,Z,w,0);strip(x,y,z,X,Y,Z,0,w*.8);
    },commit(){
      g.setDrawRange(0,p);v.clearUpdateRanges();v.addUpdateRange(0,3*p);v.needsUpdate=true;p=0;
    }};
  }
  const arc=streak(1000,material),halo=streak(62,light);
  function branch(x,y,z,len,width,dir,n){
    let drift=dir;
    for(let i=1;i<=n;i++){
      const x0=x,y0=y,z0=z;
      drift=drift*.81+.19*dir+(r()-.5)*.34;
      x+=len/n*(drift+(r()-.5)*1.4);
      z+=len/n*(r()-.5)*.47;y-=len/n*(.58+r()*.77);
      arc.append(x0,y0,z0,x,y,z,width);
      if(width>.4){
        halo.append(x0,y0,z0,x,y,z,width*4.1);
        if(i>3&&i<n-3&&r()<.16)branch(x,y,z,len*(.08+r()*.28),.15,(r()>.5?1:-1)*(.34+r()*.65),15);
      }
    }
  }
  group.visible=false;
  return {generate(x,z,size=1){
      group.scale.setScalar(size);group.position.set(x,0,z);
      branch(0,254,0,278,.63,r()*.22-.1,62);
      arc.commit();halo.commit();
    },sync(f){
      group.visible=f>.07;material.opacity=min(1.,f*1.73);light.opacity=.18*f;
    }};
}

function rainLines(scene,n){
  const pos=new Float32Array(6*n),tail=new Float32Array(2*n);
  for(let i=0;i<n;i++){
    const x=r(),y=r(),z=r();pos.set([x,y,z,x,y,z],6*i);tail[2*i]=1;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('endPoint',new T.BufferAttribute(tail,1));
  const u={drift:{value:new T.Vector3()},wind:{value:new T.Vector3()},rainLevel:{value:0},rainFlash:{value:0}};
  const mat=new T.ShaderMaterial({uniforms:u,
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false,
    vertexShader:`
      attribute float endPoint;uniform float rainLevel,rainFlash;
      uniform vec3 drift,wind;
      varying float tint;
      void main(){
        vec3 region=vec3(42.,25.,42.);
        vec3 p=mod(position*region+drift-cameraPosition,region)-region*.5;
        float depth=length(p);
        tint=(.048+rainFlash*.088)*rainLevel*(.24+.77*endPoint)*smoothstep(.68,3.,depth)*(1.-smoothstep(10.,23.,depth));
        p+=wind*(endPoint*.027+.005)*(.47+position.x);
        gl_Position=projectionMatrix*viewMatrix*vec4(p+cameraPosition,1.);
      }`,
    fragmentShader:`varying float tint;void main(){gl_FragColor=vec4(.73,.87,1.,tint);}`
  });
  const mesh=new T.LineSegments(g,mat);scene.add(mesh);mesh.frustumCulled=false;
  return (dt,intensity,flash,dive,heading)=>{
    mesh.visible=dive<.01&&intensity>.11;
    const speed=4+14*intensity;
    u.wind.value.set(-sin(heading)*speed,-24,cos(heading)*speed);
    u.drift.value.addScaledVector(u.wind.value,dt);
    u.rainLevel.value=intensity*1.58;u.rainFlash.value=flash;
  };
}

function surfMist(scene,small){
  const count=small?600:1460;
  const g=new T.BufferGeometry(),pos=new Float32Array(count*3),size=new Float32Array(count),alpha=new Float32Array(count);
  const vel=new Float32Array(count*3),life=new Float32Array(count),age=new Float32Array(count);
  const ua={smoke:{value:softDot()},drowned:{value:0},pix:{value:600},burst:{value:0}};
  for(const [key,data,k] of [['position',pos,3],['aSize',size,1],['aAlpha',alpha,1]])
    g.setAttribute(key,new T.BufferAttribute(data,k).setUsage(T.DynamicDrawUsage));
  const mat=new T.ShaderMaterial({uniforms:ua,transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`attribute float aSize,aAlpha;varying float opacity;uniform float pix;
      void main(){vec4 v=modelViewMatrix*vec4(position,1.);opacity=aAlpha*smoothstep(.08,.86,-v.z);
      gl_Position=projectionMatrix*v;gl_PointSize=clamp(pix*aSize/max(.05,-v.z),1.,102.);}`,
    fragmentShader:`uniform sampler2D smoke;uniform float drowned,burst;varying float opacity;
      void main(){
        vec4 a=texture2D(smoke,gl_PointCoord);
        vec3 col=vec3(.69,.83,.88)+burst*.21;
        float weight=a.a;
        if(drowned>.05){float d=length(gl_PointCoord-.5);weight=.55*smoothstep(.10,.34,d)*(1.-smoothstep(.34,.48,d))+.45*a.a;col=vec3(.31,.72,.82);}
        gl_FragColor=vec4(col,opacity*weight);}`
  });
  const pts=new T.Points(g,mat);scene.add(pts);pts.frustumCulled=false;pts.renderOrder=5;
  let cursor=0,nextWhite=0;
  function birth(x,y,z,dx,dy,dz,scale,ttl){
    const i=cursor;cursor=(cursor+1)%count;pos.set([x,y,z],i*3);vel.set([dx,dy,dz],i*3);
    size[i]=scale;life[i]=ttl;age[i]=0;
  }
  let impact=-1,oldRoll=-1,oldStrike=-1,oldDeath=0,previous=null;
  return (s,h,cam,dt,t,dive,death,flash,px)=>{
    if(previous!==s){life.fill(0);impact=-1;oldRoll=-1;oldStrike=-1;oldDeath=0;previous=s}
    ua.pix.value=px;ua.drowned.value=dive;ua.burst.value=flash;
    const power=min(1,abs(s.speed)/h.maxSpeed),fx=sin(s.heading),fz=-cos(s.heading);
    const under=dive>.02,smallCraft=s.stance!==undefined||s.id==='kayak';
    if(dt>0){
      if(death>1.83&&oldDeath<=1.83){
        for(let i=0;i<(small?156:315);i++){
          birth(cam.position.x+(r()-.5)*7,cam.position.y-2.7+r()*4.3,cam.position.z+(r()-.5)*7,
            -.5+2*r(),1.7+r()*2,.7-r(),.10+r()*.22,.56+r()*.68);
        }
      }
      const boom=(s.event&&impact!==s.event.tick)||(!oldDeath&&death>0);
      oldDeath=death;impact=s.event?.tick??-1;
      const m=under?Math.ceil(92*dt):(boom?(small?145:330):Math.round((s.dead?35:power*(smallCraft?83:220)+s.hit*290)*dt));
      for(let j=0;j<m;j++){
        if(under){
          birth(cam.position.x+(r()-.5)*12,cam.position.y-5*r(),cam.position.z+(r()-.5)*12,-.25,1+r()*3,.2,.026+r()*.13,2.3);
          continue;
        }
        const side=r()>.5?1:-1,q=boom?r()-.5:r()>.31?.26+r()*.17:-.45;
        const x=s.x+fx*q*h.length-fz*side*h.beam*.39,z=s.z+fz*q*h.length+fx*side*h.beam*.39;
        const spray=(boom?.5+s.intensity*1.4:.19+power*.65+s.hit*.7);
        const v=side*spray*(1+r()*5);
        birth(x,water(s,x,z)+.08,z,-fz*v+fx*s.speed*.32,r()*7.2*spray+1,fx*v+fz*s.speed*.32,
          (.037+Math.pow(r(),3)*.55)*spray*(smallCraft?.42:.9),.22+r()*.88);
      }
      const lip=s.breaker;
      if(!under&&lip&&lip.tick!==oldRoll&&s.tick-lip.tick<15){
        oldRoll=lip.tick;
        for(let i=0;i<(small?95:223);i++){
          const spread=(r()-.5)*h.beam*1.12;
          birth(lip.x+spread,lip.y+.4+r(),lip.z+r()*1.4,
            -sin(s.windHeading)*7+spread*3,1+r()*10,5+cos(s.windHeading)*9,
            (.08+r()**2*.98)*(.7+3*lip.force),.28+.67*r());
        }
      }
      const strike=s.splashes.at(-1);
      if(!under&&strike&&strike.tick!==oldStrike&&s.tick-strike.tick<20){
        oldStrike=strike.tick;
        const strength=.49+.74*strike.power;
        const n=(small?170:375)*strength;
        for(let j=0;j<n;j++){
          const a=r()*Math.PI*2,base=r()*(1.5+strength*2.3),v=(3+r()*9)*strength;
          const x=strike.x+cos(a)*base,z=strike.z+sin(a)*base;
          birth(x,water(s,x,z)+.35*r(),z,
            cos(a)*v-2,(6+17*r())*strength,sin(a)*v,
            (.08+r()**2*1.65)*strength,.39+r()*.96);
        }
      }
      if(!under&&s.flood>.09&&(s.rig?.open||s.cabin?.water>.1)){
        const hole=s.rig?.panels.find(e=>!e.hp);
        const side=hole?.side||s.cabin?.glassSide||1;
        const w=side*h.beam*.52,q=hole?.z||1;
        const x=s.x-fx*q-fz*w,z=s.z-fz*q+fx*w;
        for(let j=0;j<Math.round(dt*(84+82*s.flood));j++)
          birth(x,water(s,x,z)+.12,z,fz*side*(r()+.58)+s.vx,r()*2.8,-fx*side+s.vz,.06+r()*.23,.46);
      }
      // Release spindrift on the actual bent crest. Leeward streaks linger as the front passes.
      if(!under&&t>nextWhite&&s.intensity>.18){
        nextWhite=t+.036;
        for(let j=0;j<(small?13:30);j++){
          const x=cam.position.x+(r()-.5)*422;
          const crest=breakerAt(s,x);
          const falling=crest.roll>.28&&j%3===0;
          const z=falling?crest.nose:crest.z+.31*crest.reach;
          const y=falling?crest.tip:(crest.high??water(s,x,z))+.26*crest.reach;
          birth(x,y-.31,z,-sin(s.windHeading)*(8+7*r()),r()*9+1,15+cos(s.windHeading)*(7+r()*8),(2+r()*6)*(.43+.6*s.intensity),.8+.68*r());
        }
      }
    }
    for(let i=0;i<count;i++){
      if(!life[i]||(age[i]+=dt)>=life[i]){life[i]=0;alpha[i]=0;continue}
      const k=i*3;
      pos[k]+=vel[k]*dt;pos[k+1]+=vel[k+1]*dt;pos[k+2]+=vel[k+2]*dt;
      if(!under)vel[k+1]-=dt*10;
      alpha[i]=(size[i]>1.35?.28:.85)*Math.pow(1.-age[i]/life[i],.87);
    }
    for(const a of Object.values(g.attributes))a.needsUpdate=true;
  };
}

export function createWeather(scene,small){
  const rain=rainLines(scene,small?3400:6700),mist=surfMist(scene,small),bolt=thunderbolt(scene),kraken=oldOnes(scene);
  let countdown=2.8,elapsed=10,dir=new T.Vector3(),found=false;
  const sight=new T.Vector3();
  return {layer:kraken.layer,paint:kraken.paint,prime(){countdown=0},reset(){countdown=2.25;found=false;elapsed=10},tick(s,h,cam,dt,t,dive,death,px,quiet,hidden){
    elapsed+=dt;countdown-=dt;
    const creatures=hidden?[]:s.monsters;
    const shade=creatures.find(m=>m.distant&&!m.retiring);
    if(s.intensity<.23&&!creatures.length){countdown=1.45;elapsed=6}
    if(countdown<=0&&dt>0&&!s.dead){
      const creature=shade||creatures.find(m=>!m.retiring);
      const lit=creature&&!hidden&&(!found||r()>.42);
      cam.getWorldDirection(sight);
      const pan=Math.atan2(sight.x,-sight.z);
      const bearing=lit?Math.atan2(creature.x-cam.position.x,cam.position.z-creature.z):pan;
      found ||= !!lit;
      const angle=bearing+(lit?-.39:(r()-.5)*1.36);
      const d=lit?max(428,creature.distance+82):366;
      dir.set(sin(angle),.43,-cos(angle)).normalize();
      bolt.generate(cam.position.x+dir.x*d*1.09,cam.position.z+dir.z*d*1.09,min(7.8,d/385));
      elapsed=0;countdown=5.8+r()*5.7-s.intensity*3.2;
    }
    const glow=(quiet?.16:1.)*min(1,Math.exp(-elapsed*4.8)+.53*Math.exp(-abs(elapsed-.24)*26)+.24*Math.exp(-abs(elapsed-.33)*19));
    const flash=glow*(.56+s.intensity*.49);
    bolt.sync(flash);
    const {seen,threat}=kraken.tick(s,t,dir,flash,dive,hidden,death);
    rain(dt,s.intensity,flash,dive,s.windHeading);mist(s,h,cam,dt,t,dive,death,flash,px);
    return {flash,dir,bolt:elapsed===0,beast:seen,threat};
  }};
}
