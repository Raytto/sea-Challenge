import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createFleet} from '../src/fleet.js';
import {isBoard} from '../src/catalog.js';
import {SHIPS,createSim,step,setMonsterLevel,water} from '../src/sim.js';

const dt=1/60;
const keys=['bow','port','starboard','stern','drive','rudder'];
const parts=()=>Object.fromEntries(keys.map(key=>[key,1]));
const base=()=>({x:0,y:0,z:0,t:0,heading:0,pitch:0,roll:0,speed:0,stroke:-1,strokeSide:1,steer:0,parts:parts(),dead:false});
const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
const world=(node,x=0,y=0,z=0)=>new T.Vector3(x,y,z).applyMatrix4(node.matrixWorld);

// The man-of-war uses separately simulated masts, cannon and gunports.
// The free swimmer is a single articulated person with no breakable hull.
for(const id of Object.keys(SHIPS).filter(k=>k!=='galleon'&&k!=='swim')) {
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
      if(!part.userData.person&&part.name!=='skipper'&&!part.name.includes('paddle')) bounds.expandByObject(n);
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
      if(key==='port'||key==='starboard') {
        const edge=hull.getObjectByName(key+(isBoard(id)?' broken core':' exposed frames'));
        assert.ok(edge.visible&&edge.children[0].geometry.index.count>400);
      }
      if(key==='stern') {
        if(isBoard(id))assert.ok(hull.getObjectByName('stern broken core').visible);
        else {
          assert.ok(hull.getObjectByName('engine bearers').visible);
          assert.ok(hull.getObjectByName('fractured stern').visible);
        }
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
    assert.equal(scene.children.filter(n=>n.name.startsWith('wreck')).length,pieces.length);
    const flake=scene.getObjectByName('splinters');
    assert.ok(flake?.isInstancedMesh);
    record(flake);record(flake.material);record(flake.geometry);
    const surface=(x,z)=>.22*Math.sin(x*.6+z*.27);
    for(let i=0;i<337;i++) fleet.update(s,dt,surface);
    scene.updateMatrixWorld();
    const wreck=scene.children.filter(n=>n.name.startsWith('wreck'));
    const remaining=pieces.filter(n=>n.userData.fractureMaterial!=='glass');
    assert.equal(wreck.length,remaining.length,'all but the quick-sinking glass panes remain');
    if(isBoard(id)) {
      for(const {position:p} of wreck)assert.ok(Math.abs(p.y-surface(p.x,p.z))<.54,'foam, wood and swimmers stay afloat');
    } else assert.ok(wreck.filter(n=>n.position.y<-2).length>=wreck.length/2,'large pieces settle below the surface');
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

const salon=()=>({table:1,bench:1,seats:1,arch:1,glass:1,roof:1,side:1,listSide:1,
  flow:0,water:0,glassSide:1,knocked:false});
function age(fleet,s,n,sea=()=>0) {
  for(let i=0;i<n;i++){
    s.t+=dt;fleet.update(s,dt,sea);
  }
}

test('yacht / hinged table, individual chairs, breaking glass and a real opening',()=>{
  const scene=new T.Scene(), fleet=createFleet(scene),h=fleet.mount('yacht');
  const s={...base(),cabin:salon()};
  const table=h.getObjectByName('cockpit table');
  const chair=h.getObjectByName('port folding chair');
  const sofa=h.getObjectByName('aft settee frame');
  const cushions=h.children.filter(n=>n.name.startsWith('aft cushion'));
  s.cabin.table=0;
  age(fleet,s,12);
  assert.equal(table.parent,h);
  assert.ok(table.userData.torn&&Math.abs(table.rotation.z)>.08,'table is still hinged');
  age(fleet,s,14);
  assert.notEqual(table.parent,h);
  assert.equal(chair.parent,h,'chair releases after tabletop');
  assert.equal(sofa.parent,h);
  age(fleet,s,21);
  assert.notEqual(chair.parent,h);
  s.cabin.bench=0;
  age(fleet,s,55);
  assert.equal(cushions.length,2);
  assert.ok(cushions.every(n=>n.parent!==h));
  assert.notEqual(cushions[0].parent,cushions[1].parent);
  assert.notEqual(sofa.parent,h);
  s.cabin.glass=.26;
  age(fleet,s,1);
  assert.ok(h.getObjectByName('starboard window crack').visible);
  assert.ok(!h.getObjectByName('port window crack').visible);
  s.cabin.glass=0;
  age(fleet,s,28);
  assert.ok(h.getObjectByName('starboard window torn edges').visible);
  assert.ok(h.getObjectByName('patio doors torn edges').visible);
  assert.equal(h.getObjectByName('starboard window shard 0'),undefined);
  assert.ok(h.getObjectByName('port window shard 0'));
  assert.ok(h.getObjectByName('flybridge'));
  assert.ok(scene.getObjectByName('splinters').count>16);
  const buoyant=cushions[0].parent;
  age(fleet,s,190);
  assert.ok(buoyant.position.y>-.5,'loose foam still floats');
  assert.ok(sofa.parent.position.y<-1.1,'waterlogged frame sinks');
  fleet.clear();assert.equal(scene.children.length,0);
});

test('yacht / volume-clipped water stays horizontal at 0, 90 and 116 degrees, including inverted heel',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('yacht');
  const s={...base(),cabin:{...salon(),glass:0,water:.37},_replayStart:true};
  const flood=h.getObjectByName('flooded salon and aft well');
  for(const roll of [0,.28,Math.PI/2,-Math.PI/2,116*Math.PI/180,-2.03,Math.PI]){
    s.roll=roll;
    for(const pitch of [0,-.23,.62]) {
      s.pitch=pitch;
      fleet.update(s,dt);
      scene.updateMatrixWorld();
      assert.ok(flood.visible);
      const g=flood.geometry,n=g.drawRange.count;
      assert.ok(n>144&&n<=g.attributes.position.count);
      const ys=[];
      for(let i=0;i<n;i++){
        const p=new T.Vector3().fromBufferAttribute(g.attributes.position,i);
        assert.ok(p.toArray().every(Number.isFinite));
        if(p.z<3.909&&g.attributes.color.getY(i)>.29)ys.push(p.applyMatrix4(flood.matrixWorld).y);
      }
      assert.ok(ys.length>32);
      assert.ok(Math.max(...ys)-Math.min(...ys)<.39,'interior water aligns to gravity');
    }
  }
  const count=flood.geometry.drawRange.count;
  s.cabin.flow=.132;fleet.update(s,dt);
  assert.ok(flood.geometry.drawRange.count>count+240,'water enters the opening');
  s.cabin.water=0;s.cabin.flow=0;fleet.update(s,dt);
  assert.equal(flood.visible,false);
  fleet.clear();
});

test('yacht / flybridge, deck seats and radar have no unsupported parts after a roof tear',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('yacht');
  const s={...base(),cabin:salon()};
  const driver=h.getObjectByName('skipper');
  const console=h.getObjectByName('helm');
  fleet.update(s,dt);
  assert.equal(driver.userData.station,'flybridge');
  s.cabin.roof=0;
  age(fleet,s,69);
  assert.equal(driver.parent,h);
  assert.equal(driver.userData.station,'salon');
  close(driver.position.y,-1.889);
  assert.deepEqual(console.position.toArray(),driver.position.toArray());
  assert.ok(h.getObjectByName('broken roof girders').visible);
  assert.ok(h.children.every(n=>!['roof','arch','seats'].includes(n.userData.cabin)));
  assert.ok(scene.getObjectByName('wreck · flybridge'));
  assert.ok(scene.getObjectByName('wreck · radar arch'));
  fleet.clear();
});

