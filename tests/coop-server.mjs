import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {Peer,api,nonce} from '../bench/peer.mjs';
import {createCoopServer} from '../coop-server.mjs';
import {inputBytes,VERSION} from '../src/coop-wire.js';

async function until(callback){
  const start=performance.now();
  while(!callback()){
    if(performance.now()-start>4000)throw Error('timed out waiting for '+callback);
    await delay(5);
  }
}
async function fixture(t,waitMs=60000){
  let clock=0;
  // These legacy cases deliberately exercise the all-authoritative path.
  const app=await createCoopServer({automatic:false,now:()=>clock,testing:{waitMs,localSingle:false}});
  t.after(()=>app.close());
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+app.server.address().port;
  const {rules,version}=await api(base,'health');
  assert.equal(version,VERSION);
  function advance(ms){
    const target=clock+ms;
    while(clock<target){
      clock=Math.min(target,clock+100);
      for(const s of app.lobby.sessions)if(s.connected)app.lobby.confirm(s,s.connectionEpoch,clock);
      app.pump(clock);
    }
  }
  const peer=(id,ship)=>new Peer(base,rules,id,ship);
  return {base,rules,peer,app,advance,setTime:ms=>clock=ms};
}

test('A16 · opaque seat, version, input boundaries, foreign origin, epoch takeover and drain',async t=>{
  const {base,rules,peer,app,advance}=await fixture(t);
  const driver=peer(1,'speed'),foo=driver.profile;
  const join=x=>driver.call('join',{...foo,...x});
  await assert.rejects(join({rules:'previous'}),{status:409,code:'RULES_MISMATCH'});
  await assert.rejects(join({roomCode:'123ABC'}),{status:400});
  await assert.rejects(join({avatarId:4}),{status:400,code:'PROFILE_INVALID'});
  await assert.rejects(join({displayName:'超过十二字的非法用户名称很长'}),{status:400});
  await assert.rejects(join({playerId:1,score:88}),{status:400});
  await assert.rejects(api(base,'join',foo),{status:401});
  const wrong=new WebSocket(base.replace('http:','ws:')+'/coop/v1/live',{origin:'http://invalid.example'});
  const [error]=await once(wrong,'error');
  assert.match(error.message,/403/);
  assert.equal(app.lobby.sessions.size,0);
  await driver.open();
  const s=app.lobby.waiting.seats.get(1),old=driver.ws,epoch=driver.epoch;
  await assert.rejects(join({}),{code:'ALREADY_ADMITTED'});
  old.send(Buffer.of(1,2,3));
  await until(()=>driver.problem==='INPUT_INVALID');
  driver.problem=null;driver.send(32);
  await until(()=>driver.problem==='INPUT_INVALID');
  assert.equal(s.lastReceivedSeq,0);
  driver.send(1);
  await until(()=>s.lastReceivedSeq>0);
  advance(100);
  assert.equal(s.mask,1);
  assert.ok(!('roomCode' in driver.status));
  const second=peer(2,'yacht');
  await second.open();
  assert.equal(second.status.roomId,driver.status.roomId);
  assert.ok(!JSON.stringify(second.baseMessage).includes(driver.resultToken));
  app.drain(true);
  assert.equal((await api(base,'health')).accepting,false);
  await assert.rejects(peer(3).open(),{status:503});
  const closed=once(old,'close');
  await driver.open(true);
  assert.equal((await closed)[0],4002);
  assert.equal(driver.epoch,epoch+1);
  await assert.rejects(driver.call('resume',{requestId:nonce(),version:VERSION,rules,epoch}),{code:'STALE_CONNECTION'});
  assert.equal(s.mask,0);
  app.drain(false);
  await driver.leave();await second.leave();
  assert.equal(app.lobby.rooms.size,0);
});

