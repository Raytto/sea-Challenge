import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SHIPS,createSim,setMonsterLevel,step,syncSea,water} from '../src/sim.js';
import {createWorld,spawn,predict,stepWorld} from '../src/coop-physics.js';

function pool(monster=0) {
  const s=createSim('swim',11,1);
  setMonsterLevel(s,monster);
  return s;
}
function run(s,n,mask=0) {
  for(let i=0;i<n&&!s.dead;i++) step(s,mask);
  return s;
}
function pilot(s) {
  const error=s.waveHeading-s.heading-s.yawRate*.18;
  const turn=Math.atan2(Math.sin(error),Math.cos(error));
  return 1|(s.eta<.65?16:0)|(turn>.08?8:turn<-.08?4:0);
}
function intact(s) {
  assert.equal(s.flood,0);
  assert.ok(Object.values(s.parts).every(x=>x===1));
  assert.deepEqual(s.strikes,[]);
  if(s.event) assert.deepEqual(s.event.broken,[]);
  if(s.strike) assert.deepEqual(s.strike.broken,[]);
}

test('swim / one continuous two-arm cycle, alternate breathing and a forward glide',()=>{
  const s=pool(),h=SHIPS.swim;
  assert.deepEqual([h.name,h.length,h.beam],['自由泳',1.98,.62]);
  assert.deepEqual([s.stroke,s.stance,s.balance,s.health],[0,0,1,1]);
  let cycles=0,left=0,right=0;
  for(let i=0;i<180;i++) {
    const phase=s.stroke;
    step(s,1);
    assert.ok(s.stroke>=0&&s.stroke<1);
    assert.ok(((s.stroke-phase+1)%1)<.02);
    if(s.stroke<phase) cycles++;
    if(s.stroke>.12&&s.stroke<.22&&s.lean>.90) right++;
    if(s.stroke>.62&&s.stroke<.72&&s.lean<-.90) left++;
  }
  assert.ok(cycles>=2&&left>6&&right>6);
  const speed=s.speed,z=s.z;
  assert.ok(speed>1.75&&z< -3);
  run(s,35);
  assert.ok(s.z<z-.5&&s.speed>0&&s.speed<speed);
  assert.ok(s.throttle<.01);
  intact(s);
});

test('swim / light reverse and steering remain available at low speed',()=>{
  const backward=run(pool(),90,2);
  assert.ok(backward.z>.35&&backward.speed<0&&backward.speed> -1.1);
  assert.equal(backward.paddleDir,-1);
  const left=run(pool(),42,4),right=run(pool(),42,8);
  assert.ok(left.heading<-.45&&right.heading>.45);
});

test('swim / dive tracks physical depth, consumes oxygen and forces a return before another dive',()=>{
  const s=run(pool(),20,17);
  assert.equal(s.stance,1);
  assert.ok(s.y<water(s,s.x,s.z)-1.45);
  assert.equal(s.lean,0);
  const oxygen=s.balance;
  run(s,64,17);
  assert.ok(s.balance<oxygen-.35);
  run(s,58,17);
  assert.equal(s.stance,0);
  assert.equal(s._spent,true);
  assert.equal(s.energy,0);
  const low=s.balance;
  assert.ok(low>.05&&low<.5&&!s.dead);
  run(s,245,1);
  assert.equal(s._spent,false);
  assert.equal(s.energy,1);
  assert.ok(s.balance>.9&&s.balance>low+.4);
  assert.ok(Math.abs(s.y-water(s,s.x,s.z))<.15);
  const exhausted=pool();
  exhausted.balance=.025;
  run(exhausted,32,17);
  assert.equal(exhausted.balance,0);
  assert.ok(exhausted.dead&&exhausted.health>.9);
  assert.match(exhausted.reason,/氧气/);
});