test('replay start / previous destruction is absent and never emits a second burst',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('yacht');
  const s={...base(),_replayStart:true,cabin:{...salon(),glass:0,table:0,roof:0,water:.42}};
  s.parts.port=0;s.parts.drive=0;
  fleet.update(s,dt);
  assert.equal(scene.children.length,1);
  assert.equal(h.getObjectByName('flybridge'),undefined);
  assert.equal(h.getObjectByName('cockpit table'),undefined);
  assert.equal(h.getObjectByName('starboard window shard 0'),undefined);
  assert.ok(h.getObjectByName('port window shard 0'));
  assert.ok(!h.children.some(n=>n.userData.part==='drive'||n.userData.part==='port'));
  assert.ok(h.getObjectByName('engine bearers'));
  assert.ok(h.getObjectByName('skipper'));
  age(fleet,s,70);
  assert.equal(scene.children.length,1);
  s.cabin.bench=0;age(fleet,s,68);
  assert.ok(scene.getObjectByName('wreck · aft settee frame'));
  assert.ok(!scene.getObjectByName('wreck · cockpit table'));
  fleet.clear();
});

test('sail / progressive reefing folds the main to the boom and furls the jib onto the forestay',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('sail');
  const s={...base(),sailTrim:1,sailAngle:.67};
  const boom=h.getObjectByName('boom'),jib=h.getObjectByName('furled jib').children[0];
  const main=h.getObjectByName('reefed main').children[0];
  const original=main.geometry.attributes.position.array.slice();
  const oldSpar=boom.children.find(n=>n.isMesh).geometry.attributes.position.array.slice();
  let previous=Infinity;
  for(const trim of [1,.75,.5,.27,.001,0]){
    s.sailTrim=s.throttle=trim;
    fleet.update(s,dt);
    main.geometry.computeBoundingBox();
    const height=main.geometry.boundingBox.max.y;
    assert.ok(height<=previous+.005);
    previous=height;
    assert.ok(main.geometry.attributes.normal.array.every(Number.isFinite));
  }
  assert.ok(previous<.48);
  assert.deepEqual(boom.children.find(n=>n.isMesh).geometry.attributes.position.array,oldSpar);
  const a=jib.geometry.attributes.position;
  for(let i=0;i<a.count;i++) assert.ok(Math.abs(a.getZ(i)-a.getY(i)*3.23/8.477)<.05);
  s.sailTrim=1;
  fleet.update(s,dt);
  assert.deepEqual(main.geometry.attributes.position.array,original);
  fleet.clear();
});

