import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playable} from '../src/catalog.js';
import {createSim,step} from '../src/sim.js';
import {rigMotion,rigImpact,rigFlood} from '../src/galleon.js';
import {createRecorder} from '../src/replay.js';

const beam=Math.PI/2;
const ship=(level=3)=>createSim('galleon',41915,level);
function run(s,ticks,mask=0){
  for(let i=0;i<ticks&&!s.dead;i++)step(s,mask);
  return s;
}

test('galleon / full canvas at departure, each order acts on the press edge and takes time',()=>{
  for(const level of [0,3]){
    const s=ship(level);
    assert.equal(s.throttle,1);
    assert.equal(s.rig.masts.length,3);
    assert.ok(s.rig.masts.every(m=>m.set&&m.area===1&&m.hp===1&&m.sail===1));
  }
  for(const slot of [0,1,2]){
    const s=ship(),button=32<<slot;
    const m=s.rig.masts[slot],others=s.rig.masts.filter(a=>a!==m);
    step(s,button);
    assert.equal(m.set,false);
    assert.ok(m.area>0&&m.area<1);
    run(s,115,button);
    assert.equal(m.area,0);
    assert.ok(others.every(a=>a.set&&a.area===1));
    assert.ok(s.throttle>0&&s.throttle<1);
    step(s,0);
    step(s,button);
    assert.ok(m.set&&m.area>0&&m.area<1);
    run(s,115);
    assert.equal(m.area,1);
    assert.equal(s.throttle,1);
  }
});

test('galleon / group trim holds and does not reopen an individually stowed sail',()=>{
  const s=ship();
  step(s,32|128);
  run(s,68,2);
  const trim=s.rig.trim;
  assert.ok(trim>0&&trim<1);
  run(s,65);
  assert.equal(s.rig.trim,trim);
  assert.deepEqual(s.rig.masts.map(m=>m.area),[0,trim,0]);
  run(s,100,1);
  assert.deepEqual(s.rig.masts.map(m=>m.area),[0,1,0]);
});

test('galleon / identical wind, different headings and reefing change pressure, thrust and heel',()=>{
  function load(wind,trim){
    const s=ship();
    s.rig.trim=trim;
    for(const m of s.rig.masts)m.area=trim;
    const reaction=rigMotion(s,0,0,wind,0);
    return {...reaction,pressure:s.rig.pressure,loads:s.rig.masts.map(m=>m.load)};
  }
  const head=load(0,1),cross=load(beam,1),port=load(-beam,1),small=load(beam,.35);
  assert.ok(cross.pressure>head.pressure&&cross.power>head.power);
  assert.ok(Math.abs(cross.list)>Math.abs(head.list));
  assert.ok(cross.list*port.list<0);
  assert.ok(cross.pressure>small.pressure&&cross.power>small.power);
  assert.ok(Math.abs(cross.list)>Math.abs(small.list));
  assert.ok(cross.loads.every((v,i)=>v>small.loads[i]));
});

test('galleon / wind alone can damage canvas, break stays, tip the spars and tear them free',()=>{
  // Isolate the rig from changes of heading, wave impacts and gun collisions.
  const s=ship(10);
  const falling=new Set(),torn=new Set();
  for(let tick=1;tick<=900&&s.rig.masts.some(m=>!m.off);tick++){
    s.tick=tick;s.t=tick/60;
    rigMotion(s,0,0,beam,0);
    s.rig.masts.forEach((m,i)=>{
      if(m.sail<1)torn.add(i);
      if(!m.hp&&!m.off&&m.tilt>.4)falling.add(i);
      if(m.off)assert.ok(!m.hp&&falling.has(i));
    });
  }
  assert.ok(torn.size>0);
  assert.ok(s.rig.masts.every(m=>m.off));
  assert.equal(s.rig.events.filter(e=>e.kind==='adrift').length,3);
});

test('galleon / surviving hands still propel a dismasted ship and casualties reduce actual headway',()=>{
  function row(n){
    const s=ship();
    for(const m of s.rig.masts)Object.assign(m,{hp:0,off:true,set:false});
    s.parts.drive=0;
    s.rig.crew.forEach((c,i)=>{c.fit=i<n});
    s.rig.able=n;
    const {power,rudder}=rigMotion(s,1,0,beam,1);
    run(s,160,1);
    assert.equal(s.dead,false);
    assert.equal(s.throttle,0);
    return {power,rudder,speed:s.speed,z:s.z};
  }
  const all=row(6),half=row(3),none=row(0);
  assert.equal(none.power,0);
  assert.ok(all.power>half.power&&half.power>none.power);
  assert.ok(all.speed>0&&all.speed>half.speed&&half.speed>none.speed);
  assert.ok(all.z<half.z&&half.z<none.z);
  assert.ok(all.rudder>none.rudder);
});

test('galleon / matching shocks punish broadside exposure, bracing protects the hull, masts and tackle',()=>{
  function strike(direction,brace){
    const s=ship();s.roll=0;s.brace=brace;
    const loss=rigImpact(s,.13,direction,32,.9);
    return {loss,cables:s.rig.guns.reduce((v,g)=>v+g.rope,0),timber:s.rig.masts.reduce((v,m)=>v+m.hp,0)};
  }
  const head=strike(0,0),exposed=strike(beam,0),braced=strike(beam,1);
  for(const safer of [head,braced]){
    assert.ok(safer.loss<exposed.loss);
    assert.ok(safer.timber>exposed.timber);
    assert.ok(safer.cables>exposed.cables);
  }
});

