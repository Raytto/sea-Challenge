// Controlled CPU and application payload comparison. Each trial has the
// same seed, seats, controls, schedules and 720 simulation steps. Not a
// substitute for bench/sea-load.mjs, which uses real OS sockets and timers.
import assert from 'node:assert/strict';
import {Lobby} from '../server/coop-lobby.mjs';
import {Replicator} from '../server/coop-net.mjs';
import {Voyage} from '../src/sea-voyage.js';
import {SEA_VERSION,source} from '../src/tide.js';
import {audit} from '../server/sea-audit.mjs';
import {inputBytes,readInput,packSea,unpackSea} from '../src/coop-wire.js';
import {probe} from '../src/sea-link.js';

const seed=76197,duration=720;
const ships=['galleon','yacht','speed','kayak'];
const profile=i=>({rules:'test',requestId:'load'+i,ship:ships[i%4],displayName:'船员'+i,
  avatarId:1+i%3,avatarSetVersion:1});
const round=x=>+x.toFixed(2);
const bytes=m=>typeof m==='string'?Buffer.byteLength(m):
  m instanceof Uint8Array?m.length:Buffer.byteLength(JSON.stringify(m));
const cpu=before=>{const v=process.cpuUsage(before);return (v.user+v.system)/1000};

function record(n){
  const helm=[],entries=[],seen=Array(n),seq=Array(n).fill(0);
  for(let i=0;i<n;i++)entries.push([i+1,profile(i).ship,2]);
  const v=new Voyage({seed,trial:false,entries,id:'plan',version:SEA_VERSION,from:0});
  for(let t=1;t<=duration;t++){
    const actions=[];
    for(let i=0;i<n;i++){
      const k=Math.floor((t+i*23/n)/23);
      const mask=[1,9,1,5,0,1,17,0][k%8];
      const msg={i};
      if(seen[i]!==mask){
        msg.input=inputBytes(2,2,++seq[i],mask,t-1,t-1,0);
        seen[i]=mask;
        v.q.inbox.push([t,i+1,mask,seq[i]]);
      }
      const sim=v.model.seats.get(i+1).sim;
      if((t+3*i)%54===1)msg.stats=[Math.round(sim.x),Math.round(sim.z),
        Math.round(sim.vx),Math.round(sim.vz),40,0,128,.15,0,[]];
      if((t+5*i)%60===1)msg.pose=probe(sim,t-1);
      if(msg.input||msg.stats||msg.pose)actions.push(msg);
    }
    helm.push(actions);v.q.through=t;v.advance();
  }
  return {n,helm,expected:[...v.model.seats.values()].map(x=>[x.sim.x,x.sim.z,x.sim.health])};
}

function prepare({n},distributed){
  let sent=0,received=0;
  const push=(s,m)=>{sent+=bytes(packSea(m,s.room?.phaseEpoch)??m);return true};
  const net=new Replicator(push);
  const share=distributed?{push,broadcast:net.broadcast.bind(net),rebase:net.rebase.bind(net)}:null;
  const lobby=net.lobby=new Lobby({rules:'test',sampleSeed:seed,waitMs:1,
    emit:net.emit.bind(net),onStep:net.step.bind(net),share});
  const sessions=[];
  for(let i=0;i<n;i++){
    const s=lobby.create(profile(i));sessions.push(s);lobby.join(s,0);
  }
  lobby.advance(1);
  const room=sessions[0].room;
  assert.equal(room.total,n);
  sent=0;
  const h=room.lane?.hub;
  let epoch=0;
  const ingest=(idx,k,v,now)=>{
    const msg={type:'Sea',id:h.id,k,v};
    const raw=packSea(msg,room.phaseEpoch)??JSON.stringify(msg);
    received+=bytes(raw);
    room.lane.ingest(sessions[idx],typeof raw==='string'?JSON.parse(raw):unpackSea(raw,room.phaseEpoch,h.id),now);
  };
  return {room,run({helm}){
    for(let i=0;i<duration;i++){
      const now=1+(i+1)*1000/60;
      if(i%30===0)for(const s of sessions)lobby.confirm(s,1,now);
      for(const msg of helm[i]){
        const s=sessions[msg.i];
        if(msg.input){
          // v1 re-issues the first berth when a second boat arrives.
          msg.input[3]=s.seat.lifeId;msg.input[4]=room.phaseEpoch;
          received+=msg.input.length;
          assert.ok(lobby.input(s,{...readInput(msg.input),connectionEpoch:1}));
        }
        if(!h)continue;
        if(msg.stats)ingest(msg.i,'stats',msg.stats,now);
        if(msg.pose)ingest(msg.i,'relay',[h.epoch,h.path,0,i+1,msg.pose],now);
      }
      if(h&&epoch!==h.epoch){
        epoch=h.epoch;
        for(const [x,z,id] of h.owners.values()){
          const values=[0,1,2,3].map(j=>source(h.key,x+(j&1),z+(j>>1))[2]);
          ingest(id-1,'banks',[epoch,x,z,values],now);
        }
      }
      lobby.advance(now);
    }
    if(h)room.lane.flush(duration);
    assert.equal(room.alive,n);
    assert.equal(room.world.tick,duration);
    return {sent,received};
  }};
}
function sample(rec,mode,count){
  const edge=mode==='edge',rooms=Array.from({length:count},()=>prepare(rec,edge));
  const before=process.cpuUsage(),start=performance.now();
  let sent=0,received=0;
  for(const r of rooms){
    const stats=r.run(rec);sent+=stats.sent;received+=stats.received;
  }
  const liveCPU=cpu(before),live=performance.now()-start;
  const auditStart=performance.now(),auditCPU=process.cpuUsage();
  const all=rooms.map(({room})=>edge?audit(room.lane.spec()).snapshot.seats:[...room.seats.values()]);
  const verifyCPU=cpu(auditCPU),verify=performance.now()-auditStart;
  for(const seats of all)assert.deepEqual(seats.map(t=>[t.sim.x,t.sim.z,t.sim.health]),rec.expected);
  const perSeat=total=>Math.round(total/(duration/60*rec.n*count));
  return {n:rec.n,mode,count,ticks:duration*count,liveCPU,verifyCPU,liveMs:round(live),verifyMs:round(verify),
    inPerSeat:perSeat(received),outPerSeat:perSeat(sent),wirePerSeat:perSeat(received+sent)};
}
const factor=Number(process.argv[2]||1);
if(!Number.isSafeInteger(factor)||factor<1||factor>16)throw Error('repeat factor must be 1..16');
for(const n of [2,6,30]){
  const rec=record(n);
  const runs=factor*(n===2?24:n===6?12:4);
  for(const mode of ['legacy','edge'])sample(rec,mode,1);
  for(const mode of ['legacy','edge'])console.log(JSON.stringify(sample(rec,mode,runs)));
}