test('yacht / real simulation, six damage events, list beyond 90°, diverging recovery outcomes',()=>{
  for(const rescue of [false,true]){
    const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('yacht');
    const s=createSim('yacht',2,10),expected=createSim('yacht',2,10);
    let rolled=false,wet=false;
    while(!s.dead&&s.tick<810){
      const mask=s.tick<200?9:!rescue||s.tick<280?0:s.tick<370?20:1;
      step(s,mask);step(expected,mask);
      fleet.update(s,dt,(x,z)=>water(s,x,z));
      if(Math.abs(s.roll)>Math.PI/2)rolled=true;
      if(h.getObjectByName('flooded salon and aft well')?.visible)wet=true;
    }
    assert.ok(rolled&&wet);
    assert.deepEqual(s,expected);
    if(rescue) {
      assert.ok(!s.dead&&s.cabin.recovered>=1);
    } else {
      assert.ok(s.dead&&s.cabin.breaks.length===6);
      assert.ok(s.cabin.water>.5);
    }
    fleet.clear();assert.equal(scene.children.length,0);
  }
});

test('galleon / three independent spars, six port doors, six guns, six sailors and a helmsman',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('galleon');
  const s=createSim('galleon',5,7);
  fleet.update({...s,pitch:0,roll:0,heading:0},dt);
  scene.updateMatrixWorld();
  let draws=0,triangles=0;
  const bounds=new T.Box3();
  h.traverseVisible(n=>{
    if(n.isMesh||n.isSprite) draws++;
    if(!n.isMesh)return;
    triangles+=n.geometry.index.count/3;
    for(const a of Object.values(n.geometry.attributes))assert.ok(a.array.every(Number.isFinite),n.name);
    let part=n.parent;
    while(part.parent!==h)part=part.parent;
    if(!part.name.startsWith('mast '))bounds.expandByObject(n);
  });
  assert.ok(draws<80&&triangles<100000&&triangles>35000);
  const size=bounds.getSize(new T.Vector3());
  close(size.z,SHIPS.galleon.length,.33);close(size.x,SHIPS.galleon.beam,.39);
  assert.ok(h.getObjectByName('skipper'));
  for(let i=0;i<6;i++){
    assert.ok(h.getObjectByName('crew '+i));
    assert.ok(h.getObjectByName('carriage '+i));
    assert.ok(h.getObjectByName('panel '+i));
  }
  for(let i=0;i<3;i++){
    const shaft=h.getObjectByName('mast pivot '+i);
    close(shaft.position.z,s.rig.masts[i].z);
    assert.ok(h.getObjectByName('reefable canvas '+i));
  }
  fleet.clear();assert.equal(scene.children.length,0);
});

