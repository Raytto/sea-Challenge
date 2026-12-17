import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createCoopServer} from '../coop-server.mjs';
import {LocalPilot} from '../src/coop-local.js';
import {Voyage,packFleet} from '../src/sea-voyage.js';
import {api,Peer} from '../bench/peer.mjs';
import {SEA_VERSION} from '../src/tide.js';

async function until(test){
  const deadline=performance.now()+7000;
  while(!test()){
    if(performance.now()>deadline)throw Error('timed out: '+test);
    await delay(4);
  }
}

async function fixture(t,waitMs=3800){
  let now=0;
  const app=await createCoopServer({automatic:false,now:()=>now,testing:{waitMs,sampleSeed:3},distributed:true});
  t.after(()=>app.close());
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+app.server.address().port;
  const {rules}=await api(base,'health');
  const open=async(id,ship='yacht')=>{
    const p=new Peer(base,rules,id,ship);
    p.private=()=>0;
    p.onMessage=m=>{
      if(m.type==='Share'){
        const data=Buffer.alloc(m.to-m.from);
        for(let i=0;i<data.length;i++)data[i]=p.private(m.from+i+1);
        p.ws.send(JSON.stringify({...m,moves:data.toString('base64')}));
        p.share=m;
      }
      if(m.sea){p.book=new Voyage(m.sea);p.book.advance()}
      if(m.type==='Cut'){
        const v=p.book;
        if(!v.q.accept({id:v.spec.id,version:SEA_VERSION,seq:m.n,through:m.t,rows:m.d})){
          p.fault='missing '+m.n+' before '+v.q.seq;return;
        }
        v.advance();
      }
    };
    return p.open();
  };
  function advance(ms){
    const target=now+ms;
    do{
      now=Math.min(target,now+100);
      for(const s of app.lobby.sessions)if(s.connected)app.lobby.confirm(s,s.connectionEpoch,now);
      app.pump(now);
    }while(now<target);
  }
  const room=()=>[...app.lobby.rooms.values()][0];
  return {app,base,open,advance,room,now:()=>now};
}
const launch=p=>p.status?.phase==='RUNNING'&&p.status.state==='RUNNING';

test('Sea / a lone player sends no cuts, late crew inherits the actual manoeuvre instead of a reset',async t=>{
  const {app,open,advance,room}=await fixture(t,25000);
  const a=await open(1,'kayak');
  a.private=k=>k<35?1:k<80?9:k<150?1:0;
  const first=a.baseMessage.sea;
  assert.ok(first.alone);
  advance(3834);
  assert.equal(room().world.tick,230);
  assert.equal(room().seats.get(1).sim,null);
  assert.ok(!app.metrics().frames.cut&&!app.metrics().audit.jobs);
  const b=await open(2);
  await until(()=>a.status.total===2&&a.book.tick===b.book.tick);
  assert.equal(a.share.to,230);
  assert.equal(a.book.tick,231);assert.equal(a.book.spec.seed,first.seed);
  assert.deepEqual(packFleet(a.book.model),packFleet(b.book.model));
  const expected=new Voyage({...first,rows:[[1,1,1],[35,1,9],[80,1,1],[150,1,0]],through:231});
  const ship=expected.advance().seats.get(1).sim;
  assert.deepEqual(a.book.model.seats.get(1).sim,ship);
  assert.ok(Math.abs(ship.z)>.25);
  assert.equal(room().lane.ingest(room().seats.get(1).session,{...a.share,moves:''},3835),false);
  b.send(1);await until(()=>room().lane.batch.length>0);
  advance(1200);await until(()=>a.book.tick===room().lane.through&&b.book.tick===a.book.tick);
  assert.deepEqual(packFleet(a.book.model),packFleet(b.book.model));
  await b.leave();await until(()=>a.status.localTrial);
  const cut=a.book.tick,seed=a.book.spec.seed,held=app.metrics().frames.cut;
  assert.equal(a.book.model.seats.size,1);
  advance(1500);assert.equal(app.metrics().frames.cut,held);
  const c=await open(3,'surf');
  await until(()=>a.status.total===2&&!a.status.localTrial&&a.book.tick===c.book.tick);
  assert.equal(a.share.from,cut);assert.equal(c.book.spec.seed,seed);assert.ok(c.book.tick>=cut+87);
  assert.equal(c.status.seatId,3);
  assert.deepEqual(packFleet(a.book.model),packFleet(c.book.model));
  assert.ok(!a.fault&&!b.fault&&!c.fault);
  assert.equal(app.metrics().net.checks,0);assert.equal(app.metrics().audit.jobs,0);
  await c.leave();await a.leave();
  assert.equal(app.metrics().rooms,0);
});

