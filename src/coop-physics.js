// Authoritative room steps and local helm prediction. One call = 1/60 s.
// Only stepWorld owns the shared actors, contacts, pickups and fatalities.
import {fieldKey} from './tide.js';
import {playable} from './catalog.js';
import {SHIPS,createSim,beginStep,floatHull,crossSea,finishStep,forecast,syncSea,water} from './sim.js';
import {timing,lightReach,heavyReach,armSection,armPower,publicStrike} from './encounters.js';
import {traceHull,safeSpawn,inReach,crossedLog,solveContacts,damageContact,collisionEvent} from './coop-contact.js';
export {syncSea};

const {abs,min,max,sin,cos,atan2,hypot,floor,round,imul}=Math;
const fix=x=>round(x*1e6)/1e6;
const mm=x=>round(x*1000)/1000;
const sat=x=>max(0,min(1,x));
const d2=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2;
const ANCHOR=1,ATTACK=2,WOOD=3,DAMAGE=4;
const roomActors=new WeakSet();

// 32-bit avalanche, modulo 2^32 multiplication and unsigned shifts.
// A new drawing detail, supply or seat can never consume an attack roll.
export function roomRandom(seed,stream,index,lane=0) {
  let n=seed^imul(stream,0x9e3779b9)^imul(index,0x51d7348d)^imul(lane,0x2c1b3c6d);
  n=imul(n^(n>>>16),0x7feb352d);
  n=imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
}

const formation=[];
for(let row=-2;row<=2;row++) for(let col=0;col<6;col++) {
  const x=20*col-50+((row&1)?5:-5),z=row*44;
  formation.push({x,z,d:x*x+z*z});
}
formation.sort((a,b)=>a.d-b.d||a.z-b.z||a.x-b.x);

export function createWorld(seed,waiting=false,tick=0) {
  if(!Number.isInteger(seed)||!Number.isSafeInteger(tick)||tick<0) throw new RangeError('Bad room clock');
  const w={seed,tide:fieldKey(seed),waiting,tick,monsters:[],splashes:[],supplies:[],monsterLevel:0,
    contacts:new Map(),_frames:[],_monsters:0,_attacks:0,_intent:null,_nextAttack:90*60,
    _supplies:0,_batch:0,_nextSupply:30*60};
  if(!waiting) populate(w,[],[],true);
  return w;
}

// Use a representative of the main group, never an average point far out
// at sea between two groups. This runs only for births or relocations.
function focus(ships) {
  let best=null,score=-1;
  for(const s of ships) {
    let count=0;
    for(const v of ships) if(d2(s,v)<140**2) count++;
    if(count>score) {score=count;best=s;}
  }
  return best;
}

export function spawn(w,seatId,ship,otherVessels=[]) {
  if(!Number.isInteger(seatId)||seatId<1||seatId>30||!playable.includes(ship))
    throw new RangeError('Invalid vessel');
  if(otherVessels.some(v=>!v.dead&&v.seatId===seatId)) throw new RangeError('Duplicate seat');
  const s=createSim(ship,w.seed,w.waiting?1:0,w);
  s.seatId=seatId;s.waiting=w.waiting;s.claims=[];s.patches={};
  s._damageSeed=floor(roomRandom(w.seed,DAMAGE,seatId)*4294967296);
  s._offline=false;s._helm=0;s._nextHelm=0;s._nextMark=0;
  // A single formation offset keeps even the widest front and back ranks
  // between rows 0 and 1. Never align the wave to an individual vessel.
  let x0=0,z0=w.waiting?0:130-s._origin;
  if(w.waiting&&otherVessels.length) {
    const nearby=otherVessels.filter(v=>!v.dead&&v.x*v.x+v.z*v.z<150**2);
    const group=focus(nearby);
    if(group) {x0=round(group.x/20)*20;z0=round(group.z/44)*44;}
  }
  function tryPoint(x,z) {
    s.x=x+x0;s.z=z+z0;
    if(!safeSpawn(s,otherVessels)) return false;
    syncSea(s,w.tick,true);
    return !w.waiting||s.eta>=.85;
  }
  for(const p of formation) if(tryPoint(p.x,p.z)) return s;
  // Live manoeuvres can block more than one starting berth. Widen the
  // search rather than spawning inside another ship for the solver to fix.
  for(let ring=3;ring<=12;ring++) {
    for(let i=-ring;i<=ring;i++) for(const sign of [-1,1]) {
      if(tryPoint(20*ring*sign,44*i)||tryPoint(20*i,44*ring*sign)) return s;
    }
  }
  throw new RangeError('No safe berth');
}

