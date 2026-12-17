import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createSim,advanceWaves,water,SHIPS} from '../src/sim.js';
import {swimmerPose} from '../src/fleet/swimmer-pose.js';
import {previewPose,boardLens,orbitLens} from '../src/scene.js';
import {createOcean,lensWater,swimDepth} from '../src/ocean.js';

import {silhouette} from '../src/cthulhu.js';
import {playable} from '../src/catalog.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);

test('a downward drag preserves the orbit radius and reaches -75 degrees without a pole flip',()=>{
  for(const [away,rise] of [[2.28,.35],[8.31,.59],[26.53,2.55],[38,13.5]]){
    const home=orbitLens(away,rise,0);
    assert.equal(home.away,away);assert.equal(home.rise,rise);
    let previous=home;
    for(let px=1;px<=650;px++){
      const p=orbitLens(away,rise,-px*.0035);
      near(Math.hypot(p.away,p.rise),Math.hypot(away,rise));
      assert.ok(p.away>0&&previous.pitch>=p.pitch&&previous.pitch-p.pitch<.00351);
      previous=p;
    }
    near(previous.pitch,-75*Math.PI/180);
  }
});

test('the lens passes smoothly through a crest or trough without moving the eye or simulation',()=>{
  for(const id of ['panel','surf','speed','galleon','swim']){
    const s=createSim(id,313,10),eye=new T.Vector3(0,0,SHIPS[id].length);
    for(const offset of [-35,0,35]){
      s.y=offset;
      const before=structuredClone(s);
      for(const gap of [2.4,.1,.01,0,-.01,-.1,-2.4]){
        eye.y=offset+gap;
        const v=lensWater(s,eye);
        near(eye.y,offset+gap);
        near(v.eyeWaterDiff+v.waterY,eye.y);
        if(Math.abs(gap)<.15)near(v.eyeWaterDiff,gap);
        if(gap<0)assert.ok(v.dive>0);
        else near(v.dive,0);
      }
      assert.deepEqual(s,before);
    }
  }
});

test('the free swimmer and both arms fit the picker and driving lenses at every stroke phase',()=>{
  const solve=swimmerPose();
  for(const preview of [true,false])for(const aspect of [.46,.77,1.33,16/9,2.35]){
    const w=preview&&aspect>.8?.6:1,h=preview&&aspect<=.8?.52:1;
    const l=boardLens('swim',SHIPS.swim.length,aspect,preview,false,false,w,h);
    const camera=new T.PerspectiveCamera(l.fov,aspect,.065,9500);
    camera.setViewOffset(aspect*1000,1000,l.shift*aspect*1000,0,aspect*1000,1000);
    camera.position.set(-Math.sin(l.bearing)*l.away,l.lift,Math.cos(l.bearing)*l.away);
    camera.lookAt(0,l.aim,0);camera.updateMatrixWorld();
    if(!preview){
      const horizon=new T.Vector3(0,0,-2000).project(camera);
      assert.ok(.5-.5*horizon.y>.35&&.5-.5*horizon.y<.45&&Math.abs(horizon.x)<1);
    }
    for(let i=0;i<48;i++){
      const stroke=(i%24)/24;
      const p=solve({t:i/24,stroke,lean:Math.cos(2*Math.PI*stroke-1.11),balance:1,stance:i<24?0:1});
      for(const joint of [p.head,p.hip,...p.limbs.flatMap(a=>[a.wrist,a.elbow,a.knee,a.ankle])]){
        const screen=joint.clone().project(camera);
        assert.ok(Math.abs(screen.x)<w&&Math.abs(screen.y)<h);
      }
    }
  }
});

test('the same ocean samples the visible clock, enables particles only underwater and restores opaque rendering',()=>{
  const scene=new T.Scene(),s=createSim('swim',9,1),camera=new T.PerspectiveCamera();
  const ocean=createOcean(scene,new T.Texture(),s,true,{});
  const sea=scene.children.find(o=>o.isMesh&&o.material.uniforms.corridor&&o.renderOrder===0);
  const particles=scene.getObjectByName('suspended plankton');
  const u=sea.material.uniforms;
  const update=()=>{
    const view=lensWater(s,camera.position);
    ocean(s,SHIPS[s.id],camera,13,0,new T.Vector3(),view.dive,0,0,false,view);
    near(u.port.value.x,view.eyeWaterDiff);
    return view;
  };
  const surface=s.y;
  advanceWaves(s,2.425);
  camera.position.set(0,s.y+.73,2.2);
  assert.equal(update().dive,0);
  assert.equal(particles.visible,false);
  assert.equal(s.tick,0);near(u.uSeaClock.value[0],2.425);near(u.clockT.value,13);
  s.stance=1;s.y=surface-swimDepth(s);
  camera.position.y=s.y+.73;
  const under=update();
  near(under.level,surface);
  assert.ok(under.dive>.5&&particles.visible);
  near(u.shape.value.z,0);
  assert.equal(sea.material.side,T.DoubleSide);
  s.id='speed';s.y=surface;camera.position.set(0,s.y+2.1,8);
  update();assert.ok(!particles.visible&&!sea.material.transparent);
  camera.position.y=surface;
  near(update().eyeWaterDiff,0);
  assert.ok(sea.material.transparent);
});

test('dock elevation reaches within half a degree of both poles without cutting through the hull',()=>{
  for(const id of playable){
    const l=SHIPS[id].length;
    const r=Math.hypot(l*1.55,l*.23);
    for(const sign of [-1,1]){
      const p=orbitLens(l*1.55,l*.23,sign*12,{},true);
      near(Math.hypot(p.away,p.rise),r);
      assert.ok(p.away>0&&sign*p.pitch>89.5*Math.PI/180);
      if(sign<0){
        const s=createSim(id,3018,2);
        previewPose(s,3.77);
        const lens=lensWater(s,{x:0,y:s.y+.24*l+p.rise,z:p.away});
        assert.ok(lens.dive>.9,id);
      }
    }
  }
});

test('a crest lifts the bow then stern of every preview using real water stations, with no voyage side effects',()=>{
  for(const id of playable){
    const h=SHIPS[id],s=createSim(id,3018,2);
    const before=structuredClone(s.parts);
    for(const dt of [3.7244,.9744]){
      previewPose(s,dt);
      const bow=water(s,0,-h.length*.405),stern=water(s,0,h.length*.405);
      const port=water(s,-h.beam*.42,0),starboard=water(s,h.beam*.42,0);
      near(s.pitch,Math.atan((bow-stern)/(.81*h.length)));
      near(s.roll,Math.atan((starboard-port)*Math.cos(s.pitch)/(.84*h.beam)));
      assert.ok(dt>1?s.pitch>.09:s.pitch<-.05,id);
      near(s.y,.54*water(s,0,0)+.12*(bow+stern)+.11*(port+starboard));
      assert.equal(s.tick,0);assert.equal(s.t,0);assert.equal(s.health,1);
      assert.deepEqual(s.parts,before);
    }
  }
});

test('the creature keeps its height and eye level in metres as a boat approaches',()=>{
  const p=silhouette(1440);
  near(p.scale,1440*1.37);near(p.eye,1440*.355);
  const eyes=[2130,1325,950,770].map(d=>Math.atan2(p.eye,d-p.depth*.286));
  for(let i=1;i<eyes.length;i++)assert.ok(eyes[i]>eyes[i-1]);
  assert.ok(eyes.at(-1)>Math.PI/4);
});
