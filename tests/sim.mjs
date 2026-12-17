import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import {
  SHIPS, WAVE_GLSL, createSim, step, water, updateWaves, advanceWaves,
} from '../src/sim.js';

const ids = ['kayak','rib','speed','sail','yacht'];
const course = (s,n,mask=0) => {
  for (let k=0;k<n && !s.dead;k++) step(s,mask);
  return s;
};
const median = values => values.sort((a,b)=>a-b)[values.length>>1];

// This pilot can see only the same instruments as the player. It corrects
// the wheel and throttle five times per second and braces at the last second.
function helm(s) {
  const headingError=s.waveHeading-s.heading-s.yawRate*(SHIPS[s.id].yawLag+0.075);
  const delta=Math.atan2(Math.sin(headingError),Math.cos(headingError));
  return (s.speed<s.optimal*(s.eta<1 ? 0.99 : 1.07) ? 1 : 0) |
    (s.eta<0.72 ? 16 : 0) | (delta<-0.09 ? 4 : delta>0.09 ? 8 : 0);
}

test('hulls and modes are unambiguous',()=>{
  assert.deepEqual(Object.keys(SHIPS),ids);
  for (const id of ['all','constructor','__proto__',['rib'],null]) {
    assert.throws(()=>createSim(id,1),RangeError);
  }
  for (const level of [-1,0.1,10.1,NaN]) assert.throws(()=>createSim('rib',1,level),RangeError);
  assert.throws(()=>createSim('rib',NaN),TypeError);
  assert.equal(createSim('speed',1).level,0);
  assert.equal(createSim('rib',1,3.5).level,3.5);
});

test('water is continuous across every packet boundary and cinematic time does not score',()=>{
  const s=createSim('speed',9595,10);
  const u=updateWaves({},s), packet=u.uSeaPacket.value, clock=u.uSeaClock.value;
  assert.ok(packet instanceof Float32Array && packet.length===4);
  assert.ok(clock instanceof Float32Array && clock.length===3);
  assert.match(WAVE_GLSL,/vec4 seaSurface\(vec2 p\)/);
  const first=water(s,0,0);
  advanceWaves(s,2.3);
  assert.notEqual(first,water(s,0,0));
  assert.equal(s.t,0);
  assert.equal(s.tick,0);
  assert.equal(s.health,1);
  updateWaves(u,s);
  assert.equal(u.uSeaPacket.value,packet);
  assert.equal(u.uSeaClock.value,clock);
  assert.ok(Math.abs(clock[0]-2.3)<1e-6);
  for (let k=-15;k<=15;k++) {
    const z=(k+0.5)*264-s._scroll;
    for (let x=-750;x<=750;x+=15) {
      assert.ok(Math.abs(water(s,x,z+0.001)-water(s,x,z-0.001))<0.002);
    }
  }
});

test('sea state changes are gradual and both long and short waves strengthen',()=>{
  const s=createSim('rib',4,1);
  const calm=s.waveHeight, chop=updateWaves({},s).uSeaPacket.value[3];
  s.level=10;
  step(s,0);
  assert.ok(s.intensity>0 && s.intensity<0.01);
  course(s,150);
  assert.equal(s.intensity,1);
  assert.ok(s.waveHeight>80 && s.waveHeight>calm*70);
  assert.ok(updateWaves({},s).uSeaPacket.value[3]>chop*10);
  const storm=createSim('rib',4);
  const initial=storm.intensity;
  assert.ok(storm.waveHeight>10);
  course(storm,600);
  assert.ok(storm.intensity>initial);
});

test('single taps commit to a full pull, coasting and an opposite paddle on the next pull',()=>{
  const s=createSim('kayak',24,1);
  step(s,1);
  const side=s.strokeSide;
  assert.ok(s.stroke>0 && s.speed<0.02);
  course(s,22);
  assert.equal(s.strokeSide,side);
  assert.ok(s.stroke>0 && s.stroke<1 && s.speed>0.4);
  course(s,30);
  assert.equal(s.stroke,-1);
  const coast=s.speed;
  assert.ok(coast>0.4);
  course(s,15);
  assert.ok(s.speed>0.25 && s.speed<coast);
  step(s,1);
  assert.equal(s.strokeSide,-side);
  const turn=createSim('kayak',24,1);
  step(turn,8);
  course(turn,50);
  assert.ok(turn.heading>0.25);
  const reverse=createSim('kayak',24,1);
  step(reverse,2);
  course(reverse,50);
  assert.ok(reverse.speed<0 && reverse.paddleDir===-1);
});

test('propulsion, rudder response, rotational inertia, planing and wind shadow differ',()=>{
  const fleet=ids.map(id=>course(createSim(id,5,1),480,1));
  const [raft,rib,boat,sail,yacht]=fleet;
  assert.ok(raft.speed<sail.speed && sail.speed<rib.speed && yacht.speed<boat.speed);
  assert.ok(boat.speed>20 && boat.z< -100);
  assert.ok(Math.abs(sail.sailAngle)>0.1);
  const stalled=createSim('sail',5,1);
  stalled.heading=stalled.windHeading;
  course(stalled,480,1);
  assert.ok(stalled.speed<sail.speed*0.4);
  for (const s of fleet) {
    course(s,45,9);
    const before=s.heading;
    assert.ok(before>0.08);
    course(s,8);
    assert.ok(s.heading>before && s.yawRate>0 && s.speed>0);
  }
  assert.ok(rib.heading>yacht.heading*1.6);
  course(boat,220,2);
  assert.ok(boat.speed<0);
});