function helm(s,mask) {
  s._offline=mask===-1;
  if(!s._offline) {s._nextHelm=0;return mask;}
  if(s.tick>=s._nextHelm) {
    s._nextHelm=s.tick+12;
    const h=SHIPS[s.id];
    const bearing=s.waveHeading-s.heading-s.yawRate*(h.yawLag+.08);
    const turn=atan2(sin(bearing),cos(bearing));
    const threshold=s.id==='kayak'?.20:s.stance!==undefined?.10:.075;
    const steering=turn>threshold?8:turn< -threshold?4:0;
    const target=s.optimal*(s.id==='kayak'||s.stance!==undefined?1.05:.95);
    const lever=s.rig&&s.rig.pressure>1&&s.rig.trim>.34?2:s.speed<target?1:0;
    s._helm=steering|lever; // Never brace, toggle a mast or seek pickups.
  }
  return s._helm;
}

// Public monster clocks. The body fades before relocation, while its
// partner stays in the same broad sector and never overlaps a telegraph.
function fade(m,tick) {
  if(m.retiring) return sat(m.fadeFrom-(tick-m.retiredAt)/78);
  return sat((tick-m.born)/(m.role==='watch'?490:94));
}
function retire(w,m,events) {
  if(m.retiring||m.phase!=='idle') return;
  m.retiring=true;m.chasing=false;m.aggressive=false;
  m.retiredAt=w.tick;m.fadeFrom=m.alpha;
  events.push({type:'MonsterRetired',tick:w.tick,monsterId:m.id});
}

function anchor(w,ships,role,events,initial) {
  const id=++w._monsters,roll=i=>roomRandom(w.seed,ANCHOR,id,i);
  const first=w.monsters.find(m=>m.role==='first'&&!m.retiring);
  const group=focus(ships);
  const x=group?.x??0,z=group?.z??0;
  const side=roll(1)<.5?-1:1,distant=role==='shade';
  const size=fix(.85+.30*roll(2));
  const height=fix(distant?1440+520*(size-1):695+310*(size-1));
  const aggressive=role==='first'||role==='second';
  const range=lightReach(w.monsterLevel/10);
  const heading=role==='second'&&first?atan2(first.x-x,z-first.z)+side*(.79+.24*roll(3)):
    side*(.12+.24*roll(3));
  const r=distant?1790+315*roll(4):aggressive?range-54-46*roll(4):1080;
  const m={id,role,x:mm(x+sin(heading)*r),z:mm(z-cos(heading)*r),
    heading,side,size,height,distant,aggressive,retiring:false,chasing:false,
    born:w.tick-(initial?490:0),alpha:initial?1:0,distance:mm(r),phase:'idle',progress:0,
    range,slamRange:heavyReach(w.monsterLevel/10),locked:false,hit:false,missed:false,
    targetX:x,targetZ:z,targetY:0,contactU:1,radius:0,dangerRadius:0};
  roomActors.add(m);
  w.monsters.push(m);
  events.push({type:'MonsterSpawn',tick:w.tick,monsterId:id,role,x:m.x,z:m.z});
}

function populate(w,ships,events,initial=false) {
  const t=w.tick/60;
  w.monsterLevel=t<60?2:t<90?3:fix(4+6*sat((t-90)/210));
  const shade=t<90,watch=t>=60&&t<90,first=t>=88,second=t>=300;
  let hasShade=false,hasWatch=false,hasFirst=false,hasSecond=false;
  for(let i=w.monsters.length-1;i>=0;i--) {
    const m=w.monsters[i];
    m.alpha=fade(m,w.tick);
    if(m.retiring) {
      if(!m.alpha) w.monsters.splice(i,1);
      continue;
    }
    if((m.role==='shade'&&!shade)||(m.role==='watch'&&!watch)) retire(w,m,events);
    if(m.aggressive&&m.phase==='idle') {
      m.range=lightReach(w.monsterLevel/10);
      m.slamRange=heavyReach(w.monsterLevel/10);
      if(ships.length&&w.tick%60===0) {
        const target=focus(ships),dx=target.x-m.x,dz=target.z-m.z,d=hypot(dx,dz);
        if(d<325||d>m.range+35||dz<.18*d) {
          retire(w,m,events);
          continue;
        }
        if(t>=180&&!m.chasing) {
          m.chasing=true;
          events.push({type:'MonsterChasing',tick:w.tick,monsterId:m.id});
        }
      }
      if(m.chasing) {
        const step=(.12+.19*sat((t-180)/120))/60;
        m.x=fix(m.x-sin(m.heading)*step);m.z=fix(m.z+cos(m.heading)*step);
      }
    }
    if(m.role==='shade') hasShade=true;
    if(m.role==='watch') hasWatch=true;
    if(m.role==='first') hasFirst=true;
    if(m.role==='second') hasSecond=true;
  }
  if(shade&&!hasShade) anchor(w,ships,'shade',events,initial);
  if(watch&&!hasWatch) anchor(w,ships,'watch',events,initial);
  if(first&&!hasFirst) anchor(w,ships,'first',events,initial);
  if(second&&!hasSecond) anchor(w,ships,'second',events,initial);
}

