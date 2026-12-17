import {animateMonsters,predict,syncSea} from './coop-physics.js';
import {correctShip,NEAR} from './coop-wire.js';
import {createSim} from './sim.js';

const tau=2*Math.PI;
const wrap=n=>n-tau*Math.floor(n/tau+.5);
const sat=n=>Math.min(1,Math.max(0,n));
const copy=structuredClone;
function blend(a,b,f){
  const out={...b};
  for(const field of ['x','z','y','pitch','roll','speed','vx','vz','yawRate','throttle','stance','balance','lean']){
    if(Number.isFinite(a[field])&&Number.isFinite(b[field]))out[field]=a[field]+(b[field]-a[field])*f;
  }
  if(a.stroke>=0&&b.stroke>=0&&a.strokeSide===b.strokeSide)out.stroke=a.stroke+(b.stroke-a.stroke)*f;
  out.heading=wrap(a.heading+wrap(b.heading-a.heading)*f);
  return out;
}
export function sample(track,tick){
  const b=track.at(-1);
  if(!b)return;
  for(let i=1;i<track.length;i++){
    const x=track[i-1],y=track[i];
    if(y.tick>=tick)return blend(x,y,sat((tick-x.tick)/Math.max(1,y.tick-x.tick)));
  }
  const dt=Math.min(track.length===1?.46:.88,Math.max(0,(tick-b.tick)/60));
  return {...b,x:b.x+dt*b.vx,z:b.z+dt*b.vz,heading:wrap(b.heading+dt*b.yawRate)};
}

