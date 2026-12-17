import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createFleet} from '../src/fleet.js';
import {SHIPS,createSim,step,water} from '../src/sim.js';

const dt=1/60;
const keys=['bow','port','starboard','stern','drive','rudder'];
const parts=()=>Object.fromEntries(keys.map(key=>[key,1]));
const base=()=>({x:0,y:0,z:0,t:0,heading:0,pitch:0,roll:0,speed:0,stroke:-1,strokeSide:1,steer:0,parts:parts(),dead:false});
const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
const world=(node,x=0,y=0,z=0)=>new T.Vector3(x,y,z).applyMatrix4(node.matrixWorld);

for(const id of Object.keys(SHIPS)) {
  test(id+' / hull, pose, geometry budgets and shader',()=>{
    const scene=new T.Scene(), fleet=createFleet(scene), hull=fleet.mount(id);
    assert.equal(hull.parent,scene);
    assert.deepEqual(new Set(hull.children.map(n=>n.userData.part)),new Set(['core',...keys]));
    const bounds=new T.Box3(), s=base();
    fleet.update(s,dt);
    scene.updateMatrixWorld();
    let draws=0,triangles=0;
    hull.traverseVisible(n=>{
      if(n.isMesh||n.isSprite) draws++;
      if(!n.isMesh) return;
      const g=n.geometry;
      let part=n.parent;
      while(part.parent!==hull) part=part.parent;
      if(part.name!=='skipper'&&!part.name.includes('paddle')) bounds.expandByObject(n);
      triangles+=g.index.count/3;
      for(const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite),n.name);
      assert.ok(g.index.array.every(i=>i<g.attributes.position.count));
      assert.equal(g.attributes.position.count,g.attributes.scFinish.count);
      const shader={...T.ShaderLib.standard,uniforms:{}};
      n.material.onBeforeCompile(shader);
      assert.match(shader.fragmentShader,/roughnessFactor = vScFinish/);
      assert.match(shader.fragmentShader,/totalEmissiveRadiance \+= diffuseColor/);
      assert.ok(shader.uniforms.scVoltage.value.isVector2);
    });
    assert.ok(draws>5&&draws<80);
    assert.ok(triangles>5000&&triangles<100000);
    const size=bounds.getSize(new T.Vector3());
    close(size.z,SHIPS[id].length,.11);
    close(size.x,SHIPS[id].beam,.101);
    s.heading=Math.PI/2; s.x=17; s.z=82; s.pitch=.49; s.roll=-.2;
    fleet.update(s,dt);
    scene.updateMatrixWorld();
    const nose=world(hull,0,0,-1);
    close(nose.x,s.x+Math.cos(s.pitch));
    close(nose.y,s.y+Math.sin(s.pitch));
    close(nose.z,s.z);
    fleet.clear();
    assert.equal(scene.children.length,0);
  });

  test(id+' / separate break faces, world transforms, buoyancy, cleanup',()=>{
    const scene=new T.Scene(), fleet=createFleet(scene), hull=fleet.mount(id);
    const s={...base(),x:361.62,z:-124.4,pitch:.212,roll:.318,heading:.866,speed:5};
    fleet.update(s,dt);
    scene.updateMatrixWorld();
    const pieces=hull.children.slice();
    const seen=new Set(),released=new Set();
    function record(obj){
      if(!obj||seen.has(obj))return;
      seen.add(obj);
      obj.addEventListener('dispose',()=>{
        assert.ok(!released.has(obj),'duplicate disposal');
        released.add(obj);
      });
    }
    scene.traverse(n=>{
      if(n.isMesh) record(n.geometry);
      if(n.material){record(n.material);record(n.material.map);}
    });
    for(const key of keys) {
      const victims=pieces.filter(n=>n.userData.part===key);
      const matrices=victims.map(n=>n.matrixWorld.clone());
      s.parts[key]=0;
      fleet.update(s,dt);
      scene.updateMatrixWorld();
      victims.forEach((n,i)=>{
        assert.notEqual(n.parent,hull);
        assert.equal(n.parent.parent,scene);
        n.matrixWorld.elements.forEach((v,j)=>close(v,matrices[i].elements[j]));
      });
      if(key==='stern') {
        assert.ok(hull.getObjectByName('engine bearers').visible);
        assert.ok(hull.getObjectByName('fractured stern').visible);
        assert.ok(hull.children.some(n=>n.userData.part==='drive'));
      }
      const count=scene.children.length;
      fleet.update(s,dt);
      assert.equal(scene.children.length,count,'same break must never spawn twice');
    }
    assert.ok(hull.children.length>0&&hull.children.every(n=>n.userData.part==='core'));
    s.dead=true;
    fleet.update(s,dt);
    assert.equal(hull.children.length,0);
    const flake=scene.getObjectByName('splinters');
    assert.ok(flake?.isInstancedMesh);
    record(flake);record(flake.material);record(flake.geometry);
    const surface=(x,z)=>.22*Math.sin(x*.6+z*.27);
    for(let i=0;i<337;i++) fleet.update(s,dt,surface);
    scene.updateMatrixWorld();
    const wreck=scene.children.filter(n=>n.name.startsWith('wreck'));
    assert.equal(wreck.length,pieces.length);
    assert.ok(wreck.filter(n=>n.position.y<-2).length>=wreck.length/2,'large pieces settle below the surface');
    for(const n of wreck) assert.ok(n.matrixWorld.elements.every(Number.isFinite));
    assert.equal(flake.count,0);
    fleet.mount(id);
    assert.equal(scene.children.length,1,'retry clears the wreck');
    assert.equal(released.size,seen.size,'all tracked GPU objects released');
    fleet.clear(); fleet.clear();
    assert.equal(scene.children.length,0);
  });
}

