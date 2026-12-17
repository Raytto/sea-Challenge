import * as T from 'three';
import {clamp} from './kit.js';
import {fracture,launch,alignSpar} from './fracture.js';
import {split} from './split.js';

const colors=[0xff631e,0xe9e5cf,0x303d47,0x293136,0xb5c2bf,0x7a858b,0x101920];
const palette={
  foam:[0x23cfcf,0xeffffe,0x64594b,0xff5249,0x17365e,0xf3e7bc],
  glass:[0xe0fcff,0x80b8ce,0x2d677d,0xf4e2a5,0xbee8fb,0x6cabb4],
  wood:[0xc3824b,0x8b5835,0xdeb67e,0x64422a,0x443324],
  iron:[0x95a7ad,0x313332,0x456272,0x1f2228]
};
const positions=[
  -.58,-.12,.013, -.26,.11,.43, .43,-.05,.19, .62,.012,-.33, -.04,.09,-.36,
  -.04,-.27,.05
];
const indices=[
  0,1,2,0,2,4,2,3,4, 0,5,1,1,5,2,2,5,3,3,5,4,4,5,0
];
function flakes(book,parent) {
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setIndex(indices); geo.computeVertexNormals();
  const material=new T.MeshStandardMaterial({roughness:.36,metalness:.37,side:T.DoubleSide});
  const mesh=new T.InstancedMesh(geo,material,112);
  mesh.name='splinters'; mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.count=0;
  book.geometries.push(geo); book.materials.push(material);
  parent.add(mesh);
  return mesh;
}

