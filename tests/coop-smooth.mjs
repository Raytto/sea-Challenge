import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,spawn} from '../src/coop-physics.js';
import {Pilot,Passage} from '../src/coop-pilot.js';
import {SeaClock,between,sample,Wake} from '../src/coop-motion.js';
import {water} from '../src/sim.js';
import {stateBytes,readState,FULL} from '../src/coop-wire.js';

const b=(tick,x=0,z=0,vx=3,vz=-2)=>({tick,x,z,heading:0,vx,vz,roll:0,pitch:0,yawRate:0,
  ship:'speed',seatId:2,lifeId:1,status:'ALIVE'});
function start(tick=0,id='galleon',watch=false){
  const world=createWorld(44,false,tick);
  return {world,self:watch?null:spawn(world,1,id)};
}

test('no frame holds or rewinds during a four second blackout, bursts or a refresh of the same life',()=>{
  for(const fps of [30,60,120,144])for(const watch of [true,false]){
    const pilot=new Pilot(start(300,'galleon',watch),0);
    let phase=5,previous=0,changes=0;
    for(let i=1;i<=fps*7;i++){
      const ms=1000*i/fps,tick=300+Math.floor(60*i/fps);
      if(i===fps*4){
        for(let age=205;age>=0;age-=10){
          const m=start(tick-age,'galleon',watch);
          const seat=m.self&&{sim:m.self,session:{connected:true},seatId:1,lifeId:1};
          pilot.batch(readState(stateBytes({phaseEpoch:1,world:m.world,alive:1},seat,[],FULL)),ms,170);
        }
      }
      if(i===fps*5){
        const s=pilot.s;
        pilot.rebase(start(tick-7,'galleon',watch),ms);
        assert.strictEqual(pilot.s,s,'recovery keeps the rig and camera target');
      }
      if(i%5===0&&i>fps*5)pilot.batch({tick:tick-2,boats:[]},ms,85);
      pilot.update(ms,1/fps);
      const s=pilot.s,raw=[s._scroll,s.t,s._clock,s.x,s.y,s.z,s.pitch,s.roll,s.heading];
      pilot.render(()=>{
        const advance=(s._clock-phase)*fps;
        assert.ok(advance>.92499&&advance<1.07501,[fps,watch,i,advance].join(' '));
        assert.ok(Math.abs(s._scroll-(s._origin-s._celerity*s._clock))<1e-8);
        const y=water(s,32,43);
        if(y!==previous)changes++;
        previous=y;phase=s._clock;
      });
      assert.deepEqual([s._scroll,s.t,s._clock,s.x,s.y,s.z,s.pitch,s.roll,s.heading],raw);
    }
    assert.ok(changes>fps*6.99);
  }
});
test('a late visual frame is paid back gradually; repeated timestamps cannot advance a wave',()=>{
  const clock=new SeaClock(0,0);
  for(let t=1;t<=60;t++)clock.advance(t*1000/60,t);
  const phase=clock.advance(1260,75.6);
  assert.ok(phase<=63.5&&phase>60);
  assert.equal(clock.advance(1260,105),phase);
  for(let i=1;i<=600;i++)clock.advance(1260+i*1000/60,75.6+i);
  assert.ok(Math.abs(clock.frame-675.6)<.01);
});
test('moving anchors follow the endpoint tangents and wrap yaw without turning the long way',()=>{
  const a={...b(0,0,0,8,0),heading:Math.PI-.13,yawRate:.1};
  const c={...b(60,5,-5,0,-8),heading:-Math.PI+.12,yawRate:.1};
  const mid=between(a,c,.5);
  assert.ok(mid.x>3&&mid.z> -2&&Math.abs(mid.heading)>3.1);
  assert.ok(Math.abs(between(a,c,.0001).x/.0001-8)<.01);
  assert.ok(Math.abs((c.z-between(a,c,.9999).z)/.0001+8)<.01);
  const arc=sample([{...a,yawRate:1}],26);
  assert.ok(arc.x>2&&arc.z>.5);
  const drift=sample([a,c],360);
  assert.ok(Math.hypot(drift.vx,drift.vz)<.001);
});
test('even a 26 m lateral correction keeps momentum, bounded acceleration and a curved track',()=>{
  const a=b(0,0,0,0,-7),wake=new Wake(a,1,0,0);
  let last={...a},first,end,peak=0,accel=0;
  const trace=[a];
  for(let i=1;i<=420;i++){
    const target=b(i,26,-7*i/60,0,-7);
    target.heading=.7;trace.push(target);if(trace.length>3)trace.shift();
    const v={...wake.follow(trace,i,0)};
    const speed=Math.hypot(v.x-last.x,v.z-last.z)*60;
    peak=Math.max(peak,speed);
    const delta=Math.hypot(wake.vx-last.vx,wake.vz-last.vz)*60;
    accel=Math.max(delta,accel);
    if(i===1)first=v;
    if(i===420)end=Math.abs(v.x-target.x);
    last={...v,vx:wake.vx,vz:wake.vz};
  }
  assert.ok(first.x<.009&&first.z<-.1,'initial movement keeps the old heading');
  assert.ok(peak<12&&accel<=46.001&&end<.02,JSON.stringify({peak,accel,end}));
});
test('a respawn owns its own path and a complete replay retains fractional stroke cycles',()=>{
  const p=new Pilot(start(0,'panel'),0);
  const a=b(0),r=[a];
  p.boat(a);
  assert.equal(p.boats(r,0)[0].x,0);
  p.forget(2);r[0]={...a,x:40,lifeId:2};
  p.boat(r[0]);assert.equal(p.boats(r,1)[0].x,40);
  const out=between({...a,ship:'swim',stroke:.95},{...a,ship:'swim',tick:8,stroke:.06},.5);
  assert.ok(out.stroke<.01);
  const tape=new Passage();
  for(let i=0;i<50;i++){
    p.update(1000*i/60,1/60);
    tape.take(p.s,{boats:p.boats(r,i),roster:r,events:[]});
  }
  assert.ok(tape.ready);assert.ok(Number.isFinite(tape.sample(.33).view.boats[0].x));
});
