import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LocalPilot} from '../src/coop-local.js';
import {createWorld,spawn,stepWorld,syncSea} from '../src/coop-physics.js';
import {SoloVerifier} from '../server/coop-solo.mjs';

const origin=1000;
function handoff(id='yacht',trial=false,tick=0) {
  return {
    status:{localTrial:trial,localSolo:!trial,seatId:4},
    world:{seed:11,waiting:trial,tick},
    self:{id,seatId:4,lifeId:3,tick}
  };
}
function pilot(id,trial,tick) {
  return new LocalPilot(handoff(id,trial,tick),origin);
}
function frame(p,n,hz,mask=0) {
  p.control(mask);
  p.update(origin+1000*n/hz,1/hz);
}

test('local / one handoff uses the waiting clock or starts a new scored voyage at zero',()=>{
  for(const trial of [true,false]) {
    const p=pilot('swim',trial,2400);
    assert.ok(p.local&&!p.watch);
    assert.equal(p.trial,trial);
    assert.equal(p.id,4);
    assert.equal(p.tick,trial?2400:0);
    assert.equal(p.s.waiting,trial);
    const w=createWorld(11,trial,p.tick),s=spawn(w,4,'swim');
    s.lifeId=3;
    assert.deepEqual(p.s,s);
    assert.deepEqual(p.boats([{seatId:1,status:'ALIVE'}],origin),[]);
    assert.deepEqual(p.cargo(),[]);
    assert.deepEqual(p.drain(),[]);
    assert.equal(p.proof(),null);
    assert.equal(p.respawn(origin),null);
  }
});

test('local / 20 through 240 Hz have identical elapsed ticks and motion',()=>{
  let expected;
  for(const hz of [20,30,60,90,120,144,240]) {
    const p=pilot('surf');
    for(let i=1;i<=2*hz;i++) {
      frame(p,i,hz,i<=hz?1:9);
      assert.ok(p.tick<=Math.floor(i*60/hz+1e-8));
      assert.ok(p.fraction>=0&&p.fraction<1);
    }
    assert.equal(p.tick,120);
    assert.deepEqual(p.changes,[[0,1],[60,9]]);
    if(expected) assert.deepEqual(p.s,expected);
    expected=p.s;
  }
});

test('local / repeated draws, a paused interval, tab wake and backwards timestamps cannot grant time',()=>{
  const p=pilot('speed');
  p.control(1);
  for(let i=0;i<30;i++) p.update(origin+8,1);
  assert.equal(p.tick,0);
  const initial=p.render(()=>p.s._clock);
  p.update(origin-100,1);
  p.update(origin+12008,0);
  assert.equal(p.tick,0);
  assert.equal(p.render(()=>p.s._clock),initial);
  p.update(origin+12018,.01);
  assert.equal(p.tick,1);
  assert.deepEqual(p.changes,[[0,0]]);
  p.update(origin+22018,1/60);
  assert.equal(p.tick,2);
  p.update(origin+30018,8);
  assert.ok(p.tick>2&&p.tick<=20);
  const after=p.tick;
  p.update(origin+30018,8);
  assert.equal(p.tick,after);
});

test('local / a one-frame tap on a fast screen is delivered exactly once and sail edges rearm',()=>{
  const p=pilot('galleon');
  frame(p,1,120,32);
  assert.equal(p.tick,0);
  frame(p,2,120,0);
  assert.equal(p.s.rig.masts[0].set,false);
  frame(p,3,120,32);frame(p,4,120,0);
  assert.equal(p.s.rig.masts[0].set,false);
  frame(p,5,120);frame(p,6,120);
  assert.equal(p.s.rig.masts[0].set,true);
  frame(p,7,120);frame(p,8,120);
  assert.deepEqual(p.changes,[[0,32],[1,0],[2,32],[3,0]]);
  const simple=pilot('kayak');
  frame(simple,1,60,-1);
  frame(simple,2,60,255);
  frame(simple,3,60,31);
  assert.deepEqual(simple.changes,[[0,0],[1,31]]);
  assert.equal(simple.s._offline,false);
});

test('local / a duplicate draw preserves a tap and pausing while held cannot create a second toggle',()=>{
  const p=pilot('galleon');
  p.control(32);
  p.update(origin,0);
  frame(p,1,60,0);
  assert.equal(p.s.rig.masts[0].set,false);
  frame(p,2,60,64);
  p.update(origin+3000,0);
  for(let n=181;n<=186;n++)frame(p,n,60,64);
  assert.equal(p.s.rig.masts[1].set,false);
  assert.deepEqual(p.changes,[[0,32],[1,64]]);
});

