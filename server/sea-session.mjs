import {SeaHub} from './sea-hub.mjs';
import {playable} from '../src/catalog.js';
import {JOIN,QUIT,MARK} from '../src/sea-voyage.js';
import {SEA_VERSION} from '../src/tide.js';

const live=s=>s.connected&&!s.silent;
const entry=a=>[a.seatId,a.ship,a.lifeId];
const maskLimit=seat=>seat.ship==='galleon'?255:31;
const admit=(seat,tick)=>[tick,seat.seatId,JOIN,playable.indexOf(seat.ship),seat.lifeId];

// Low-rate ordered inputs, no world grid, monster, boat integrator or
// collision solver on the live host. Handles all seats, including the
// disconnected interval that precedes expiry of a reconnect credential.
export class SessionClock{
  constructor(room,pipe,trial,now){
    this.room=room;this.pipe=pipe;this.trial=trial;
    const {world}=room;
    this.id=room.matchId||room.roomId;
    this.from=this.through=world.tick;this.seq=0;
    this.entries=[];this.tape=[];this.batch=[];this.count=0;
    this.hub=new SeaHub(this.id,world.seed,pipe.push,pipe.stats);
    this.auditAt=this.nextCheck=0;this.check=false;
    this.known=0;this.started=now;
  }
  get alone(){return this.trial&&this.room.seats.size===1&&!this.barrier}
  admit(a,now){
    a.lastInputSeq=a.lastReceivedSeq=0;a.nextStamp=0;
    a.applied=0;a.mask=0;
    if(!this.trial||!this.entries.length){
      this.entries.push(entry(a));
    }else{
      const {room}=this;
      if(room.seats.size===1&&!this.barrier){
        const first=[...room.seats.values()][0];
        // Stop at the last shared cut until the original pilot returns
        // its own private interval. A delayed answer cannot re-seed a room.
        this.barrier={owner:first.seatId,from:this.through,tick:room.world.tick,deadline:now+1050};
        this.pipe.push(first.session,{type:'Share',id:this.id,from:this.through,to:room.world.tick},'share');
      }
      this.batch.push(admit(a,Math.max(this.through,room.world.tick)+1));
      if(!this.barrier)this.flush(Math.max(this.through,room.world.tick)+1);
    }
    if(live(a.session))this.hub.add(a.seatId,now,a.session);
  }
  share(a,msg,now){
    const b=this.barrier;
    if(!b||msg.id!==this.id||a.seatId!==b.owner||msg.from!==b.from||msg.to!==b.tick||
       typeof msg.moves!=='string'||msg.moves.length>5000||!/^[A-Za-z0-9+/]*={0,2}$/.test(msg.moves))return false;
    const bytes=Buffer.from(msg.moves,'base64');
    if(bytes.length!==b.tick-b.from||bytes.some(v=>v>maskLimit(a)))return false;
    let mask=-2;
    for(let i=0;i<bytes.length;i++)if(bytes[i]!==mask){
      mask=bytes[i];this.batch.push([b.from+1+i,a.seatId,mask]);
    }
    a.applied=a.mask=mask<0?0:mask;
    this.unblock(now);return true;
  }
  unblock(now){
    const b=this.barrier;if(!b)return;
    this.barrier=null;
    // Start from the very same tick. Never apply past input to a new boat.
    this.flush(Math.max(this.room.world.tick+1,b.tick+1,...this.batch.map(a=>a[0])),true);
    this.pipe.rebase(this.room);
    this.hub.refresh(now,true);
  }
  resign(a,now){
    this.hub.remove(a.seatId,now);
    this.batch=this.batch.filter(row=>row[1]!==a.seatId||row[0]<=this.room.world.tick);
    this.batch.push([this.room.world.tick+1,a.seatId,QUIT]);
    if(this.barrier){
      // A spectator cancelled before launch. If it was the joining seat,
      // the original sailor can continue privately with no interruption.
      if(this.room.seats.size===1&&this.room.seats.has(this.barrier.owner)){
        this.barrier=null;
        this.batch=this.batch.filter(row=>row[1]!==a.seatId);
        return;
      }
      if(a.seatId===this.barrier.owner)this.unblock(now);
    }
    if(!this.trial)return;
    // A solitary pilot now owns every step after this cut.
    if(this.room.seats.size===1){
      this.flush(this.room.world.tick+1,true);
      this.pipe.rebase(this.room);
    }
  }
  online(a,enabled,now){
    if(enabled)this.hub.add(a.seatId,now,a.session);
    else this.hub.remove(a.seatId,now);
    if(this.alone)return;
    a.applied=a.mask=enabled?0:-1;
    a.nextStamp=this.room.world.tick+1;
    this.batch=this.batch.filter(x=>x[1]!==a.seatId||x[2]<-1||x[0]<=this.room.world.tick);
    this.batch.push([a.nextStamp,a.seatId,a.mask,a.lastInputSeq]);
    if(!enabled)this.hub.refresh(now,true);
  }
  steer(a,mask,seq){
    const at=Math.max(this.room.world.tick+1,a.nextStamp+1);
    if(at>this.room.world.tick+32||this.batch.length>=1800)return false;
    a.blockedSails&=mask;
    mask&=~a.blockedSails;
    a.mask=mask;a.lastReceivedSeq=seq;a.nextStamp=at;
    this.batch.push([at,a.seatId,mask,seq]);return true;
  }
  mark(a,id){
    this.batch.push([this.room.world.tick+1,a.seatId,MARK,id]);return true;
  }
  // New sessions receive this replayable prefix once. Ordinary samples
  // never contain credentials, floating-point hull states or a mesh.
  spec(){
    const from=this.snapshot?.w.tick??this.from;
    return {version:SEA_VERSION,id:this.id,trial:this.trial,seed:this.room.world.seed,
      from,through:this.through,entries:this.entries,rows:this.tape,seq:this.seq,
      alone:this.alone,snapshot:this.snapshot};
  }
  flush(goal,silent=false){
    if(goal<=this.through)return;
    this.room.world.tick=Math.max(this.room.world.tick,goal);
    let rows=[];
    if(this.batch.length){
      this.batch.sort((x,y)=>x[0]-y[0]);
      const future=[];
      for(const row of this.batch){
        if(row[0]>goal){future.push(row);continue}
        if(row[0]<=this.through)continue;
        const a=this.room.seats.get(row[1]);
        if(a&&row[2]>=-1){a.applied=row[2];a.lastInputSeq=row[3]||a.lastInputSeq}
        rows.push(row);this.tape.push(row);this.count++;
      }
      this.batch=future;
    }
    this.through=goal;this.seq++;
    if(!silent)this.pipe.broadcast(this.room,{type:'Cut',n:this.seq,t:goal,d:rows});
    if(!this.trial&&this.tape.length>4800)this.check=true;
  }
  advance(now,goal){
    const r=this.room;
    goal=Math.max(goal,this.through);r.world.tick=goal;
    this.hub.tick=goal;
    if(this.barrier){
      if(now>=this.barrier.deadline||now>=r.startAt)this.unblock(now);
      return;
    }
    if(this.alone)return;
    this.hub.refresh(now);
    if(goal-this.through>=6||this.batch.length&&goal-this.through>=2)this.flush(goal);
  }
  ingest(s,msg,now){
    const a=s.seat;
    if(!a||!live(s)||a.result)return false;
    if(msg.type==='Share')return this.share(a,msg,now);
    if(this.alone||this.barrier)return false;
    if(msg.type==='Sea')return this.hub.receive(a.seatId,msg,now);
    if(msg.type==='Loss'&&!this.trial&&msg.id===this.id&&Number.isSafeInteger(msg.tick)&&
      msg.tick>this.auditAt&&msg.tick<=this.through&&this.room.seats.has(msg.seat)){
      // A witness wakes an independent verifier. A claim never awards or
      // removes a seat, even if every participant agreed to cheat.
      if((a.nextCheck||0)>now)return false;
      a.nextCheck=now+820;this.check=true;return true;
    }
    return false;
  }
}