test('galleon / physical gun tackle failure, crew knockdown, opening, spar hinge, buoyancy and sink',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('galleon');
  // A sustained run with both released spars and a steep wave after separation.
  const s=createSim('galleon',71,9), fixed=createSim('galleon',71,9);
  const sea=(x,z)=>water(s,x,z);
  const mast=h.getObjectByName('mast 0'), middle=h.getObjectByName('mast 1');
  const pivot=h.getObjectByName('mast pivot 0'), gun=h.getObjectByName('gun 5');
  const carriage=h.getObjectByName('carriage 5'), plank=h.getObjectByName('panel 4');
  const sailor=h.getObjectByName('sailor 5');
  let hinged=false,crossed=false,board=false,fallen=false,previous=0,count=0;
  let releasedAt=null,firstY=Infinity,lastY=-Infinity;
  for(let tick=1;tick<=895;tick++) {
    step(s,0);step(fixed,0);fleet.update(s,dt,sea);scene.updateMatrixWorld();
    assert.equal(s.dead,false,'the ship must survive to observe the debris');
    const rig=s.rig,m=rig.masts[0],g=rig.guns[5];
    if(g.loose&&!g.out){
      close(carriage.position.x,g.x);
      if(carriage.position.x<-.83)crossed=true;
    }
    if(rig.crew[5].down>.95&&Math.abs(sailor.rotation.z)>1.47)fallen=true;
    if(!rig.panels[4].hp){
      assert.notEqual(plank.parent,h);
      assert.equal(h.getObjectByName('panel 5').parent,h);
      board=true;
    }
    if(g.out&&releasedAt===null){
      assert.notEqual(gun.parent,h);
      close(carriage.position.x,g.x);
      assert.ok(g.x<0&&g.v<0);
      releasedAt=tick;
    }
    if(m.hp===0&&!m.off){
      assert.equal(mast.parent,h);
      const v=new T.Vector3(0,1,0).applyQuaternion(pivot.quaternion);
      close(v.y,Math.cos(m.tilt));
      if(m.tilt>1.3){hinged=true;assert.ok(m.tilt>previous);}
      previous=m.tilt;
    }
    if(m.off){
      assert.notEqual(mast.parent,h);
      count++;
      if(count>=100){
        const p=mast.parent.position;
        const level=sea(p.x,p.z);
        firstY=Math.min(firstY,level);
        lastY=Math.max(lastY,level);
        assert.ok(Math.abs(p.y-level)<.58,'floating timber follows the crest');
      }
    }
  }
  assert.ok(hinged&&crossed&&board&&fallen&&releasedAt!==null);
  assert.ok(count>145&&lastY-firstY>12,'the spar crossed a real steep wave');
  assert.notEqual(middle.parent,h);
  assert.ok(h.getObjectByName('mast 2'));
  const p=gun.parent.position;
  assert.ok(p.y<sea(p.x,p.z)-10,'a cast iron gun must sink');
  assert.ok(s.rig.able<6&&s.rig.open>0);
  assert.deepEqual(s,fixed,'rendering never perturbs the verified run');
  const replay=fleet.mount('galleon');
  fleet.update({...s,_replayStart:true},0,sea);
  assert.equal(scene.children.length,1);
  for(const name of ['mast 0','mast 1','gun 5','panel 4']) assert.ok(!replay.getObjectByName(name));
  assert.ok(replay.getObjectByName('mast 2'));
  fleet.clear();assert.equal(scene.children.length,0);
});

