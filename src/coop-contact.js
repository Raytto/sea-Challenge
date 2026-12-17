// One horizontal capsule per hull. Its keel rises and falls along the pitch
// axis. The chine at the contact point moves vertically with the roll too.
// Masses are gameplay ratios, independent of the hull fragility coefficients.
import {SHIPS,floatHull} from './sim.js';
import {deckImpact} from './encounters.js';

const {abs,cos,sin,sqrt,min,max,ceil,round}=Math;
const fix=n=>round(1e6*n)/1e6;
const limit=(n,a,b)=>min(b,max(a,n));
const MASS={galleon:16,yacht:7,kayak:.72,speed:2.25,panel:.65,surf:.35,swim:.27};
const release=.22;

export function traceHull(s,f={}) {
  const h=SHIPS[s.id];
  f.s=s;f.h=h;
  f.x=s.x;f.z=s.z;f.y=s.y;f.angle=s.heading;
  f.pitch=s.pitch;f.roll=s.roll;
  f.half=h.length*.5;f.radius=h.beam*.5;
  f.invMass=1/MASS[s.id];
  f.invInertia=12*f.invMass/(h.length*h.length+h.beam*h.beam);
  f.moved=false;
  return f;
}

function axis(angle,pitch,h) {
  const l=(h.length-h.beam)*.5*max(.12,cos(pitch));
  return {x:sin(angle)*l,z:-cos(angle)*l};
}

// Distance to a support capsule, also used for a falling arm. Sampling the
// swept relative path lets a narrow boat claim a moving log with its bow.
export function inReach(s,x,z,extra) {
  const h=SHIPS[s.id],r=h.beam*.5+extra;
  const ux=sin(s.heading),uz=-cos(s.heading);
  const half=(h.length-h.beam)*.5*max(.12,cos(s.pitch));
  const dx=x-s.x,dz=z-s.z,u=limit(dx*ux+dz*uz,-half,half);
  return (dx-u*ux)**2+(dz-u*uz)**2<=r*r;
}

export function crossedLog(f,log) {
  const s=f.s,dx=log.x-s.x,dz=log.z-s.z;
  const r=f.half+.76+abs(f.dx)+abs(f.dz);
  if (dx*dx+dz*dz>r*r) return false;
  if (inReach(s,log.x,log.z,.75)) return true;
  if (s.tick===log.tick) return false;
  // Linearise the relative trajectory in boat space across this short
  // step. The closest point lies either on the beam or on one end cap.
  const x=log.x-(log.vx||0)/60-f.x,z=log.z-(log.vz||0)/60-f.z;
  const side=x*cos(f.angle)+z*sin(f.angle),along=x*sin(f.angle)-z*cos(f.angle);
  const vx=dx*cos(s.heading)+dz*sin(s.heading)-side;
  const vz=dx*sin(s.heading)-dz*cos(s.heading)-along;
  const len=f.half-f.radius,l=len*max(.12,cos(f.pitch)),dl=len*max(.12,cos(s.pitch))-l;
  const limit2=(f.radius+.75)**2;
  function touches(t) {
    const u=limit(t,0,1);
    const gap=max(0,abs(along+u*vz)-(l+u*dl));
    return (side+u*vx)**2+gap*gap<=limit2;
  }
  if(touches(vx?-side/vx:0)) return true;
  for(const sign of [-1,1]) {
    const v=vz-sign*dl,v2=vx*vx+v*v;
    if(v2&&touches(-(side*vx+(along-sign*l)*v)/v2)) return true;
  }
  return false;
}

