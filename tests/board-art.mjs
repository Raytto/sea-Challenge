import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createFleet} from '../src/fleet.js';
import {boardPose} from '../src/fleet/board-pose.js';
import {SHIPS} from '../src/sim.js';

const dt=1/60;
const at=(node,x=0,y=0,z=0)=>new T.Vector3(x,y,z).applyMatrix4(node.matrixWorld);
const equal=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b);

function board(id) {
  const scene=new T.Scene(),fleet=createFleet(scene),hull=fleet.mount(id);
  const s={id,t:1,x:0,y:0,z:0,pitch:0,roll:0,heading:0,speed:0,parts:{},
    stance:0,balance:1,lean:0,brace:0,stroke:-1,strokeSide:1,dead:false};
  const tick=(changes={},step=dt,water)=>{
    Object.assign(s,changes);
    fleet.update(s,step,water);scene.updateMatrixWorld();
  };
  tick();
  return {scene,fleet,hull,s,tick,driver:hull.getObjectByName('skipper')};
}

function chain(person) {
  for(const k of ['left ','right ']){
    const node=name=>person.getObjectByName(k+name);
    for(const [start,end,length] of [['upper arm','forearm',.354],['forearm','hand',.326],
      ['thigh','shin',.434],['shin','foot',.418]]){
      equal(node(start).scale.y,length);
      equal(at(node(start),0,1).distanceTo(at(node(end))),0);
    }
  }
}

for(const id of ['panel','surf']) {
  test(id+' / hands alternate, submerge outside the rail and pull in either direction',()=>{
    const {fleet,tick,driver}=board(id);
    const finger=side=>at(driver.getObjectByName(side<0?'left hand':'right hand'),0,-.009,-.156);
    for(const strokeSide of [-1,1])for(const paddleDir of [-1,1]) {
      const path=[];
      for(let i=0;i<=40;i++){
        tick({stroke:i/40,strokeSide,paddleDir});
        chain(driver);
        const hand=finger(strokeSide);
        if(i>=7&&i<=24){
          assert.ok(hand.y<-.024);
          assert.ok(hand.x*strokeSide>SHIPS[id].beam*.5);
          assert.ok(finger(-strokeSide).y>.063);
        }
        path.push(hand);
      }
      assert.ok((path[25].z-path[6].z)*paddleDir>(id==='surf'?.77:.46));
      assert.ok(path[35].y>.15,'recovery above water');
      equal(path[0].distanceTo(path.at(-1)),0);
    }
    fleet.clear();
  });

  test(id+' / a real breach ejects only board material, then the crew float intact',()=>{
    const {scene,fleet,hull,s,tick}=board(id);
    const atRail=id==='panel'?.649:.311;
    const hit={kind:'slam',tick:12,force:.98,part:'starboard',side:1,localX:atRail,localY:.041,localZ:0};
    const people=hull.children.filter(n=>n.userData.person);
    assert.equal(people.length,id==='panel'?2:1);
    const side=hull.children.find(n=>n.userData.part==='starboard');
    const ray=new T.Raycaster(new T.Vector3(atRail+.4,.041,0),new T.Vector3(-1,0,0));
    assert.ok(ray.intersectObject(side,true).length);
    tick({strike:hit});
    const cut=hull.userData.fracture;
    assert.ok(cut.removedTriangles>20&&cut.tears>0);
    assert.equal(cut.fragments,4);
    assert.equal(ray.intersectObject(side,true).length,0);
    const pieces=scene.children.filter(n=>n.name.startsWith('wreck · impact '));
    assert.equal(pieces.length,4);
    for(const piece of pieces) {
      assert.equal(piece.children[0].userData.fractureMaterial,id==='panel'?'wood':'foam');
      assert.equal(piece.children[0].material,side.children[0].material);
    }
    tick({balance:0,dead:true,stance:id==='surf'?1:0,roll:-.72,pitch:.46});
    assert.equal(hull.children.length,0);
    for(let i=0;i<145;i++)tick();
    for(const person of people) {
      assert.equal(person.parent.parent,scene);
      assert.equal(person.parent.children.length,1);
      chain(person);
      const head=at(person.getObjectByName('head'));
      assert.ok(head.y>.08&&head.y<.54);
      assert.ok(at(person.getObjectByName('left foot')).y<0);
    }
    const replay=fleet.mount(id);
    fleet.update({...s,balance:1,dead:false,_replayStart:true},0);
    assert.equal(replay.userData.fracture.fragments,0);
    assert.equal(scene.children.length,1);
    fleet.clear();assert.equal(scene.children.length,0);
  });
}

