import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playable} from '../src/catalog.js';
import {SHIPS} from '../src/sim.js';
import {createWorld,spawn,stepWorld,syncSea} from '../src/coop-physics.js';
import {traceHull,solveContacts,damageContact,safeSpawn,crossedLog} from '../src/coop-contact.js';

const east=Math.PI/2;
function pair(i='speed',j='yacht') {
  const w=createWorld(15,true);
  const a=spawn(w,1,i),b=spawn(w,2,j,[a]);
  a.lifeId=3;b.lifeId=2;
  return {w,a,b,A:SHIPS[i],B:SHIPS[j]};
}

function place(s,x,z,heading=0,speed=0) {
  Object.assign(s,{x,z,heading,speed,vx:speed*Math.sin(heading),vz:-speed*Math.cos(heading),
    yawRate:0,_side:0,_broach:0,_rollV:0,_pitchV:0,_rise:0});
  syncSea(s,s.tick,true);
  return s;
}

function collision(w,ships,masks) {
  return stepWorld(w,ships,masks).filter(e=>e.type==='CollisionResolved');
}

test('A02 · all launch hulls fit, with occupied and inbound berths excluded',()=>{
  for(const waiting of [true,false]) {
    const w=createWorld(164,waiting);
    const fleet=[];
    for(let i=1;i<=30;i++) {
      const s=spawn(w,i,'galleon',fleet);
      assert.ok(safeSpawn(s,fleet));
      if(!waiting) {
        assert.equal(s._next,0);
        assert.ok(s.eta>1.3);
      }
      fleet.push(s);
    }
    assert.throws(()=>spawn(w,31,'speed',fleet),RangeError);
    assert.throws(()=>spawn(w,1,'speed',fleet),RangeError);
    assert.equal(collision(w,fleet).length,0);
    assert.ok(fleet.every(s=>s.health===1&&s.tick===1));
  }
  const w=createWorld(9,true),a=spawn(w,1,'speed'),x=a.x,z=a.z;
  const alternate=spawn(w,2,'speed',[a]);
  assert.notEqual(alternate.x,x);
  place(a,x,z+26,0,22);
  const avoiding=spawn(w,3,'speed',[a]);
  assert.notDeepEqual([avoiding.x,avoiding.z],[x,z]);
  assert.equal(safeSpawn({x,z,id:'speed'},[a]),false);
});

test('A04 · bow, broadside and stern for every playable hull pairing',()=>{
  for(const i of playable) for(const j of playable) {
    for(const kind of ['head','side','stern']) {
      const {w,a,b,A,B}=pair(i,j);
      const length=(A.length+(kind==='side'?B.beam:B.length))*.5;
      place(a,-length-.018,0,east,A.maxSpeed);
      place(b,0,0,kind==='head'?-east:kind==='side'?0:east,kind==='head'?B.maxSpeed:0);
      const events=collision(w,[a,b]);
      const msg=i+' into '+j+' '+kind;
      assert.equal(events.length,1,msg);
      const {ships,contact}=events[0];
      assert.ok(contact.normalX>.97,msg);
      assert.deepEqual(ships.map(s=>s.seatId),[1,2]);
      assert.deepEqual(ships.map(s=>s.lifeId),[3,2]);
      assert.deepEqual(ships.map(s=>s.part),['bow',kind==='head'?'bow':kind==='side'?'port':'stern'],msg);
      for(const [index,ship] of ships.entries()) {
        if([i,j][index]==='swim') {
          assert.equal(ship.partAfter,1,msg);
          assert.equal(ship.flood,0,msg);
        } else assert.ok(ship.partAfter<1,msg);
      }
      assert.ok(a.speed<A.maxSpeed&&b.vx>(kind==='head'?-B.maxSpeed:0),msg);
      for(const s of [a,b]) {
        const row=ships[s.seatId-1];
        assert.equal(row.hp,s.health);
        assert.equal(row.flood,s.flood);
        assert.equal(row.partAfter,s.parts[row.part]);
      }
      if(kind==='side') {
        const lateral=b._side;
        assert.ok(lateral>.02,msg);
        collision(w,[a,b]);
        assert.ok(b.vx>lateral*.45,msg);
      }
    }
  }
});