// Spawn probes are conservative in height. A ship on a nearby crest can be
// at sea level again by the time it reaches the new player.
export function safeSpawn(s,others) {
  const h=SHIPS[s.id],l=(h.length-h.beam)/2;
  for(const other of others) {
    if (other.dead) continue;
    const o=SHIPS[other.id],dx=other.x-s.x,dz=other.z-s.z;
    const far=(h.length+o.length)*.5+o.maxSpeed*1.2+9;
    if(dx*dx+dz*dz>far*far) continue;
    const pad=(h.beam+o.beam)*.5+2.2;
    const yaw=limit(other.yawRate,-2,2);
    for(let j=0;j<=8;j++) {
      const t=j/8,angle=other.heading+yaw*t;
      const a=axis(angle,0,o);
      const x=dx+t*other.vx,z=dz+t*other.vz;
      // Closest points between an upright segment and the moving axis.
      const u=abs(a.x)<1e-8?0:limit(-x/a.x,-1,1);
      const v=limit(z+u*a.z,-l,l);
      const b=limit(((v-z)*a.z-x*a.x)/(a.x*a.x+a.z*a.z),-1,1);
      const gap=max(0,abs(z+b*a.z)-l);
      if ((x+b*a.x)**2+gap*gap<pad*pad) return false;
    }
  }
  return true;
}

function motion(f) {
  const s=f.s;
  f.dx=s.x-f.x;f.dz=s.z-f.z;
  const turn=s.heading-f.angle;
  f.turn=turn>Math.PI?turn-2*Math.PI:turn< -Math.PI?turn+2*Math.PI:turn;
  f.rotation=f.half*(abs(f.turn)+abs(s.pitch-f.pitch));
}

function pose(f,t) {
  const s=f.s,angle=f.angle+f.turn*t;
  const pitch=f.pitch+(s.pitch-f.pitch)*t,roll=f.roll+(s.roll-f.roll)*t;
  return {x:f.x+f.dx*t,z:f.z+f.dz*t,y:f.y+(s.y-f.y)*t,
    ux:sin(angle),uz:-cos(angle),l:(f.half-f.radius)*max(.12,cos(pitch)),
    slope:sin(pitch)/max(.12,cos(pitch)),bank:sin(roll)*cos(pitch)};
}

function elevation(p,x,z) {
  const dx=x-p.x,dz=z-p.z;
  return p.y+(dx*p.ux+dz*p.uz)*p.slope+(dz*p.ux-dx*p.uz)*p.bank;
}

// Closest pair on the projected keel segments. For parallel beams use
// the overlap midpoint to avoid an arbitrary torque at the first endpoint.
function sample(a,b,t,pad=0) {
  const p=pose(a,t),q=pose(b,t),dx=q.x-p.x,dz=q.z-p.z;
  const u=dx*p.ux+dz*p.uz,v=dx*q.ux+dz*q.uz,c=p.ux*q.ux+p.uz*q.uz;
  const den=1-c*c;
  let i=den>1e-5?limit((u-c*v)/den,-p.l,p.l):
    (max(-p.l,u-q.l)+min(p.l,u+q.l))*.5;
  const j=limit(c*i-v,-q.l,q.l);
  i=limit(u+c*j,-p.l,p.l);
  const x=p.x+i*p.ux,z=p.z+i*p.uz;
  const ex=q.x+j*q.ux-x,ez=q.z+j*q.uz-z;
  const r=a.radius+b.radius,rr=ex*ex+ez*ez;
  if(rr>(r+pad)**2) return null;
  const d=sqrt(rr);
  // Exact intersections only arise from an initially overlapping pair.
  const side=(dz*p.ux-dx*p.uz)<0?-1:1;
  const nx=d>1e-7?ex/d:-side*p.uz,nz=d>1e-7?ez/d:side*p.ux;
  const cx=x+nx*(a.radius+(d-r)*.5),cz=z+nz*(a.radius+(d-r)*.5);
  if(abs(elevation(p,cx,cz)-elevation(q,cx,cz))>.79*r+.14+pad) return null;
  return {a,b,t,p,q,nx,nz,x:cx,z:cz,depth:r-d};
}

