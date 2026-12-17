import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SHIPS,createSim,setMonsterLevel,step,impactSea,updateWaves} from '../src/sim.js';

import {timing,armRadius,whipPoint} from '../src/encounters.js';

const ids=['galleon','yacht','kayak','speed'];
const start=(id='speed',n=10,seed=2)=>{
  const s=createSim(id,seed,1);
  setMonsterLevel(s,n);
  return s;
};
function sailTo(s,tick,mask=1) {
  while (!s.dead && s.tick<tick) step(s,mask);
  return s;
}
const separation=(s,m)=>Math.hypot(m.x-s.x,m.z-s.z);

test('sandbox / monster deployment and wave settings are independent',()=>{
  const s=createSim('yacht',312,4);
  assert.equal(s.monsterLevel,3);
  assert.equal(setMonsterLevel(s,-1),0);
  assert.equal(s.monsters.length,0);
  sailTo(s,200);
  assert.equal(s.strike,null);
  const saved=[s.tick,s.x,s.z,s.level,s.health,s.intensity];
  let previous=Infinity;
  for (let n=1;n<=10;n++) {
    assert.equal(setMonsterLevel(s,n),n);
    assert.equal(s.monsters.length,1);
    const m=s.monsters[0];
    assert.ok(m.distance<previous && Math.abs(m.distance-separation(s,m))<0.00001);
    assert.equal(m.distant,n<4);
    assert.equal(m.aggressive,n>=4);
    if (m.distant) {
      assert.ok(m.distance>=1700 && m.distance<=2100);
      assert.ok(m.height>=1360 && m.height<=1520);
    } else {
      assert.ok(m.height>=648 && m.height<=742);
      assert.ok(m.range>=830 && m.range<=850 && m.slamRange>=791 && m.slamRange<=808);
    }
    assert.deepEqual([s.tick,s.x,s.z,s.level,s.health,s.intensity],saved);
    previous=m.distance;
  }
  assert.equal(setMonsterLevel(s,NaN),10);
  s.level=2;
  step(s,0);
  assert.equal(s.monsterLevel,10);
  assert.equal(s.monsters[0].chasing,true);
  assert.equal(setMonsterLevel(s,0),0);
  assert.deepEqual(s.monsters,[]);
  const ranked=createSim('speed',312);
  const before=structuredClone(ranked);
  setMonsterLevel(ranked,10);
  assert.deepEqual(ranked,before);
});

test('sandbox / the same silhouette persists in the dark, past the old cutoff and behind the camera',()=>{
  for (let level=1;level<=9;level++) {
    const s=start('speed',level),m=s.monsters[0];
    const anchor=[m.id,m.x,m.z];
    for(const [distance,heading] of [[1200,0],[509,0],[1105,Math.PI],[2412,1.8]]){
      s.z=m.z+distance;s.x=m.x;s.heading=heading;
      sailTo(s,s.tick+168,0);
      assert.equal(s.monsters.length,1);
      assert.equal(s.monsters[0],m);
      assert.deepEqual([m.id,m.x,m.z],anchor);
      assert.ok(!m.retiring && !m.chasing && m.alpha===1);
    }
    if(level<4)assert.equal(s.strike,null);
    setMonsterLevel(s,0);
    assert.equal(s.monsters.length,0);
  }
});

function verifyContact(s) {
  // Reconstruct the point with independent forward, lateral and vertical
  // basis vectors, matching the YXZ order used by the rendered ships.
  const hit=s.strike;
  const cp=Math.cos(s.pitch),sp=Math.sin(s.pitch),ch=Math.cos(s.heading),
    sh=Math.sin(s.heading),cr=Math.cos(s.roll),sr=Math.sin(s.roll);
  const x=[ch*cr-sh*sp*sr,cp*sr,sh*cr+ch*sp*sr];
  const y=[-ch*sr-sh*sp*cr,cp*cr,-sh*sr+ch*sp*cr];
  const z=[-sh*cp,-sp,ch*cp];
  for (const [i,key] of ['x','y','z'].entries()) {
    const world=s[key]+x[i]*hit.localX+y[i]*hit.localY+z[i]*hit.localZ;
    assert.ok(Math.abs(world-hit[key])<0.00001);
  }
  assert.ok(hit.broken.every(part=>s.parts[part]===0));
  assert.ok(hit.side===1 || hit.side===-1);
  assert.equal(hit.tick,s.tick);
  assert.equal(s.strikes.at(-1),hit);
}

