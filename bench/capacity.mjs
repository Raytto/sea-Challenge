// Bounded isolated physics + replication test. No listening port, database,
// user state or requests. Keep this separate from the real-time WS soak.
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {writeFileSync} from 'node:fs';
import {Lobby} from '../server/coop-lobby.mjs';
import {Replicator} from '../server/coop-net.mjs';
import {createWorld,spawn} from '../src/coop-physics.js';
import {playable} from '../src/catalog.js';

export function run(rooms,count,steps){
  if(!Number.isInteger(steps)||steps<120||steps>7200)throw Error('Use 120 to 7200 ticks');
  let handedOff=0;
  const peers=[],sessions=[],cycles=[],meter={bytes:0,frames:0,maxBytes:0};
  let bytes=0,frames=0;
  for(let i=0;i<rooms;i++){
    const net=new Replicator((s,msg)=>{
      bytes+=typeof msg==='string'?Buffer.byteLength(msg):msg instanceof Uint8Array?msg.length:Buffer.byteLength(JSON.stringify(msg));
      frames++;return true;
    });
    const waiting=rooms>1&&i===rooms-1;
    const l=net.lobby=new Lobby({rules:'isolated',waitMs:waiting?60000:1,
      emit:net.emit.bind(net),onStep:net.step.bind(net)});
    for(let j=0;j<count;j++){
      const s=l.create({rules:'isolated',ship:playable[(i+j)%playable.length],displayName:'S'+j,avatarId:j%3+1,
        avatarSetVersion:1,requestId:'capacity-'+i+'-'+j});
      l.join(s,0);sessions.push(s);
    }
    if(!waiting)l.advance(1);
    const room=[...l.rooms.values()][0],all=[];
    // A single confirmed seat leaves the server on launch. Keep advancing
    // the empty lobby to measure residual work and catch any later sends.
    if(!room){
      const solo=sessions.pop();
      if(waiting||count!==1||!solo?.room?.localSolo||solo.seat.sim||l.sessions.size)
        throw Error('unexpected missing room');
      handedOff++;
      peers.push({l,room:null,net});
      continue;
    }
    const age=waiting?0:i*60*60;
    room.world=createWorld(4487+i,waiting,age);room.simAt=1-age/60*1000;
    for(const seat of room.seats.values()){
      const s=seat.sim=spawn(room.world,seat.seatId,seat.ship,all);
      s.lifeId=seat.lifeId;s.hardness=12;
      if(s.balance!==undefined){
        let balance=1;
        Object.defineProperty(s,'balance',{get:()=>balance,set:v=>{balance=Math.max(.01,v)}});
      }
      all.push(s);
    }
    peers.push({l,room,net});
  }
  const duration=steps/60;
  let memory=0,clock;
  const lost=new Set();
  for(let k=-180;k<steps;k++){
    if(k===0)clock=process.cpuUsage();
    bytes=frames=0;
    const now=1+(k+181)*1000/60;
    const start=performance.now();
    for(const {l,room} of peers){
      if(!room){l.advance(now);continue}
      for(const seat of room.seats.values()){
        if(k%20===0)l.confirm(seat.session,seat.session.connectionEpoch,now);
        if(k%12===0){
          const n=Math.floor(k/12)+seat.seatId*31+160;
          l.input(seat.session,{seq:seat.lastReceivedSeq+1,mask:1|(n%31<6?4:n%31>25?8:0)|(n%41<4?16:0),
            connectionEpoch:seat.session.connectionEpoch,phaseEpoch:room.phaseEpoch,lifeId:seat.lifeId});
        }
      }
      l.advance(now);
    }
    if(k>=0){
      cycles.push(performance.now()-start);meter.bytes+=bytes;meter.frames+=frames;
      meter.maxBytes=Math.max(meter.maxBytes,bytes);
    }
    // This isolated load fixture never feeds a gameplay result.
    for(const s of sessions){
      const sim=s.seat.sim;
      if(sim.dead||s.seat.result){lost.add(s);continue}
      sim.health=1;sim.flood=sim._tipped=sim.capsizing=0;
      if(sim.balance!==undefined)sim.balance=1;
      if(sim.cabin){sim.cabin.water=0;sim.cabin.knocked=sim.cabin.righting=false}
    }
    if(k%15===0)memory=Math.max(memory,process.memoryUsage.rss());
  }
  const cpu=process.cpuUsage(clock);
  cycles.sort((a,b)=>a-b);
  const f=n=>Number(n.toFixed(3)),cost=p=>f(cycles[Math.floor(steps*p)]);
  if(!sessions.length&&(meter.bytes||meter.frames))throw Error('traffic after handoff');
  return {rooms,ships:rooms*count,handedOff,serverShips:sessions.length,duration,steps,p50:cost(.50),p95:cost(.95),p99:cost(.99),max:f(cycles.at(-1)),
    logicalCPU:f((cpu.user+cpu.system)/1e4/duration),peakMiB:f(memory/1048576),netMbps:f(8*meter.bytes/duration/1e6),
    messagesPerSecond:f(meter.frames/duration),peakPacketBatchKB:f(meter.maxBytes/1000),deaths:lost.size,
    survivors:sessions.filter(s=>s.seat&&!s.seat.result&&!s.seat.sim.dead).length};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const steps=Number(process.argv[2]||900);
  const cases=[[1,1],[1,2],[1,8],[1,20],[1,30],[5,30],[10,30]];
  const matrix=cases.map(([r,m])=>run(r,m,steps));
  if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(matrix,null,2));
  console.table(matrix.map(({rooms,ships,serverShips,p50,p95,p99,max,logicalCPU,peakMiB,survivors})=>
    ({rooms,ships,serverShips,p50,p95,p99,max,logicalCPU,peakMiB,survivors})));
}
