import * as T from 'three';
import {clamp} from './kit.js';

const profiles={
  // Seconds on a broken fastening, final angle, slide in metres, aft kick.
  mast:[.92,1.23,.045,.038],
  hinge:[.58,.89,.144,.167],
  slide:[.39,.47,.907,.282],
  roll:[.44,1.34,1.182,.234],
  panel:[.203,.52,.092,.067],
  glass:[.084,.21,.128,.088],
  crew:[.383,.62,.487,.106]
};
const offset=new T.Vector3(), travel=new T.Vector3(), axis=new T.Vector3();
const lerp=(a,b,f)=>a+(b-a)*f;
const signed=(side,s)=>Math.sign(typeof side==='function'?side(s):side||0);
const fallSide=s=>s.cabin?.listSide||Math.sign(-(s.roll||0))||s.cabin?.side||1;

// All geometry is authored in boat coordinates. Rotate around the actual
// fixing instead of the model origin, keeping bolts pinned until they tear.
function hinge(p,d,progress,lean,slip) {
  const [seconds,angle,slide,aft]=profiles[d.kind]||profiles.panel;
  const u=progress, side=p.side;
  const f=u*u*(1.42-.42*u);
  const h=Math.sin(Math.PI*u);
  const twist=(d.angle??angle)*f;
  const distance=(d.slide??slide)*f;
  const pitch=(d.pitch??.127)*f;
  p.node.rotation.set(pitch,side*(d.yaw??.077)*f,-side*twist+lean,'ZXY');
  offset.fromArray(d.pivot||[0,0,0]);
  p.node.position.copy(offset).sub(travel.copy(offset).applyQuaternion(p.node.quaternion));
  p.node.position.x+=side*distance+slip;
  p.node.position.y+=(d.lift??.057)*h;
  p.node.position.z+=(d.back??aft)*f;
  p.duration=d.duration??seconds;
}

// False while latched or falling around a hinge. A rig whose motion was
// already solved by the fixed-step model uses its exact last joint pose.
export function fracture(p,s,dt,hp) {
  const d=p.motion;
  if(!d||d.kind==='board') return hp<=0;
  if(d.kind==='rig') {
    if(d.rig==='mast') {
      const m=s.rig?.masts?.[d.index];
      if(m) {
        if(p.prevTilt!==undefined&&dt>0) {
          const rate=clamp((m.tilt-p.prevTilt)/dt,0,4);
          p.angularRate=lerp(p.angularRate||0,rate,1-Math.exp(-17*dt));
        }
        p.prevTilt=m.tilt;
      }
    }
    return hp<=0;
  }
  if(hp>0&&!p.breaking) {
    const loose=clamp((.78-hp)/.78)**2;
    p.side=signed(d.side,s)||fallSide(s);
    if(!loose&&!p.slip&&!p.lean) return false;
    const sway=clamp(-Math.sin(s.roll||0)+(s._rollV||0)*.038,-1,1);
    const slide=d.kind==='slide'||d.kind==='roll';
    p.slip=lerp(p.slip||0,loose*sway*(slide?.211:.014),1-Math.exp(-dt*6.61));
    p.lean=lerp(p.lean||0,-loose*(sway*.093+.013*Math.sin(s.t*15)),1-Math.exp(-dt*12));
    hinge(p,d,0,p.lean,p.slip);
    return false;
  }
  if(!p.breaking) {
    p.breaking=true;
    p.elapsed=-(d.delay||0);
    p.duration=d.duration??profiles[d.kind]?.[0]??.167;
    p.side=signed(d.side,s)||fallSide(s);
    p.node.userData.torn=true;
  }
  p.elapsed+=Math.max(0,dt);
  p.progress=clamp(p.elapsed/Math.max(.001,p.duration));
  hinge(p,d,p.progress,p.lean||0,p.slip||0);
  return p.progress>=1;
}

