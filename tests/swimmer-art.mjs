import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createFleet} from '../src/fleet.js';
import {swimmerPose} from '../src/fleet/swimmer-pose.js';

const equal=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b);
const at=(node,x=0,y=0,z=0)=>new T.Vector3(x,y,z).applyMatrix4(node.matrixWorld);
const state={id:'swim',t:1,stroke:0,lean:0,balance:1,stance:0,brace:0,speed:1,
  x:0,y:0,z:0,pitch:0,roll:0,heading:0,dead:false,parts:{}};

function joints(racer){
  for(const side of ['left ','right ']){
    for(const [start,end,length] of [['upper arm','forearm',.364],['forearm','hand',.325],
      ['thigh','shin',.464],['shin','foot',.443]]){
      const a=racer.getObjectByName(side+start),b=racer.getObjectByName(side+end);
      equal(a.scale.y,length);
      equal(at(a,0,1).distanceTo(at(b)),0);
    }
  }
}

test('swim / one articulated figure, metre scale, finish attributes and resource release',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),model=fleet.mount('swim');
  assert.equal(model.children.length,1);
  const racer=model.children[0];
  assert.ok(racer.userData.person);
  fleet.update(state,1/60);scene.updateMatrixWorld();
  const size=new T.Box3(),assets=new Set();
  let meshes=0,triangles=0;
  racer.traverse(node=>{
    if(!node.isMesh)return;
    const g=node.geometry;
    meshes++;triangles+=g.index.count/3;
    assert.equal(g.attributes.position.count,g.attributes.scFinish.count);
    for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite));
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
    const shader={...T.ShaderLib.standard,uniforms:{}};
    node.material.onBeforeCompile(shader);
    assert.match(shader.fragmentShader,/roughnessFactor = vScFinish/);
    if(!/arm|hand|kick|exhalation/.test(node.parent.name))size.expandByObject(node,true);
    for(const item of [g,node.material]){
      assets.add(item);
      item.addEventListener('dispose',()=>assert.ok(assets.delete(item)));
    }
  });
  assert.ok(meshes<26&&triangles>1900&&triangles<8000);
  equal(size.max.z-size.min.z,1.98,.06); // fingertips extend beyond the crown
  const left=at(racer.getObjectByName('left upper arm')),right=at(racer.getObjectByName('right upper arm'));
  equal(left.distanceTo(right)+.164,.62,.012);
  joints(racer);
  fleet.clear();fleet.clear();
  assert.equal(assets.size,0);
  assert.equal(scene.children.length,0);
});

test('swim / alternating catches, high elbows, six-beat kick and a seamless stroke loop',()=>{
  const solve=swimmerPose();
  const frames=[];
  for(let i=0;i<=120;i++){
    const p=solve(Object.freeze({...state,stroke:i/120}));
    frames.push(p.limbs.map(l=>({
      wrist:l.wrist.clone(),elbow:l.elbow.clone(),ankle:l.ankle.clone(),
      finger:new T.Vector3(0,0,-.18).applyQuaternion(l.handQ).add(l.wrist)
    })));
  }
  for(let side=0;side<2;side++){
    const frame=i=>frames[(i+60*side)%120][side];
    assert.ok(frame(10).finger.z< -1.35&&frame(10).finger.y<0);
    assert.ok(frame(29).wrist.y<-.42&&frame(29).elbow.y>frame(29).wrist.y+.21);
    assert.ok(frame(60).wrist.z>0,'a full push past the hip');
    assert.ok(frame(90).elbow.y>.3&&frame(90).finger.y>0);
    let kicks=0;
    for(let i=1;i<=120;i++){
      const a=frames[i-1][side],b=frames[i][side];
      if(a.ankle.y<0&&b.ankle.y>=0)kicks++;
      for(const joint of ['wrist','ankle','elbow'])assert.ok(a[joint].distanceTo(b[joint])<.072);
    }
    assert.equal(kicks,3);
    for(const k of ['elbow','finger','ankle'])equal(frames[0][side][k].distanceTo(frames[120][side][k]),0);
  }
});

test('swim / breathing rolls the face above the water, fatigue lowers recovery and dives streamline',()=>{
  const solve=swimmerPose();
  for(const lean of [-1,1]){
    const s={...state,lean,stroke:lean>0?.17:.67};
    const p=solve(s),arm=lean>0?1:0;
    assert.ok(p.breath>.9);
    assert.ok(new T.Vector3(0,0,-1).applyQuaternion(p.headQ).x*lean>.8);
    const mouth=new T.Vector3(0,-.081,-.11).applyQuaternion(p.headQ).add(p.head);
    assert.ok(mouth.y>.032);
    const high=p.limbs[arm].elbow.y;
    assert.ok(solve({...s,balance:.03}).limbs[arm].elbow.y<high-.16);
    const dive=solve({...s,stance:1,brace:1});
    equal(dive.breath,0);
    assert.ok(dive.limbs.every(l=>l.wrist.z< -1.11&&l.wrist.y<0));
    assert.ok(dive.limbs[0].wrist.distanceTo(dive.limbs[1].wrist)<.35);
  }
});

test('swim / hostile hits never cut the person and the whole figure descends under gravity',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),model=fleet.mount('swim'),racer=model.children[0];
  const s={...state,x:41,z:-25,heading:1.12,pitch:.63,roll:-.87,y:-1.3,stance:1,stroke:.32,
    parts:{bow:0,stern:0,drive:0,port:0,starboard:0,rudder:0},
    strike:{part:'core',kind:'slam',tick:71,side:1,localX:0,localY:0,localZ:0,force:1}};
  const children=racer.children.slice();
  let last=s.y;
  for(const elapsed of [0,.24,.65,1.52,2.9,4.8]){
    const snapshot=Object.freeze({...s,dead:elapsed>0,_aftermath:elapsed});
    fleet.update(snapshot,1/60);scene.updateMatrixWorld();
    assert.equal(racer.parent,model);
    assert.ok(children.every(node=>node.parent===racer));
    assert.equal(scene.children.length,1);
    assert.equal(model.userData.fracture,undefined);
    const center=at(racer);
    equal(center.x,s.x);equal(center.z,s.z);
    if(elapsed)assert.ok(center.y<last);
    last=center.y;
    joints(racer);
  }
  assert.ok(last<s.y-4);
  assert.equal(fleet.mount('swim').children.length,1);
  fleet.clear();
});