test('Sea / a false loss cannot settle; departure, continuous private suffix, duplicate finish and rank isolation',async t=>{
  const {app,open,advance,room}=await fixture(t,1300);
  const a=await open(21,'galleon'),b=await open(22,'speed');
  advance(1300);
  await until(()=>launch(a)&&launch(b));
  const id=a.status.matchId;
  await app.lobby.drain();
  a.send(9);b.send(1);await until(()=>room().lane.batch.length>=2);
  advance(560);
  await until(()=>a.book.tick>=30&&b.book.tick>=30);
  assert.equal(app.metrics().audit.frames,0);
  a.ws.send(JSON.stringify({type:'Loss',id,tick:7,seat:2}));
  await until(()=>room().lane.check);advance(130);await app.lobby.drain();
  assert.equal(room().alive,2);assert.equal(app.metrics().audit.jobs,1);
  const verified=room().lane.auditAt;
  assert.ok(verified>=30);
  a.send(1);await until(()=>room().lane.batch.length>0);
  advance(3200);await until(()=>a.book.tick===room().lane.through);
  const departure=room().world.tick;
  await b.leave();advance(125);await app.lobby.drain();
  await until(()=>a.baseMessage.carry&&a.ws.readyState===3);
  const m=a.baseMessage;
  assert.equal(m.roomId,a.status.roomId);assert.equal(m.status.matchId,id);
  assert.equal(m.status.localSolo,true);assert.equal(app.metrics().rooms,0);
  assert.equal(app.metrics().audit.frames,m.carry.w.tick);
  assert.ok(m.carry.w.tick>departure&&m.carry.w.tick>verified);
  assert.equal(m.carry.seats.length,1);
  assert.equal(m.carry.w.seed,a.book.spec.seed);
  assert.deepEqual(m.carry,JSON.parse(JSON.stringify(packFleet(a.book.model))));
  const route='matches/'+id;
  const former=await b.call(route+'/result');
  assert.ok(former.offshore&&!former.localSolo&&!former.snapshot&&!former.auth_hash);
  assert.equal(former.phase,'RUNNING');
  assert.equal((await a.call(route+'/result')).offshore,undefined);
  const pilot=new LocalPilot(m,0);
  const offset=pilot.tick;
  assert.equal(offset,m.carry.w.tick);
  const previous=app.metrics().outBytes;
  for(let i=1;!pilot.s.dead&&i<3000;i++){
    pilot.control(i<12?9:0);pilot.update(i*100,.1);
  }
  const proof=pilot.proof();assert.ok(proof?.ticks>offset);
  assert.equal(proof.inputs[0][0],0);
  await assert.rejects(a.call(route+'/finish',proof),{code:'SOLO_TOO_EARLY'});
  advance(proof.ticks/60*1000+300);
  assert.equal(app.metrics().outBytes,previous);
  await assert.rejects(b.call(route+'/finish',proof),{code:'RESULT_NOT_FOUND'});
  await assert.rejects(a.call(route+'/finish',{...proof,ticks:proof.ticks-1}),{code:'SOLO_MISMATCH'});
  const [accepted,retry]=await Promise.all([a.call(route+'/finish',proof),a.call(route+'/finish',proof)]);
  assert.deepEqual(retry,accepted);assert.equal(accepted.result.survivalTicks,proof.ticks);
  assert.equal(accepted.rows.find(r=>r.seatId===2).status,'LEFT');
  assert.deepEqual(accepted.rows.map(v=>v.seatId),[1,2]);
  assert.equal(app.metrics().soloPending,0);assert.equal(app.metrics().soloReplays,2);
  assert.equal((await a.call(route+'/result')).phase,'CLOSED');
  assert.equal((await b.call(route+'/result')).result.status,'LEFT');
  assert.equal((await a.call('board?ship=galleon&scope=rules')).rows.length,0);
  assert.equal(app.metrics().storageErrors,0);
});

