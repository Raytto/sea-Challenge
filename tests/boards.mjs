import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSim,step,setMonsterLevel,SHIPS,syncSea,breakerAt} from '../src/sim.js';
import {createWorld,spawn,stepWorld,predict} from '../src/coop-physics.js';

const boards=['panel','surf'];
function practice(id,level=1) {
  const s=createSim(id,11,level);
  setMonsterLevel(s,0);
  return s;
}
function run(s,steps,mask) {
  for(let i=0;i<steps&&!s.dead;i++) step(s,mask);
  return s;
}

// Put the centre just short of an actual bent crest. Both the deck load and
// standing/grip checks still run through the normal, unmodified fixed step.
function crest(id,level,{ratio=1,angle=0,brace=false,giant=false,standing=false,solo=false}={}) {
  const s=createSim(id,11,level);
  if(id==='surf'&&standing) s.stance=1;
  if(giant) syncSea(s,9000);
  if(solo) {s.lostAt=100;s.balance=.78;}
  const k=giant?-3-(s._pattern&1):0;
  s.z=breakerAt(s,0,k).z+.08;
  syncSea(s,s.tick,true);
  s.heading=s.waveHeading+angle;s.speed=ratio*s.optimal;
  s.vx=s.speed*Math.sin(s.heading);s.vz=-s.speed*Math.cos(s.heading);
  syncSea(s,s.tick,true);
  if(brace) s.brace=1;
  step(s,brace?16:0);
  assert.equal(s.event?.tick,s.tick);
  assert.equal(s.event.giant,giant);
  return s;
}

test('boards / dimensions and one shared rider state per playable board',()=>{
  assert.deepEqual(boards.map(id=>[SHIPS[id].name,SHIPS[id].length,SHIPS[id].beam]),
    [['ROSE 版',2.6,1.30],['冲浪板',2.45,.64]]);
  const reference=practice('kayak');
  for(const id of boards) {
    const s=practice(id);
    const state=id==='panel'?['balance','lean','lossSide','lostAt','stance']:['balance','lean','stance'];
    assert.deepEqual(Object.keys(s).filter(k=>!(k in reference)).sort(),state);
    if(id==='panel') assert.deepEqual([s.lostAt,s.lossSide],[-1,1]);
    assert.deepEqual([s.stance,s.balance,s.lean,s.stroke,s.strokeSide,s.paddleDir],[0,1,0,-1,-1,1]);
    const w=createWorld(23,true),own=spawn(w,1,id);
    stepWorld(w,[own]);
    assert.equal(w._frames.length,1);
    assert.equal(own.seatId,1);
    assert.equal(own.tick,1);
  }
});

test('boards / a tap finishes a pull, sides alternate, reverse, turn and drive damage work',()=>{
  for(const id of boards) {
    const s=practice(id);
    step(s,1);run(s,14,0);
    assert.ok(s.stroke>0&&s.stroke<1&&s.speed>.2);
    const first=s.strokeSide;
    run(s,34,0);
    assert.equal(s.stroke,-1);
    step(s,1);
    assert.equal(s.strokeSide,-first);
    const reverse=run(practice(id),40,2);
    assert.equal(reverse.paddleDir,-1);
    assert.ok(reverse.speed<-.3);
    const left=run(practice(id),43,4),right=run(practice(id),43,8);
    assert.ok(left.heading<-.28&&left.lean<0);
    assert.ok(right.heading>.28&&right.lean>0);
    const broken=practice(id);
    broken.parts.drive=0;
    run(broken,90,1);
    assert.equal(broken.stroke,-1);
    assert.ok(Math.abs(broken.speed)<.08);
  }
});

test('panel / facing the wave, holding on and releasing change grip independently of hull health',()=>{
  const aligned=crest('panel',8);
  const across=crest('panel',8,{angle:Math.PI/2});
  const gripping=crest('panel',8,{angle:Math.PI/2,brace:true});
  assert.ok(aligned.balance>across.balance+.35);
  assert.ok(gripping.balance>across.balance+.5);
  assert.equal(across.lostAt,across.tick);
  assert.equal(gripping.lostAt,-1);
  assert.ok(!across.dead);
  assert.equal(gripping.stance,0);
  const spent=run(practice('panel'),112,16);
  assert.equal(spent.energy,0);
  assert.equal(spent._spent,true);
  run(spent,70,0);
  assert.ok(spent.energy>.2&&!spent._spent);
});