// Draw from hulls in the body's forward arc, biased toward closer lanes.
// A small share of the rolls deliberately sweeps a patch of open water.
function chooseAttack(w,ships,events) {
  const id=w._attacks+1,roll=i=>roomRandom(w.seed,ATTACK,id,i);
  let kind=id>1&&roll(1)<.28+.36*sat((w.tick/60-90)/210)?'slam':'scratch';
  let m,target;
  for(let attempt=0;attempt<2;attempt++) {
    let total=0;
    for(const actor of w.monsters) {
      if(!actor.aggressive||actor.retiring||actor.alpha<.8) continue;
      const range=kind==='slam'?actor.slamRange:actor.range;
      for(const s of ships) {
        const x=s.x-actor.x,z=s.z-actor.z,d=hypot(x,z);
        if(d>range||d<180||z*cos(actor.heading)-x*sin(actor.heading)<.32*d) continue;
        const weight=1+2*(1-d/range);
        total+=weight;
        if(roll(actor.id*32+s.seatId)*total<weight) {m=actor;target=s;}
      }
    }
    if(m||kind==='scratch') break;
    kind='scratch';
  }
  if(!m) {w._nextAttack=w.tick+30;return;}
  const a=timing[kind];
  w._attacks=id;
  const drift=roll(2)<.16?13+roll(3)*14:roll(3)*2.4,angle=roll(4)*Math.PI*2;
  w._intent={seatId:target.seatId,dx:drift*sin(angle),dz:drift*cos(angle)};
  m.phase=kind;m.started=w.tick;m.attackId=id;m.progress=0;
  m.locked=m.hit=m.missed=false;
  m.side=roll(5)<.5?-1:1;
  aim(w,m,target);
  events.push({type:'AttackStart',tick:w.tick,attackId:id,monsterId:m.id,
    startTick:w.tick,lockTick:w.tick+a.lock,contactTick:w.tick+a.contact,endTick:w.tick+a.frames,
    kind,side:m.side,previewArea:{x:m.targetX,z:m.targetZ,radius:m.dangerRadius}});
}

function aim(w,m,s) {
  // Hull pose is still T-1 here. Include the pending navigation step.
  const lead=(m.started+timing[m.phase].contact-w.tick+1)/60;
  const dx=s.x+s.vx*lead+w._intent.dx-m.x,dz=s.z+s.vz*lead+w._intent.dz-m.z;
  const heavy=m.phase==='slam',reach=heavy?m.slamRange:m.range;
  const scale=min(1,(reach-.01)/max(.01,hypot(dx,dz)));
  m.targetX=mm(m.x+dx*scale);m.targetZ=mm(m.z+dz*scale);
  armSection(m,hypot(m.targetX-m.x,m.targetZ-m.z));
  m.dangerRadius=mm(heavy?.93+.48*m.radius:2.6+m.radius);
}

function updateAttack(w,ships,events) {
  const m=w.monsters.find(m=>m.phase!=='idle');
  if(!m) {
    if(w.tick>=w._nextAttack&&ships.length) chooseAttack(w,ships,events);
    return;
  }
  const a=timing[m.phase],frame=w.tick-m.started;
  if(frame>=a.frames) {
    events.push({type:'AttackEnd',tick:w.tick,monsterId:m.id,attackId:m.attackId});
    m.phase='idle';m.progress=0;m.locked=false;
    w._intent=null;
    w._nextAttack=w.tick+round(140+160*roomRandom(w.seed,ATTACK,w._attacks,6));
    return;
  }
  m.progress=frame/a.frames;
  if(m.locked) return;
  const target=ships.find(s=>s.seatId===w._intent?.seatId);
  if(target) aim(w,m,target);
  if(frame>=a.lock) {
    m.locked=true;
    events.push({type:'AttackLocked',tick:w.tick,attackId:m.attackId,monsterId:m.id,
      x:m.targetX,z:m.targetZ,radius:m.radius,contactU:m.contactU,dangerRadius:m.dangerRadius});
  }
}