test('a scratch, a committed course and an independently locked overhead blow',()=>{
  for (const id of ids) {
    const s=start(id),m=s.monsters[0];
    sailTo(s,41);
    assert.equal(m.phase,'idle');
    assert.ok(m.alerted);
    step(s,1);
    assert.equal(m.phase,'scratch');
    assert.equal(m.progress,0);
    sailTo(s,227);
    assert.equal(s.strike,null);
    step(s,1);
    verifyContact(s);
    assert.ok(m.hit && m.angered && s.strike.loss>0 && s.strike.loss<0.04);
    assert.equal(s.strike.kind,'scratch');
    if (s.rig) {
      const panel=s.rig.panels[s.strike.panelIndex];
      assert.ok(panel.hp<1 && panel.hp>0 && panel.z===s.strike.localZ);
      assert.equal(panel.side,s.strike.side);
    }
    if (s.cabin) {
      assert.equal(s.strike.cabinPart,'glass');
      assert.ok(s.cabin.glass>0 && s.cabin.glass<1);
      assert.ok(s.strike.localZ>=-0.409 && s.strike.localZ<=1.393);
      assert.ok(Math.abs(s.strike.localX-1.79*s.strike.side)<1e-6);
    }
    sailTo(s,312);
    assert.equal(m.phase,'slam');
    assert.ok(m.angered && !m.locked);
    sailTo(s,474);
    assert.ok(m.locked);
    const aim=[m.targetX,m.targetZ];
    sailTo(s,611);
    assert.deepEqual([m.targetX,m.targetZ],aim);
    const wave=s.event;
    assert.equal(wave.kind,'impact');
    step(s,1);
    verifyContact(s);
    assert.equal(s.event,wave);
    assert.equal(s.strike.kind,'slam');
    assert.equal(s.strike.monsterId,s.strikes[0].monsterId);
    assert.ok(s.strike.loss>s.strikes[0].loss*25 && s.parts.bow<.48 && s.parts.bow>0);
    if (s.rig) assert.ok(s.rig.masts[0].hp<.46 && s.strike.rigIndex===0);
    if (s.cabin) assert.ok(s.cabin.arch<.5 && s.strike.cabinPart==='arch');
    assert.ok(!s.dead && s.health>.45,'a fresh, reinforced vessel survives this one blow');
    if(id==='speed'){
      const stressed=sailTo(start(id),611);
      stressed.health=.32;
      step(stressed,1);
      assert.ok(stressed.dead && stressed.reason.includes('克苏鲁'));
    }
  }
});

test('different headings expose the fore, main and mizzen masts respectively',()=>{
  for (const [index,turn] of [612,375,315].entries()) {
    const s=sailTo(start('galleon'),turn);
    sailTo(s,612,9);
    assert.equal(s.strike.rigIndex,index);
    assert.ok(s.rig.masts[index].hp<.59 && s.rig.masts[index].hp>0);
    assert.equal(s.rig.masts.filter(m=>m.hp>.95).length,2);
    assert.equal(s.strike.localZ,s.rig.masts[index].z);
    const weaker=start('galleon');
    weaker.rig.masts[index].hp=.23;
    sailTo(weaker,turn);sailTo(weaker,612,9);
    assert.ok(weaker.rig.events.some(e=>e.kind==='mast'&&e.slot===index));
  }
});

test('pursuit alone never triggers a heavy whip, while a turn or a brace can save the ship',()=>{
  const idle=sailTo(start('speed'),1400,0);
  assert.deepEqual(idle.strikes.map(e=>e.kind),['scratch']);
  const saved=structuredClone(idle.strike);
  setMonsterLevel(idle,0);
  sailTo(idle,1600,1);
  assert.deepEqual(idle.strike,saved);
  const fast=sailTo(start('speed'),492);
  assert.ok(fast.monsters[0].locked);
  sailTo(fast,612,9);
  assert.ok(fast.monsters[0].missed && !fast.dead);
  for (const id of ids) {
    const s=sailTo(start(id),455);
    const turning=sailTo(structuredClone(s),612,9);
    if (id!=='galleon') {
      assert.ok(turning.monsters[0].missed && !turning.dead);
      assert.deepEqual(turning.strikes.map(e=>e.kind),['scratch']);
    }
    sailTo(s,556);
    const exposed=sailTo(structuredClone(s),612);
    sailTo(s,612,17);
    assert.ok(!s.dead && s.health>0.70 && s.parts.bow>0);
    assert.ok(s.strike.braced && s.strike.loss<exposed.strike.loss*0.32);
    if (s.rig) assert.ok(s.rig.masts.every(m=>m.hp>0));
    if (s.cabin) assert.ok(s.cabin.arch>0);
  }
});