test('panel / short hair and kicking legs move independently of the two pinned palms',()=>{
  const {fleet,hull,tick,driver}=board('panel');
  const swimmer=hull.getObjectByName('swimmer');
  const lock=driver.getObjectByName('windswept fringe');
  const hands=['left hand','right hand'].map(name=>swimmer.getObjectByName(name));
  const first=hands.map(hand=>at(hand));
  const initial=lock.quaternion.clone(),ankle=at(swimmer.getObjectByName('left foot'));
  let distance=0;
  for(let i=0;i<24;i++){
    tick({t:1+i*dt,lean:Math.sin(i*.18),stroke:i/24});
    chain(swimmer);
    hands.forEach((hand,j)=>equal(at(hand).distanceTo(first[j]),0));
    const head=at(swimmer.getObjectByName('head'));
    assert.ok(head.y>.161&&head.x>.19&&head.z< -1.4);
    distance=Math.max(distance,ankle.distanceTo(at(swimmer.getObjectByName('left foot'))));
  }
  assert.ok(distance>.12);
  assert.ok(lock.quaternion.angleTo(initial)>.025);
  tick({balance:.03});
  assert.ok(at(hands[0]).z<first[0].z-.12);
  tick({balance:1,parts:{bow:0}});
  equal(at(hands[0]).z,-.852);
  fleet.clear();
});

test('panel / a throw loosens one palm first, clears the rail and lands on tick 62',()=>{
  for(const lossSide of [-1,1]){
    const solve=boardPose('swimmer');
    const sample=tick=>solve(Object.freeze({tick:240+tick,lostAt:240,lossSide,t:4+tick/60,balance:tick<0?1:.18}));
    const original=sample(-1).limbs.map(l=>l.wrist.clone());
    const early=sample(4);
    early.limbs.forEach((l,i)=>{
      const gap=l.wrist.distanceTo(original[i]);
      if(l.side===-lossSide)assert.ok(gap>.044);
      else equal(gap,0);
    });
    let prev;
    for(let tick=0;tick<=288;tick++){
      const p=sample(tick);
      if(prev)assert.ok(prev.distanceTo(p.hip)<.12);
      prev=p.hip.clone();
      if(tick===33){
        assert.ok(p.head.y>1.1&&p.hip.x*lossSide>.57);
        assert.ok(p.limbs.every(l=>l.ankle.y>.26&&l.wrist.y>1.25));
      }
      if(tick===62)assert.ok(p.impact>.7&&p.hip.x*lossSide>1.6);
      if(tick===74)assert.ok(p.head.y<0);
      if(tick===98)assert.ok(p.head.y>.12&&!p.impact);
      if(tick===240)assert.ok(p.hip.z>3&&p.hip.x*lossSide>3&&p.opacity<1);
      assert.equal(p.visible,tick<288);
    }
  }
});

