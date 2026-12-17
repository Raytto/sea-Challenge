import test from 'node:test';
import assert from 'node:assert/strict';
import {FrameBudget,renderFraction} from '../src/frame-time.js';
import {createSim,step,water} from '../src/sim.js';

test('frames / a long compositor gap never produces a huge playback frame',()=>{
  for(const rate of [20,30,60,90,120,144,240]){
    const b=new FrameBudget();
    for(let n=0;n<400;n++)assert.equal(b.step(1/rate),1/rate);
    assert.ok(b.step(1.7)<=Math.max(.05,2.11/rate));
    assert.equal(b.step(1/rate),1/rate);
  }
});

test('frames / classic and practice seas move on every draw without changing physics',()=>{
  for(const level of [0,7])for(const id of ['speed','galleon','swim','panel']){
    const s=createSim(id,12345,level),b=new FrameBudget();
    let rest=0,prev=-1;
    for(let n=1;n<=360;n++){
      rest+=b.step(1/144);
      while(rest>=1/60){step(s,1);rest-=1/60}
      const t=renderFraction(s,rest,()=>{
        assert.ok(Number.isFinite(s.y+s.pitch+s.roll+s.heading+water(s,s.x,s.z)));
        assert.ok(s._clock>prev&&Math.abs(s._clock-n/144)<1e-10);
        return s._clock;
      });
      prev=t;
      assert.equal(s._clock,s.tick/60);
    }
    const snapshot=structuredClone(s);
    assert.throws(()=>renderFraction(s,.01,()=>{throw Error('frame interrupted')}),/interrupted/);
    assert.deepEqual(s,snapshot);
  }
});