test('local / exceeding either replay bound raises one warning and never returns a truncated proof',()=>{
  for(const start of [65536,216000]) {
    const p=pilot('yacht');
    // Jump directly to the last accepted frame to exercise limits without
    // simulating an hour of play or allocating a full input capture.
    p.w.tick=start;
    syncSea(p.s,start,true);
    p.changes.push([0,0]);
    if(start===65536) p.changes.length=65536;
    p.masks.set(4,0);
    frame(p,1,60,1);
    assert.ok(p.limit);
    assert.equal(p.tick,start+1);
    assert.deepEqual(p.drain().filter(e=>e.type==='SoloLimit'),[{type:'SoloLimit',tick:start}]);
    p.s.health=0;
    frame(p,2,60,0);
    assert.ok(p.s.dead);
    assert.equal(p.proof(),null);
    assert.ok(!p.drain().some(e=>e.type==='SoloLimit'));
  }
});

test('local / the projected sea clock is smooth between physics ticks and rendering cannot alter proof state',()=>{
  const p=pilot('speed');
  for(let i=1;i<=80;i++) {
    frame(p,i,240,1);
    const s=p.s,before=structuredClone(s);
    const time=p.render(()=>{
      assert.equal(s.tick,Math.floor(i/4));
      assert.ok(Math.abs(s._clock-i/240)<1e-11);
      assert.ok(Math.abs(s._scroll-(s._origin-s._clock*s._celerity))<1e-10);
      return s.t;
    });
    assert.ok(Math.abs(time-i/240)<1e-11);
    assert.deepEqual(s,before);
    assert.equal(s.monsters,p.w.monsters);
  }
  frame(p,81,240,1);
  const before=structuredClone(p.s);
  assert.throws(()=>p.render(()=>{throw new Error('draw failed');}),/draw failed/);
  assert.deepEqual(p.s,before);
});

test('local / trial loss freezes the hull and respawns a fresh life on the advanced sea',()=>{
  const p=pilot('galleon',true,900);
  p.s.health=0;
  frame(p,1,60,48);
  const sunk=p.s;
  assert.ok(sunk.dead&&!sunk.rig.masts[0].set);
  assert.equal(sunk.tick,901);
  frame(p,60,60,1);
  assert.equal(sunk.tick,901);
  assert.equal(p.proof(),null);
  const fresh=p.respawn(origin+1000/60+2000);
  assert.notEqual(fresh,sunk);
  assert.equal(fresh,p.s);
  assert.equal(fresh.tick,1021);
  assert.equal(fresh.lifeId,4);
  assert.equal(fresh.seatId,4);
  assert.equal(fresh.health,1);
  assert.equal(fresh.energy,1);
  assert.equal(fresh._clock,1021/60);
  assert.ok(fresh.rig.masts.every(m=>m.set));
  frame(p,122,60);
  assert.equal(fresh.tick,1022);
  assert.equal(fresh.rig.keys,0);
  assert.deepEqual(p.changes,[]);
  assert.deepEqual(p.drain(),[]);
  assert.equal(p.respawn(origin+3000),null);
});

test('local / a marked supply follows the world, is claimed once and leaves no queued duplicate',()=>{
  const p=pilot('speed');
  for(let n=1;n<=900;n++) frame(p,n,30,1);
  assert.equal(p.tick,1800);
  const spawnEvents=p.drain().filter(e=>e.type==='SupplySpawn');
  assert.ok(spawnEvents.length);
  assert.deepEqual(p.drain(),[]);
  const item=p.cargo()[0];
  assert.ok(!item.marked&&!item.claimed);
  assert.equal(p.mark(item.id)?.type,'SupplyMarked');
  assert.equal(p.mark(item.id),null);
  assert.equal(p.drain().length,1);
  assert.ok(p.cargo()[0].marked);
  const log=p.w.supplies[0];
  item.x=1e6;
  assert.notEqual(log.x,item.x);
  const oldZ=log.z;
  for(let n=901;n<=1050;n++) frame(p,n,30,1);
  const current=p.cargo().find(v=>v.id===item.id);
  assert.equal(current.z,log.z);
  assert.ok(current.z>oldZ&&current.claimed);
  assert.equal(p.drain().filter(e=>e.type==='RepairApplied'&&e.id===item.id).length,1);
});