test('panel / replayed companion settles on its own wave, stays whole and never launches twice',()=>{
  const {fleet,hull,tick,scene,s}=board('panel');
  const companion=hull.getObjectByName('swimmer'),splash=companion.getObjectByName('companion splash');
  const face=companion.getObjectByName('head').children.find(c=>c.isMesh);
  const {color,scFinish}=face.geometry.attributes;
  assert.ok(color.getX(0)>.94&&scFinish.getZ(0)>.28,'face remains legible at night');
  const sample=i=>({tick:90+i,t:(90+i)/60,lostAt:90,lossSide:1});
  const wave=(x,z)=>1.43+.27*Math.sin(.74*x+.38*z);
  tick({...sample(-1),heading:1.26,pitch:-.644,roll:.58,x:33,y:1.66,z:-27},dt,wave);
  assert.equal(companion.parent,hull);
  tick(sample(33),dt,wave);
  assert.equal(companion.parent,scene);
  assert.ok(!splash.visible);
  tick(sample(62),dt,wave);
  assert.ok(splash.visible);
  tick(sample(106),dt,wave);
  chain(companion);
  const hip=at(companion.getObjectByName('torso')),head=at(companion.getObjectByName('head'));
  equal(hip.y-wave(hip.x,hip.z),boardPose('swimmer')(s).hip.y);
  assert.ok(head.y>hip.y+.55);
  tick(sample(260),dt,wave);
  assert.ok(face.material.opacity>0&&face.material.opacity<1);
  tick(sample(288),dt,wave);
  assert.equal(scene.getObjectByName('swimmer'),undefined);
  assert.equal(scene.children.length,1);
  // A seek may start halfway through the drift, with no preceding frames.
  fleet.mount('panel');
  tick({...sample(106),_replayStart:true},0,wave);
  const replay=scene.getObjectByName('swimmer');
  equal(at(replay.getObjectByName('head')).distanceTo(head),0);
  tick({...sample(106),dead:true,_replayStart:false},dt,wave);
  chain(replay);
  assert.equal(replay.parent,scene);
  assert.ok(!scene.getObjectByName('wreck · swimmer'));
  fleet.clear();assert.equal(scene.children.length,0);
});

test('surf / planted palms, staggered landing, bent knees, rail pressure and a continuous leash',()=>{
  const {fleet,tick,driver}=board('surf');
  const get=name=>driver.getObjectByName(name);
  const cord=Array.from({length:8},(_,j)=>get('ankle leash '+j));
  for(let i=0;i<=100;i++){
    tick({stance:i/100});
    chain(driver);
    for(let j=1;j<cord.length;j++)equal(at(cord[j-1],0,1).distanceTo(at(cord[j])),0);
    equal(at(cord.at(-1),0,1).distanceTo(new T.Vector3(.074,.129,1.114)),0);
    if(i>=20&&i<=41)for(const k of ['left','right']) {
      const palm=at(get(k+' hand'),0,-.0425,0);
      equal(palm.y,.077,.001);
      assert.ok(Math.abs(palm.x)<.28);
    }
    if(i===65) {
      equal(at(get('right foot')).y,.157);
      assert.ok(at(get('left foot')).y>.254);
    }
  }
  const soles=()=>{
    for(const k of ['left','right']){
      const foot=get(k+' foot'),bounds=new T.Box3().setFromObject(foot,true);
      equal(bounds.min.y,k==='left'?.077:.087,.002);
      assert.ok(bounds.min.x>-.18&&bounds.max.x<.18);
    }
  };
  soles();
  assert.ok(at(get('right foot')).z-at(get('left foot')).z>.79);
  assert.ok(at(get('right hand')).x-at(get('left hand')).x>1.16);
  const standing=at(get('torso')).y;
  tick({brace:1});soles();
  assert.ok(at(get('torso')).y<standing-.16);
  tick({brace:0,lean:-1});soles();
  const left=at(get('head')).x;
  tick({lean:1});soles();
  assert.ok(at(get('head')).x>left+.45);
  tick({parts:{stern:0}});
  assert.ok(cord.every(link=>!link.visible));
  fleet.clear();
});

test('surf / no IK pole flips during a weak, leaning takeoff',()=>{
  const pose=boardPose('surf');
  for(const lean of [-.8,.8]) {
    let prev;
    for(let i=0;i<=100;i++){
      const s=Object.freeze({t:2,lean,stance:i/100,balance:.09,brace:.8});
      const {limbs}=pose(s);
      const joints=limbs.flatMap(l=>[l.elbow,l.wrist,l.knee,l.ankle]);
      if(prev)joints.forEach((v,j)=>assert.ok(v.distanceTo(prev[j])<.099));
      prev=joints.map(v=>v.clone());
    }
  }
});