function resolveAttack(w,ships,events) {
  const m=w.monsters.find(m=>m.phase!=='idle');
  if(!m) return;
  if(ships.length) m.targetY=mm(water(ships[0],m.targetX,m.targetZ));
  if(w.tick-m.started!==timing[m.phase].contact) return;
  const hits=[];
  for(const s of ships) {
    if(!inReach(s,m.targetX,m.targetZ,m.dangerRadius)) continue;
    const hit=publicStrike(s,SHIPS[s.id],m);
    hits.push({seatId:s.seatId,lifeId:s.lifeId??1,part:hit.part,loss:hit.loss,hp:s.health});
  }
  m.hit=!!hits.length;m.missed=!m.hit;
  events.push({type:'AttackResolved',tick:w.tick,monsterId:m.id,attackId:m.attackId,kind:m.phase,hits});
  const pulse={splashId:m.attackId,attackId:m.attackId,tick:w.tick,x:m.targetX,z:m.targetZ,
    power:armPower(m),radius:m.radius,kind:m.phase,hit:m.hit};
  w.splashes.push(pulse);
  if(w.splashes.length>3) w.splashes.shift();
  events.push({type:'SplashBorn',...pulse});
}

// Presentation-only extrapolation. Never choose a target, award a hit or
// manufacture a pulse while the network is between authoritative updates.
export function animateMonsters(s,tick=s.tick) {
  // A local spectator or rehearsal can share the room's JS process.
  // Do not let interpolation lock a live attack early through an alias.
  if(s.monsters.some(m=>roomActors.has(m))) s.monsters=s.monsters.map(m=>({...m}));
  for(const m of s.monsters) {
    m.alpha=fade(m,tick);
    m.distance=hypot(m.x-s.x,m.z-s.z);
    const a=timing[m.phase];
    if(!a) continue;
    const frame=tick-m.started;
    m.progress=sat(frame/a.frames);
    m.locked=frame>=a.lock;
    m.targetY=mm(water(s,m.targetX,m.targetZ));
  }
  return s.monsters;
}

function supplies(w,ships,events) {
  for(let i=w.supplies.length-1;i>=0;i--) {
    const p=w.supplies[i];
    if(p.expires<=w.tick) {
      w.supplies.splice(i,1);
      events.push({type:'SupplyExpired',tick:w.tick,id:p.id});
    } else if(p.tick===undefined||p.tick<w.tick) {
      p.x=fix(p.x+(p.vx||0)/60);p.z=fix(p.z+(p.vz||0)/60);
      if(p.markedUntil<=w.tick) p.markedBy=p.markedUntil=0;
    }
  }
  if(!ships.length||w.tick<w._nextSupply) return;
  const index=++w._batch,roll=i=>roomRandom(w.seed,WOOD,index,i);
  const slow=ships.filter(s=>s.id==='kayak'||s.stance!==undefined);
  const count=1+floor(3*roll(1));
  for(let i=0;i<count;i++) {
    const pool=i===0&&slow.length?slow:ships;
    const s=pool[floor(roll(3+i*5)*pool.length)],h=SHIPS[s.id];
    const lead=h.length*.5+max(7,s.speed*(2.2+1.9*roll(4+i*5)),.95*h.maxSpeed);
    const side=(roll(5+i*5)-.5)*h.beam*.72;
    const x=s.x+lead*sin(s.heading)+side*cos(s.heading);
    const z=s.z-lead*cos(s.heading)+side*sin(s.heading);
    if(i&&w.supplies.some(p=>(x-p.x)**2+(z-p.z)**2<36)) continue;
    const p={id:++w._supplies,tick:w.tick,x:mm(x),z:mm(z),expires:w.tick+2400,
      vx:mm(.24*(roll(6+i*5)-.5)),vz:mm(.05+.18*roll(7+i*5)),markedBy:0,markedUntil:0};
    w.supplies.push(p);
    events.push({type:'SupplySpawn',...p});
  }
  w._nextSupply=w.tick+1500+floor(601*roll(2));
}