test('local / complete solo voyage reproduces timber, attacks, first death and all final fields at 60 Hz',()=>{
  const p=pilot('yacht'),events=[];
  for(let n=1;n<=6000&&!p.s.dead;n++) {
    frame(p,n,30,1);
    p.render(()=>p.s._scroll);
    events.push(...p.drain());
  }
  assert.ok(p.s.dead);
  assert.ok(events.some(e=>e.type==='RepairApplied'));
  assert.ok(events.some(e=>e.type==='AttackLocked'));
  assert.ok(events.some(e=>e.type==='SplashBorn'));
  const proof=p.proof();
  assert.equal(proof.ticks,p.tick);
  assert.deepEqual(proof.inputs,[[0,1]]);
  const w=createWorld(11),s=spawn(w,4,'yacht'),expected=[];
  s.lifeId=3;
  const masks=new Map([[4,1]]);
  while(w.tick<proof.ticks) {
    assert.equal(s.dead,false);
    expected.push(...stepWorld(w,[s],masks));
  }
  assert.deepEqual(events,expected);
  assert.deepEqual(p.s,s);
  frame(p,6500,30,0);
  assert.equal(p.tick,proof.ticks);
  assert.equal(p.respawn(origin+300000),null);
  proof.inputs[0][1]=8;
  assert.deepEqual(p.proof().inputs,[[0,1]]);
  assert.deepEqual(p.drain(),[]);
});

test('local / genuine variable-rate steering proof passes the production worker through the finish verifier',async()=>{
  const p=pilot('swim');
  for(let n=1;n<=18000&&!p.s.dead;n++) {
    const s=p.s,a=s.waveHeading-s.heading-.18*s.yawRate;
    const turn=Math.atan2(Math.sin(a),Math.cos(a));
    const mask=1|(s.eta<.65?16:0)|(turn>.08?8:turn<-.08?4:0);
    frame(p,n,120,mask);
  }
  const proof=p.proof();
  assert.ok(proof&&proof.inputs.length>20);
  assert.equal(proof.inputs[0][0],0);
  assert.ok(proof.inputs.every(([tick,mask],i)=>tick<proof.ticks&&mask>=0&&mask<=31&&
    (!i||proof.inputs[i-1][0]<tick&&proof.inputs[i-1][1]!==mask)));
  const verifier=new SoloVerifier({
    soloPermit:async()=>({seed:11,seatId:4,ship:'swim',ageMs:200000}),
    sealSolo:async(_credentials,_digest,result)=>result
  });
  try {
    const result=await verifier.finish({matchId:'test'},JSON.parse(JSON.stringify(proof)));
    assert.equal(result.survivalTicks,p.tick);
    assert.equal(result.reason,p.s.reason);
    assert.ok(result.waves>0);
  } finally {await verifier.close();}
});

test('local / reloading a tab rebuilds every applied control before flight resumes',async()=>{
  for(const id of ['galleon','swim','panel']){
    const a=pilot(id),b=pilot(id);
    for(let i=1;i<=580;i++) frame(a,i,60,i<200?1:i===201?32:i===204?128:i<410?4:9);
    let yields=0;
    const progress=JSON.parse(JSON.stringify({ticks:a.tick,inputs:a.changes}));
    await b.restore(progress,async()=>{yields++});
    assert.equal(yields,2);
    assert.deepEqual(b.drain(),[]);
    assert.deepEqual(b.changes,a.changes);
    assert.deepEqual(b.s,a.s);
    b.at=origin+580*1000/60;
    for(let i=581;i<=640;i++){frame(a,i,60,0);frame(b,i,60,0)}
    assert.deepEqual(b.s,a.s);
    assert.deepEqual(b.changes,a.changes);
  }
});

test('local / damaged or non-solo checkpoints cannot resume',async()=>{
  for(const inputs of [[],[[0,4],[0,9]],[[0,-3]],[[0,0],[9,3]],[[0,0],[1,0]]])
    await assert.rejects(pilot('swim').restore({ticks:4,inputs},async()=>{}));
  await assert.rejects(pilot('swim',true).restore({ticks:2,inputs:[[0,0]]},async()=>{}));
});
