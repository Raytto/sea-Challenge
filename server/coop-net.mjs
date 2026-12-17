import {packCut,stateBytes,writeBoat,FULL,NEAR,WATCH} from '../src/coop-wire.js';
import {SHIPS} from '../src/sim.js';

// Distances are measured between fuzzy hull envelopes. The exact sweep and
// impact calculation belongs exclusively to the world, never the broadcaster.
const reach=Object.fromEntries(Object.entries(SHIPS).map(([id,h])=>[id,h.length/2]));
export function proximity(a,b,now,near,urgent,index) {
  const x=a.x-b.x,z=a.z-b.z,vx=a.vx-b.vx,vz=a.vz-b.vz;
  const closest=Math.min(2,Math.max(0,-(x*vx+z*vz)/(.001+vx*vx+vz*vz)));
  const gap=reach[a.id]+reach[b.id], r=x*x+z*z;
  const d2=(x+vx*closest)**2+(z+vz*closest)**2;
  const previous=near[index]>=now-1;
  if(r<(gap+(previous?100:80))**2||d2<(gap+9)**2)near[index]=now+120;
  const half=Math.min(.5,closest);
  if((x+vx*half)**2+(z+vz*half)**2<(gap+3)**2)urgent[index]=now+60;
  return urgent[index]>=now?10:near[index]>=now?5:1;
}

const compact=s=>s&&{...s,monsters:undefined,splashes:undefined};
const publicWorld=w=>({tick:w.tick,seed:w.seed,waiting:w.waiting,monsterLevel:w.monsterLevel,monsters:w.monsters,splashes:w.splashes,
  supplies:w.supplies.map(({id,tick,x,z,vx,vz,expires,markedBy,markedUntil})=>
    ({id,tick,x,z,vx,vz,expires,markedBy,markedUntil}))});
const key=(a,b)=>Math.min(a,b)*31+Math.max(a,b);
function createFrame(){
  return {
    last:0,phase:0,queued:false,refresh:false,epoch:null,
    near:new Int32Array(961).fill(-1),urgent:new Int32Array(961).fill(-1),
    fresh:new Set(),touched:new Set(),tiers:new Uint8Array(961),
    signatures:new Map(),cache:Array.from({length:31},()=>new Uint8Array(32)),
    recent:[],bytes:0,watchGeneration:0
  };
}

