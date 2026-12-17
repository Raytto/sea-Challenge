// The physical ledger. Only seat edges and membership transitions enter;
// never a reported position, hit, finish time or score. Shared by the hot
// standby, the active pilot, the solo handoff and the independent auditor.
import {Stream,SEA_VERSION,eventKey} from './tide.js';
import {createWorld,spawn,stepWorld,markSupply} from './coop-physics.js';
import {playable} from './catalog.js';

export const JOIN=-2,QUIT=-3,MARK=-4;
export function beginFleet(seed,waiting,tick,entries){
  const w=createWorld(seed,waiting,tick);
  const model={w,seats:new Map(),masks:new Map()};
  for(const [id,ship,life] of entries)join(model,id,ship,life);
  return model;
}
function join(m,id,ship,lifeId){
  const sim=spawn(m.w,id,ship,[...m.seats.values()].filter(a=>!a.out&&!a.respawnAt).map(a=>a.sim));
  sim.lifeId=lifeId;
  m.seats.set(id,{seatId:id,sim,ship,lifeId,mask:0,lastInputSeq:0,out:false,respawnAt:0,
    waves:0,largest:0,perfect:0,wasAssisted:false});
}
export function packFleet(m,only=0){
  const w={...m.w,_frames:[],contacts:only?[]:[...m.w.contacts]};
  const seats=[];
  for(const t of m.seats.values()){
    if((only&&t.seatId!==only)||t.out)continue;
    const {monsters,splashes,...sim}=t.sim;
    seats.push({...t,sim});
  }
  return structuredClone({version:SEA_VERSION,w,seats});
}
export function unpackFleet(checkpoint){
  if(checkpoint.version!==SEA_VERSION)throw Error('海况版本已改变');
  const {w,seats}=structuredClone(checkpoint);
  w.contacts=new Map(w.contacts);
  const m={w,seats:new Map(),masks:new Map()};
  for(const t of seats){
    t.sim.monsters=w.monsters;t.sim.splashes=w.splashes;
    m.seats.set(t.seatId,t);m.masks.set(t.seatId,t.mask);
  }
  return m;
}
export function command(m,row,events){
  const [,id,mask,arg,life]=row;
  const t=m.seats.get(id);
  if(mask===JOIN){
    if(m.w.waiting&&!t)join(m,id,playable[arg],life);
    return;
  }
  if(!t||t.out)return;
  if(mask===QUIT){m.seats.delete(id);m.masks.delete(id);return}
  if(t.respawnAt)return;
  if(mask===MARK){
    const v=markSupply(m.w,t.sim,arg);if(v)events.push(v);return;
  }
  t.mask=mask;t.lastInputSeq=arg||t.lastInputSeq;
}
function solve(m,events){
  const {w,seats,masks}=m,active=[];
  for(const t of seats.values()){
    if(t.out||t.respawnAt)continue;
    active.push(t.sim);masks.set(t.seatId,t.mask);
    if(t.mask<0)t.wasAssisted=true;
  }
  events.push(...stepWorld(w,active,masks));
  for(const t of seats.values()){
    if(t.out)continue;
    const {sim:s,seatId}=t;
    if(t.respawnAt){
      if(t.respawnAt===w.tick){
        // Replacing an existing map entry preserves formation order.
        join(m,seatId,t.ship,t.lifeId+1);
        events.push({type:'Respawn',tick:w.tick,seatId,lifeId:t.lifeId+1});
      }
      continue;
    }
    if(s.event?.tick===w.tick){
      t.waves++;t.largest=Math.max(t.largest,s.event.height);
      if(s.event.quality==='perfect')t.perfect++;
    }
    if(!s.dead)continue;
    if(w.waiting){t.respawnAt=w.tick+120;t.mask=0}
    else t.out=true;
    events.push({type:'HullLost',seatId,tick:w.tick,reason:s.reason,respawnAt:t.respawnAt});
  }
}
export class Voyage{
  constructor(spec){
    this.spec=spec;
    const {id,seed,trial,from,entries,snapshot,rows=[],through=from,seq=0}=spec;
    this.model=snapshot?unpackFleet(snapshot):beginFleet(seed,trial,from,entries);
    this.q=new Stream(id,this.model.w.tick);
    this.q.through=through;this.q.seq=seq;this.q.inbox=rows.slice();
    this.events=[];
  }
  get tick(){return this.model.w.tick}
  advance(limit=this.q.through,emit=null){
    const m=this.model;
    const end=Math.min(this.q.through,limit);
    const apply=row=>command(m,row,this.events);
    while(m.w.tick<end){
      this.events.length=0;
      this.q.apply(m.w.tick+1,apply);
      solve(m,this.events);
      if(emit&&this.events.length){
        let index=0;
        for(const e of this.events){
          e.eventId=eventKey(this.spec.id,m.w.tick,e.type,index++);
          emit(e);
        }
      }
    }
    return m;
  }
}
// A verified transition point has just one live seat. No seat may
// change its name, ship, seed or pending attack at the cut.
export function singleAt(snapshot,id){
  const m=unpackFleet(snapshot),t=m.seats.get(id);
  if(!t||m.seats.size!==1||t.out||t.sim.dead||t.respawnAt||m.w.waiting||t.sim.tick!==m.w.tick)
    throw Error('无效的独航接续点');
  return {w:m.w,s:t.sim,t};
}

// Late joiners and reconnects may have a minute of 30-ship commands to
// rebuild. Yield the main thread in bounded chunks while retaining the
// original order, even if a newer socket takes over during catch-up.
export async function rebuild(spec,active,pause,clock){
  if(spec.version!==SEA_VERSION)throw Error('海况版本不符');
  const v=new Voyage(spec);
  while(v.tick<spec.through){
    if(!active())return null;
    const until=clock()+4;
    do{v.advance(v.tick+6)}while(v.tick<spec.through&&clock()<until);
    if(v.tick<spec.through)await pause();
  }
  return active()?v:null;
}
