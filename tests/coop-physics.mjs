import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playable} from '../src/catalog.js';
import {SHIPS,water,breakerAt,impactSea,updateWaves} from '../src/sim.js';
import {timing,armRadius,whipPoint} from '../src/encounters.js';
import {createWorld,spawn,stepWorld,predict,syncSea,animateMonsters,markSupply,roomRandom} from '../src/coop-physics.js';

const copy=s=>JSON.parse(JSON.stringify(s));
function advance(w,ships,to,masks) {
  const events=[];
  while(w.tick<to) events.push(...stepWorld(w,ships,masks));
  return events;
}

function setPosition(s,x,z,heading=0,speed=0) {
  Object.assign(s,{x,z,heading,speed,vx:speed*Math.sin(heading),vz:-speed*Math.cos(heading),
    _side:0,steer:0,yawRate:0,_pitchV:0,_rollV:0,_heave:0,_heaveV:0,_rise:0});
  syncSea(s,s.tick,true);
}

test('A02 · absent ships do not stop the waiting clock, late spawns sample their own hull stations',()=>{
  const w=createWorld(8,true);
  advance(w,[],3452);
  const a=spawn(w,1,'galleon'),b=spawn(w,2,'speed',[a]);
  assert.equal(w.tick,3452);
  for(const s of [a,b]) {
    assert.equal(s.tick,w.tick);
    assert.equal(s._clock,w.tick/60);
    assert.ok(s.eta>=.85);
    assert.ok(Math.abs((s.z-breakerAt(s,s.x).z)/s._celerity-s.eta)<1e-6);
    const h=SHIPS[s.id],l=h.length*.405,r=h.beam*.42;
    const bow=water(s,s.x,s.z-l),stern=water(s,s.x,s.z+l);
    const star=water(s,s.x+r,s.z),port=water(s,s.x-r,s.z);
    const y=.54*water(s,s.x,s.z)+.12*(bow+stern)+.11*(star+port);
    assert.ok(Math.abs(s.y-y)<1e-6);
    assert.ok(Math.abs(s.pitch-Math.atan((bow-stern)/(2*l)))<1e-6);
  }
  assert.equal(w.monsters.length,0);
  assert.equal(w.supplies.length,0);
  assert.equal(w.splashes.length,0);
});

test('A03 · trial contact can sink, launch uses fresh life, rig, clock and input edges',()=>{
  const trial=createWorld(42,true,3550);
  const a=spawn(trial,1,'speed'),b=spawn(trial,2,'galleon',[a]);
  setPosition(a,-7.57,0,Math.PI/2,22);
  setPosition(b,0,0);
  b.health=.001;b.energy=.2;b.flood=.2;
  const events=stepWorld(trial,[a,b],new Map([[1,1],[2,48]]));
  assert.equal(events[0].type,'CollisionResolved');
  assert.equal(b.dead,true);
  assert.match(b.reason,/相撞/);
  assert.ok(b.rig.keys);
  assert.ok(!b.rig.masts[0].set);
  const formal=createWorld(43);
  const fresh=spawn(formal,2,'galleon');
  assert.equal(fresh.health,1);
  assert.equal(fresh.flood,0);
  assert.equal(fresh.energy,1);
  assert.equal(fresh.speed,0);
  assert.equal(fresh.tick,0);
  assert.ok(fresh.rig.masts.every(m=>m.set&&m.hp===1&&m.area===1));
  assert.equal(fresh.rig.keys,0);
  assert.equal(formal.contacts.size,0);
  assert.deepEqual(fresh.claims,[]);
  assert.equal(fresh.strikes.length,0);
  assert.equal(fresh.splashes.length,0);
});

test('A06 · deterministic unsigned random vectors and sea phase for distinct positions and clocks',()=>{
  const args=[[0,1,1,1],[1,2,7,3],[2147483646,3,0,0],[-123,4,30,15]];
  assert.deepEqual(args.map(a=>roomRandom(...a)*4294967296),[3487978716,363996219,1728269360,1392198173]);
  const w=createWorld(124),a=spawn(w,1,'galleon'),b=spawn(w,2,'yacht',[a]);
  assert.notEqual(a._damageSeed,b._damageSeed);
  assert.notEqual(a.eta,b.eta);
  b.x=83;b.z=-1259;
  const pose=[b.x,b.z,b.heading,b.pitch,b.roll,b.y];
  for(const tick of [0,300,6390,19734,320,12]) {
    syncSea(a,tick);syncSea(b,tick);
    assert.deepEqual([b.x,b.z,b.heading,b.pitch,b.roll,b.y],pose);
    assert.notEqual(a._next,b._next);
    for(const [x,z] of [[0,0],[a.x,a.z],[b.x,b.z],[41,-15],[-25,-500],[80,-950]]) {
      assert.equal(water(a,x,z),water(b,x,z));
    }
    assert.ok(a.eta>0&&b.eta>0);
  }
});