test('outward current keeps even a planing speedboat offshore and leaves a lateral escape',()=>{
  for (const id of ids) {
    const s=start(id);
    let most=0,near=Infinity;
    while(!s.dead && s.t<60) {
      step(s,s.tick>=556 && s.tick<625 ? 17 : 1);
      for (const m of s.monsters) {
        const d=separation(s,m);
        assert.ok(d>750 && Math.abs(d-m.distance)<0.00001);
        most=Math.max(most,m.current);
        near=Math.min(near,d);
      }
    }
    assert.ok(most>0.7 && near<780,id);
  }
});

// This 10 Hz pilot sees only the instruments and the creature's animation.
// Reproduce the 3- and 5-minute camera checks with a standard ranked run:
// createSim('yacht',21), sample this helm every six ticks and hold in between.
function helm(s) {
  const d=s.waveHeading-s.heading-s.yawRate*(SHIPS[s.id].yawLag+0.06);
  const turn=Math.atan2(Math.sin(d),Math.cos(d));
  const defend=s.monsters.some(m=>
    (m.phase==='slam' && m.progress>0.672 && m.progress<0.748) ||
    (m.phase==='scratch' && m.progress>0.62 && m.progress<0.72 && s.eta>1.45));
  const target=s.optimal*(s.eta<0.7 ? 1.012 : s.eta<2.3 ? 1.09 : 1.055);
  return (s.speed<target ? 1 : 0) | (s.eta<0.24 || defend ? 16 : 0)
    | (turn< -0.038 ? 4 : turn>0.038 ? 8 : 0);
}

test('a fresh timed brace earns a reduction that holding and tapping never grant',()=>{
  function compare(ballast) {
    const s=createSim('yacht',3),quality=[];
    let mask=0;
    while (!s.dead && s.t<65 && quality.length<6) {
      if (!(s.tick%6)) mask=helm(s);
      step(s,(mask&~16) | (ballast(s,mask) ? 16 : 0));
      if (s.event?.tick===s.tick) quality.push(s.event.finesse);
    }
    assert.equal(quality.length,6);
    return {s,quality};
  }
  const fresh=compare((s,mask)=>mask&16);
  assert.ok(fresh.quality.every(f=>f>0.95));
  for (const control of [()=>true,s=>s.tick%30<17,s=>s.eta<0.8]) {
    const repeated=compare(control);
    assert.ok(repeated.quality.every(f=>f===0));
    assert.ok(fresh.s.health>repeated.s.health+.06/fresh.s.hardness);
  }
});