export function markSupply(w,s,id) {
  if(w.waiting||!s||s.dead||s._offline||s.tick!==w.tick||w.tick<s._nextMark) return null;
  const p=w.supplies.find(p=>p.id===id);
  if(!p||p.tick>w.tick||p.expires<=w.tick||d2(p,s)>180**2||p.markedUntil>w.tick) return null;
  s._nextMark=w.tick+240;
  p.markedBy=s.seatId;p.markedUntil=min(w.tick+600,p.expires);
  return {type:'SupplyMarked',tick:w.tick,id,seatId:s.seatId,markedUntil:p.markedUntil};
}

const sections=['bow','port','starboard','stern'];
function repair(w,f,events) {
  const s=f.s;
  if(s._offline||s.dead||(s.id==='swim'&&s.stance>.25)) return;
  for(const p of w.supplies) {
    if(p.tick>w.tick||p.expires<=w.tick||s.claims.includes(p.id)||!crossedLog(f,p)) continue;
    let part=null,worst=1;
    for(const key of sections) {
      if(s.parts[key]<worst&&!(s.patches[key]>w.tick)) {part=key;worst=s.parts[key];}
    }
    if(!part&&s.health>=1) continue;
    if(part&&worst>0) s.parts[part]=fix(min(1,worst+.12));
    else if(part) s.patches[part]=w.tick+20*60;
    s.health=fix(min(1,s.health+.03));
    s.claims.push(p.id);
    events.push({type:'RepairApplied',tick:w.tick,id:p.id,seatId:s.seatId,
      part,partAfter:part?s.parts[part]:null,hp:s.health,patchedUntil:s.patches[part]||0});
  }
}

function cause(s) {
  if(!s.dead||s.health>0||s.id==='swim') return;
  const wave=s.event?.tick===s.tick?s.event.loss:0;
  const lip=s.breaker?.tick===s.tick?s.breaker.loss:0;
  const ship=s.collision?.tick===s.tick?s.collision.loss:0;
  const arm=s.strike?.tick===s.tick?s.strike.loss:0;
  const biggest=max(arm,ship,lip,wave);
  if(!biggest||arm===biggest) return;
  if(ship===biggest) s.reason='船只相撞，船体破裂';
  else if(lip===biggest) s.reason='翻卷的浪头砸穿了甲板';
  else if(arm||lip) s.reason='巨浪击碎了船体';
}

function navigate(s,mask) {
  beginStep(s,helm(s,mask));
  floatHull(s,SHIPS[s.id]);
}

export function stepWorld(w,ships,masks) {
  const events=[],frames=w._frames;
  w.tick++;
  while(w.splashes.length&&w.splashes[0].tick<=w.tick-480) w.splashes.shift();
  if(!w.waiting) {
    populate(w,ships,events);
    updateAttack(w,ships,events);
    supplies(w,ships,events);
  }
  for(let i=0;i<ships.length;i++) {
    const s=ships[i];
    s.splashes=w.splashes;s.monsters=w.monsters;s.monsterLevel=w.monsterLevel;
    frames[i]=traceHull(s,frames[i]);
    navigate(s,masks?.get(s.seatId)??0);
  }
  frames.length=ships.length;
  const collisions=solveContacts(w,frames);
  for(const s of ships) crossSea(s,SHIPS[s.id],true);
  for(const c of collisions) damageContact(c);
  if(!w.waiting) resolveAttack(w,ships,events);
  for(const s of ships) {
    finishStep(s,SHIPS[s.id]);
    cause(s);
  }
  for(const c of collisions) events.push(collisionEvent(c,w.tick));
  for(const f of frames) {
    if(w.supplies.length) repair(w,f,events);
    forecast(f.s);
  }
  return events;
}

export function predict(s,mask=0) {
  if(s.dead) return s;
  if(s.splashes.length&&s.splashes[0].tick<=s.tick+1-480)
    s.splashes=s.splashes.filter(p=>p.tick>s.tick+1-480);
  navigate(s,mask);
  crossSea(s,SHIPS[s.id],true);
  finishStep(s,SHIPS[s.id]);
  // A lost correction can still contain a save. Only the room ends a life.
  s.dead=false;s.reason='';
  forecast(s);
  animateMonsters(s);
  return s;
}
