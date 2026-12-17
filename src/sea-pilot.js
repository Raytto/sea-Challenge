// A pilot keeps two independent states. The shared book is advanced by
// sealed commands only. The helm can run ahead of that book for drawing
// and input, but a correction or an unreliable relay never edits the book.
import {HelmView} from './coop-pilot.js';
import {Voyage} from './sea-voyage.js';
import {SeaLink} from './sea-link.js';
import {SEA_VERSION} from './tide.js';
import {appearance} from './coop-wire.js';
import {timing} from './encounters.js';
import {predict} from './coop-physics.js';

const copy=structuredClone;
const wrap=n=>n-Math.PI*2*Math.floor(n/(2*Math.PI)+.5);
function unpack(m){
  const spec=m.sea;
  if(spec.version!==SEA_VERSION||spec.seed!==m.world.seed)throw Error('海况版本不符');
  const v=m.prepared instanceof Voyage?m.prepared:new Voyage(spec);
  const {w,seats}=v.advance();
  const own=seats.get(m.self?.seatId);
  if(m.self&&!own)throw Error('船位尚未同步');
  return {v,initial:{self:own&&copy(own.sim),world:copy({...w,contacts:null,_frames:[]})}};
}

export class SeaPilot extends HelmView{
  constructor(m,now,wire,notify,route=null){
    const {v,initial}=unpack(m);
    super(initial,now);
    this.v=v;this.wire=wire;this.notify=notify;
    this.alone=m.sea.alone&&!this.watch;this.trial=m.sea.trial;
    this.lastMask=0;this.pressed=0;this.localFrom=v.tick;
    this.masks=this.alone?new Uint8Array(3610):null;
    this.cuts=0;this.missing=false;this.misses=new Map();
    this.losses=new Map();this.onStep=e=>this.observe(e);
    if(!this.watch&&!this.alone){
      this.link=route||new SeaLink({id:v.spec.id,seed:v.spec.seed,me:this.id,post:x=>wire.pipe(x),
        correction:(id,p)=>this.witness(id,p)});
      if(m.plan)this.link.receive({id:v.spec.id,k:'plan',v:m.plan});
    }
    this.track();
    for(const a of v.model.seats.values())if(a.out)this.recordLoss(a.seatId,a.sim.tick);
  }
  shutdown(){this.link?.stop();this.link=null}
  rebase(m,now){
    // The RAF clock, live object, animation rig and pose trails survive a
    // membership change. No joining ship can move the water line.
    if(this.alone&&m.sea.alone&&m.sea.id===this.v.spec.id&&this.localFrom===m.sea.through)return;
    const s=this.s,sea=this.sea,wakes=this.wakes,tracks=this.tracks;
    const prev=this.poseAt();
    // Restoring the ledger must not renegotiate a healthy data channel
    // or reset its outgoing sequence beneath the peer's high-water mark.
    const route=!m.sea.alone&&m.self?.seatId===this.id&&m.sea.id===this.v.spec.id&&this.link;
    if(!route)this.shutdown();
    const next=new SeaPilot(m,now,this.wire,this.notify,route);
    Object.assign(s,next.s);
    Object.assign(this,next,{s,sea,wakes,tracks});
    // Close over the actual retained pilot, not the constructor temporary.
    this.onStep=e=>this.observe(e);
    if(this.link)this.link.correction=(id,p)=>this.witness(id,p);
    if(!this.watch&&Math.abs(this.tick-sea.frame)<150)this.cushion(prev);
    this.track();
  }
  poseAt(){
    const p={};
    for(const k in this.error)p[k]=this.s[k]+this.error[k];
    return p;
  }
  cushion(prev){
    const err=this.error;
    for(const k in err)err[k]=k==='heading'?wrap(prev[k]-this.s[k]):prev[k]-this.s[k];
    this.maxCorrection=Math.max(this.maxCorrection,Math.hypot(err.x,err.z));
  }
  control(mask,seq){
    if(this.alone){
      this.pressed|=mask&~this.lastMask;this.lastMask=mask;return;
    }
    super.control(mask,seq);
  }
  // No steering packets while alone. One packed input history on demand
  // is enough for the neighbour to reconstruct the exact trial in progress.
  privateTo(tick){
    const q=this.v.q;
    const goal=Math.min(this.localFrom+this.masks.length,tick);
    while(this.v.tick<goal){
      const index=this.v.tick-this.localFrom;
      const prior=index?this.masks[index-1]:this.v.model.seats.get(this.id).mask;
      const rearm=this.pressed&prior&224;
      const mask=(this.lastMask|this.pressed)&~rearm;
      this.pressed=rearm;
      this.masks[index]=mask;
      q.through++;
      if(!index||mask!==prior)q.inbox.push([q.through,this.id,mask]);
      this.v.advance(q.through,this.onStep);
    }
  }
  accept(m,at){
    if(m.type==='Share'){
      if(!this.alone||m.id!==this.v.spec.id||m.from!==this.localFrom||
        m.to<m.from||m.to-m.from>this.masks.length)return;
      this.privateTo(m.to);
      const moves=btoa(String.fromCharCode(...this.masks.subarray(0,m.to-m.from)));
      this.wire.pipe({...m,moves});return;
    }
    if(m.type==='Sea'){this.link?.receive(m);return}
    if(m.type!=='Cut'||this.alone||this.missing)return;
    const v=this.v;
    if(m.n<=v.q.seq)return;
    if(!v.q.accept({id:v.spec.id,version:SEA_VERSION,seq:m.n,through:m.t,rows:m.d})){
      this.missing=true;this.wire.baseline();return;
    }
    // A burst of delayed WebSocket messages must not block a single RAF.
    this.at=at;this.tick=m.t;this.ms=Math.min(180,(this.wire.rtt||0)*.5);
    this.cuts++;
    if(v.q.through-v.tick<=12&&at-(this.lastConsume??-1e6)>15){
      this.lastConsume=at;this.consume(12);
    }
  }
  consume(budget){
    const v=this.v;
    if(v.tick>=v.q.through)return;
    v.advance(v.tick+budget,this.onStep);
    this.track();
    this.reconcile();
  }
  recordLoss(seat,tick){
    if(!this.trial&&!this.watch)this.losses.set(seat,{tick,at:-1e9});
  }
  observe(e){
    if(e.type==='HullLost'){
      if(this.trial)this.notify({...e,type:'Sunk'});
      else this.recordLoss(e.seatId,e.tick);
    }else if(e.type==='Respawn'){
      this.forget(e.seatId);
      if(e.seatId===this.id)this.respawn=true;
    }else if(e.type.startsWith('Attack')&&this.link){
      const stage=['AttackStart','AttackLocked','AttackResolved'].indexOf(e.type);
      if(stage<0)return;
      const m=this.v.model.w.monsters.find(m=>m.id===e.monsterId);
      if(!m)return;
      const due=m.started+timing[m.phase].contact;
      const hits=(e.hits||[]).reduce((v,h)=>v|(1<<(h.seatId-1)),0);
      this.link.danger(e.attackId,stage,e.tick,stage===2?e.tick:due,
        m.targetX,m.targetZ,m.dangerRadius,hits);
    }else if(['CollisionResolved','RepairApplied','SupplyMarked'].includes(e.type))this.notify(e);
  }
  track(){
    const {w,seats}=this.v.model;
    for(const id of this.tracks.keys()){
      const a=seats.get(id);
      if(!a||a.out||a.respawnAt)this.forget(id);
    }
    for(const a of seats.values()){
      if(a.seatId===this.id||a.out||a.respawnAt)continue;
      const s=a.sim;
      const {seatId,x,z,vx,vz,heading,yawRate,pitch,roll,health,flood,throttle,stance,balance,lean,stroke,
        strokeSide,lostAt,lossSide,dead}=s;
      this.boat({seatId,ship:s.id,tick:w.tick,x,z,vx,vz,heading,yawRate,pitch,roll,health,flood,throttle,
        stance,balance,lean,stroke,strokeSide,lostAt,lossSide,parts:{...s.parts},
        braced:s.brace>.5,offline:a.mask<0,dead,...appearance(s)});
    }
  }
  witness(id,p){
    const sample=this.tracks.get(id)?.find(b=>b.tick===p[0]);
    if(!sample||!this.link)return;
    const stats=this.link.stats;
    const d=Math.hypot(Math.round(100*sample.x)-p[1],Math.round(100*sample.z)-p[2]);
    stats.poseCm=Math.max(stats.poseCm||0,d);
    stats.poses=(stats.poses||0)+1;
    // A witness can request an authenticated prefix, never supply one.
    // Require separate ticks, ignore centimetre noise and rate limit across
    // every peer and rebase for this socket (including malicious relays).
    const prev=this.misses.get(id);
    if(prev&&prev.tick>=p[0])return;
    const count=d>50?(prev?.count||0)+1:0;
    this.misses.set(id,{tick:p[0],count});
    if(count>=3){
      const now=this.link.now();
      if(now>=(this.wire.recheckAt||0)){
        this.wire.recheckAt=now+15000;
        stats.corrections++;
        this.wire.baseline();
      }
    }
  }
  reconcile(){
    const {w,seats}=this.v.model,me=seats.get(this.id);
    const same={monsters:w.monsters,splashes:w.splashes,monsterLevel:w.monsterLevel,supplies:w.supplies,tick:w.tick};
    this.world(copy(same));
    if(!me||this.watch||me.out)return;
    const s=this.s,before=s.tick,prev=this.poseAt();
    if(before-w.tick>36&&!this.respawn)return;
    Object.assign(s,copy(me.sim));
    this.pending=this.pending.filter(x=>x.seq>me.lastInputSeq);
    this.inputs=Math.max(0,me.mask);
    if(this.respawn){
      this.respawn=false;
      this.pending=[];this.inputs=0;this.lastMask=this.pressed=0;
      for(const k in this.error)this.error[k]=0;
      this.notify({type:'NewHull',seatId:this.id});return;
    }
    let i=0;
    while(!s.dead&&s.tick<before){
      if(this.pending[i]?.tick<=s.tick+1)this.inputs=this.pending[i++].mask;
      predict(s,this.inputs);
    }
    if(Math.abs(w.tick-this.sea.frame)<150)this.cushion(prev);
  }
  forward(mask){predict(this.s,mask)}
  update(t,dt){
    const v=this.v;
    if(this.alone){
      const target=this.sea.advance(t,this.tick+Math.max(0,(t-this.at)*.06));
      const to=Math.min(v.tick+18,Math.floor(target+.000001));
      if(to>v.tick)this.privateTo(to);
      if(v.tick!==this.s.tick||this.respawn)Object.assign(this.s,copy(v.model.seats.get(this.id).sim));
      if(this.respawn){
        this.respawn=false;this.lastMask=this.pressed=0;
        this.notify({type:'NewHull',seatId:this.id});
      }
      for(const k in this.error)this.error[k]*=Math.exp(-Math.min(.1,dt)*9);
      return;
    }
    this.consume(20);
    if(this.s.dead&&this.trial)this.sea.advance(t,this.tick+Math.max(0,(t-this.at+this.ms)*.06));
    else super.update(t,dt);
    if(this.link){
      const me=v.model.seats.get(this.id);
      this.link.update(me?.sim,dt,this.wire.rtt);
      for(const [seat,loss] of this.losses)if(t-loss.at>1250){
        if(this.wire.pipe({type:'Loss',id:v.spec.id,tick:loss.tick,seat}))loss.at=t;
        break;
      }
    }
  }
}