test('A03/A04/A09/A10/A11 · WebSocket pair, collisions, fresh start, solo survival and immutable publication',async t=>{
  const {app,base,peer,advance}=await fixture(t,4300);
  const a=await peer(4,'speed').open(),b=await peer(5,'speed').open();
  const room=app.lobby.waiting,ship=room.seats.get(1);
  const collision=(v,epoch)=>v.events.find(e=>e.type==='CollisionResolved'&&e.phaseEpoch===epoch);
  const drive=async()=>{
    a.send(5);b.send(9);
    await until(()=>ship.lastReceivedSeq&&room.seats.get(2).lastReceivedSeq);
    advance(2500);
    await until(()=>collision(a,room.phaseEpoch)&&collision(b,room.phaseEpoch));
    const e=collision(a,room.phaseEpoch);
    assert.deepEqual(e,collision(b,room.phaseEpoch));
    assert.equal(e.ships.length,2);
    assert.ok(e.ships.every(r=>r.loss>.01&&r.hp<1));
    assert.equal(e.eventId,JSON.parse(app.net.frame(room).recent.find(x=>JSON.parse(x.msg).eventId===e.eventId).msg).eventId);
    return e;
  };
  const first=await drive();
  assert.equal(first.phaseEpoch,1);
  advance(1800);
  await until(()=>a.status.state==='RUNNING'&&b.status.state==='RUNNING');
  assert.equal(a.baseMessage.self.health,1);
  assert.equal(a.baseMessage.self.flood,0);
  assert.equal(ship.lastReceivedSeq,0);
  a.ws.send(inputBytes(1,1,99,5,2,2,0));
  a.ws.send(JSON.stringify({type:'Ping',id:17}));
  await until(()=>a.events.some(m=>m.type==='Pong'&&m.id===17));
  assert.equal(ship.lastReceivedSeq,0);
  const second=await drive();
  assert.notEqual(first.eventId,second.eventId);
  const path='matches/'+room.matchId;
  ship.sim.health=0;
  advance(40);await app.lobby.drain();
  await until(()=>a.result?.valid);
  assert.equal(room.alive,1);
  assert.equal(room.total,2);
  const initial=await a.call(path+'/result');
  assert.equal(initial.rows.length,2);
  assert.equal(initial.rows[0].status,'ALIVE');
  assert.equal(initial.result.survivalTicks,a.result.survivalTicks);
  const route='board?ship=speed&scope=rules';
  assert.equal((await api(base,route)).rows.length,0);
  assert.equal((await a.call(route+'&matchId='+room.matchId)).me.estimated,true);
  await assert.rejects(api(base,path+'/result',null,null,nonce().slice(0,32)),{status:404});
  const post={requestId:nonce(),scope:'rules'};
  await assert.rejects(a.call(path+'/publish',{...post,survivalTicks:999999}),{status:400});
  const one=await a.call(path+'/publish',post),two=await a.call(path+'/publish',post);
  assert.ok(one.published&&two.published);
  assert.equal((await api(base,route)).rows.length,1);
  assert.equal((await a.call(path+'/result')).published,true);
  const sailed=room.world.tick;
  advance(700);assert.ok(room.world.tick>sailed);
  room.seats.get(2).sim.health=0;
  advance(50);await app.lobby.drain();
  await until(()=>b.result?.valid&&a.events.some(e=>e.type==='FinalStandings'));
  const last=await b.call(path+'/result');
  assert.deepEqual(last.rows.map(row=>[row.rank,row.displayName]),[[1,b.profile.displayName],[2,a.profile.displayName]]);
  assert.equal((await api(base,route)).rows.length,1);
  assert.equal(app.lobby.rooms.size,0);
  await a.leave();await b.leave();
});

test('A19/A20/A23 · the 31st socket watches, cannot steer or claim and receives one new hull',async t=>{
  const {peer,app,advance}=await fixture(t,650);
  const pilots=await Promise.all(Array.from({length:30},(_,n)=>peer(n+1).open()));
  const old=app.lobby.waiting;
  const watcher=await peer(66).open();
  assert.equal(watcher.status.state,'QUEUED');
  assert.equal(watcher.status.position,1);
  assert.equal(watcher.baseMessage.self,null);
  assert.equal(watcher.baseMessage.roster.length,30);
  const cancel={epoch:watcher.epoch,queueId:watcher.status.queueId,generation:watcher.status.generation};
  watcher.ws.send(inputBytes(1,1,900,9,0,0,0));
  watcher.ws.send(JSON.stringify({type:'SupplyPing',id:1,phaseEpoch:1,lifeId:1}));
  await until(()=>watcher.problem==='CLAIM_REJECTED');
  assert.ok(watcher.events.some(e=>e.code==='NOT_DRIVING'));
  advance(20);assert.equal(app.net.traffic.checks,435);
  assert.ok([...old.seats.values()].every(x=>!x.lastInputSeq));
  advance(650);
  await until(()=>watcher.status.state==='WAITING');
  assert.notEqual(old.roomId,watcher.status.roomId);
  assert.equal(watcher.status.total,1);
  assert.equal(app.lobby.queue.length,0);
  assert.equal(watcher.status.seatId,1);
  await assert.rejects(watcher.call('queue/cancel',cancel),{code:'ALREADY_ADMITTED'});
  assert.equal(app.lobby.waiting.total,1);
  // First formal tick can settle all 30 people at the very same instant.
  for(const x of old.seats.values())x.sim.health=0;
  advance(20);await app.lobby.drain();
  await until(()=>pilots.every(p=>p.result?.valid));
  const q=await pilots[0].call('matches/'+old.matchId+'/result');
  assert.ok(q.rows.every(r=>r.rank===1&&r.status==='SUNK'));
  assert.equal(app.lobby.storageErrors,0);
  await watcher.leave();
  for(const v of pilots)v.close();
});

test('A15 · overload stops new matches until caught up, manual drain remains independent',async t=>{
  const {app,peer,setTime}=await fixture(t);
  const boat=await peer(3).open();
  setTime(3150);
  for(let i=0;i<13;i++)app.pump();
  assert.equal(app.metrics().pauses,1);
  assert.equal(app.metrics().gate,true);
  while(app.pump().backlog){}
  assert.equal(app.lobby.waiting.world.tick,189);
  app.drain(true);
  for(let i=1;i<=55;i++){setTime(3150+i*100);app.pump()}
  assert.equal(app.metrics().reopened,1);
  assert.equal(app.metrics().gate,true);
  app.drain(false);assert.equal(app.metrics().gate,false);
  await boat.leave();
});