test('surf / the takeoff requires a reachable crest, appropriate speed, direction and reserve',()=>{
  function attempt({time=.78,ratio=1,angle=0,balance=1}) {
    const s=practice('surf',4);
    s.z=breakerAt(s,0).z+time*s._celerity;
    syncSea(s,0,true);
    s.heading=s.waveHeading+angle;
    s.speed=s.optimal*ratio;
    s.balance=balance;
    step(s,1);
    return s.stance;
  }
  assert.ok(attempt({})>0);
  for(const p of [{ratio:.28},{ratio:1.78},{angle:Math.PI/2},{angle:Math.PI},
    {time:1.7},{time:.2},{balance:.14}]) assert.equal(attempt(p),0);
});

test('surf / a full paddle, pop-up, planted glide and smooth return to paddling on the same crest',()=>{
  const s=practice('surf',4);
  let start=0,planted=0,release=0,down=0,takeoffSpeed=0,peak=0;
  while(s.t<9&&!s.dead) {
    const before=s.stance;
    step(s,1);
    assert.ok(s.stance>=0&&s.stance<=1&&Math.abs(s.lean)<=1);
    assert.ok(Math.abs(s.stance-before)<.045);
    if(!start&&s.stance>0) {start=s.tick;takeoffSpeed=s.speed;}
    if(s.stance===1) {
      if(!planted) planted=s.tick;
      assert.equal(s.stroke,-1);
      peak=Math.max(peak,s.speed);
    }
    if(before===1&&s.stance<1) release=s.tick;
    if(before>0&&!s.stance) down=s.tick;
  }
  assert.ok(start>0&&planted-start>=22&&planted<s.event.tick);
  assert.ok(release>s.event.tick+75&&down-release>=60);
  assert.ok(peak>takeoffSpeed+2&&peak>6);
  assert.equal(s.stance,0);
  assert.ok(s.stroke>=0&&!s.dead);
});

test('surf / under-speed, excessive speed and a broadside can each lose the rider, even with a sound board',()=>{
  const good=crest('surf',8,{standing:true});
  assert.ok(!good.dead&&good.balance>.7);
  for(const options of [{ratio:0},{ratio:2.6},{angle:Math.PI/2}]) {
    const lost=crest('surf',8,options);
    const low=crest('surf',8,{...options,brace:true});
    assert.equal(lost.balance,0);
    assert.ok(lost.dead&&lost.health>.75);
    assert.match(lost.reason,/跌落/);
    assert.ok(!low.dead&&low.balance>.45);
  }
});

test('surf / a sustained high-speed carve can throw a standing rider, crouching eases the same turn',()=>{
  const s=practice('surf',4);
  while(s.tick<320&&s.stance<1) step(s,1);
  assert.equal(s.stance,1);
  const low=run(structuredClone(s),220,25);
  const turning=run(structuredClone(s),220,9);
  const pumping=run(structuredClone(s),48,1);
  const braking=run(structuredClone(s),48,2);
  assert.ok(pumping.speed>braking.speed+1);
  assert.ok(turning.dead&&turning.balance===0);
  assert.ok(!low.dead&&low.balance>.25);
});

test('boards / a giant can tear a solo grip or sweep off a standing rider and holding on can save either',()=>{
  for(const id of boards) {
    const lost=crest(id,0,{giant:true,standing:true,solo:id==='panel'});
    const saved=crest(id,0,{giant:true,standing:true,brace:true});
    assert.ok(lost.event.height>100&&lost.health>.8);
    assert.ok(lost.dead&&lost.balance===0);
    assert.match(lost.reason,id==='panel'?/脱手/:/跌落/);
    assert.ok(!saved.dead&&saved.balance>.45);
    const tick=lost.tick;
    run(lost,20,1);
    assert.equal(lost.tick,tick);
  }
});