test('A06 · correcting and predicting a helm uses the same 60 Hz motion as the room',()=>{
  for(const id of playable) {
    const w=createWorld(11),s=spawn(w,1,id);
    let local=copy(s);
    const masks=new Map();
    for(let i=0;i<1500;i++) {
      const mask=(i%280<183?1:0)|(i%311<60?8:i%311<100?4:0)|(i%410<20?16:0);
      masks.set(1,mask);
      predict(local,mask);
      stepWorld(w,[s],masks);
      if(i%120===0||i===1499) {
        const fields=['x','y','z','heading','speed','_side','yawRate','pitch','roll','flood',
          'health','energy','_next','eta','waveHeading','windHeading','tick',
          'stance','balance','lean','stroke','strokeSide','paddleDir','_strokeTurn','_sweep',
          'lostAt','lossSide'];
        assert.deepEqual(fields.map(k=>local[k]),fields.map(k=>s[k]),id+' at '+i);
        assert.deepEqual(local.parts,s.parts);
        assert.equal(local.monsters.length,1);
        local=copy(s);
      }
    }
  }
});

function targetGroup(n=2) {
  const w=createWorld(3,false,5399),ships=[];
  for(let i=1;i<=n;i++) ships.push(spawn(w,i,'kayak',ships));
  const [start]=stepWorld(w,ships).filter(e=>e.type==='AttackStart');
  assert.equal(start.tick,5400);
  const action=timing[start.kind];
  assert.equal(start.lockTick-start.startTick,action.lock);
  assert.equal(start.contactTick-start.startTick,action.contact);
  assert.equal(start.endTick-start.startTick,action.frames);
  const events=advance(w,ships,start.lockTick);
  const lock=events.find(e=>e.type==='AttackLocked');
  assert.ok(lock);
  assert.equal(lock.attackId,start.attackId);
  const actor=w.monsters.find(m=>m.id===start.monsterId);
  assert.ok(actor.locked);
  assert.ok(Math.hypot(lock.x-actor.x,lock.z-actor.z)<actor.range);
  assert.ok(Math.abs(lock.radius-armRadius(actor,lock.contactU))<1e-6);
  return {w,ships,start,lock,actor};
}

test('A06 · frame-independent body timeline, limited pursuit and late second threat',()=>{
  const {w,ships,start,lock,actor}=targetGroup();
  const preview={...ships[0]};
  const previous=actor.progress;
  animateMonsters(preview,start.startTick);
  assert.equal(actor.progress,previous);
  assert.equal(actor.locked,true);
  assert.equal(w.monsters.find(m=>m.id===actor.id),actor);
  const snapshots=[];
  for(const fps of [30,60,120]) {
    const local=copy(ships[0]);
    for(let t=w.tick;t<=start.contactTick;t+=60/fps) {
      syncSea(local,t);
      animateMonsters(local,t);
    }
    const m=local.monsters.find(m=>m.id===actor.id);
    snapshots.push([m.id,m.attackId,m.progress,m.targetX,m.targetY,m.targetZ,m.radius]);
    assert.equal(m.progress,timing[start.kind].contact/timing[start.kind].frames);
    assert.deepEqual([m.targetX,m.targetZ],[lock.x,lock.z]);
    assert.deepEqual(local.splashes,[]);
    assert.deepEqual(local.strikes,[]);
  }
  assert.deepEqual(snapshots[0],snapshots[1]);
  assert.deepEqual(snapshots[1],snapshots[2]);
  const late=createWorld(3,false,17999),v=spawn(late,1,'speed');
  const events=stepWorld(late,[v]);
  assert.ok(events.some(e=>e.type==='MonsterChasing'));
  assert.equal(late.monsters.filter(m=>m.aggressive).length,2);
  assert.equal(late.monsters.filter(m=>m.phase!=='idle').length,1);
  assert.ok(late.monsters.every(m=>Number.isFinite(m.x)&&Number.isFinite(m.z)));
});