test('galleon / a loose gun crosses the deck, strikes sailors and opens the opposite side to flooding',()=>{
  const s=ship(),r=s.rig,g=r.guns[5];
  s.roll=0;
  g.rope=.08;
  // The armoured gunport has already taken a hit on this side.
  r.panels[4].hp=.32;
  rigImpact(s,.07,-beam,52,.85);
  assert.ok(g.loose&&!g.out&&g.x>0&&g.v<0);
  let crossed=false;
  for(let t=0;t<135;t++){
    step(s,0);
    if(!g.out&&g.x<0&&g.spin!==0)crossed=true;
  }
  assert.ok(crossed&&g.out);
  assert.ok(!r.crew[5].fit&&!r.crew[4].fit&&r.crew[5].down>.9);
  assert.equal(r.able,r.crew.filter(c=>c.fit).length);
  assert.equal(r.panels[4].hp,0);
  assert.ok(r.panels[5].hp>0);
  assert.ok(s.parts.port<s.parts.starboard);
  assert.equal(r.open,r.panels.filter(p=>p.hp===0).length);
  assert.ok(s.flood>0&&r.flow>0);
  function leak(roll){
    const sample=structuredClone(s);
    Object.assign(sample,{roll,pitch:0,flood:.05,hit:0});
    rigFlood(sample);
    return sample.flood;
  }
  assert.ok(leak(.68)>leak(-.68),'the same holes should flood faster below the waterline');
});

// Read only public trajectory data to compare every tick cheaply. Full state
// comparisons at the endpoint also cover damage, held inputs and RNG state.
function pose(s){
  return [s.tick,s.level,s.x,s.y,s.z,s.heading,s.pitch,s.roll,s.speed,s.health,s.flood,s.dead,
    ...(s.rig?s.rig.masts.map(m=>m.area):[])];
}
test('review / each active vessel reproduces the last 20–21 seconds including controls and sea changes',()=>{
  for(const id of playable){
    const recorder=createRecorder(),s=createSim(id,4321,3),path=[pose(s)];
    for(let t=0;t<1537;t++){
      if(t===294)s.level=2;
      if(t===879)s.level=3;
      const lever=t%277<110?1:t%277<177?2:0;
      const turn=t%325<35?4:t%325>277?8:0;
      const sail=s.rig&&t%120===41?32<<(Math.floor(t/120)%3):0;
      const mask=lever|turn|sail|(t%420>387?16:0);
      recorder.before(s,mask);
      step(s,mask);
      path.push(pose(s));
    }
    assert.ok(!s.dead,id);
    const film=recorder.watch();
    assert.ok(film.start>0&&film.stop===s.tick);
    assert.ok(film.stop-film.start>=1200&&film.stop-film.start<=1260);
    for(let tick=film.start;tick<film.stop;tick++){
      assert.deepEqual(pose(film.s),path[tick],id+' at '+tick);
      assert.ok(film.advance());
    }
    assert.equal(film.advance(),false);
    assert.deepEqual(film.s,s);
  }
});

test('review / the terminal frame, submission and credentials survive repeated playback unchanged',()=>{
  const recorder=createRecorder();
  const run={state:ship(0),ticket:'isolated test fixture',inputs:[[0,0]],submitted:false};
  while(!run.state.dead&&run.state.tick<18000){
    recorder.before(run.state,0);
    step(run.state,0);
  }
  assert.ok(run.state.dead);
  run.submitted=true;
  const receipt=structuredClone(run);
  const first=recorder.watch(),second=recorder.watch();
  const opening=structuredClone(second.s);
  assert.notEqual(first.s.rig,run.state.rig);
  assert.notEqual(first.s.rig,second.s.rig);
  for(const film of [first,second]){
    assert.deepEqual(film.s,opening);
    assert.equal(film.stop,receipt.state.tick);
    for(let i=film.start;i<film.stop;i++)assert.ok(film.advance());
    assert.equal(film.advance(),false);
    assert.deepEqual(film.s,receipt.state);
    film.s.rig.masts[0].hp=-1;
    film.s.tick=0;
    assert.deepEqual(run,receipt);
    assert.deepEqual(recorder.watch().s,opening);
  }
});

test('review / monster levels, strikes and their locked landing points stay in sync',async()=>{
  const {setMonsterLevel}=await import('../src/sim.js');
  const recorder=createRecorder(),s=createSim('galleon',2,1);
  for(let i=0;i<834&&!s.dead;i++){
    if(i===2)setMonsterLevel(s,10);
    if(i===677)setMonsterLevel(s,0);
    if(i===704)setMonsterLevel(s,7);
    if(i===727)s.level=4;
    const mask=i<556?1:i<626?17:8;
    recorder.before(s,mask);step(s,mask);
  }
  assert.ok(s.strikes.some(a=>a.kind==='slam'));
  const film=recorder.watch();
  while(film.advance()){}
  assert.deepEqual(film.s,s);
});
