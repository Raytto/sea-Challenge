import * as T from 'three';
import {water} from './sim.js';
const {sin,cos,min,max,abs,random:r}=Math;
function softDot(){
  const c=document.createElement('canvas');c.width=c.height=64;
  const ctx=c.getContext('2d'),g=ctx.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'white');g.addColorStop(.28,'rgba(255,255,255,.78)');
  g.addColorStop(.55,'rgba(255,255,255,.32)');g.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);return new T.CanvasTexture(c);
}

// A distant cuttlefish, built as a silhouette with tapering articulated arms.
// It can only be glimpsed while cloud-to-sea lightning lights the sky behind it.
function leviathan(scene){
  const beast=new T.Group();
  const ink=new T.ShaderMaterial({
    transparent:true,depthWrite:true,toneMapped:false,
    uniforms:{intensity:{value:0}},
    vertexShader:`varying vec3 axis;
      varying vec3 w;
      void main(){axis=normalize(normalMatrix*normal);w=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader:`uniform float intensity;varying vec3 axis;varying vec3 w;
      void main(){
        float atmosphere=.4+.16*cos(w.y*.19+w.x*.03)+.17*sin(w.y*.11+w.x*.084);
        float rim=pow(1.-abs(normalize(axis).z),2.);
        vec3 ink=vec3(.062,.134,.168)+vec3(.13,.24,.32)*(.53*atmosphere+rim*.57);
        gl_FragColor=vec4(ink,intensity*(.74+.18*smoothstep(40.,103.,w.y)-.1*atmosphere));}`
  });
  const mantle=new T.Mesh(new T.SphereGeometry(1,42,32),ink);
  mantle.position.y=66;mantle.scale.set(30,48,29);mantle.rotation.z=-.18;beast.add(mantle);
  for(let k=-7;k<=7;k++){
    const x=k*3.45,top=108-abs(k)*1.83+sin(k*3.72)*5.6;
    const spine=new T.CatmullRomCurve3([new T.Vector3(x*.77,top-23,11),new T.Vector3(x+6,top-6,7),
      new T.Vector3(x*1.21+3,top+7+sin(k*7)*5,-4),new T.Vector3(x*1.24+10,top+17+sin(k*5)*7,-12)]);
    const geo=new T.TubeGeometry(spine,12,1,6,false),a=geo.attributes.position;
    for(let j=0;j<=12;j++){
      const p=spine.getPointAt(j/12),radius=.06+6.*Math.pow(1.-j/12,1.5);
      for(let l=j*7;l<j*7+7;l++)a.setXYZ(l,p.x+(a.getX(l)-p.x)*radius,p.y+(a.getY(l)-p.y)*radius,p.z+(a.getZ(l)-p.z)*radius);
    }
    geo.computeVertexNormals();beast.add(new T.Mesh(geo,ink));
  }
  const arms=[];
  for(let i=0;i<8;i++){
    const a=1+(i>>1),sg=i%2===0?1:-1, top=(a%2?72:126)-i*3+14*sin(i*1.7);
    const path=new T.CatmullRomCurve3([
      new T.Vector3(sg*12,45,1),new T.Vector3(sg*34,20,5*i),
      new T.Vector3(sg*(29+17*a),31,6*i),new T.Vector3(sg*(27+17*a+sin(i*3.1)*21),top*.71,6*i),
      new T.Vector3(sg*(54+17*a),top,5*i),new T.Vector3(sg*(68+19*a),top-(12+i),6*i),
      new T.Vector3(sg*(64+19*a),top-32,4*i),new T.Vector3(sg*(53+19*a),top-30,6*i),
      new T.Vector3(sg*(51+19*a),top-21,6*i),new T.Vector3(sg*(53+19*a),top-18,6*i)
    ]);
    const g=new T.TubeGeometry(path,56,1,9,false),pos=g.attributes.position;
    for(let j=0;j<=56;j++){
      const t=j/56,p=path.getPointAt(t),radius=(a%2===0?11:8)*Math.pow(1.-t,.82)*(.98+.065*sin(2.8*j))+.18;
      for(let b=0;b<10;b++){
        const l=j*10+b;
        pos.setXYZ(l,p.x+(pos.getX(l)-p.x)*radius,p.y+(pos.getY(l)-p.y)*radius,p.z+(pos.getZ(l)-p.z)*radius);
      }
    }
    g.computeVertexNormals();const arm=new T.Mesh(g,ink);
    beast.add(arm);arms.push(arm);
  }
  beast.visible=false;scene.add(beast);
  return (x,z,t,strength,facing)=>{
    beast.visible=strength>.025;if(!beast.visible)return;
    beast.position.set(x,-6+6*sin(t*.57),z);beast.rotation.y=-facing;
    ink.uniforms.intensity.value=Math.min(1.,strength*1.55);
    arms.forEach((m,i)=>{m.rotation.z=.084*sin(i*9+t*.67);m.rotation.y=.22*cos(i+t*.56)});
  };
}

function thunderbolt(scene){
  const group=new T.Group();scene.add(group);
  const material=new T.MeshBasicMaterial({color:0xd6f5ff,transparent:true,fog:false,blending:T.AdditiveBlending,depthWrite:false});
  const light=new T.MeshBasicMaterial({color:0x669dfe,transparent:true,fog:false,blending:T.AdditiveBlending,depthWrite:false});
  function branch(x,y,z,len,width,dir,n){
    const pts=[new T.Vector3(x,y,z)];let drift=dir;
    for(let i=1;i<=n;i++){
      drift=drift*.81+.19*dir+(r()-.5)*.34;
      x+=len/n*(drift+(r()-.5)*1.4);
      z+=len/n*(r()-.5)*.47;y-=len/n*(.58+r()*.77);
      pts.push(new T.Vector3(x,y,z));
      if(width>.4&&i>3&&i<n-3&&r()<.16)branch(x,y,z,len*(.08+r()*.28),.15,(r()>.5?1:-1)*(.34+r()*.65),15);
    }
    const curve=new T.CatmullRomCurve3(pts);
    group.add(new T.Mesh(new T.TubeGeometry(curve,n*2,width,4,false),material));
    if(width>.4)group.add(new T.Mesh(new T.TubeGeometry(curve,n*2,width*5.4,5,false),light));
  }
  return {generate(x,z){
      for(const mesh of group.children)mesh.geometry.dispose();
      group.clear();group.position.set(x,0,z);
      branch(0,254,0,278,.63,r()*.22-.1,62);
    },sync(f){
      group.visible=f>.07;material.opacity=min(1.,f*1.85);light.opacity=.21*f;
    }};
}

function rainLines(scene,n){
  const pos=new Float32Array(6*n),tail=new Float32Array(2*n);
  for(let i=0;i<n;i++){
    const x=r(),y=r(),z=r();pos.set([x,y,z,x,y,z],6*i);tail[2*i]=1;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('endPoint',new T.BufferAttribute(tail,1));
  const u={rainTime:{value:0},rainLevel:{value:0},rainFlash:{value:0}};
  const mat=new T.ShaderMaterial({uniforms:u,
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false,
    vertexShader:`
      attribute float endPoint;uniform float rainTime,rainLevel,rainFlash;
      varying float tint;
      void main(){
        vec3 region=vec3(42.,25.,42.);
        vec3 wind=vec3(-4.-8.*rainLevel,-24.,4.);
        vec3 p=mod(position*region+wind*rainTime-cameraPosition,region)-region*.5;
        float depth=length(p);
        tint=(.048+rainFlash*.088)*rainLevel*(.24+.77*endPoint)*smoothstep(.68,3.,depth)*(1.-smoothstep(10.,23.,depth));
        p+=wind*(endPoint*.027+.005)*(.47+position.x);
        gl_Position=projectionMatrix*viewMatrix*vec4(p+cameraPosition,1.);
      }`,
    fragmentShader:`varying float tint;void main(){gl_FragColor=vec4(.73,.87,1.,tint);}`
  });
  const mesh=new T.LineSegments(g,mat);scene.add(mesh);mesh.frustumCulled=false;
  return (t,intensity,flash,dive)=>{
    mesh.visible=dive<.01&&intensity>.11;
    u.rainTime.value=t;u.rainLevel.value=intensity*1.58;u.rainFlash.value=flash;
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
      void main(){vec4 v=modelViewMatrix*vec4(position,1.);opacity=aAlpha;
      gl_Position=projectionMatrix*v;gl_PointSize=clamp(pix*aSize/max(.05,-v.z),1.,210.);}`,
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
  let impact=-1,oldDeath=0,previous=null;
  return (s,h,cam,dt,t,dive,death,flash,px)=>{
    if(previous!==s){life.fill(0);impact=-1;oldDeath=0;previous=s}
    ua.pix.value=px;ua.drowned.value=dive;ua.burst.value=flash;
    const power=min(1,abs(s.speed)/h.maxSpeed),fx=sin(s.heading),fz=-cos(s.heading);
    const under=dive>.02;
    if(dt>0){
      const boom=(s.event&&impact!==s.event.tick)||(!oldDeath&&death>0);
      oldDeath=death;impact=s.event?.tick??-1;
      const m=under?Math.ceil(125*dt):(boom?(small?145:330):Math.round((s.dead?35:power*280+s.hit*330)*dt));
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
          (.05+Math.pow(r(),3)*.63)*spray,.22+r()*.88);
      }
      // Release spindrift on the actual bent crest. Leeward streaks linger as the front passes.
      if(!under&&t>nextWhite&&s.intensity>.18){
        nextWhite=t+.036;
        for(let j=0;j<(small?13:30);j++){
          const x=cam.position.x+(r()-.5)*422;
          const z=s._next*264-s._scroll-36*sin(.024*x+s._wave.a)-4.2*sin(.047*x+s._wave.b);
          const y=water(s,x,z);
          birth(x,y-.31,z,-5-6*r(),r()*9+1,19+r()*8,(2+r()*6)*(.43+.6*s.intensity),.8+.68*r());
        }
      }
    }
    for(let i=0;i<count;i++){
      if(!life[i]||(age[i]+=dt)>=life[i]){alpha[i]=0;continue}
      const k=i*3;
      pos[k]+=vel[k]*dt;pos[k+1]+=vel[k+1]*dt;pos[k+2]+=vel[k+2]*dt;
      if(!under)vel[k+1]-=dt*10;
      alpha[i]=(size[i]>1.35?.28:.85)*Math.pow(1.-age[i]/life[i],.87);
    }
    for(const a of Object.values(g.attributes))a.needsUpdate=true;
  };
}