test('Sea / host transport drops and resumes with a fenced hot backup and a single audited death clock',async t=>{
  const {app,open,advance,room}=await fixture(t,1600);
  const a=await open(44,'kayak'),b=await open(45,'kayak');
  advance(1600);await until(()=>launch(a)&&launch(b));
  const hub=room().lane.hub,id=a.status.matchId;
  const owner=hub.captain,first=hub.epoch;
  assert.equal(owner,1);
  advance(3000);a.close();
  await until(()=>hub.captain===2);assert.ok(hub.epoch>first);
  advance(1000);await until(()=>b.book.tick>=239);
  assert.equal(b.book.model.seats.get(1).wasAssisted,true);
  await a.open(true);advance(8000);
  await until(()=>a.book.tick===room().lane.through&&a.book.tick===b.book.tick);
  assert.equal(a.status.matchId,id);assert.ok(!a.fault&&!b.fault);
  assert.deepEqual(packFleet(a.book.model),packFleet(b.book.model));
  const past=a.book.tick;
  advance(46000);
  await until(()=>a.book.tick>=past+2740);
  const deaths=[...a.book.model.seats.values()].filter(a=>a.out);
  assert.ok(deaths.length);
  const loss={type:'Loss',id,tick:deaths[0].sim.tick,seat:deaths[0].seatId};
  for(const p of [a,b])p.ws.send(JSON.stringify(loss));
  await until(()=>room().lane.check);advance(125);await app.lobby.drain();
  assert.equal(app.metrics().audit.jobs,1);
  for(const item of deaths){
    const p=item.seatId===1?a:b;
    const r=await p.call('matches/'+id+'/result');
    assert.equal(r.result.survivalTicks,item.sim.tick);
    assert.equal(r.result.wasAssisted,item.seatId===1);
    assert.equal(r.result.reason,item.sim.reason);
  }
  assert.equal(app.metrics().storageErrors,0);
  assert.equal(app.metrics().rooms,0);
});

test('Sea / losing the actual primary socket between the bows crossing a 92m crest keeps the same front',async t=>{
  const {app,open,advance,room}=await fixture(t,1600);
  const a=await open(61,'kayak'),b=await open(62,'kayak');
  advance(1600);await until(()=>launch(a)&&launch(b));
  const {hub}=room().lane;
  const id=a.status.matchId,epoch=hub.epoch;
  assert.equal(a.book.spec.seed,3);
  advance(37734);
  assert.equal(room().world.tick,2264);
  await until(()=>b.book.tick===room().lane.through);
  const ref=new Voyage({...b.book.spec,through:2270,rows:[[2265,1,-1]]});
  const snapshots=[];
  for(const k of [2263,2265]){
    const v=ref.advance(k);
    snapshots.push(v.seats.get(k===2263?2:1).sim.event);
  }
  assert.deepEqual(snapshots.map(e=>[e.tick,e.number,e.giant]),[[2263,4,true],[2265,4,true]]);
  a.close();await until(()=>hub.captain===2);
  assert.ok(hub.epoch>epoch);
  advance(100);await until(()=>b.book.tick===room().lane.through);
  const end=b.book.tick;
  assert.equal(id,b.status.matchId);
  assert.ok(end>=2265&&end<=2270);
  assert.deepEqual(packFleet(b.book.model),packFleet(ref.advance(end)));
  await a.open(true);
  assert.equal(a.status.matchId,id);
  assert.deepEqual(packFleet(b.book.model),packFleet(a.book.model));
  assert.equal(app.metrics().audit.frames,0);
  assert.ok(!a.fault&&!b.fault);
  await a.leave();await b.leave();
});