// Give liberated pieces both the vessel's velocity and the tangential
// velocity around their own fixing. The vectors in d are boat-local.
export function launch(p,s,root,center,v,spin,mass) {
  const d=p.motion;
  if(!d)return;
  if(d.kind==='impact') {
    v.add(d.kick);
    spin.multiplyScalar(d.scratch?1.64:1.25);
    return;
  }
  const q=root.quaternion;
  const item=d.kind==='rig', sgn=p.side||signed(d.side,s)||fallSide(s);
  if(d.kind==='board') {
    const z=p.key==='bow'?-1:p.key==='stern'?1:0;
    v.add(travel.set(z?.26*sgn:sgn*1.32,.91,1.62*z).applyQuaternion(q));
    spin.add(axis.set(2.54*z,sgn*.67,-1.37*sgn).applyQuaternion(q));
    return;
  }
  if(item&&d.rig==='mast') {
    const m=s.rig?.masts?.[d.index];
    if(!m) return;
    const dx=m.dx||0,dz=m.dz||0;
    const speed=clamp(p.angularRate||.94,.33,2.17);
    const base=offset.set(0,1.85,m.z||0).applyQuaternion(q).add(root.position);
    spin.set(dz,0,-dx).applyQuaternion(q).normalize().multiplyScalar(speed);
    v.add(travel.copy(center).sub(base).cross(spin).multiplyScalar(-.61));
    p.drift=new T.Vector3(dx,0,dz).applyQuaternion(q);
    p.drift.y=0;p.drift.normalize();
    v.addScaledVector(p.drift,4.17);
    p.longAxis=new T.Vector3(dx*Math.sin(m.tilt),Math.cos(m.tilt),dz*Math.sin(m.tilt)).applyQuaternion(q).normalize();
    return;
  }
  if(item&&d.rig==='gun') {
    const g=s.rig?.guns?.[d.index];
    const vx=g?.v??0;
    const side=Math.sign(g?.x||vx)||g?.side||sgn;
    const impulse=clamp(Math.abs(vx),1.88,11.8);
    v.add(travel.set(side*impulse,-.192,.173).applyQuaternion(q));
    spin.set(.49*side,.121,-side*(.8+impulse*.33)).applyQuaternion(q);
    return;
  }
  if(item&&d.rig==='panel') {
    const side=s.rig?.panels?.[d.index]?.side||sgn;
    v.add(travel.set(side*3.1,.4,.37).applyQuaternion(q));
    spin.add(axis.set(.63*side,1.2,-side*1.18).applyQuaternion(q));
    return;
  }
  if(item) return;
  const [seconds,angle,slide,aft]=profiles[d.kind]||profiles.panel;
  const inv=1/Math.max(.23,p.duration??seconds);
  axis.set((d.pitch??.127)*inv,sgn*(d.yaw??.077)*inv,-sgn*(d.angle??angle)*inv).applyQuaternion(q);
  if(d.pivot){
    offset.fromArray(d.pivot).applyQuaternion(q).add(root.position);
    const tangent=travel.copy(center).sub(offset).cross(axis).multiplyScalar(-.72);
    v.add(tangent.clampLength(0,4.82));
  }
  const x=clamp((d.slide??slide)*inv*1.42,.23,4.38);
  v.add(travel.set(sgn*x,Math.min(.73,.43/mass),(d.back??aft)*inv).applyQuaternion(q));
  spin.multiplyScalar(.43).addScaledVector(axis,.97);
}

export function alignSpar(a,water,dt,wet) {
  if(!a.part.longAxis||wet<.01)return;
  const u=axis.copy(a.part.longAxis).applyQuaternion(a.anchor.quaternion);
  const p=a.anchor.position,r=a.span*.36;
  const rise=water(p.x+r*u.x,p.z+r*u.z)-water(p.x-r*u.x,p.z-r*u.z);
  const mismatch=u.y-clamp(rise/Math.max(.1,2*r),-.94,.94);
  a.spin.addScaledVector(travel.set(u.z,0,-u.x),wet*mismatch*31.83*dt);
  a.v.addScaledVector(a.part.drift,.96*wet*dt);
}