test('swim / passing underneath the same crest beats a late tap or surface sprint',()=>{
  function first(lead) {
    const s=createSim('swim',11);
    while(!s.event&&!s.dead&&s.tick<360) step(s,1|(s.eta<lead?16:0));
    assert.ok(s.event&&s.event.number===1);
    intact(s);
    return s;
  }
  const early=first(.65),late=first(.10),surface=first(0);
  assert.ok(early.event.braced&&early.event.finesse===1);
  assert.ok(!late.event.braced&&!surface.event.braced);
  assert.ok(early.event.loss<late.event.loss*.35);
  assert.ok(early.event.loss<surface.event.loss*.35);
  assert.ok(early.health>surface.health);
});

test('swim / seven challenge seeds separate idle endurance and active dive timing',()=>{
  for(const seed of [1,2,3,5,11,124,2147483646]) {
    const idle=run(createSim('swim',seed),60*55);
    assert.ok(idle.dead&&idle.t>=30&&idle.t<=50,'idle '+seed+' '+idle.t);
    assert.match(idle.reason,/体力/);
    const active=createSim('swim',seed);
    while(!active.dead&&active.tick<60*72) step(active,pilot(active));
    assert.ok(!active.dead&&active.t>60,'dive '+seed+' '+active.t);
    intact(active);
  }
});

test('swim / direct arm contacts and a checkpoint replay cannot produce material fragments',()=>{
  const s=pool(10);
  run(s,230,1);
  assert.equal(s.strike?.kind,'scratch');
  intact(s);
  const replay=JSON.parse(JSON.stringify(s));
  run(s,410,1);run(replay,410,1);
  assert.equal(s.strike?.kind,'slam');
  assert.ok(s.health<1);
  intact(s);
  const keys=['x','y','z','pitch','roll','heading','stroke','lean','stance','balance','health','tick'];
  assert.deepEqual(keys.map(k=>s[k]),keys.map(k=>replay[k]));
});

test('swim / one room seat and the same full cycle, depth, and stamina on a prediction client',()=>{
  const w=createWorld(3),s=spawn(w,1,'swim');
  let local=JSON.parse(JSON.stringify(s));
  const masks=new Map();
  for(let i=0;i<900;i++) {
    const command=pilot(s);
    masks.set(1,command);
    stepWorld(w,[s],masks);
    predict(local,command);
    if(i%60===0||s.stance>0) {
      assert.equal(s.tick,w.tick);
      const fields=['x','y','z','heading','stroke','lean','stance','balance','energy','health'];
      assert.deepEqual(fields.map(k=>s[k]),fields.map(k=>local[k]));
    }
    if(i===249) local=JSON.parse(JSON.stringify(s));
  }
  assert.ok(!s.dead);
  intact(s);
});

test('swim / deep swimmers miss floating supplies, which restore stamina only at the surface',()=>{
  const w=createWorld(3),s=spawn(w,1,'swim');
  s.stance=1;s.health=.5;
  syncSea(s,0,true);
  w.supplies.push({id:17,tick:0,x:s.x,z:s.z,expires:60});
  stepWorld(w,[s],new Map([[1,16]]));
  assert.deepEqual(s.claims,[]);
  const control=JSON.parse(JSON.stringify(s));
  for(let i=0;i<28;i++) {stepWorld(w,[s]);predict(control);}
  assert.deepEqual(s.claims,[17]);
  assert.equal(s.balance,control.balance);
  assert.ok(Math.abs(s.health-control.health-.03)<.00001);
  intact(s);
});

test('swim / two surface swimmers exchange impulses but swimmers at different depths pass clear',()=>{
  function meeting(deep) {
    const w=createWorld(8,true),a=spawn(w,1,'swim'),b=spawn(w,2,'swim',[a]);
    Object.assign(a,{x:-1,z:0,speed:2,heading:Math.PI/2,stance:deep?1:0});
    Object.assign(b,{x:1,z:0,speed:2,heading:-Math.PI/2});
    syncSea(a,0,true);syncSea(b,0,true);
    const events=stepWorld(w,[a,b],new Map([[1,deep?17:1],[2,1]]));
    intact(a);intact(b);
    return events.filter(e=>e.type==='CollisionResolved');
  }
  assert.equal(meeting(false).length,1);
  assert.equal(meeting(true).length,0);
});