const impactSites={
  kayak:[.412,.06,.04], speed:[1.223,.331,.63],
  yacht:[2.24,.704,.29], galleon:[3.335,2.34,.44]
};
function impactAt(id,kind='slam',tick=41){
  const [localX,localY,localZ]=impactSites[id];
  return {part:'starboard',tick,kind,force:kind==='slam'?.98:.141,side:1,localX,localY,localZ};
}
const chunks=scene=>scene.children.filter(n=>n.name.startsWith('wreck · impact '));

test('strike / real holes through all four shells, matching materials, buoyancy and release',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene);
  for(const id of Object.keys(impactSites)) {
    const h=fleet.mount(id),s=base(),hit=impactAt(id);
    fleet.update(s,dt);
    const mesh=h.getObjectByName(id==='galleon'?'starboard wale and ribs · skin':'starboard shell · skin');
    const ray=new T.Raycaster(new T.Vector3(hit.localX+1,hit.localY,hit.localZ),new T.Vector3(-1,0,0));
    assert.ok(ray.intersectObject(mesh,true).length>0,id+' initially solid');
    const g=mesh.geometry,original=g.index.count;
    s.strike=hit;
    fleet.update(s,dt);
    scene.updateMatrixWorld();
    const cut=h.userData.fracture, debris=chunks(scene);
    assert.equal(cut.source,mesh.name);
    assert.equal(cut.removedTriangles,(original-g.drawRange.count)/3);
    assert.ok(cut.area>.1&&cut.tears>0);
    assert.equal(debris.length,4);
    assert.equal(ray.intersectObject(mesh,true).length,0,id+' the beam crosses an opening');
    const rim=mesh.children.find(n=>n.userData.cutEdge);
    assert.ok(rim&&rim.geometry.index.count>24);
    const positions=debris.map(n=>n.position.clone());
    let freed=0;
    for(const n of [...debris.map(n=>n.children[0]),rim]) {
      assert.equal(n.material,mesh.material);
      assert.equal(n.userData.source||n.parent.name,mesh.name);
      for(const a of Object.values(n.geometry.attributes))assert.ok(a.array.every(Number.isFinite));
      assert.ok(n.geometry.index.array.every(i=>i<n.geometry.attributes.position.count));
      n.geometry.addEventListener('dispose',()=>freed++);
    }
    for(let i=0;i<270;i++)fleet.update(s,dt);
    assert.equal(chunks(scene).length,4,'one strike cannot fire twice');
    assert.equal(cut,h.userData.fracture);
    for(let i=0;i<4;i++) {
      const p=debris[i].position;
      assert.ok(p.distanceTo(positions[i])>.25);
      if(id==='kayak'||id==='galleon')assert.ok(Math.abs(p.y)<.55,'foam and timber float');
      else assert.ok(p.y< -1,'steel sinks');
    }
    for(let i=0;i<99;i++)fleet.update(s,.1);
    assert.equal(freed,4);
    assert.equal(chunks(scene).length,0);
    fleet.clear();
    assert.equal(freed,5);
    assert.equal(scene.children.length,0);
  }
});

