import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trial,trialStep,onboard,suitcases,course,seaRace} from '../src/beta-rules.js';
import {reef,REEF,reefStep,appraisal,standings,leaveReef} from '../src/beta-reef.js';
import {blendFrame} from '../src/beta-link.js';

// Pilots get no future rolls or positions. Sample at about 4 decisions/s.
function run(mode,helm,seed=721){
  const g=trial(mode,seed);
  let input=0;
  for(let i=0;i<5000&&!g.done;i++){
    if(!(i%14))input=helm(g);
    trialStep(g,input);
    assert.ok(Number.isFinite(g.s.x+g.s.y+g.s.z+g.s.pitch+g.s.roll));
  }
  assert.ok(g.done);
  return g;
}
function steer({s,stage}){
  const error=course[stage]-s.x-s.vx*.275-s.heading*2;
  return Math.abs(error)<1.8?0:error<0?4:8;
}
function press(g){
  const pull=g.tilt+.07*g.omega;
  return (Math.abs(pull)<.12?0:pull>0?4:8)|(suitcases(g)?32:0)|(g.s.eta<.56&&g.s.eta>.3?16:0);
}
test('Courier · keeping a line without throttle control or controlling speed without a line fails',()=>{
  assert.equal(run('courier',()=>0).win,false);
  const fast=run('courier',g=>steer(g)|1);
  assert.equal(fast.cargo,0);
  assert.ok(fast.passed>2);
  assert.equal(run('courier',g=>+(g.s.eta>.87)).win,false);
  for(const seed of [7,721,35667,101123]){
    const g=run('courier',g=>steer(g)|+(g.s.eta>.87),seed);
    assert.ok(g.win&&g.passed>=5&&g.perfect>=4&&g.cargo>=60&&g.s.t<44);
  }
});
test('ROSE · the same crossing rewards balancing, not just discarding every suitcase',()=>{
  const idle=run('raft',()=>0),unload=run('raft',g=>press(g)&32),saved=run('raft',press);
  assert.ok(idle.slipped>0&&!idle.win);
  assert.equal(unload.thrown,3);assert.ok(onboard(unload)<onboard(saved));
  assert.ok(saved.win&&onboard(saved)>=9&&saved.thrown===3&&saved.braced);
  assert.ok(run('raft',()=>4).tick<saved.tick);
  assert.equal(run('raft',()=>16).braced,1);
});
test('Pearls · a real return trip banks carried pearls, late cargo never counts',()=>{
  const g=reef(123);
  for(let i=0;i<88;i++)reefStep(g,[1]);
  const p=g.players[0];
  assert.equal(p.carried,1);assert.equal(p.score,0);
  for(let i=0;i<140;i++)reefStep(g,[2]);
  assert.equal(p.score,1);assert.equal(p.carried,0);
  assert.deepEqual([1,2,3,4,5].map(appraisal),[1,3,6,10,15]);
  const end=run('pearls',()=>1);
  assert.equal(end.reef.players[0].score,0);assert.ok(!end.win);
});
test('Pearls · dodge after lock escapes a real arm and leaves the impact swell in place',()=>{
  function voyage(escape){
    const g=trial('pearls',13);
    for(const [n,m] of [[78,1],[60,8],[55,10],[267,0]])for(let i=0;i<n;i++)trialStep(g,m);
    assert.equal(g.reef.players[0].carried,2);
    assert.equal(g.reef.attack.start,250);assert.equal(g.s.monsters[0].phase,'slam');
    const target=g.s.monsters[0].targetX;
    for(let i=0;i<90;i++)trialStep(g,escape?24:0);
    assert.equal(g.s.monsters[0].targetX,target);
    assert.equal(g.s.splashes[0].tick,550);
    return g.reef;
  }
  const hit=voyage(false),away=voyage(true);
  assert.equal(hit.players[0].loss,2);assert.equal(hit.drops.length,2);
  assert.ok(away.players[0].carried>=2);assert.equal(away.drops.length,0);
});
test('Pearls · dash collision transfers no score directly, a rival can collect the loose pearl',()=>{
  const g=reef(954,2),[a,b]=g.players;
  Object.assign(a,{x:-14,z:51});Object.assign(b,{x:0,z:51,carried:2});
  for(let i=0;i<17;i++)reefStep(g,[24,0]);
  assert.equal(a.steals,1);assert.equal(b.carried,1);assert.equal(g.drops.length,1);
  assert.equal(a.score,0);
  for(let i=0;i<13;i++)reefStep(g,[0,0]);
  assert.equal(a.carried,1);assert.equal(g.drops.length,0);
  Object.assign(b,{x:0,z:7});
  reefStep(g,[0,0]);assert.equal(b.score,1);
  assert.equal(standings(g,1).rank,1);assert.ok(standings(g,1).win);
  leaveReef(g,0);assert.equal(g.drops.length,1);
  assert.equal(standings(g,1).win,false);
});
test('Pearls · waves advance through loss, nonzero seat keeps control after a local handoff',()=>{
  const g=trial('pearls',554,2,1),initial=g.s.z;
  const f=structuredClone(g.reef);f.ready=f.pearls.map(p=>p.ready);
  f.players[0].x=75;f.tick=8;
  blendFrame(g,f,1/60,0);
  assert.ok(g.reef.players[0].x<.6);
  for(let i=0;i<30;i++)blendFrame(g,f,1/60,i/60);
  assert.ok(g.s.t>.48&&g.s.t<.7);
  leaveReef(g.reef,0);g.reef.tick=Math.floor(g.tick);seaRace(g,g.reef.tick);
  for(let i=0;i<80;i++)trialStep(g,2);
  assert.ok(g.s.z>initial+12);
  assert.equal(g.reef.players[1].carried,1);
  assert.equal(g.limit,REEF.duration);
});