test('A07 · a single locked sweep hits two independent hulls once and emits one shared source',()=>{
  const {w,ships,start,lock,actor}=targetGroup();
  advance(w,ships,start.contactTick-1);
  assert.deepEqual([actor.targetX,actor.targetZ],[lock.x,lock.z]);
  setPosition(ships[0],lock.x-1.25,lock.z);
  setPosition(ships[1],lock.x+1.25,lock.z);
  const events=advance(w,ships,start.contactTick);
  const results=events.filter(e=>e.type==='AttackResolved');
  assert.equal(results.length,1);
  assert.deepEqual(results[0].hits.map(h=>h.seatId),[1,2]);
  assert.equal(events.filter(e=>e.type==='SplashBorn').length,1);
  assert.equal(w.splashes.length,1);
  const [pulse]=w.splashes;
  assert.deepEqual([pulse.attackId,pulse.tick,pulse.x,pulse.z],[start.attackId,start.contactTick,lock.x,lock.z]);
  const tip=whipPoint(actor,actor.contactU,{});
  assert.ok(Math.hypot(tip.x-pulse.x,tip.z-pulse.z)<1e-6);
  for(const s of ships) {
    assert.equal(s.strikes.length,1);
    assert.equal(s.strike.tick,w.tick);
    assert.equal(s.strike.attackId,start.attackId);
    assert.equal(s.splashes,w.splashes);
    assert.equal(impactSea(s,pulse.x,pulse.z),0);
  }
  assert.notEqual(ships[0].strike.part,ships[1].strike.part);
  advance(w,ships,start.endTick);
  assert.equal(w.splashes.length,1);
  assert.ok(ships.every(s=>s.strikes.length===1));
});

test('A07 · three dodges leave a real wave, including during prediction after a reconnect',()=>{
  const {w,ships,start,lock}=targetGroup(3);
  ships.forEach((s,i)=>setPosition(s,lock.x+10+7*i,lock.z));
  const events=advance(w,ships,start.contactTick);
  assert.equal(events.find(e=>e.type==='AttackResolved').hits.length,0);
  assert.equal(events.find(e=>e.type==='SplashBorn').hit,false);
  assert.equal(w.splashes.length,1);
  assert.ok(ships.every(s=>s.strike===null));
  advance(w,ships,start.contactTick+35);
  const local=copy(ships[0]),dry=copy(local);
  dry.splashes=[];
  let difference=0;
  for(let i=0;i<90;i++) {
    predict(local);predict(dry);stepWorld(w,ships);
    assert.equal(local.y,ships[0].y);
    assert.equal(local.roll,ships[0].roll);
    assert.equal(water(local,lock.x+14,lock.z),water(ships[2],lock.x+14,lock.z));
    difference=Math.max(difference,Math.abs(local.y-dry.y));
  }
  assert.ok(difference>.01);
  const uniforms=updateWaves({},local);
  assert.ok(uniforms.uWash.value[2]>0);
  advance(w,ships,start.contactTick+480);
  assert.equal(w.splashes.some(p=>p.attackId===start.attackId),false);
});

test('A08 · public timber cadence, coverage for a slow boat, drift and expiry',()=>{
  const w=createWorld(38,false,1799);
  const a=spawn(w,1,'speed'),b=spawn(w,2,'kayak',[a]);
  setPosition(b,-450,0);
  const events=stepWorld(w,[a,b]);
  const batch=events.filter(e=>e.type==='SupplySpawn');
  assert.ok(batch.length>=1&&batch.length<=3);
  const first=batch[0];
  assert.equal(first.tick,1800);
  assert.equal(first.expires-first.tick,2400);
  assert.ok(Math.hypot(first.x-b.x,first.z-b.z)<15);
  assert.ok(w._nextSupply-w.tick>=1500&&w._nextSupply-w.tick<=2100);
  stepWorld(w,[a,b]);
  assert.ok(w.supplies[0].z>first.z);
  const expired=advance(w,[],first.expires);
  assert.equal(expired.filter(e=>e.type==='SupplyExpired'&&e.id===first.id).length,1);
  assert.equal(markSupply(w,a,first.id),null);
  assert.equal(w.supplies.length,0);
});

function addLog(w,id=1,x=0,z=0) {
  const p={id,tick:w.tick,x,z,vx:0,vz:0,expires:w.tick+2400,markedBy:0,markedUntil:0};
  w.supplies.push(p);
  return p;
}

test('A08 · both seats can use a marked log, only once each, with absolute repair values',()=>{
  const w=createWorld(5),a=spawn(w,1,'kayak'),b=spawn(w,2,'kayak',[a]);
  setPosition(a,-1.02,0);setPosition(b,1.02,0);
  for(const s of [a,b]) {s.health=.72;s.parts.bow=s.parts.stern=.56;s.flood=.29;}
  const p=addLog(w);
  assert.equal(markSupply(w,a,99),null);
  assert.equal(markSupply(w,a,p.id).seatId,1);
  assert.equal(markSupply(w,b,p.id),null);
  addLog(w,2,50);
  assert.equal(markSupply(w,a,2),null);
  const events=stepWorld(w,[a,b]);
  const repairs=events.filter(e=>e.type==='RepairApplied');
  assert.equal(repairs.length,2);
  for(const e of repairs) {
    const s=[a,b][e.seatId-1];
    assert.deepEqual(s.claims,[1]);
    assert.equal(e.part,'bow');
    assert.equal(e.partAfter,.68);
    assert.equal(s.parts.bow,.68);
    assert.equal(s.parts.stern,.56);
    assert.equal(s.health,.75);
    assert.ok(s.flood>.28);
  }
  assert.equal(stepWorld(w,[a,b]).filter(e=>e.type==='RepairApplied').length,0);
  assert.equal(a.health,.75);
  assert.equal(b.health,.75);
});