test('ROSE / a surge detaches the companion only once and the rider can keep moving alone',()=>{
  const s=practice('panel',5);
  assert.equal(s.lostAt,-1);
  while(!s.dead&&s.lostAt<0&&s.tick<1200) step(s,1);
  assert.equal(s.lostAt,s.tick);
  assert.ok(s.tick>0&&s.tick<1200&&s.health>.65&&s.balance>0);
  const lost=s.lostAt,side=s.lossSide;
  assert.equal(Math.abs(side),1);
  const replay=structuredClone(s);
  run(s,900,1);
  run(replay,900,1);
  assert.deepEqual([s.lostAt,s.lossSide],[lost,side]);
  assert.ok(!s.dead&&s.speed>.3&&s.balance<=.78);
  assert.deepEqual(s,replay);
  const solo=practice('panel'),both=practice('panel');
  solo.lostAt=0;
  run(solo,180,1);run(both,180,1);
  assert.ok(solo.speed>0&&solo.speed<both.speed&&solo.optimal<both.optimal);
});

test('ROSE / a violent turn, heavy impact, or a sweep can each break the second grip',()=>{
  const braking=run(practice('panel'),180,1);
  assert.equal(braking.lostAt,-1);
  const steady=structuredClone(braking);
  run(braking,50,2);run(steady,50,18);
  assert.ok(braking.lostAt>180&&!braking.dead);
  assert.equal(steady.lostAt,-1);
  const turn=practice('panel');
  turn.speed=2.5;turn.yawRate=1.95;
  step(turn,9);
  assert.equal(turn.lostAt,1);
  assert.ok(!turn.dead);
  const w=createWorld(2,true),a=spawn(w,1,'speed'),b=spawn(w,2,'panel',[a]);
  Object.assign(a,{x:-4.69,z:0,heading:Math.PI/2,speed:19});
  Object.assign(b,{x:0,z:0});
  syncSea(a,0,true);syncSea(b,0,true);
  const events=stepWorld(w,[a,b]);
  assert.equal(events[0].type,'CollisionResolved');
  assert.equal(b.lostAt,w.tick);
  assert.ok(!b.dead&&b.health>0&&b.balance>0);
  const struck=practice('panel');
  setMonsterLevel(struck,10);
  run(struck,660,1);
  assert.ok(struck.strikes.length>=2);
  assert.equal(struck.lostAt,struck.strikes[0].tick);
  assert.ok(!struck.dead);
});

test('boards / three minutes of calm practice and a checkpoint restore use the same trajectory',()=>{
  for(const id of boards) {
    const s=practice(id);
    let rides=0,copy;
    for(let i=0;i<10800&&!s.dead;i++) {
      const was=s.stance;
      step(s,1);
      if(!was&&s.stance>0) rides++;
      if(copy) step(copy,1);
      if(i===229) copy=JSON.parse(JSON.stringify(s));
    }
    assert.ok(!s.dead&&s.t===180);
    assert.ok(s.health>.93&&s.balance>.8);
    assert.ok(id==='panel'?rides===0:rides>=12);
    assert.deepEqual([s.x,s.z,s.speed,s.stance,s.balance,s.lean,s.parts,s.event],
      [copy.x,copy.z,copy.speed,copy.stance,copy.balance,copy.lean,copy.parts,copy.event]);
  }
});

test('boards / a detached player cannot take a last-tick supply or resume movement through prediction',()=>{
  for(const id of boards) {
    const w=createWorld(7),s=spawn(w,1,id);
    s.health=.64;s.balance=0;
    w.supplies.push({id:1,tick:0,x:s.x,z:s.z,expires:100});
    const events=stepWorld(w,[s],new Map([[1,1]]));
    assert.ok(s.dead&&s.health>0);
    assert.deepEqual(s.claims,[]);
    assert.ok(!events.some(e=>e.type==='RepairApplied'));
    predict(s,1);
    assert.equal(s.tick,w.tick);
  }
});
