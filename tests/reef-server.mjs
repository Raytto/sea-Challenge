import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {createCoopServer} from '../coop-server.mjs';

async function waitFor(read){
  const end=Date.now()+4500;
  while(!read()){
    if(Date.now()>end)throw Error('timeout '+read);
    await delay(6);
  }
  return read();
}
async function fixture(t){
  let clock=0;
  const app=await createCoopServer({automatic:false,now:()=>clock});
  t.after(()=>app.close());
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+app.server.address().port;
  const url=origin.replace('http','ws')+'/coop/v1/reef';
  async function profile(id){
    const res=await fetch(origin+'/coop/v1/profile',{method:'POST',
      headers:{origin,'Content-Type':'application/json'},
      body:JSON.stringify({avatarId:id%3+1,avatarSetVersion:1,displayName:'水手'+id})});
    assert.equal(res.status,200);
    return res.headers.get('set-cookie').split(';')[0];
  }
  async function open(cookie){
    const ws=new WebSocket(url,{headers:{origin,cookie}});
    const messages=[];
    ws.on('message',buf=>messages.push(JSON.parse(buf.toString())));
    const closed=once(ws,'close');
    await once(ws,'open');
    return {ws,messages,closed,last:type=>messages.findLast(x=>x.type===type)};
  }
  function drive(ms){
    const to=clock+ms;
    while(clock<to){clock=Math.min(clock+100,to);app.pump(clock)}
  }
  return {app,open,drive,profile};
}
test('Reef · profile required, seat bound to cookie and queue falls back to practice without a server match',async t=>{
  const f=await fixture(t);
  const anon=await f.open('');
  assert.equal((await anon.closed)[0],1008);
  const id=await f.profile(1);
  const a=await f.open(id);
  await waitFor(()=>a.last('queue'));
  assert.equal(a.last('queue').left,15);
  assert.equal((await (await f.open(id)).closed)[0],1008);
  f.drive(14900);
  assert.equal(f.app.metrics().reefMatches,0);
  assert.equal(f.app.metrics().reefWaiting,1);
  f.drive(100);
  await a.closed;
  assert.ok(a.last('practice'));
  assert.equal(f.app.metrics().reefWaiting,0);
  assert.equal(f.app.metrics().sessions,0);
});
test('Reef · server derives both seats from profiles, rejects non-input data and hands the remaining player an intact local game',async t=>{
  const f=await fixture(t);
  const a=await f.open(await f.profile(1));
  await waitFor(()=>a.last('queue'));
  const b=await f.open(await f.profile(2));
  await waitFor(()=>b.last('queue')?.count===2);
  f.drive(5000);
  await waitFor(()=>b.last('start'));
  const start=b.last('start');
  assert.equal(start.index,1);
  assert.equal(start.roster[0].displayName,'水手1');
  assert.deepEqual(Object.keys(start.roster[1]).sort(),['avatarId','avatarSetVersion','displayName']);
  assert.equal(f.app.metrics().reefMatches,1);
  for(let i=0;i<20;i++){
    b.ws.send('2');
    await delay(6);f.drive(125);
  }
  await waitFor(()=>b.last('frame')?.players[1].carried===1);
  a.ws.send('{"score":9000}');
  assert.equal((await a.closed)[0],1008);
  await b.closed;
  const hand=b.last('local').state;
  assert.equal(hand.players[0].active,false);
  assert.equal(hand.players[0].score,0);assert.equal(hand.players[1].carried,1);
  assert.equal(hand.seed,start.seed);
  assert.ok(hand.tick>75);
  assert.equal(f.app.metrics().reefMatches,0);
});
test('Reef · six start immediately, seventh waits, all receive the same timed finish with no ranked sessions',async t=>{
  const f=await fixture(t),crew=[];
  for(let i=1;i<=7;i++){
    const a=await f.open(await f.profile(i));crew.push(a);
    await waitFor(()=>a.last(i===6?'start':'queue'));
  }
  assert.equal(f.app.metrics().reefMatches,1);
  assert.equal(f.app.metrics().reefWaiting,1);
  const extra=crew.pop();
  assert.equal(extra.last('queue').count,1);
  for(let i=0;i<75;i++){
    for(const x of crew)if(x.ws.readyState===1)x.ws.send('0');
    await delay(10);f.drive(1000);
  }
  await Promise.all(crew.map(x=>x.closed));
  for(const x of crew){
    assert.deepEqual(x.last('frame'),crew[0].last('frame'));
    assert.equal(x.last('frame').tick,4320);
    assert.equal(x.last('frame').done,true);
    assert.equal(x.last('frame').players.length,6);
  }
  assert.ok(extra.last('practice'));
  assert.equal(f.app.metrics().reefMatches,0);
  assert.equal(f.app.metrics().sessions,0);
  assert.equal(f.app.metrics().rooms,0);
});