test('paddle / alternating grips, elbow constraints, blade entry, forward and reverse',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('kayak');
  const s=base();
  for(const side of [-1,1]) for(const dir of [-1,1]) {
    s.strokeSide=side;s.paddleDir=dir;
    const shaft=h.getObjectByName(side>0?'starboard paddle':'port paddle');
    const path=[];
    for(let i=0;i<=50;i++) {
      s.stroke=i/50;
      fleet.update(s,dt);scene.updateMatrixWorld();
      for(const sign of [-1,1]) {
        const label=sign>0?'right':'left';
        const upper=h.getObjectByName(label+' upper arm'), fore=h.getObjectByName(label+' forearm');
        close(world(upper,0,1).distanceTo(world(fore)),0);
        close(world(fore,0,1).distanceTo(world(shaft,sign*.359)),0);
        close(upper.scale.y,.302,.002);
        close(fore.scale.y,.326,.002);
      }
      path.push(world(shaft,side*1.14));
    }
    assert.ok(path[0].y>.45 && path[50].y>.45);
    assert.ok(Math.min(...path.map(v=>v.y))<-.061);
    assert.ok((path[32].z-path[10].z)*dir>.47);
  }
  s.parts.drive=0;
  fleet.update(s,dt);
  assert.ok(!h.getObjectByName('port paddle')&&!h.getObjectByName('starboard paddle'));
  assert.ok(h.getObjectByName('skipper'));
  fleet.clear();
});

test('steering, sail trim, screw response and damage affect the associated hardware',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene);
  const s={...base(),throttle:.91,steer:.72,sailAngle:-.83};
  const speed=fleet.mount('speed');
  fleet.update(s,dt);
  assert.ok(speed.getObjectByName('wheel').rotation.z<0);
  assert.ok(speed.getObjectByName('trim').rotation.y<0);
  assert.ok(Math.abs(speed.getObjectByName('screw').rotation.z)>.2);
  const sail=fleet.mount('sail');
  fleet.update(s,dt);
  close(sail.getObjectByName('boom').rotation.y,-.83);
  assert.ok(sail.getObjectByName('jib').quaternion.angleTo(new T.Quaternion())>.4);
  s.parts.drive=0;fleet.update(s,dt);
  assert.equal(sail.getObjectByName('boom'),undefined);
  assert.equal(sail.getObjectByName('jib'),undefined);
  assert.ok(sail.getObjectByName('tiller'));
  fleet.clear();
});

test('integrated physics / rendering never changes replay input or results',()=>{
  const scene=new T.Scene(), fleet=createFleet(scene);
  for(const id of Object.keys(SHIPS)){
    const s=createSim(id,153792,10), shadow=createSim(id,153792,10);
    const hull=fleet.mount(id);
    for(let frame=0;frame<1200&&!s.dead;frame++){
      const mask=frame%180<45?5:1;
      step(s,mask);step(shadow,mask);
      fleet.update(s,dt,(x,z)=>water(s,x,z));
    }
    assert.deepEqual(s,shadow);
    assert.equal(hull.position.y,s.y);
    scene.updateMatrixWorld();
    scene.traverse(n=>assert.ok(n.matrixWorld.elements.every(Number.isFinite)));
  }
  fleet.clear();
});
