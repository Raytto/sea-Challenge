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
  let power=s.speed<s.optimal*(s.eta<1 ? 0.99 : 1.07) ? 1 : 0;
  if (s.id==='sail') {
    power=s.sailTrim>0.68 || (s.speed>s.optimal*1.08 && s.sailTrim>0.26)
      ? 2 : s.speed<s.optimal*0.94 && s.sailTrim<0.59 ? 1 : 0;
  }
  return power | (s.eta<0.72 ? 16 : 0) | (delta<-0.09 ? 4 : delta>0.09 ? 8 : 0);
}

test('hulls and modes are unambiguous',()=>{
  assert.deepEqual(Object.keys(SHIPS),['galleon',...ids,'panel','surf','swim']);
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
      // Steeper small waves can have a slope above one. Check the jump
      // and the agreement of the left/right limits of the derivative.
      const a=water(s,x,z-.0001),b=water(s,x,z),c=water(s,x,z+.0001);
      assert.ok(Math.abs(a-c)<.0004);
      assert.ok(Math.abs(c-2*b+a)<1e-7);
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
  assert.equal(storm.intensity,0.18);
  const height=storm.waveHeight;
  course(storm,240);
  assert.ok(storm.waveHeight>height*1.4 && Math.abs(storm.intensity-0.26)<0.01);
  course(storm,360);
  assert.equal(storm.intensity,0.40);
  course(storm,300);
  assert.equal(storm.intensity,0.43+15/270);
});

