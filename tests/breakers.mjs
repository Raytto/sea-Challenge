import test from 'node:test';
import assert from 'node:assert/strict';
import {createSim,step,HULL_HARDNESS,water,breakerAt,setMonsterLevel} from '../src/sim.js';
import {playable} from '../src/catalog.js';

const sail=(s,to=300,mask=1)=>{
  while(!s.dead && s.tick<to)step(s,mask);
  return s;
};

test('reinforcement divides structural loss by three without scaling the wave',()=>{
  assert.equal(HULL_HARDNESS,3);
  for (const ship of playable.filter(ship=>ship!=='swim')) { // Only vessels have a reinforced hull.
    for (const mode of [0,3]){
      const s=createSim(ship,12,mode);
      assert.equal(s.hardness,3);
      const before=structuredClone(s);
      while(!s.event && s.tick<500)step(s,0);
      sail(before,s.tick-1,0);
      const reference=structuredClone(before);
      reference.hardness=1;
      step(reference,0);
      assert.equal(reference.event.height,s.event.height);
      assert.ok(Math.abs(reference.event.loss-3*s.event.loss)<2e-6,ship);
      assert.ok(Math.abs(1-reference.parts.bow-3*(1-s.parts.bow))<7e-6);
      if(s.rig)assert.ok(Math.abs(before.rig.masts[0].hp-reference.rig.masts[0].hp-
        3*(before.rig.masts[0].hp-s.rig.masts[0].hp))<6e-6);
    }
    const a=createSim(ship,2,1);setMonsterLevel(a,10);sail(a,611);
    const b=structuredClone(a);b.hardness=1;
    step(a,1);step(b,1);
    assert.equal(a.strike.kind,'slam');
    // The slower panel catches a thinner segment of this exact strike.
    if(ship==='panel')assert.ok(!a.dead&&b.health<a.health&&b.balance===a.balance);
    else assert.ok(!a.dead&&b.dead);
    assert.equal(a.strike.radius,b.strike.radius);
    assert.ok(Math.abs(a.strike.loss*3-b.strike.loss)<2e-6);
    assert.equal(a.splashes.at(-1).power,b.splashes.at(-1).power);
  }
});

test('the wind follows the incoming primary wave, smoothly, even between different bearings',()=>{
  let total=0,delta=0,max=0;
  for(const ship of playable)for(const seed of [1,2,5,19,82]){
    const s=createSim(ship,seed,0);
    while(!s.dead && s.t<110){
      const w=s.windHeading,b=s.waveHeading;
      step(s,s.eta<.63?17:1);
      assert.ok(Math.abs(w-s.windHeading)<.01401);
      if(s.event?.tick===s.tick){
        const d=Math.abs(s.windHeading-b);
        delta+=d;total++;max=Math.max(max,d);
      }
    }
  }
  assert.ok(total>100);
  assert.ok(delta/total<.5&&max<.75,[delta/total,max]);
});

test('cross seas are present between crests, not just on the leading wall',()=>{
  for(const level of [3,5,10]){
    const s=createSim('speed',2,level);
    let squares=0,across=0,samples=0;
    // The main wave has zero influence in every one of these gaps.
    for(let k=-3;k<3;k++){
      const z=(k+.5)*264-s._scroll;
      for(let x=-80;x<=80;x++){
        const h=water(s,x,z);
        squares+=h*h;
        across+=Math.abs(water(s,x+.5,z)-water(s,x-.5,z));samples++;
      }
    }
    assert.ok(Math.sqrt(squares/samples)>s._chop*1.56);
    assert.ok(across/samples>s._chop*.068);
  }
});