test('A04 · normal kinetic energy scales as cos², sliding survives and light taps do not chip',()=>{
  function slide(vn,vt) {
    const {w,a,b,A,B}=pair();
    place(a,-(A.length+B.beam)*.5+.001,0,east,vn);
    place(b,0,0);
    for(const s of [a,b]) s.y=s.pitch=s.roll=0;
    a.vz=vt;a._side=vt;
    const impacts=solveContacts(w,[traceHull(a),traceHull(b)]);
    assert.equal(impacts.length,1);
    damageContact(impacts[0]);
    return {a,b,energy:impacts[0].energy};
  }
  const full=slide(10,0),glance=slide(5,Math.sqrt(75)),tap=slide(.25,0);
  assert.ok(Math.abs(glance.energy/full.energy-.25)<1e-6);
  assert.ok(glance.a.vz>7);
  assert.ok(full.a.health<glance.a.health);
  assert.equal(tap.a.parts.bow,1);
  assert.equal(tap.b.health,1);
  assert.ok(tap.b.vx>0);
});

test('A04 · off-centre collision turns the vessel, bruises the deck and respects brace',()=>{
  function hit(brace) {
    const {w,a,b,A,B}=pair('speed','galleon');
    place(a,-(A.length+B.beam)*.5-.02,-3.8,east,A.maxSpeed);
    place(b,0,0);
    b.brace=brace?1:0;
    const [e]=collision(w,[a,b],new Map([[2,brace?16:0]]));
    assert.equal(e.ships[1].part,'port');
    assert.ok(b.rig.panels.some(p=>p.hp<1));
    assert.ok(b.rig.guns.some(g=>g.rope<1));
    assert.ok(b.yawRate>.04);
    return b.health;
  }
  assert.ok(hit(true)>hit(false));
});

test('A04 · one damage charge while pushing, another only after a real separation',()=>{
  const {w,a,b,A,B}=pair('speed','kayak');
  const launch=()=>{place(a,-(A.length+B.beam)*.5-.06,0,east,A.maxSpeed);place(b,0,0);};
  launch();
  const masks=new Map([[1,1]]);
  assert.equal(collision(w,[a,b],masks).length,1);
  const hp=[a.health,b.health];
  for(let i=0;i<125;i++) assert.equal(collision(w,[a,b],masks).length,0);
  assert.deepEqual([a.health,b.health],hp);
  assert.equal(w.contacts.size,1);
  place(a,-40,0);
  assert.equal(collision(w,[a,b]).length,0);
  assert.equal(w.contacts.size,0);
  launch();
  assert.equal(collision(w,[a,b]).length,1);
  assert.ok(a.health<hp[0]&&b.health<hp[1]);
});

test('A04 · a three-boat pileup transfers impulse in one tick and repeats exactly',()=>{
  function run() {
    const {w,a,b}=pair('speed','speed'),c=spawn(w,3,'speed',[a,b]);
    place(a,-8.02,0,east,21.5);place(b,0,0,east);place(c,8.02,0,east);
    const events=collision(w,[a,b,c]);
    assert.deepEqual(events.map(e=>e.ships.map(s=>s.seatId)),[[1,2],[2,3]]);
    assert.ok(c.speed>3&&a.speed<16&&b.health<1);
    assert.deepEqual(events.map(e=>e.tick),[1,1]);
    assert.equal(events[0].ships[1].hp,events[1].ships[0].hp);
    return events;
  }
  assert.deepEqual(run(),run());
});

test('A05 · relative sweep catches a whole-boat crossing and rejects a vertical separation',()=>{
  function cross(height) {
    const {w,a,b}=pair('speed','kayak');
    place(a,-8,0,east,960);place(b,0,0);
    a.pitch=b.pitch=a.roll=b.roll=0;
    a.y=height;b.y=0;
    const path=[traceHull(a),traceHull(b)];
    a.x=8;
    const contacts=solveContacts(w,path);
    return {contacts,a,b};
  }
  const hit=cross(0);
  assert.equal(hit.contacts.length,1);
  assert.ok(hit.a.x<hit.b.x);
  assert.equal(cross(8).contacts.length,0);
  const {w,a,b}=pair('kayak','kayak');
  place(a,0,0);place(b,0,0);
  const f=traceHull(a);
  a.x=10;a.tick=1;
  solveContacts(w,[f]);
  assert.equal(crossedLog(f,{tick:0,x:5,z:0}),true);
  assert.equal(crossedLog(f,{tick:0,x:5,z:10}),false);
});

test('A05 · separating overlap has positional correction only',()=>{
  const {w,a,b}=pair('yacht','yacht');
  place(a,-2.1,0,-east,4);place(b,2.1,0,east,4);
  // Broadside overlap, moving apart along the normal.
  a.heading=b.heading=0;a.pitch=b.pitch=a.roll=b.roll=a.y=b.y=0;
  const c=solveContacts(w,[traceHull(a),traceHull(b)]);
  assert.equal(c.length,0);
  assert.ok(b.x-a.x>=4.599);
  assert.equal(a.vx,-4);
  assert.equal(b.vx,4);
});