test('the crest crosses at a real position; a head-on, timed brace beats stalling and broaching',()=>{
  for (const id of ids) {
    function first(mode) {
      const s=createSim(id,7);
      if (mode==='side') s.heading=Math.PI/2;
      while (!s.event && !s.dead && s.tick<600) {
        const mask=(mode==='brace' || mode==='helm') && s.speed<s.optimal ? 1 : 0;
        step(s,mask | ((mode==='brace' && s.eta<0.65) ? 16 : 0));
      }
      assert.ok(s.event && !s.dead);
      assert.ok(Math.abs(water(s,s.x,s.z)-s.event.height)<3);
      return s.event;
    }
    const idle=first('idle'),side=first('side'),helmOnly=first('helm'),braced=first('brace');
    assert.ok(helmOnly.tick<idle.tick);
    assert.equal(side.quality,'beam');
    assert.equal(braced.quality,'perfect');
    assert.ok(braced.loss<helmOnly.loss*0.6 && helmOnly.loss<idle.loss && idle.loss<side.loss);
  }
});

test('a spent brace needs release; repeated steering matters more than jamming Space',()=>{
  const s=createSim('speed',5);
  course(s,140,16);
  assert.equal(s.energy,0);
  assert.ok(s.brace<0.05);
  course(s,160,16);
  assert.ok(!s.event.braced && s.energy===0);
  course(s,250,0);
  assert.equal(s.energy,1);
  course(s,18,16);
  assert.ok(s.brace>0.9 && s.energy<1);
});

test('flooding affects draft and steering, damaged propulsion no longer supplies thrust',()=>{
  for (const id of ids) {
    const normal=createSim(id,12,1), holed=structuredClone(normal), disabled=structuredClone(normal);
    holed.parts.port=0;
    holed.parts.rudder=0;
    disabled.parts.drive=0;
    course(normal,122,9);
    course(holed,122,9);
    course(disabled,122,1);
    assert.ok(holed.flood>0 && holed.heading<normal.heading*0.7);
    assert.ok(holed.y-water(holed,holed.x,holed.z)<normal.y-water(normal,normal.x,normal.z));
    assert.ok(disabled.speed<0.15 && normal.speed>0.3);
  }
});

test('physical impacts can break each section before death, including the mast and engine',()=>{
  const broken=new Set();
  for (const [id,seed,seconds] of [['sail',17,1.5],['speed',1,2.5],['rib',1,3.5],['yacht',10,0]]) {
    const s=createSim(id,seed);
    let driveLost=false;
    while (!s.dead && s.t<120) {
      step(s,s.t<seconds ? 9 : 0);
      if (s.tick===s.event?.tick && !s.dead) {
        for (const part of s.event.broken) {
          assert.equal(s.parts[part],0);
          if (part==='drive') driveLost=true;
          broken.add(part);
        }
      }
      if (driveLost) assert.equal(s.parts.drive,0);
    }
    if (id==='sail' || id==='speed') assert.ok(driveLost);
  }
  assert.deepEqual([...broken].sort(),['bow','drive','port','rudder','starboard','stern']);
});

test('a severe beam sea can physically overturn a hull before ending the run',()=>{
  let capsizes=0;
  for (let seed=1;seed<=8;seed++) {
    const s=createSim('kayak',seed,10);
    s.heading=Math.PI/2;
    course(s,420);
    if (s.reason.includes('掀翻')) {
      assert.ok(s.dead && Math.abs(s.roll)>=Math.PI/2);
      capsizes++;
    }
  }
  assert.ok(capsizes>=4);
});

test('five survival curves reward active piloting and terminate within the score budget',()=>{
  for (const id of ids) {
    const idle=[],active=[];
    for (const seed of [1,2,3,5,11,124,2147483646]) {
      for (const assisted of [false,true]) {
        const s=createSim(id,seed);
        let mask=0;
        while (!s.dead && s.tick<60*600) {
          if (assisted && s.tick%12===0) mask=helm(s);
          step(s,mask);
        }
        assert.ok(s.dead && s.reason && s.tick===Math.round(s.t*60));
        assert.ok(Number.isFinite(s.x+s.y+s.z+s.heading+s.roll+s.pitch));
        const final=structuredClone(s);
        step(s,31);
        assert.deepEqual(s,final);
        (assisted ? active : idle).push(s.t);
      }
    }
    const a=median(active), i=median(idle);
    assert.ok(i>=25 && i<=65,id+' idle '+i);
    assert.ok(a>i*2.5 && a>115 && a<300,id+' piloted '+a);
  }
});

test('minified browser build and authoritative ES module replay the same inputs to the same death frame',async()=>{
  const bundle=await build({
    entryPoints:[fileURLToPath(new URL('../src/sim.js',import.meta.url))],
    write:false,bundle:true,minify:true,format:'esm',platform:'browser',target:'es2020',
  });
  const browser=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  for (const id of ids) {
    const s=createSim(id,20394866), client=browser.createSim(id,s.seed);
    let mask=0;
    while (!s.dead && s.tick<36000) {
      if (s.tick%12===0) mask=helm(s);
      step(s,mask);
      browser.step(client,mask);
    }
    assert.ok(s.dead && client.dead);
    assert.deepEqual(client,s);
  }
});