export function wreck(book,scene,root,size) {
  const active=[], chips=[];
  let cloud=null, seed=137, phase=0;
  const prev=new T.Vector3(), velocity=new T.Vector3(), direction=new T.Vector3();
  const transform=new T.Object3D(), color=new T.Color();
  const box=new T.Box3(), local=new T.Vector3(), extent=new T.Vector3();
  let fresh=true,lastStrike=-1;
  const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const between=(a,b)=>a+(b-a)*rnd();

  function spray(point,drift,count,material) {
    if(!cloud) cloud=flakes(book,scene);
    const glass=material==='glass', wood=material==='wood', swatch=palette[material]||colors;
    // Only one shared instance buffer, even during a cabin blowout.
    if(glass&&chips.length+count>112) chips.splice(0,chips.length+count-112);
    for(let i=0;i<count&&chips.length<112;i++) {
      const width=between(.034,glass?.134:.193)*Math.sqrt(size);
      const p=point.clone().add(new T.Vector3(between(-.3,.3),between(-.1,.2),between(-.4,.4)));
      const v=drift.clone().add(new T.Vector3(between(-3.6,3.6),between(.2,4.9),between(-3.6,3.6)));
      chips.push({p,v,age:0,spin:between(-11.4,11.4),w:width,l:between(.6,wood?3.2:2.3)*width,
        thin:glass?.052:wood?.31:.48,pigment:swatch[Math.floor(rnd()*swatch.length)],
        ttl:glass?between(1.1,2.64):between(2.1,4.25),water:null});
    }
  }

  function release(part,state,dt) {
    const node=part.node, d=part.motion;
    const gun=d?.rig==='gun',mast=d?.rig==='mast',glass=d?.material==='glass';
    const mass=gun?2.62:mast?.69:part.weight||1;
    // Re-parent around the real bounding centre. All child closures, glazing,
    // propellers and lamp housings keep their world transforms at the instant
    // of fracture. A crew member separates as one animated body.
    box.setFromObject(node);
    const center=scene.worldToLocal(box.getCenter(new T.Vector3()));
    box.getSize(extent);
    const anchor=new T.Group();
    anchor.name='wreck · '+part.name;
    anchor.position.copy(center);
    scene.add(anchor);
    anchor.attach(node);
    part.free=true;
    node.userData.free=true;
    const radial=direction.copy(center).sub(root.position);
    radial.y=0;
    if(radial.lengthSq()<.01) radial.set(between(-1,1),0,between(-1,1));
    radial.normalize();
    const speed=between(1.15,2.65)*Math.sqrt(size)/Math.max(.64,Math.sqrt(mass));
    const v=velocity.clone().multiplyScalar(d?.91:part.person?.79:.733).addScaledVector(radial,speed*(d?.185:1));
    const heavy=mass>=1.39;
    v.y=clamp(v.y,-1.17,2.41)+(d?0:part.person?1.24:between(.58,3.39)/(heavy?1.38:1));
    const limit=part.person?.45:clamp(3.9/(.8+extent.length()*.49),.44,3.6);
    const spin=new T.Vector3(between(-1,1),between(-.75,.75),between(-1,1)).normalize().multiplyScalar(limit);
    if(part.mast) {
      spin.x=between(.18,.41);
      spin.z=(rnd()>.5?1:-1)*between(1.17,1.56);
    }
    launch(part,state,root,center,v,spin,mass);
    const radius=clamp(Math.min(extent.length()*.19,extent.y*.43),.095,.93);
    const delay=gun||glass?0:part.person?100:(d?.float??(mast?8:heavy?.15:mass>.92?.72:between(1.02,2.93)));
    const life=part.person?10:glass?3.4:Math.max(13,Math.min(22,delay+4));
    active.push({part,anchor,spin,v,age:0,radius,mass,delay,life,gun,glass,span:extent.length()});
    if(!part.person) spray(center,v,d?.kind==='impact'?(d.scratch?2:4):state.dead?4:glass?16:d?6:9,d?.material);
  }

  function move(dt,water) {
    phase++;
    for(let i=active.length-1;i>=0;i--) {
      const a=active[i];
      a.age+=dt;
      if(a.age>a.life) {
        a.anchor.removeFromParent();
        a.part.dispose?.();
        active.splice(i,1);
        continue;
      }
      const p=a.anchor.position, v=a.v, h=water(p.x,p.z);
      // After first contact, closed-cell cushions and timber heave in
      // surface-relative coordinates. A towering crest can otherwise pass
      // straight through a floating mast in less than one simulation second.
      const floats=a.delay>3.4&&a.age<a.delay;
      if(floats&&a.contacted) p.y+=(h-a.previousSea)*.987;
      a.previousSea=h;
      const wet=clamp(.5+(h-p.y)/(a.radius*2));
      if(wet>.05&&!a.contacted) {
        a.contacted=true;
        if(floats)v.y=clamp(v.y,-3.89,2.731);
      }
      const lost=clamp((a.age-a.delay)/1.47);
      // The displaced volume decays as the compartments fill. Intact foam
      // and the skipper's PFD remain positively buoyant for longer.
      const lift=a.gun?.14:a.glass?.32:(a.part.person?2.89:2.09-.46*a.mass)*(1-.93*lost);
      const damping=Math.exp(-(wet*(a.gun?1.13:2.71)+.067)*dt);
      v.y=(v.y+9.81*dt*(lift*wet-1))*damping;
      if(floats&&a.contacted){
        v.y+=clamp(h-p.y,-3,4)*dt*13.21;
        v.y*=Math.exp(-dt*3.85);
        alignSpar(a,water,dt,Math.max(.36,wet));
      }
      v.x*=damping; v.z*=damping;
      p.addScaledVector(v,dt);
      const angularSpeed=a.spin.length();
      if(angularSpeed>.001) a.anchor.rotateOnWorldAxis(direction.copy(a.spin).multiplyScalar(1/angularSpeed),angularSpeed*dt);
      a.spin.multiplyScalar(Math.exp(-(wet*(a.part.longAxis?5.51:1.38)+.091)*dt));
      const light=clamp(1-a.age*(a.part.person?1.08:.57))*(.62+.38*Math.cos(a.age*24));
      a.part.volt.value.x=light;
      for(const {m,intensity} of a.part.lamps) m.opacity=intensity*light;
    }
    if(!cloud) return;
    for(let i=chips.length-1;i>=0;i--) {
      const c=chips[i];
      c.age+=dt;
      if(c.age>=c.ttl) {chips.splice(i,1);continue;}
      const p=c.p, v=c.v;
      if(c.water===null||(phase+i)%6===0) c.water=water(p.x,p.z);
      const wet=clamp((c.water-p.y)*3+.5);
      v.y-=dt*(9.81-wet*6.35);
      v.multiplyScalar(Math.exp(-(.21+wet*3.92)*dt));
      p.addScaledVector(v,dt);
      const life=clamp((c.ttl-c.age)*1.4), rot=c.age*c.spin;
      transform.position.copy(p);
      transform.rotation.set(rot,i+.58*rot,rot*.81);
      transform.scale.set(c.l*life,c.w*c.thin*life,c.w*life);
      transform.updateMatrix();
      cloud.setMatrixAt(i,transform.matrix);
      cloud.setColorAt(i,color.setHex(c.pigment));
    }
    cloud.count=chips.length;
    cloud.visible=!!chips.length;
    cloud.instanceMatrix.needsUpdate=true;
    if(cloud.instanceColor) cloud.instanceColor.needsUpdate=true;
  }
  function step(state,dt,water) {
    const replay=fresh&&!!state._replayStart;
    if(dt>0) move(dt,water);
    if(fresh||dt<=0) velocity.set(Math.sin(state.heading)*state.speed,0,-Math.cos(state.heading)*state.speed);
    else {
      const delta=local.copy(root.position).sub(prev).multiplyScalar(1/dt);
      if(delta.lengthSq()<62*62) velocity.lerp(delta,1-Math.exp(-6*dt));
    }
    prev.copy(root.position); fresh=false;
    root.updateWorldMatrix(true,true);
    if(state.strike?.tick>lastStrike) {
      // Several fixed simulation steps can run between displayed frames.
      // Reconstruct old holes on replay, but never launch old fragments again.
      const pending=state.strikes?.length?state.strikes:[state.strike];
      for(const hit of pending)if(hit.tick>lastStrike) {
        split(book,root,hit,replay,p=>release(p,state,dt));
        lastStrike=hit.tick;
      }
    }
    for(const part of book.pieces) {
      if(part.free) continue;
      const health=clamp((part.getHealth?part.getHealth(state):state.parts?.[part.key])??1);
      const loss=clamp((.79-health)*1.43), t=state.t||0;
      const prior=part.health??1;
      part.health=health;
      if(replay&&health<=0) {
        part.free=true;
        part.node.userData.free=true;
        part.node.removeFromParent();
        continue;
      }
      if(state.dead||fracture(part,state,dt,health)) {
        part.node.updateWorldMatrix(false,true);
        release(part,state,dt);
        continue;
      }
      if(!part.motion && part.key!=='core' && !part.handheld) {
        const left=part.key==='port', right=part.key==='starboard';
        const wear=loss*loss, lean=left?1:right?-1:0;
        part.node.rotation.z=wear*(part.mast?.147+.011*Math.sin(5*t):lean*.094);
        part.node.rotation.x=wear*(part.key==='bow'?-.068:part.key==='stern'?.051:0);
        part.node.position.y=wear*-.022*size;
        if(!replay&&prior-health>.177&&health<.7) {
          box.setFromObject(part.node);
          spray(scene.worldToLocal(box.getCenter(local)),velocity,3);
        }
      }
      const amp=health<.47&&Math.sin(t*19+part.name.length)+Math.cos(t*6.1)<-.67?.093:1;
      const power=amp*(part.light??1);
      part.volt.value.set(power,loss);
      for(const {m,intensity} of part.lamps) m.opacity=intensity*power;
    }
  }
  function dispose() {
    if(cloud){cloud.removeFromParent();cloud.dispose();}
    for(const {anchor,part} of active) {
      anchor.removeFromParent();
      part.dispose?.();
    }
    active.length=chips.length=0;
  }
  // A clean preview or trial can use its already uploaded mesh again.
  // Never reuse a missing spar, pierced panel, or outstanding fragment.
  function rearm(){
    if(lastStrike>=0||active.length||chips.length||book.pieces.some(p=>p.free||p.health<1))return false;
    fresh=true;return true;
  }
  return {step,dispose,rearm};
}
