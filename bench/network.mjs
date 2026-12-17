// Reproducible ordered-stream test. Simulate propagation, jitter and TCP
// retransmission stalls around the actual authoritative lobby/replicator,
// wire encoders and browser prediction. No packet leaves this process.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Lobby} from '../server/coop-lobby.mjs';
import {Replicator} from '../server/coop-net.mjs';
import {Pilot} from '../src/coop-pilot.js';
import {createWorld,spawn} from '../src/coop-physics.js';
import {readState,inputBytes,readInput} from '../src/coop-wire.js';
const d=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const round=a=>+a.toFixed(3);
function numbers(v){
  v.sort((a,b)=>a-b);
  return [v.length,round(v[Math.floor(v.length*.95)]||0),round(v.at(-1)||0)];
}
function trial(rtt,loss,fps,bias){
  let now=0,randomState=rtt*10000+Math.round(loss*1e4)+fps;
  const dice=()=>((randomState=(Math.imul(randomState,1664525)+1013904223)>>>0)/4294967296);
  const up=[],down=[];
  let stalls=0;
  function enqueue(q,msg){
    const lag=(q===up?bias:1-bias)*rtt;
    const jitter=.45*lag*(dice()-.5);
    const retry=dice()<loss;
    if(retry)stalls++;
    const due=now+lag+jitter+(retry?Math.max(80,rtt):0);
    q.push({time:Math.max(q.at(-1)?.time||0,due),msg});
  }
  let actor,peer,driver,paused=false,seq=0,mask=0,old,ready=false;
  const net=new Replicator((session,data)=>{
    if(session===driver&&!paused){
      enqueue(down,data instanceof Uint8Array?data.slice():JSON.parse(typeof data==='string'?data:JSON.stringify(data)));
    }
    return true;
  });
  const lobby=net.lobby=new Lobby({now:0,rules:'local',waitMs:14000,emit:net.emit.bind(net),onStep:net.step.bind(net)});
  const mk=id=>lobby.create({ship:'speed',displayName:'S'+id,avatarSetVersion:1,avatarId:id,requestId:'test-input-'+id,rules:'local'});
  driver=mk(1);peer=mk(2);lobby.join(driver,0);lobby.join(peer,0);
  const room=lobby.waiting;
  const acknowledgments=[],delays=[],corrections=[],jumps=[],inputs=new Map(),hits=[],brain=[],local=[];
  let tick=0,frame=0,blackout=false,restored,restoreBytes=0,attempted,warning,lock,attack,collision,epoch;
  const steering=(t)=>t<1200?0:t<3500?5:t<4200?0:t<5100?9:t<5800?1:t<6600?4:t<7600?9:0;
  function server(m){
    if(m==='hello'){
      lobby.resume(driver,now);
      enqueue(down,'ticket');return;
    }
    if(m==='ready'){
      lobby.ready(driver,driver.connectionEpoch,now);paused=false;
      net.baseline(driver,'ResumeSnapshot');return;
    }
    const cmd=readInput(m);
    if(driver.connected&&lobby.input(driver,{...cmd,connectionEpoch:driver.connectionEpoch})){
      delays.push(now-inputs.get(cmd.seq));
    }
  }
  function client(m){
    if(m==='ticket'){enqueue(up,'ready');return}
    if(m instanceof Uint8Array){
      const batch=readState(m);
      if(!actor||batch.phaseEpoch!==epoch)return;
      if(batch.seq>0&&inputs.has(batch.seq)){
        acknowledgments.push(now-inputs.get(batch.seq));inputs.delete(batch.seq);
      }
      const pre={...actor.s};
      actor.batch(batch,now,rtt);
      if(pre.tick===actor.s.tick)corrections.push(d(pre,actor.s));
      return;
    }
    if(m.status?.state&&m.world){
      if(m.status.localTrial)return;
      if(m.type==='ResumeSnapshot'&&blackout){
        restored=now-attempted;restoreBytes=Buffer.byteLength(JSON.stringify(m));
        assert.equal(m.status.seatId,1);assert.equal(m.status.roomId,room.roomId);
      }
      actor=new Pilot(m,now);epoch=m.phaseEpoch;seq=m.ack;mask=0;ready=true;old=null;
      if(m.type==='ResumeSnapshot')assert.equal(actor.s.tick,m.world.tick);
      return;
    }
    if(!actor)return;
    actor.event(m);
    if(m.type==='CollisionResolved'&&m.phaseEpoch===epoch&&actor.s.waiting){
      const own=m.ships.find(x=>x.seatId===1);
      hits.push(m.eventId);collision??=d(own,actor.s);
    }
    if(m.type==='AttackStart'&&!attack){attack=m;warning=(m.contactTick-room.world.tick)/60}
    if(m.type==='AttackLocked'&&m.attackId===attack?.attackId)lock=(attack.contactTick-room.world.tick)/60;
    if(m.type==='AttackResolved')brain.push(m.attackId);
    if(m.type==='SplashBorn'){
      local.push(m.splashId);
      assert.equal(actor.s.splashes.at(-1).splashId,m.splashId);
    }
    if(m.type==='AttackEnd')assert.equal(actor.s.monsters.find(x=>x.id===m.monsterId).phase,'idle');
  }
  // Test the 90 s attack without mixing random early deaths into a network test.
  // Use a separate fixed checkpoint in place of the standard first wave.
  function storm(){
    room.world=createWorld(3,false,5399);room.simAt=14000-5399/60*1000;
    const all=[];
    for(const seat of room.seats.values()){
      seat.sim=spawn(room.world,seat.seatId,'speed',all);seat.sim.lifeId=seat.lifeId;all.push(seat.sim);
    }
    down.length=0;
    net.baseline(driver,'MatchStart');
  }
  for(let i=0;i<120*22;i++){
    now=i*1000/120;
    if(i===120*8){
      paused=true;ready=false;up.length=down.length=0;lobby.disconnect(driver,driver.connectionEpoch,now);
      blackout=true;
    }
    if(i===120*9){attempted=now;enqueue(up,'hello')}
    while(up[0]?.time<=now)server(up.shift().msg);
    if(i%2===0){
      if(driver.connected)lobby.confirm(driver,driver.connectionEpoch,now);
      lobby.confirm(peer,peer.connectionEpoch,now);
      if(now===1200)lobby.input(peer,{connectionEpoch:peer.connectionEpoch,phaseEpoch:room.phaseEpoch,lifeId:peer.seat.lifeId,seq:1,mask:9});
      if(now===3500)lobby.input(peer,{connectionEpoch:peer.connectionEpoch,phaseEpoch:room.phaseEpoch,lifeId:peer.seat.lifeId,seq:2,mask:0});
      lobby.advance(now);if(i===14*120)storm();
    }
    while(down[0]?.time<=now)client(down.shift().msg);
    if(i%(120/fps)===0&&ready){
      const control=steering(now);
      if(mask!==control){
        mask=control;inputs.set(++seq,now);
        enqueue(up,inputBytes(epoch,driver.seat.lifeId,seq,mask,actor.s.tick,tick,0));
        actor.control(mask,seq);
      }
      actor.update(now,1/fps);
      tick=actor.s.tick;frame++;
      actor.render(()=>{
        if(old&&now<8000)jumps.push(d(old,actor.s));
        old={x:actor.s.x,z:actor.s.z};
      });
      assert.ok(Number.isFinite(actor.s.x+actor.s.heading+actor.s.health));
    }
  }
  assert.ok(blackout&&restored>0&&hits.length&&collision!==undefined);
  assert.equal(new Set(hits).size,hits.length);assert.ok(brain.length&&warning>0&&lock>0);
  assert.deepEqual(brain,local);
  return {rtt,fps,bias,loss,stalls,frame,collisions:hits.length,collision:round(collision),arrival:numbers(delays),
    ack:numbers(acknowledgments),correction:numbers(corrections),travel:numbers(jumps),warning:round(warning),
    locked:round(lock),handshake:round(restored),restoreBytes,impacts:brain.length};
}
const matrix=[];
for(const rtt of [50,120,250])for(const loss of [0,.01,.03])for(const fps of [30,60,120])
  matrix.push(trial(rtt,loss,fps,loss===0?.5:loss===.01?.32:.68));
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(matrix,null,2));
for(const t of [50,120,250]){
  const rows=matrix.filter(q=>q.rtt===t);
  console.log(t,JSON.stringify({rows:rows.length,maxAckMs:Math.max(...rows.map(q=>q.ack[2])),
    correction:Math.max(...rows.map(q=>q.correction[1])),collision:Math.max(...rows.map(q=>q.collision)),
    warning:Math.min(...rows.map(q=>q.warning)),locked:Math.min(...rows.map(q=>q.locked)),
    recoveryMs:Math.max(...rows.map(q=>q.handshake)),stalls:rows.reduce((v,x)=>v+x.stalls,0)}));
}