function sweep(a,b) {
  // Relative swept bounding circles eliminate most of the 435 pairs.
  const dx=b.x-a.x,dz=b.z-a.z,vx=b.dx-a.dx,vz=b.dz-a.dz;
  const v2=vx*vx+vz*vz,r=a.half+b.half;
  const t=v2?limit(-(dx*vx+dz*vz)/v2,0,1):0;
  if((dx+t*vx)**2+(dz+t*vz)**2>r*r) return null;
  const travel=sqrt(v2)+a.rotation+b.rotation;
  const steps=limit(ceil(travel/(.32*(a.radius+b.radius))),1,128);
  let h=sample(a,b,0);
  if (h) return h;
  for(let i=1;i<=steps;i++) {
    h=sample(a,b,i/steps);
    if (!h) continue;
    let lo=(i-1)/steps,hi=i/steps;
    for(let j=0;j<7;j++) {
      const mid=(lo+hi)*.5,hit=sample(a,b,mid);
      if(hit) {hi=mid;h=hit;} else lo=mid;
    }
    return h;
  }
  return null;
}

function component(f,p,h) {
  const s=f.s,rx=h.x-p.x,rz=h.z-p.z;
  const along=(rx*p.ux+rz*p.uz)/f.half;
  const side=Math.sign(rz*p.ux-rx*p.uz)||1;
  const part=along>.64?'bow':along<-.64?'stern':side>0?'starboard':'port';
  return {s,f,p,part,side,along,rx,rz,
    vx:s.vx-s.yawRate*rz,vz:s.vz+s.yawRate*rx,
    lever:rx*h.nz-rz*h.nx,tangent:rx*h.nx+rz*h.nz};
}

// Preserve the orbital current in the world velocity. Only the impulse is
// projected onto the keel and chine, since navigate() already accounts for
// the current when rebuilding the world velocity on the next step.
function push(v,h,jn,jt) {
  const {s,f}=v,x=(jn*h.nx-jt*h.nz)*f.invMass,z=(jn*h.nz+jt*h.nx)*f.invMass;
  const sn=sin(s.heading),cs=cos(s.heading);
  s.vx=fix(s.vx+x);s.vz=fix(s.vz+z);
  s.speed=fix(s.speed+(x*sn-z*cs)/max(.4,cos(s.pitch)));
  s._side=fix(s._side+x*cs+z*sn);
  s.yawRate=fix(limit(s.yawRate+(v.lever*jn+v.tangent*jt)*f.invInertia,-2.8,2.8));
  if(h.t<1) {
    s.x=fix(s.x+x*(1-h.t)/60);
    s.z=fix(s.z+z*(1-h.t)/60);
  }
  f.moved=true;
  motion(f);
}

const key=(a,b)=>a.s.seatId*32+b.s.seatId;
function resolve(w,h,impacts) {
  const {a,b,nx,nz}=h,A=component(a,h.p,h),B=component(b,h.q,h);
  const dx=A.vx-B.vx,dz=A.vz-B.vz,vn=dx*nx+dz*nz;
  const inv=a.invMass+b.invMass;
  if(vn>.0001) {
    const effective=1/(inv+A.lever**2*a.invInertia+B.lever**2*b.invInertia);
    const j=1.11*effective*vn;
    const slide=(dz*nx-dx*nz)/(inv+A.tangent**2*a.invInertia+B.tangent**2*b.invInertia);
    const tangent=limit(slide,-.13*j,.13*j);
    push(A,h,-j,-tangent);
    push(B,h,j,tangent);
    const id=key(a,b);
    let pair=w.contacts.get(id);
    if(!pair) {
      pair={a:a.s.lifeId,b:b.s.lifeId,began:w.tick,maxImpulse:j};
      w.contacts.set(id,pair);
      impacts.push({A,B,x:h.x,z:h.z,nx,nz,j,vn,energy:.5*effective*vn*vn});
    } else pair.maxImpulse=max(pair.maxImpulse,j);
  }
  // Separating hulls have no impulse or damage. Correct only the *remaining*
  // overlap at the end of the step, never the depth of a stale swept contact.
  const end=h.t===1?h:sample(a,b,1);
  if(!end || end.depth<=.0005) return;
  const correction=(end.depth+.001)/inv;
  for(const f of [a,b]) {
    const delta=correction*f.invMass*(f===a?-1:1);
    f.s.x=fix(f.s.x+end.nx*delta);f.s.z=fix(f.s.z+end.nz*delta);
    f.moved=true;motion(f);
  }
}