test('A08 · full hull, out of reach, premature and expired claims fail, holes get temporary patches',()=>{
  const w=createWorld(2),s=spawn(w,1,'galleon');
  setPosition(s,0,0);
  const p=addLog(w,1,0,-12.8); // Within the bow, far from the centre.
  addLog(w,2,500);
  addLog(w,3).expires=1;
  addLog(w,4).tick=100;
  assert.equal(markSupply(w,s,2),null);
  assert.equal(markSupply(w,s,4),null);
  stepWorld(w,[s]);
  assert.deepEqual(s.claims,[]);
  s.parts.bow=0;s.parts.drive=0;
  s.rig.masts[1].hp=0;s.rig.masts[1].off=true;
  s.rig.crew[2].fit=false;s.rig.able--;
  const events=stepWorld(w,[s]);
  const repairs=events.filter(e=>e.type==='RepairApplied');
  assert.equal(repairs.length,1);
  assert.equal(repairs[0].id,p.id);
  assert.equal(repairs[0].patchedUntil,w.tick+1200);
  assert.equal(s.parts.bow,0);
  assert.equal(s.parts.drive,0);
  assert.equal(s.rig.masts[1].hp,0);
  assert.equal(s.rig.masts[1].off,true);
  assert.equal(s.rig.able,5);
  assert.deepEqual(s.claims,[1]);
});

test('A08/A13 · fatal contact beats repair even with a log at the impact',()=>{
  for(const offline of [false,true]) {
    const w=createWorld(2),a=spawn(w,1,'speed'),b=spawn(w,2,'kayak',[a]);
    setPosition(a,-4.49,0,Math.PI/2,22);setPosition(b,0,0);
    b.health=.001;
    addLog(w);
    const events=stepWorld(w,[a,b],new Map([[2,offline?-1:0]]));
    assert.ok(b.dead);
    assert.match(b.reason,/相撞/);
    assert.equal(b.health,0);
    assert.equal(events.some(e=>e.type==='RepairApplied'&&e.seatId===2),false);
    assert.equal(markSupply(w,b,1),null);
    assert.deepEqual(b.claims,[]);
  }
});

test('A13 · five helm updates per second, no offline brace, pickup or mark, direct resume',()=>{
  for(const id of playable) {
    const w=createWorld(2),s=spawn(w,1,id);
    setPosition(s,0,0);
    s.health=.8;
    addLog(w);
    const masks=new Map([[1,-1]]);
    for(let i=0;i<25;i++) {
      stepWorld(w,[s],masks);
      assert.equal(s._nextHelm,12*(1+Math.floor(i/12)));
      assert.equal(s._helm&240,0);
      assert.equal(s.brace,0);
      assert.equal(s.energy,1);
      assert.equal(markSupply(w,s,1),null);
      assert.deepEqual(s.claims,[]);
    }
    if(id==='swim') assert.ok(s.health<.8&&s.health>.79);
    else assert.equal(s.health,.8);
    const restored=copy(s);
    predict(restored,16);
    stepWorld(w,[s],new Map([[1,16]]));
    assert.ok(s.brace>0);
    assert.equal(s._offline,false);
    assert.equal(s._nextHelm,0);
    assert.equal(s.x,restored.x);
    assert.equal(s.heading,restored.heading);
    assert.deepEqual(s.claims,[1]);
    assert.ok(Math.abs(s.health-restored.health-.03)<.00001);
  }
});

test('A13 · continuing a disconnected hull still resolves a strike and a loss of buoyancy',()=>{
  const {w,ships,start,lock}=targetGroup();
  const [a,b]=ships;
  advance(w,ships,start.contactTick-1);
  setPosition(a,lock.x,lock.z);
  setPosition(b,lock.x+30,lock.z);
  a.health=.001;
  b.flood=1;b.parts.port=0;b.parts.drive=0;
  const events=stepWorld(w,ships,new Map([[1,-1],[2,-1]]));
  assert.ok(a.dead&&b.dead);
  assert.equal(a.strikes.length,1);
  assert.equal(a.strike.attackId,start.attackId);
  assert.match(a.reason,/克苏鲁/);
  assert.match(b.reason,/进水/);
  assert.equal(events.filter(e=>e.type==='SplashBorn').length,1);
  const dead=copy(a);
  predict(dead,1);
  assert.equal(dead.tick,w.tick);
  assert.equal(dead.health,0);
});