export function createWeather(scene,small){
  const rain=rainLines(scene,small?3400:6700),mist=surfMist(scene,small),bolt=thunderbolt(scene),kraken=leviathan(scene);
  let countdown=2.8,elapsed=10,dir=new T.Vector3(),beast=false,found=false,bx,bz,bearing=0;
  return {reset(){countdown=2.25;found=beast=false;elapsed=10},tick(s,h,cam,dt,t,dive,death,px,quiet){
    elapsed+=dt;countdown-=dt;
    if(s.intensity<.23){countdown=1.45;elapsed=6}
    if(countdown<=0&&dt>0){
      // A close approaching wall hides the skyline. Save the first apparition for a trough.
      let horizon=-1;
      for(let d=15;d<239;d+=9)horizon=max(horizon,(water(s,s.x+sin(s.heading)*d,s.z-cos(s.heading)*d)-cam.position.y)/d);
      const glimpse=s.intensity>=.6&&(!found||r()>.58);
      beast=glimpse&&horizon<.45;
      found ||= beast;
      bearing=s.heading+(r()>.5?1:-1)*(.18+r()*.29);
      const angle=bearing+(beast?-.23:0);
      const x=cam.position.x+sin(angle)*365,z=cam.position.z-cos(angle)*365;
      dir.set(sin(angle),.43,-cos(angle)).normalize();
      bx=cam.position.x+sin(bearing)*258;bz=cam.position.z-cos(bearing)*258;
      bolt.generate(x,z);
      elapsed=0;countdown=glimpse&&!beast&&!found?2.9:4.6+r()*6.-s.intensity*2.1;
    }
    const glow=(quiet?.16:1.)*min(1,Math.exp(-elapsed*4.8)+.63*Math.exp(-abs(elapsed-.24)*26)+.28*Math.exp(-abs(elapsed-.33)*19));
    const flash=glow*(.46+s.intensity*.58);
    bolt.sync(flash);
    kraken(bx,bz,t,beast?min(1.,Math.exp(-elapsed*1.73)*2.7):0,bearing);
    rain(t,s.intensity,flash,dive);mist(s,h,cam,dt,t,dive,death,flash,px);
    return {flash,dir,bolt:elapsed===0,beast:beast&&elapsed<2};
  }};
}