// The caller supplies all live ships sorted by seatId. Recheck changed
// paths after the earliest contact, then iterate the corrected contact group.
export function solveContacts(w,frames) {
  const impacts=[],pending=[],n=frames.length;
  for(const f of frames) motion(f);
  if(w.contacts.size) {
    for(const [id,pair] of w.contacts) {
      const a=frames.find(f=>f.s.seatId===(id>>5));
      const b=frames.find(f=>f.s.seatId===(id&31));
      if(!a||!b||a.s.lifeId!==pair.a||b.s.lifeId!==pair.b||!sample(a,b,0,release)) {
        w.contacts.delete(id);
      }
    }
  }
  for(let i=0;i<n;i++) for(let j=i+1;j<n;j++) {
    const h=sweep(frames[i],frames[j]);
    if(h) pending.push(h);
  }
  if(!pending.length) return impacts;
  pending.sort((x,y)=>x.t-y.t||key(x.a,x.b)-key(y.a,y.b));
  for(let h of pending) {
    if(h.a.moved||h.b.moved) h=sweep(h.a,h.b);
    if(h) resolve(w,h,impacts);
  }
  for(let pass=0;pass<3;pass++) {
    for(let i=0;i<n;i++) for(let j=i+1;j<n;j++) {
      const a=frames[i],b=frames[j];
      if(!a.moved&&!b.moved) continue;
      if((a.s.x-b.s.x)**2+(a.s.z-b.s.z)**2>(a.half+b.half)**2) continue;
      const h=sample(a,b,1);
      if(h) resolve(w,h,impacts);
    }
  }
  for(const f of frames) if(f.moved) floatHull(f.s,f.h,'contact');
  return impacts;
}

function damage(v,impact,other) {
  const {s,f,side,part,along}=v,armor=part==='bow'?.76:part==='stern'?1.06:1.19;
  const severity=impact.energy*f.invMass*f.h.fragility*armor*(1-.38*s.brace);
  const stress=impact.vn<.8?0:min(1.65,.009*severity);
  const loss=fix(max(0,stress-.022)/s.hardness);
  v.loss=loss;
  if(!stress) return;
  const local=fix((3.2*stress+.009*impact.vn)/s.hardness);
  const p=s.parts;
  if(s.id!=='swim') p[part]=fix(max(0,p[part]-local));
  if(s.id!=='swim'&&(part==='stern'||s.id==='kayak')) {
    p.drive=fix(max(0,p.drive-local*(s.id==='kayak'?.85:.69)));
    p.rudder=fix(max(0,p.rudder-local*.82));
  }
  if(s.rig||s.cabin) deckImpact(s,side,along,stress*1.54);
  s.health=fix(max(0,s.health-loss));
  if(s.id!=='swim') s.flood=fix(min(1,s.flood+loss*(.29+.17*(1-p[part]))));
  s.hit=max(s.hit,min(1,stress*1.64));
  if(!s.cabin?.knocked) s._rollV=fix(s._rollV-side*min(4.5,stress*3.2));
  s._pitchV=fix(s._pitchV-along*min(2.1,stress*1.75));
  if(s.collision?.tick!==s.tick||loss>s.collision.loss) {
    s.collision={tick:s.tick,part,side,loss,other:other.s.seatId};
  }
}

export function damageContact(c) {
  damage(c.A,c,c.B);
  damage(c.B,c,c.A);
}

const mm=v=>round(v*1000)/1000;
function report({s,part,loss}) {
  return {seatId:s.seatId,lifeId:s.lifeId??1,part,partAfter:s.parts[part],loss,
    hp:s.health,flood:s.flood,x:mm(s.x),z:mm(s.z),vx:mm(s.vx),vz:mm(s.vz),
    heading:mm(s.heading),yawRate:mm(s.yawRate)};
}
export function collisionEvent(c,tick) {
  return {type:'CollisionResolved',tick,contact:{x:mm(c.x),z:mm(c.z),
    normalX:mm(c.nx),normalZ:mm(c.nz)},ships:[report(c.A),report(c.B)]};
}