test('strike / reprojection, a small scrape, repeated cuts, no replay bursts',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene),h=fleet.mount('speed');
  const s={...base(),x:345.343,y:1.911,z:-127.849,heading:2.362,pitch:.411,roll:-.931};
  const first=impactAt('speed','scratch',15),second=impactAt('speed','slam',29);
  s.strikes=[first];s.strike=first;
  fleet.update(s,dt);scene.updateMatrixWorld();
  const scrape=h.userData.fracture;
  const source=h.getObjectByName(scrape.source);
  assert.equal(scrape.fragments,1);
  assert.equal(chunks(scene).length,1);
  const chip=chunks(scene)[0].children[0];
  for(let i=0;i<16;i++)close(chip.matrixWorld.elements[i],source.matrixWorld.elements[i]);
  const impact=world(h,...scrape.local);
  assert.ok(chip.parent.position.distanceTo(impact)<.49);
  s.strikes.push(second);s.strike=second;
  fleet.update(s,dt);scene.updateMatrixWorld();
  const strike=h.userData.fracture;
  assert.equal(strike.tick,29);
  assert.ok(strike.fragments>=3&&strike.area>scrape.area*6);
  const remaining=source.geometry.drawRange.count;
  const replay=fleet.mount('speed');
  s.parts.starboard=.32;
  fleet.update({...s,_replayStart:true},0);
  assert.equal(scene.children.length,1,'old wounds emit no effects');
  assert.equal(replay.userData.fracture.fragments,0);
  assert.equal(replay.getObjectByName(strike.source).geometry.drawRange.count,remaining);
  for(let i=0;i<5;i++)fleet.update(s,dt);
  assert.equal(scene.children.length,1);
  const third={...impactAt('speed','scratch',39),part:'port',side:-1,localX:-first.localX};
  fleet.update({...s,strikes:[...s.strikes,third],strike:third},dt);
  assert.equal(chunks(scene).length,1,'new strike in a replay remains visible');
  assert.match(replay.userData.fracture.source,/port shell/);
  fleet.clear();
});

test('strike / verified simulation aims at a gunport, mast, glazing, radar and both small hulls',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene);
  for(const id of Object.keys(impactSites)) {
    const h=fleet.mount(id),s=createSim(id,2,1),fixed=createSim(id,2,1);
    setMonsterLevel(s,10);setMonsterLevel(fixed,10);
    const contact=[];
    while(!s.dead&&s.tick<645) {
      step(s,1);step(fixed,1);
      const landed=s.strike?.tick===s.tick;
      if(landed||s.tick%4===0)fleet.update(s,dt*4,(x,z)=>water(s,x,z));
      if(!landed)continue;
      const hit=s.strike,damage=h.userData.fracture;
      assert.equal(damage.tick,s.tick);
      const point=new T.Vector3(hit.localX,hit.localY,hit.localZ);
      assert.ok(point.distanceTo(new T.Vector3(...damage.local))<.36);
      assert.ok(damage.removedTriangles>=1);
      contact.push(damage);
    }
    assert.deepEqual(s,fixed);
    assert.equal(contact.length,2);
    assert.equal(contact[0].kind,'scratch');
    assert.equal(contact[0].fragments,1);
    assert.equal(contact[1].kind,'slam');
    assert.ok(contact[1].fragments>=2&&contact[1].area>contact[0].area);
    if(id==='galleon'){
      assert.match(contact[0].source,/panel [0-5]/);
      assert.match(contact[1].source,/mast pivot [0-2]/);
    } else if(id==='yacht') {
      assert.match(contact[0].source,/window shard/);
      assert.match(contact[1].source,/radar arch/);
    }
    fleet.clear();assert.equal(scene.children.length,0);
  }
});

test('strike / evasive steering cancels the cut and bracing reduces the breach',()=>{
  const scene=new T.Scene(),fleet=createFleet(scene);
  for(const id of Object.keys(impactSites)) {
    function sail(turn,mask) {
      const h=fleet.mount(id),s=createSim(id,2,1);
      setMonsterLevel(s,10);
      while(!s.dead&&s.tick<630) {
        step(s,s.tick<turn?1:mask);
        if(s.tick%5===0||s.strike?.tick===s.tick)fleet.update(s,dt*5,(x,z)=>water(s,x,z));
      }
      const result=h.userData.fracture;
      assert.equal(result.tick,s.strike.tick);
      fleet.clear();
      return result;
    }
    const direct=sail(0,1),braced=sail(556,17);
    assert.equal(direct.kind,'slam');
    assert.equal(braced.kind,'slam');
    assert.ok(braced.fragments<=2&&braced.area<direct.area,id+' smaller cut on brace');
    if(id!=='galleon')assert.equal(sail(455,9).kind,'scratch','no new damage when dodged');
  }
});