test('ranked / a real five-minute run sees distant, rising, stationary and chasing creatures',()=>{
  const s=createSim('yacht',21),inputs=[],marks=[];
  let mask=0,watch=false,chase=0,both=0,precise=0;
  while (!s.dead && s.t<550) {
    if (!(s.tick%6)) {
      mask=helm(s);
      if (inputs.at(-1)?.[1]!==mask) inputs.push([s.tick,mask]);
    }
    step(s,mask);
    if (s.t<60) assert.ok(s.monsters.every(m=>m.distant));
    if (s.t>=60 && s.t<90 && s.monsters.some(m=>!m.distant&&m.alpha>0.9)) watch=true;
    const hunters=s.monsters.filter(m=>m.aggressive);
    if (s.t<90) assert.equal(hunters.length,0);
    if (s.t===90) assert.equal(hunters.length,1);
    if (s.t<=180) assert.ok(hunters.every(m=>!m.chasing));
    if (hunters.some(m=>m.chasing) && !chase) chase=s.t;
    assert.ok(hunters.length<=(s.t<300 ? 1 : 2));
    assert.ok(hunters.filter(m=>m.phase!=='idle').length<=1);
    if (hunters.length===2) {
      const [a,b]=hunters;
      if (!both && a.alpha>0.95 && b.alpha>0.95) both=s.t;
      const dot=(a.x-s.x)*(b.x-s.x)+(a.z-s.z)*(b.z-s.z);
      assert.ok(dot>=-0.381*a.distance*b.distance,'open escape sector');
    }
    for (const m of s.monsters) {
      assert.ok(separation(s,m)>=(m.distant ? 480 : 175));
      assert.ok(m.alpha>=0 && m.alpha<=1);
    }
    if (s.strike?.tick===s.tick) marks.push(s.strike);
    if (s.event?.tick===s.tick && s.event.finesse>0.9) precise++;
  }
  assert.ok(s.dead && s.t>300 && watch && chase>180 && both>=300);
  assert.ok(precise>20 && marks.length>8 && marks.some(h=>h.kind==='slam'));
  assert.deepEqual(s.strikes,marks.slice(-8));
  // Re-run from just the initial seed and control changes, as on the server.
  const replay=createSim(s.id,s.seed);
  let index=0;
  while(!replay.dead && replay.tick<s.tick) {
    if (inputs[index+1]?.[0]===replay.tick) index++;
    step(replay,inputs[index][1]);
  }
  assert.deepEqual(replay,s);
});

test('one material coordinate controls radius, contact position, velocity and damage',()=>{
  for(const ship of ids){
    const s=start(ship), m=s.monsters[0];
    for(const tick of [228,612]){
      sailTo(s,tick);
      const h=s.strike,pt=whipPoint(m,h.contactU,{});
      assert.equal(s.tick,h.tick);
      assert.ok(Math.abs(h.radius-armRadius(m,h.contactU))<.00001);
      assert.ok(armRadius(m,.998)<.1 && armRadius(m,.1)>26);
      for(const k of ['x','y','z'])assert.ok(Math.abs(pt[k]-h[k])<.0001);
      const at=timing[m.phase];
      const down=u=>whipPoint({...m,progress:(at.contact-u)/at.frames},m.contactU,{}).y;
      const period=m.phase==='slam'?36:27;
      const speed=(down(period+1)-down(period-1))*30;
      assert.ok(speed>230&&speed<330,'descending segment approaches at '+speed+' m/s');
    }
    const [graze,core]=s.strikes;
    assert.ok(graze.radius<.75&&graze.loss<.04);
    assert.ok(core.radius>5.5&&core.loss*s.hardness>1&&!s.dead);
  }
});

test('a missed sweep still launches three radial crests, increasing with force and dying away',()=>{
  const s=sailTo(sailTo(start('speed'),455),612,9);
  const hit=s.splashes.at(-1);
  assert.equal(hit.kind,'slam');
  assert.equal(hit.hit,false);
  assert.ok(hit.power>s.splashes[0].power);
  assert.ok(Math.hypot(hit.x-s.x,hit.z-s.z)>4);
  const w={...s,splashes:[hit]};
  const packet=(power,t)=>{
    const a={...w,_clock:w.t+t,splashes:[{...hit,power}]};
    const height=u=>impactSea(a,hit.x+(12+8*power)*t-(3.3+3.8*power)*u,hit.z);
    return [0,1,2,3,4].map(height);
  };
  const [a,b,c,d,e]=packet(hit.power,2.15);
  assert.ok(a>c&&c>e&&e>0&&b<0&&d<0);
  assert.ok(a>3*packet(.02,2.15)[0]);
  assert.deepEqual(packet(1,8),[0,0,0,0,0]);
  const ctrl=structuredClone(s);ctrl.splashes=[];
  let heel=0,depth=0;
  for(let i=0;i<130;i++){
    step(s,9);step(ctrl,9);
    heel=Math.max(heel,Math.abs(s.roll-ctrl.roll));
    depth=Math.max(depth,Math.abs(s.y-ctrl.y));
  }
  assert.ok(heel>.04&&depth>.22,'buoyancy sees the wave even after a dodge');
  const u=updateWaves({},s).uWash.value;
  assert.equal(u[3],Math.fround(hit.power));
});