test('the modern sail starts set and holds its sheet setting between W and S commands',()=>{
  const s=createSim('sail',3,2);
  assert.equal(s.sailTrim,1);
  course(s,200);
  assert.ok(s.speed>2 && s.throttle===1);
  course(s,58,2);
  const trim=s.sailTrim;
  assert.ok(trim>0.48 && trim<0.52);
  course(s,110);
  assert.equal(s.throttle,trim);
  course(s,70,1);
  assert.equal(s.sailTrim,1);
  course(s,135,2);
  assert.equal(s.sailTrim,0);
  course(s,60);
  assert.equal(s.throttle,0);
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
  for (const id of ['galleon','yacht','speed','kayak','rib','sail']) {
    function first(mode) {
      const s=createSim(id,7);
      if (mode==='side') s.heading=Math.PI/2;
      // Sailing ships need way on before turning into a headwind.
      if ((id==='galleon'||id==='sail') && (mode==='helm'||mode==='brace'))
        s.speed=s.optimal*(id==='sail'?1.61:1);
      while (!s.event && !s.dead && s.tick<600) {
        const mask=mode==='brace' || mode==='helm' ? (s.speed<s.optimal ? 1 : 0)
          : id==='sail' ? 2 : 0;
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
  // The skipper turns to expose a different section to the approaching sea.
  for (const [id,seed,seconds] of [['sail',1,0],['speed',1,3],['rib',1,2],['yacht',1,0],['speed',1,5],['speed',1,1]]) {
    const s=createSim(id,seed);
    let driveLostAt=null;
    while (!s.dead && s.t<120) {
      step(s,s.t<seconds ? 9 : 0);
      if (s.tick===s.event?.tick && !s.dead) {
        for (const part of s.event.broken) {
          assert.equal(s.parts[part],0);
          if (part==='drive') driveLostAt=s.t;
          broken.add(part);
        }
      }
      if (driveLostAt!==null) assert.equal(s.parts.drive,0);
    }
    if (id==='sail' || (id==='speed'&&seconds===3)) {
      assert.ok(driveLostAt!==null && s.t-driveLostAt>5,id+' can drift powerless before sinking');
    }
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

// Replay the same broadside with or without a recovery. The masks below are
// real helm commands (0–199 W+D, 200–279 coast), not a forced roll/damage.
function knockdown() {
  const s=createSim('yacht',2,10);
  course(s,200,9);
  course(s,80);
  assert.ok(s.cabin.knocked && !s.dead && s.roll< -Math.PI/2);
  return s;
}

test('yacht breaks the saloon in stages, floods through a breached window and loses reserve buoyancy',()=>{
  const yacht=knockdown(), c=yacht.cabin;
  const hullParts=['bow','port','starboard','stern','drive','rudder'];
  assert.deepEqual(Object.keys(yacht.parts),hullParts);
  for (const id of ids.slice(0,-1)) assert.ok(!createSim(id,2,10).cabin);
  assert.deepEqual(c.breaks.map(e=>e.part),['table']);
  assert.equal(c.listSide,1);
  assert.ok(c.glass>0 && c.heelTime>1 && c.water<0.03);
  let rateBefore=0;
  while (c.glass>0 && yacht.tick<490 && !yacht.dead) {
    rateBefore=c.flow;
    step(yacht,0);
  }
  assert.equal(c.glass,0);
  assert.equal(c.glassSide,1);
  assert.ok(c.flow>rateBefore*5);
  course(yacht,152);
  assert.ok(!yacht.dead && c.water>0.25);
  assert.deepEqual(c.breaks.map(e=>e.part),['table','bench','glass','seats']);
  course(yacht,166);
  assert.deepEqual(c.breaks.map(e=>e.part),['table','bench','glass','seats','arch','roof']);
  assert.ok(c.breaks.every((item,j)=>item.side===1 && c[item.part]===0 &&
    (!j || item.tick-c.breaks[j-1].tick>=8)));
  assert.equal(c.last,c.breaks.at(-1));
  assert.ok(yacht.event.broken.every(part=>hullParts.includes(part)));
  const dry=structuredClone(yacht);
  dry.cabin.water=0;
  step(yacht);step(dry);
  assert.ok(dry.y>yacht.y+0.1 && dry.cabin.reserve>c.reserve+0.1);
  course(yacht,500);
  assert.ok(yacht.dead && yacht.health>0 && yacht.flood<1 && c.reserve===0);
  assert.match(yacht.reason,/舷窗/);
});

test('a skipper can right the same yacht with ballast, and the high-side rudder helps',()=>{
  function attempt(mask) {
    const s=knockdown();
    let upright=0;
    while (!s.dead && s.tick<820) {
      step(s,s.tick<370 ? mask : 1);
      if (!upright && s.cabin.recovered) upright=s.tick;
    }
    return {s,upright};
  }
  const correct=attempt(20),braceOnly=attempt(16),wrong=attempt(24);
  assert.ok(correct.upright>280 && correct.upright<braceOnly.upright);
  assert.ok(!correct.s.dead && !correct.s.cabin.knocked && correct.s.capsizing===0);
  assert.ok(correct.s.cabin.glass===0 && correct.s.cabin.water<0.15 && correct.s.speed>1);
  assert.ok(!wrong.upright && wrong.s.dead);
});

test('debris can precede a knockdown and the other rail can submerge',()=>{
  const s=createSim('yacht',7,10);
  course(s,200,5);
  course(s,590);
  assert.ok(!s.cabin.knocked && !s.cabin.table && !s.cabin.bench && s.cabin.seats>0);
  assert.ok(s.cabin.glass>0 && s.cabin.roof>0);
  course(s,364);
  assert.ok(s.cabin.knocked && !s.cabin.glass && s.cabin.water>0.1);
  const opposite=course(createSim('yacht',2,10),200,5);
  course(opposite,340);
  assert.ok(opposite.cabin.knocked && opposite.roll>Math.PI/2);
  assert.equal(opposite.cabin.glassSide,-1);
});

test('making way again reduces flooding through a damaged bow without a survival timer',()=>{
  const drifting=createSim('speed',1);
  // The first rogue is now the first crest that breaches this reinforced bow.
  while (!drifting.dead && drifting.t<42 && !drifting.event?.giant) step(drifting,0);
  assert.equal(drifting.event?.number,4);
  assert.equal(drifting.event?.giant,true);
  assert.ok(drifting.parts.bow<0.5 && drifting.flood<1);
  const moving=structuredClone(drifting);
  course(drifting,210);
  course(moving,210,1);
  assert.equal(drifting.event.number,moving.event.number);
  assert.ok(moving.speed>moving.optimal*0.45 && drifting.flood>moving.flood+0.025);
  const sheltered=course(createSim('kayak',1,1),60*200);
  assert.ok(!sheltered.dead && sheltered.flood===0);
});

test('level ten keeps an opening to steer over the wall before a stationary boat founders',()=>{
  for (const id of ids) {
    const s=createSim(id,5,10);
    const idle=course(structuredClone(s),60*25);
    let mask=0;
    while (!s.dead && s.t<40) {
      if (s.tick%12===0) mask=helm(s);
      step(s,mask);
    }
    assert.ok(idle.dead && idle.t>4 && s.t>idle.t+5,id+' max sea '+[s.t,idle.t]);
  }
});

test('reinforced hulls survive longer, with active control still the strongest option',()=>{
  for (const id of ['galleon','speed','kayak','yacht', 'rib', 'sail']) {
    const idle=[],active=[],throttle=[];
    for (const seed of [1,2,3,5,11,124,2147483646]) {
      for (const policy of [idle,throttle,active]) {
        const s=createSim(id,seed);
        let mask=policy===throttle ? 1 : 0;
        while (!s.dead && s.tick<60*600) {
          if (policy===active && s.tick%12===0) mask=helm(s);
          step(s,mask);
        }
        assert.ok(s.dead && s.reason && s.tick===Math.round(s.t*60));
        assert.ok(Number.isFinite(s.x+s.y+s.z+s.heading+s.roll+s.pitch));
        const final=structuredClone(s);
        step(s,31);
        assert.deepEqual(s,final);
        policy.push(s.t);
      }
    }
    const a=median(active), i=median(idle), w=median(throttle);
    assert.ok(i>=42 && i<=90,id+' idle '+i);
    if (id==='sail') assert.equal(w,i,'Full sail is the default trim');
    else assert.ok(w>i,id+' idle/full throttle '+[i,w]);
    assert.ok(a>w*1.43 && a>i*1.45,id+' idle/full throttle/piloted '+[i,w,a]);
    assert.ok(a>100 && a<225 && active.filter(t=>t<=240).length>=6,id+' piloted '+a);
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