// Decouple the simulation snapshot from the renderer. Once an authoritative
// correction has landed, only the visible small residual is eased out.
export class Pilot {
  constructor(message,clock){
    const w=message.world||{waiting:true,monsters:[],splashes:[],supplies:[],tick:0,seed:1};
    const s=this.s=message.self||createSim('speed',w.seed,w.waiting?1:0,w);
    s.waiting=w.waiting;s.claims??=[];s.patches??={};
    this.watch=!message.self;
    this.id=message.self?.seatId||0;
    this.pending=[];this.history=[];this.tracks=new Map();
    this.at=clock;this.tick=w.tick;this.ms=0;this.error={x:0,y:0,z:0,heading:0};
    this.refit=null;this.inputs=0;
    this.maxCorrection=0;
    this.world(w);
    if(this.watch)syncSea(s,w.tick);
  }
  world(w){
    this.supplies=(w.supplies||[]).map(v=>({...v,positionAt:w.tick}));
    const s=this.s;
    s.monsters=w.monsters;s.splashes=w.splashes;
    s.monsterLevel=w.monsterLevel??(w.waiting?0:w.tick<3600?2:w.tick<5400?3:7);
    if(s.tick>=w.tick)animateMonsters(s);
  }
  event(e){
    if(e.type==='World'){this.world(e.world);return}
    if(e.type==='Motion'){this.motion(e.fields);return}
    const s=this.s;
    if(e.type==='SupplySpawn'){
      if(!this.supplies.some(v=>v.id===e.id))this.supplies.push({...e,positionAt:e.tick});
    }else if(e.type==='SupplyExpired'){
      this.supplies=this.supplies.filter(v=>v.id!==e.id);
    }else if(e.type==='SupplyMarked'){
      const log=this.supplies.find(v=>v.id===e.id);
      if(log)Object.assign(log,{markedUntil:e.markedUntil,markedBy:e.seatId});
    }else if(e.type==='SplashBorn'){
      if(!s.splashes.some(v=>v.splashId===e.splashId))s.splashes=[...s.splashes,e].slice(-3);
    }else if(e.type.startsWith('Attack')){
      const m=s.monsters.find(v=>v.id===e.monsterId&&v.attackId===e.attackId);
      if(!m)return;
      if(e.type==='AttackLocked')Object.assign(m,{targetX:e.x,targetZ:e.z,radius:e.radius,
        contactU:e.contactU,dangerRadius:e.dangerRadius,locked:true});
      if(e.type==='AttackResolved')Object.assign(m,{hit:!!e.hits.length,missed:!e.hits.length});
      if(e.type==='AttackEnd')Object.assign(m,{phase:'idle',progress:0,locked:false});
    }
  }
  motion(fields){
    for(const [id,x,z,alpha,tx,tz,ty,r,u,lock] of fields){
      const m=this.s.monsters.find(m=>m.id===id);
      if(!m)continue;
      Object.assign(m,{x,z,alpha,targetX:tx,targetZ:tz,targetY:ty,locked:!!lock,radius:r,contactU:u});
    }
  }
  boat(x){
    const id=x.seatId;
    const track=this.tracks.get(id)||[];
    if(track.length&&track.at(-1).tick>x.tick)return;
    if(track.at(-1)?.tick===x.tick)track.pop();
    track.push(x);if(track.length>14)track.shift();this.tracks.set(id,track);
  }
  batch(m,at,rtt){
    this.at=at;this.tick=m.tick;this.ms=Math.min(180,rtt/2);
    if(m.type!==NEAR){
      const present=new Set(m.boats.map(b=>b.seatId));
      for(const id of this.tracks.keys())if(!present.has(id))this.tracks.delete(id);
    }
    for(const b of m.boats)this.boat({...b,tick:m.tick});
    if(this.watch||!m.own||this.s.dead||m.dead)return;
    const s=this.s,prev={x:s.x,y:s.y,z:s.z,heading:s.heading},before=s.tick;
    const old=this.history.find(v=>v.tick===m.tick);
    // The last input actually applied by the room is the baseline. Never
    // replay a previously acknowledged sail toggle as a second rising edge.
    this.pending=this.pending.filter(x=>x.seq>m.seq);
    const publicState={monsters:s.monsters,splashes:s.splashes,claims:s.claims,patches:s.patches};
    if(old)Object.assign(s,old,publicState);
    else if(m.tick>s.tick&&m.tick-s.tick<100){
      while(s.tick<m.tick)predict(s,s.tick+1>=m.own.appliedAt?m.own.mask:this.inputs);
    }
    this.history=this.history.filter(x=>x.tick<m.tick);
    correctShip(s,m.own);
    if(this.refit&&this.refit.tick<=m.tick){
      for(const k of ['rig','cabin','strike','strikes','claims'])if(k in this.refit)s[k]=this.refit[k];
      this.refit=null;
    }
    syncSea(s,m.tick);
    this.inputs=m.own.mask;
    let i=0;
    while(s.tick<before&&s.tick-m.tick<46){
      if(this.pending[i]&&this.pending[i].tick<=s.tick+1)this.inputs=this.pending[i++].mask;
      this.forward(this.inputs);
    }
    const dist=Math.hypot(prev.x-s.x,prev.z-s.z);
    this.maxCorrection=Math.max(dist,this.maxCorrection);
    const retain=before>=m.tick-4&&dist<3.8&&Math.abs(prev.y-s.y)<4;
    for(const k in prev){
      const diff=prev[k]-s[k]+this.error[k];
      this.error[k]=retain?Math.max(-2.7,Math.min(2.7,k==='heading'?wrap(diff):diff)):0;
    }
  }
  forward(mask){
    const {monsters,splashes,...v}=this.s;
    this.history.push(copy(v));
    if(this.history.length>70)this.history.shift();
    predict(this.s,mask);
  }
  viewTick(now){
    return this.tick+Math.min(74,Math.max(0,(now-this.at+this.ms)*.06));
  }
  control(mask,seq){
    if(!seq)return;
    this.pending.push({seq,mask,tick:this.s.tick+1});
    if(this.pending.length>96)this.pending.shift();
    this.inputs=mask;
  }
  update(t,dt){
    const s=this.s;
    if(s.dead)return;
    const goal=Math.floor(this.viewTick(t));
    if(this.watch){
      syncSea(s,goal);animateMonsters(s);
    }else{
      let cap=18;
      while(s.tick<goal&&cap-->0)this.forward(this.inputs);
    }
    for(const k in this.error)this.error[k]*=Math.exp(-dt*12);
  }
  boats(roster,now){
    const out=[],t=this.viewTick(now);
    for(const item of roster){
      if(item.seatId===this.id||!['OFFLINE','ALIVE'].includes(item.status))continue;
      const track=this.tracks.get(item.seatId);
      if(!track?.length)continue;
      const recent=track.length>1&&track.at(-1).tick-track.at(-2).tick<=15;
      const b=sample(track,t-(this.watch?52:recent?6:12));
      if(!b.dead)out.push({...b,...item,offline:b.offline||item.status==='OFFLINE'});
    }
    return out;
  }
  cargo(){
    const s=this.s;
    return this.supplies.filter(p=>p.expires>s.tick).map(p=>{
      const age=Math.max(0,(s.tick-p.positionAt)/60);
      return {...p,x:p.x+p.vx*age,z:p.z+p.vz*age,marked:p.markedUntil>s.tick,claimed:s.claims.includes(p.id)};
    });
  }
  render(frame){
    const s=this.s;
    if(this.watch||s.dead)return frame();
    const pose={x:s.x,y:s.y,z:s.z,heading:s.heading};
    for(const k in pose)s[k]+=this.error[k];
    try{return frame()}finally{Object.assign(s,pose)}
  }
}

// Local playback of already reconciled poses, not a second independent
// single-player simulation. Clear on every discontinuity or reconnection.
export class Passage {
  frames=[];
  take(s,view){
    if(this.frames.at(-1)?.tick>s.tick-5&&!s.dead)return;
    const {onFocus,...data}=view;
    this.frames.push(copy({s,view:data,tick:s.tick}));
    while(this.frames.length>240||s.tick-this.frames[0].tick>1200)this.frames.shift();
  }
  get ready(){return this.frames.length>3}
  sample(t){
    const a=this.frames;
    if(!a.length)return null;
    const tick=a[0].tick+t*60;
    const i=a.findIndex(v=>v.tick>=tick);
    if(i<0)return null;
    if(i===0)return copy(a[0]);
    const b=a[i],p=a[i-1],f=sat((tick-p.tick)/Math.max(1,b.tick-p.tick));
    const v=copy(b);
    v.s=blend(p.s,v.s,f);
    v.s.dead=b.s.dead&&tick>=b.tick;
    v.view.boats=v.view.boats.map(x=>{
      const old=p.view.boats.find(y=>y.seatId===x.seatId&&y.lifeId===x.lifeId);
      return old?blend(old,x,f):x;
    });
    v.view.tick=Math.round(tick);
    syncSea(v.s,v.view.tick);animateMonsters(v.s);
    return v;
  }
}