export class Replicator {
  constructor(push){
    this.push=push;
    this.frames=new WeakMap();
    this.observers=new WeakMap();
    this.traffic={all:0,near:0,urgent:0,watch:0,checks:0,dropped:0,peers:new Uint32Array(31)};
  }
  frame(room){
    if(!this.frames.has(room))this.frames.set(room,createFrame());
    return this.frames.get(room);
  }
  audience(room){
    // The dispatching room may already have removed a waiting player.
    // The public stream is deliberately independent of the queue.
    return [...room.seats.values()].map(x=>x.session).filter(s=>s.connected&&s.room===room&&
      (s.state==='WAITING'||s.state==='RUNNING'||s.state==='FINISHED'));
  }
  viewers(room){
    return this.lobby.waiting===room?this.lobby.queue.filter(s=>s.connected&&s.state==='QUEUED'):[];
  }
  broadcast(room,event,kind='cut'){
    const message=event.type==='Cut'?
      packCut(event,room.phaseEpoch)??JSON.stringify({...event,phaseEpoch:room.phaseEpoch}):JSON.stringify(event);
    for(const s of this.audience(room))this.push(s,message,kind);
    for(const s of this.viewers(room))this.push(s,message,kind);
  }
  rebase(room){
    for(const s of this.audience(room))this.baseline(s,'ResumeSnapshot');
    for(const s of this.viewers(room))this.baseline(s,'WatchBegin');
  }
  baseline(s,tag='Baseline'){
    const status=this.lobby.status(s);
    const watch=s.state==='QUEUED',room=watch?this.lobby.waiting:s.room;
    if(!room?.world){
      this.push(s,{type:tag,status,world:null,roster:[],self:null},'baseline');
      this.observers.set(s,null);return;
    }
    if(room.lane){
      this.observers.set(s,room);
      const lane=room.lane;
      if(lane.barrier)return;
      const mine=!watch&&s.seat&&!s.seat.result?s.seat:null;
      const peer=mine&&lane.hub.peers.get(mine.seatId);
      const plan=peer&&!lane.alone&&lane.hub.epoch?lane.hub.plan(peer):null;
      this.push(s,{type:tag,status,roomId:room.roomId,phaseEpoch:room.phaseEpoch,
        roomEventSeq:room.roomEventSeq,rosterRevision:room.rosterRevision,
        world:publicWorld(room.world),roster:this.lobby.roster(room),ack:mine?.lastInputSeq||0,
        self:mine?{seatId:mine.seatId,id:mine.ship,lifeId:mine.lifeId,tick:lane.through}:null,
        sea:lane.spec(),plan},watch?'watchBase':'baseline');
      return;
    }
    if(room.localTrial||room.localSolo){
      // Only the owner gets a seed/seat handoff. A locked batch reduced
      // to one pilot has no public trajectory for a queued viewer.
      const seat=s.seat;
      this.push(s,{type:tag,status,roomId:room.roomId,phaseEpoch:room.phaseEpoch,
        roomEventSeq:room.roomEventSeq,rosterRevision:room.rosterRevision,
        carry:watch?undefined:room.carry,world:watch?null:publicWorld(room.world),roster:watch?[]:this.lobby.roster(room),ack:0,
        self:watch?null:{seatId:seat.seatId,id:seat.ship,lifeId:seat.lifeId,tick:room.world.tick}},
        watch?'watchBase':'baseline');
      this.observers.set(s,room);
      return;
    }
    const mine=!watch&&s.seat&&!s.seat.result?s.seat:null;
    this.push(s,{type:tag,status,roomId:room.roomId,phaseEpoch:room.phaseEpoch,roster:this.lobby.roster(room),
      roomEventSeq:room.roomEventSeq,rosterRevision:room.rosterRevision,world:publicWorld(room.world),
      ack:mine?.lastInputSeq||0,self:mine?compact(mine.sim):null},watch?'watchBase':'baseline');
    this.observers.set(s,room);
    const boats=[...room.seats.values()].filter(x=>x.sim&&x!==mine&&!x.result);
    this.push(s,stateBytes(room,mine,boats,mine?FULL:WATCH),watch?'watch':'all');
  }
  emit(scope,target,event){
    if(scope==='session'){
      if(event.type==='PersonalResult')event={...event,self:compact(target.seat.sim),
        world:publicWorld(target.room.lane&&target.seat.sim?{...target.room.world,monsters:target.seat.sim.monsters,splashes:target.seat.sim.splashes}:target.room.world)};
      this.push(target,event,'private');
      if(event.type==='Admitted'||event.type==='QueueStatus'&&this.observers.get(target)!==this.lobby.waiting){
        this.baseline(target);
      }
      return;
    }
    const room=target,kind=event.type;
    if(kind==='TrialMode'){
      this.frames.delete(room);
      const previous=room.seats.get(event.previous)?.session;
      if(previous?.connected)this.baseline(previous,'ResumeSnapshot');
      for(const viewer of this.viewers(room))this.baseline(viewer,'WatchBegin');
      return;
    }
    if(room.localTrial)return;
    if(kind==='MatchStart'){
      // Old epoch has no authority over a new launch, including its late input.
      if(room.localSolo)this.frames.delete(room);
      else this.frames.set(room,createFrame());
      for(const s of this.audience(room))this.baseline(s,'MatchStart');
      return;
    }
    if(room.lane){
      if(!room.lane.barrier)this.broadcast(room,event,kind==='RosterBaseline'?'roster':'event');
      return;
    }
    const f=this.frame(room);
    if(kind==='RosterBaseline'||kind==='RosterDelta'||kind==='Respawn'||kind==='RosterChanged'){
      f.queued=true;
      if(kind==='Respawn')f.fresh.add(event.seatId);
      return;
    }
    if(kind==='CollisionResolved') {
      const [a,b]=event.ships;
      const i=key(a.seatId,b.seatId);
      f.urgent[i]=room.world.tick+60;
      for(const hit of event.ships)f.touched.add(hit.seatId);
    }
    if(kind==='RepairApplied')f.touched.add(event.seatId);
    if(kind==='AttackResolved')for(const h of event.hits||[])f.touched.add(h.seatId);
    // Lock points, splashes and timber are ordered deltas. Do not send a
    // second multi-kB snapshot to 30 sockets on every one of these events.
    if(kind.startsWith('Monster')||kind==='AttackStart')f.refresh=true;
    if(kind==='Abandoned'||kind==='SeatLost'||kind==='SeatResumed'||kind==='Sunk')f.queued=true;
    const msg=JSON.stringify(event);
    // Brief journal for investigation and reconnect diagnostics. A client
    // always receives a watermarked current checkpoint, not repeated damage.
    f.recent.push({tick:room.world?.tick||0,msg});f.bytes+=msg.length;
    while(f.recent.length>512||f.bytes>160000||f.recent[0]?.tick<(room.world?.tick||0)-2160)
      f.bytes-=f.recent.shift().msg.length;
    for(const s of this.audience(room))this.push(s,msg,'event');
  }
  observe(){
    // Processing queue membership is independent of the current simulation.
    // This also hands a full, vacated lobby to a quiet spectator camera.
    for(const s of this.lobby.queue)if(s.connected&&s.state==='QUEUED'&&this.observers.get(s)!==this.lobby.waiting)
      this.baseline(s,'WatchBegin');
  }
  step(room){
    const f=this.frame(room),w=room.world,t=w.tick;
    const active=[],listeners=[];
    for(const seat of room.seats.values()){
      if(seat.sim&&!seat.result&&!seat.sim.dead)active.push(seat);
      const s=seat.session;
      if(s.connected&&s.room===room&&(s.state==='WAITING'||s.state==='RUNNING'||s.state==='FINISHED'))listeners.push(s);
    }
    if(f.queued){
      f.queued=false;
      const msg=JSON.stringify({type:'RosterBaseline',roomId:room.roomId,phaseEpoch:room.phaseEpoch,
        rosterRevision:room.rosterRevision,tick:t,entries:this.lobby.roster(room)});
      for(const s of listeners)this.push(s,msg,'roster');
      for(const s of this.viewers(room))this.push(s,msg,'watchBase');
    }
    // Expire reservations in the lobby; a live network observer never has a hull.
    for(let i=0;i<active.length;i++){
      const a=active[i],s=a.sim;
      if(a.lastInputSeq!==a.sentInputSeq){
        a.sentInputSeq=a.lastInputSeq;a.appliedAt=t;
      }
      const sig=(s.rig?.breaks||0)*100+(s.cabin?.breaks?.length||0)*4+(s.cabin?.knocked?1:0);
      if(f.signatures.has(a)&&sig!==f.signatures.get(a))f.touched.add(a.seatId);
      f.signatures.set(a,sig);
      for(let j=0;j<i;j++){
        const b=active[j],slot=key(a.seatId,b.seatId);
        const tier=proximity(s,b.sim,t,f.near,f.urgent,slot);
        this.traffic.checks++;
        if(tier>1&&tier>f.tiers[slot]){
          f.tiers[slot]=tier;
          f.touched.add(a.seatId);f.touched.add(b.seatId);
        }else f.tiers[slot]=tier;
      }
    }
    if(f.fresh.size){
      for(const id of f.fresh){
        const seat=room.seats.get(id);
        if(seat?.session.connected)this.baseline(seat.session,'Respawn');
        for(const s of listeners)if(s.seat!==seat)f.touched.add(s.seat.seatId);
      }
      f.fresh.clear();
    }
    if(f.refresh){
      f.refresh=false;
      const msg=JSON.stringify({type:'World',roomId:room.roomId,phaseEpoch:room.phaseEpoch,world:publicWorld(w),roomEventSeq:room.roomEventSeq});
      for(const s of listeners)this.push(s,msg,'world');
    }
    if(t%30===0&&w.monsters.some(m=>m.chasing||m.phase!=='idle'&&!m.locked)){
      const fields=w.monsters.map(m=>[m.id,m.x,m.z,m.alpha,m.targetX,m.targetZ,m.targetY,m.radius,m.contactU,m.locked?1:0]);
      const msg=JSON.stringify({type:'Motion',tick:t,phaseEpoch:room.phaseEpoch,fields});
      for(const s of listeners)this.push(s,msg,'motion',true);
    }
    if(t%6&&!f.touched.size)return;
    const all=t%60===0;
    for(const seat of active){
      const buf=f.cache[seat.seatId];
      writeBoat(new DataView(buf.buffer),0,seat);
    }
    let shared;
    const watch=s=>{
      if(!all)return;
      shared??=stateBytes(room,null,active,WATCH,f.cache);
      this.traffic.watch++;
      this.push(s,shared,s.state==='QUEUED'?'watch':'observe',true);
    };
    if(all)for(const s of this.viewers(room))watch(s);
    for(const s of listeners){
      const mine=s.seat;
      if(s.state==='FINISHED'||mine.result){watch(s);continue}
      const id=mine.seatId, priority=f.touched.has(id);
      if(t%6&&!priority)continue;
      const other=[];
      let hot=false,near=0;
      for(const b of active){
        if(mine===b)continue;
        const tier=f.tiers[key(id,b.seatId)];
        if(tier>1)near++;
        if(tier===10)hot=true;
        if(all||tier>1&&(priority||tier===10||t%12===0))other.push(b);
      }
      if(all)this.traffic.peers[near]++;
      if(!other.length&&!all&&!priority&&t%30)continue;
      const category=all?'all':hot?'urgent':'near';
      const update=stateBytes(room,mine,other,all?FULL:NEAR,f.cache);
      this.traffic[category]++;
      if(!this.push(s,update,category,!priority&&!all))this.traffic.dropped++;
      // Correct non-linear apparatus only when it materially changes.
      if(f.signatures.get(mine)!==mine.syncRig||mine.sim.strike?.tick===t){
        if(mine.syncRig!==undefined)this.push(s,{type:'Refit',tick:t,lifeId:mine.lifeId,phaseEpoch:room.phaseEpoch,
          rig:mine.sim.rig,cabin:mine.sim.cabin,strike:mine.sim.strike,strikes:mine.sim.strikes,
          claims:mine.sim.claims},'refit');
        mine.syncRig=f.signatures.get(mine);
      }
    }
    f.touched.clear();
  }
}