test('gusts overturn selected crests, with one spatially located deck wash before the main hit',()=>{
  for(const [id,level,seed] of [['galleon',7,3],['yacht',8,1],['speed',9,1]]){
    const s=sail(createSim(id,seed,level),136);
    const braced=structuredClone(s);
    let count=0;
    while(s.tick<278&&!s.dead){
      step(s,1);
      if(s.breaker?.tick!==s.tick)continue;
      count++;
      const b=s.breaker,top=breakerAt(s,b.x);
      assert.ok(top.fall>.56 && top.reach>1 && b.z<=top.nose+.43);
      assert.ok(b.force>0 && b.loss>0 && b.number===1);
      assert.ok(!s.event);
    }
    assert.equal(count,1);
    assert.equal(s.event?.number,1);
    assert.ok(s.event.tick>s.breaker.tick);
    sail(braced,265,17);
    assert.equal(braced.breaker.part,'bow');
    assert.ok(braced.breaker.loss<s.breaker.loss*.46);
  }
  for(const level of [1,2,3]){
    const s=sail(createSim('galleon',3,level),640);
    assert.equal(breakerAt(s,0).roll,0);
    assert.equal(s.breaker,null);
  }
});

test('isolated rogue sets carry a broad shoulder without raising adjoining seas',()=>{
  const intervals=new Set();
  for(let seed=1;seed<=12;seed++){
    const s=createSim('galleon',seed);
    // Sample a momentarily frozen sea without moving all other waves.
    // stepWorld uses this same spatial function for each flotation station.
    while(!s.dead&&s.t<21)step(s,1);
    const bare={...s,_chop:0}, common={...bare,_pulse:0};
    let previous;
    for(let k=0;k>=-24;k--){
      const z=breakerAt(s,0,k).z;
      const peak=water(bare,0,z), normal=water(common,0,z);
      if(peak-normal<1){
        assert.ok(Math.abs(peak-normal)<.2);
        continue;
      }
      if(previous!==undefined)intervals.add(previous-k);
      previous=k;
      assert.ok(peak-normal>46);
      for(const delta of [-70,70])assert.ok(water(bare,0,z+delta)>peak*.32);
      for(const delta of [-204,204])assert.ok(Math.abs(water(bare,0,z+delta)-water(common,0,z+delta))<1e-6);
      for(const x of [-389,-99,0,40,357]){
        const crown=breakerAt(s,x,k).z;
        assert.ok(water(bare,x,crown)>peak*.62);
        const edge=(k+.5)*264-s._scroll;
        assert.ok(Math.abs(water(bare,x,edge+.0001)-water(bare,x,edge-.0001))<.0003);
      }
    }
    assert.ok(previous<=-19);
  }
  assert.deepEqual([...intervals].sort(),[3,4,5]);
  const free=createSim('galleon',5,5);
  assert.equal(free._pulse,0);
});

test('classic replay keeps twelve original, six board and three swimmer outcomes',()=>{
  const cases=[[4996,200.005964,-437.568942],
    [6137,302.379306,-453.303524],
    [5050,145.169245,-445.106114],
    [7661,-45.35909,-1240.090165],
    [8938,441.760717,-1213.13446],
    [8400,-412.468844,-1192.463985],
    [10025,-5.672499,-181.695727],
    [8854,93.586569,-165.762878],
    [6663,-33.602028,-160.129867],
    [6515,38.539502,-1633.417963],
    [6496,514.78892,-1478.516139],
    [7812,-629.918931,-1480.564347],
    [8620,-9.859098,-53.357148],
    [7394,19.260398,-60.947046],
    [7067,-21.585929,-59.002501],
    [8867,29.214853,-434.831565],
    [8631,95.896713,-373.497327],
    [10361,-28.820973,-343.999281],
    [6324,12.128409,-100.807456],
    [6212,11.597907,-94.884577],
    [5924,9.299250,-89.284492]];
  for(const id of playable)for(const seed of [3,11,95]){
    const s=createSim(id,seed);
    while(!s.dead&&s.tick<40000)step(s,s.eta<.58?17:1);
    assert.deepEqual([s.tick,Math.round(s.x*1e6)/1e6,Math.round(s.z*1e6)/1e6],cases.shift());
  }
});
