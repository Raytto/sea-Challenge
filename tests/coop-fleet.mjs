import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {build} from 'esbuild';
import {createSim,SHIPS,water} from '../src/sim.js';
import {timing} from '../src/encounters.js';
import {avatar,avatarLabel} from '../src/coop-avatar.js';
import {attackClock,createCoopFleet,overview,positionPlate,seatLabels} from '../src/coop-fleet.js';
import {remoteFleet,topOf,waterline} from '../src/coop-remote.js';

const hulls=['galleon','yacht','speed','kayak'];
const fleet=()=>Array.from({length:30},(_,i)=>({
  seatId:i+1,lifeId:1,ship:hulls[i%4],displayName:'水手'+i,avatarId:i%3+1,avatarSetVersion:1,
  x:(i%6-2.5)*20+(Math.floor(i/6)%2)*10,z:(Math.floor(i/6)-2)*44,
  heading:0,vx:0,vz:-2,pitch:0,roll:0,flood:0,health:1,parts:{bow:1,port:1,starboard:1,stern:1,drive:1,rudder:1}
}));

test('30 public boats batch by hull and distance, without creating simulated debris',()=>{
  const s=createSim('yacht',4761,1),scene=new T.Scene(),remote=remoteFleet(scene),boats=fleet();
  boats[0].rigOrPaddle=15;boats[1].damageFlags=66;boats[1].rigOrPaddle=16;boats[1].parts.port=.12;
  const before=structuredClone({s,boats});
  remote.begin(s,3,[{type:'CollisionResolved',contact:{x:1,z:1},ships:[{seatId:1,lifeId:1,part:'port',loss:.15}]}]);
  boats.forEach((b,i)=>remote.put(b,waterline(s,b,i<8),i<8,12*i));
  remote.wood({id:1,x:-2,z:-16,marked:true});remote.warning(0,1,8,true,.73);
  remote.end();
  const info=remote.info();
  assert.equal(info.vesselDraws,9);assert.equal(info.near,8);assert.equal(info.far,22);assert.equal(info.contacts,1);
  assert.ok(info.triangles<26000);
  const group=scene.children[0];
  assert.equal(group.children.length,10);
  for(const mesh of group.children){
    const attrs=mesh.geometry.attributes;
    assert.ok(attrs.position.array.every(Number.isFinite));
    if(!mesh.isInstancedMesh)continue;
    assert.equal(attrs.fleetTag.count,attrs.position.count);
    assert.equal(attrs.scFinish.count,attrs.position.count);
    assert.ok(attrs.normal.array.every(Number.isFinite));
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
    assert.equal(mesh.children.length,0);
    if(mesh.name.endsWith('galleon+')){
      assert.equal(attrs.status.getX(0),15<<8);
      assert.equal(attrs.status.getY(0),2);
      assert.ok(attrs.status.getZ(0)>.9);
    }
    if(mesh.name.endsWith('yacht+')){
      assert.equal(attrs.status.getX(0),66|(16<<8));
      assert.ok(Math.abs(attrs.planks.getY(0)-.12)<.001);
    }
  }
  const material=group.children[1].material,shader={...T.ShaderLib.standard};
  material.onBeforeCompile(shader);
  assert.match(shader.vertexShader,/int part=int\(fleetTag\.x\)/);
  assert.match(shader.fragmentShader,/totalEmissiveRadiance\+=diffuseColor\.rgb\*vPaint/);
  assert.deepEqual({s,boats},before);
  remote.begin(s,4);remote.end();
  assert.equal(remote.info().contacts,0);
  assert.equal(group.children.filter(child=>child.visible).length,0);
  remote.dispose();assert.equal(scene.children.length,0);
});

test('remote freeboard, foldable masts and roof respond to the public hull',()=>{
  const s=createSim('speed',231,1),[g,y]=fleet();
  const afloat=waterline(s,g,false);
  assert.equal(afloat,water(s,g.x,g.z));
  g.flood=.72;g.parts.starboard=.05;
  assert.ok(waterline(s,g,false)<afloat-1);
  const upright=topOf(g);g.rigOrPaddle=16;
  assert.ok(topOf(g)<upright);g.rigOrPaddle=56;assert.ok(topOf(g)<6);
  assert.ok(topOf(y)>5);y.rigOrPaddle=32;assert.ok(topOf(y)<3);
  y.y=8.45;assert.equal(waterline(s,y,true),y.y);
});

test('overview fits all bows and mast tops with screen margin, excludes one runaway',()=>{
  const boats=fleet();
  for(const aspect of [.47,1,1.8,2.12])for(const yaw of [-1.45,-.5,0,.8]){
    const pitch=1.08,frame=overview(boats,aspect,yaw,pitch);
    const camera=new T.PerspectiveCamera(45,aspect,.065,9500);
    camera.position.set(-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
      .multiplyScalar(frame.distance).add(new T.Vector3(frame.x,frame.y,frame.z));
    camera.lookAt(frame.x,frame.y,frame.z);camera.updateMatrixWorld();
    for(const b of boats)for(const y of [0,topOf(b)])for(const end of [-1,1]){
      const pt=new T.Vector3(b.x,y,b.z+end*SHIPS[b.ship].length/2).project(camera);
      assert.ok(Math.abs(pt.x)<.88&&Math.abs(pt.y)<.88);
      assert.ok(pt.z>0&&pt.z<1);
    }
  }
  const before=overview(boats,1);
  boats[0].z-=8000;
  const after=overview(boats,1);
  assert.ok(Math.abs(after.z-before.z)<10);
  assert.ok(after.distance<=before.distance*1.03);
});

test('seats include the local driver in duplicate checks and extreme overlap degrades to faces',()=>{
  const boats=fleet();
  boats[6].displayName=boats[0].displayName;
  const labels=seatLabels(boats.slice(1),boats);
  assert.equal(labels[5].suffix,'#07');
  assert.equal(labels[0].suffix,'');
  const area={x:10,y:10,w:450,h:390};
  const boxes=[{x:160,y:35,w:146,h:105}];
  const placed=boats.map((b,i)=>positionPlate({x:225,y:194,width:102,urgent:i===0},area,boxes)).filter(Boolean);
  assert.ok(placed.length>=6);
  assert.equal(placed[0].mini,false);
  assert.ok(placed.some(p=>p.mini));
  for(const a of placed)for(const b of boxes)if(a!==b){
    assert.ok(a.x>=b.x+b.w||b.x>=a.x+a.w||a.y>=b.y+b.h||b.y>=a.y+a.h);
  }
});
test('the warning window follows the same tick definition as the shared attack',()=>{
  for(const [phase,action] of Object.entries(timing)){
    const m={phase,dangerRadius:4,started:3795};
    assert.equal(attackClock(m,3794),null);
    assert.equal(attackClock(m,3795+action.lock-1).locked,false);
    assert.equal(attackClock(m,3795+action.lock).locked,true);
    assert.equal(attackClock(m,3795+action.contact-1).seconds,.1);
    assert.equal(attackClock(m,3795+action.contact),null);
  }
});

// Minimal DOM for exercising the camera and label lifecycle without a GPU.
// Browser tests check the actual glyphs, colour and WebGL shader compilation.
class Node {
  constructor(tag){
    this.tag=tag;this.dataset={};this.attrs={};this.style={};this.children=[];this.handlers={};
    this.classList={toggle:(cls,on)=>{
      const classes=new Set((this.className||'').split(' '));
      if(on)classes.add(cls);else classes.delete(cls);
      this.className=[...classes].join(' ');
    }};
  }
  append(...nodes){for(const n of nodes){this.children.push(n);n.parent=this}}
  prepend(n){this.children.unshift(n);n.parent=this}
  after(n){this.sibling=n}
  cloneNode(){
    const copy=new Node(this.tag);Object.assign(copy.attrs,this.attrs);copy.textContent=this.textContent;
    copy.append(...this.children.map(n=>n.cloneNode(true)));return copy;
  }
  getContext(){return {measureText:value=>({width:Array.from(value).reduce((s,c)=>s+(c.charCodeAt(0)>250?12:7),0)})}}
  setAttribute(key,value){this.attrs[key]=String(value)}
  querySelector(tag){return this.children.find(n=>n.tag===tag)}
  remove(){this.parent.children=this.parent.children.filter(n=>n!==this)}
  addEventListener(name,fn){this.handlers[name]=fn}
}
function dom(t){
  globalThis.innerWidth=1366;globalThis.innerHeight=768;
  globalThis.document={createElement:tag=>new Node(tag),createElementNS:(_,tag)=>new Node(tag),
    querySelectorAll:()=>[{hasAttribute:()=>true,getBoundingClientRect:()=>({left:1100,top:30,width:240,height:666,bottom:696})}]};
  t.after(()=>{delete globalThis.document;delete globalThis.innerWidth;delete globalThis.innerHeight});
}
test('animal art is reusable SVG with readable labels and an independent legacy fallback',t=>{
  dom(t);
  for(const size of [16,22,64])for(const [id,name] of ['旧记录默认头像','小狗','小猫','熊猫'].entries()){
    const a=avatar(id,size),b=avatar(id,size);
    assert.notEqual(a,b);assert.equal(a.tag,'svg');assert.equal(a.attrs.viewBox,'0 0 64 64');
    assert.equal(a.attrs['aria-label'],name);
    assert.equal(a.querySelector('title').textContent,name);
    assert.equal(a.attrs.width,String(size));assert.equal(avatarLabel(id),name);
    a.querySelector('title').textContent='changed';
    assert.equal(b.querySelector('title').textContent,name);
  }
  assert.equal(avatar(2,28,23).attrs['aria-label'],avatarLabel(0));
  assert.equal(avatar('1').attrs['aria-label'],avatarLabel(0));
});
test('watch, focus, return, berth and room replacement never retain a vessel or signal from the old scene',t=>{
  dom(t);
  const canvas=new Node('canvas'),scene=new T.Scene(),home=new T.Vector3(),cam=new T.PerspectiveCamera(59,1366/768,.065,9500);
  const team=createCoopFleet(scene,canvas,cam,home),s=createSim('speed',2026,1),boats=fleet();
  let selected=0;
  const data={roomId:'sea-1',watch:true,waiting:true,focus:0,self:0,boats,roster:boats,events:[],supplies:[],
    countdown:46,onFocus:id=>{selected=id}};
  const ctrl={orbit:0,elev:0,zoom:1};
  const draw=(time,dt=.016)=>{
    team.set(data);
    const view=team.prepare(s,dt,time,false,ctrl);
    team.paint(view,dt,false);
    return view;
  };
  const before=structuredClone(s);
  const watch=draw(1);
  assert.notEqual(watch,s);assert.equal(watch.speed,0);assert.equal(watch.hit,0);assert.deepEqual(s,before);
  assert.equal(team.info().far,30);assert.equal(team.info().near,0);
  assert.ok(team.info().labels>=27,JSON.stringify(team.info()));
  assert.ok(team.info().labels-team.info().compact>=20,JSON.stringify(team.info()));
  assert.ok(cam.position.y>100);assert.equal(team.info().night,1);
  const label=canvas.sibling.children.find(n=>n.dataset.seat==='4');
  label.onclick();assert.equal(selected,4);
  data.focus=4;draw(2,1);assert.ok(team.info().near>=1);assert.ok(cam.position.y<20);
  data.focus=0;draw(3,1);assert.equal(team.info().near,0);assert.ok(cam.position.y>100);
  const b=boats[12];
  const projected=new T.Vector3(b.x,water(s,b.x,b.z)+SHIPS[b.ship].beam*.34,b.z).project(cam);
  const pointer={pointerId:5,button:0,clientX:683*(1+projected.x),clientY:384*(1-projected.y)};
  canvas.handlers.pointerdown(pointer);
  canvas.handlers.pointermove({...pointer,clientX:pointer.clientX+35});
  canvas.handlers.pointerup(pointer);
  assert.equal(selected,4);
  canvas.handlers.pointerdown(pointer);canvas.handlers.pointerup(pointer);
  assert.equal(selected,b.seatId);
  team.clear(true);assert.equal(canvas.sibling.children.filter(n=>n.dataset.seat).length,0);
  assert.equal(cam.view.enabled,false);
  data.roomId='sea-2';data.watch=false;data.self=1;data.boats=[{...boats[1],displayName:'海燕'}];
  data.roster=data.boats;data.waiting=false;data.supplies=[{id:1,x:0,z:-4,expires:31,marked:true}];
  cam.position.set(0,5,12);home.set(0,0,0);cam.lookAt(home);
  const driver=draw(4);
  assert.equal(driver,s);assert.equal(team.info().wood,1);assert.equal(team.info().signals,1);
  assert.ok(canvas.sibling.children.every(n=>!n.dataset.seat||n.dataset.seat==='2'));
  data.supplies[0].claimed=true;draw(5,1);
  assert.equal(team.info().wood,0);assert.equal(team.info().signals,0);
  data.supplies[0].claimed=false;data.tick=31;draw(6,1);assert.equal(team.info().wood,0);
  team.set(null);assert.equal(team.active,false);assert.equal(canvas.sibling.hidden,true);
  assert.equal(canvas.sibling.children.length,1);assert.equal(scene.children[0].visible,false);
  assert.equal(team.info().vesselDraws,0);
});

test('standalone scene omits all cooperative visual modules and trial shaders',async()=>{
  const bundle=await build({entryPoints:[fileURLToPath(new URL('../src/scene.js',import.meta.url))],
    bundle:true,write:false,format:'esm',minify:true,metafile:true,define:{__ONLINE__:'false',__TEST_BUILD__:'false'}});
  assert.doesNotMatch(bundle.outputFiles[0].text,/coopLabels|trialNight|coop-vessel-v1/);
  const result=Object.values(bundle.metafile.outputs)[0];
  for(const [name,value] of Object.entries(result.inputs))if(name.includes('/coop-'))assert.equal(value.bytesInOutput,0,name);
});

test('a death event sinks the previous pose once and cannot remove the next life',t=>{
  dom(t);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(59,1366/768,.065,9500);
  const s=createSim('speed',456,1),canvas=new Node('canvas');
  const team=createCoopFleet(scene,canvas,camera,new T.Vector3());
  const boat={...fleet()[0],x:0,z:0};
  const d={roomId:'r1',watch:true,focus:0,waiting:true,boats:[boat]};
  const draw=time=>{
    team.set(d);
    const view=team.prepare(s,.016,time,true,{orbit:0,elev:0,zoom:1});
    team.paint(view,.016,true);
    return team.info();
  };
  assert.equal(draw(0).labels,1);
  d.boats=[];
  d.events=[
    {type:'Sunk',seatId:1,lifeId:1,eventId:'r1:3'},
    {type:'CollisionResolved',contact:{x:0,z:1},ships:[{seatId:1,part:'stern',lifeId:1}],eventId:'r1:2'}
  ];
  const last=draw(1);
  assert.equal(last.labels,0);assert.equal(last.far+last.near,1);assert.equal(last.contacts,1);
  d.events=structuredClone(d.events);
  assert.equal(draw(1.41).contacts,1);
  assert.equal(draw(1.79).contacts,0);
  assert.equal(draw(3).vesselDraws,0);
  d.boats=[{...boat,lifeId:2,displayName:'新水手'}];
  d.events=[{type:'Abandoned',seatId:1,lifeId:1,eventId:'r1:4'}];
  assert.equal(draw(3.2).labels,1);
  assert.ok(canvas.sibling.children.find(n=>n.dataset.seat==='1').title.includes('新水手'));
  d.events=[{type:'Abandoned',seatId:1,lifeId:2,eventId:'r1:5'}];
  d.boats=[];
  assert.equal(draw(4).vesselDraws,1);
  assert.equal(draw(6).vesselDraws,0);
});

test('portrait and landscape placements keep the formation clear of the queue and roster',t=>{
  dom(t);
  for(const [w,h] of [[1366,768],[844,390],[390,844],[320,640]]){
    globalThis.innerWidth=w;globalThis.innerHeight=h;
    const blocks=w<=790?
      [[15,15,w*.54,138],[w*.57-15,h*.69-15,w*.43,h*.31]]:
      [[35,35,244,172],[w-Math.max(183,.17*w)-30,30,Math.max(183,.17*w),h-60],[w*.5-123,h-71,246,39]];
    document.querySelectorAll=()=>blocks.map(([left,top,width,height])=>({
      hasAttribute:()=>true,getBoundingClientRect:()=>({left,top,width,height,bottom:top+height})
    }));
    const canvas=new Node('canvas'),camera=new T.PerspectiveCamera(59,w/h,.065,9500);
    const team=createCoopFleet(new T.Scene(),canvas,camera,new T.Vector3()),s=createSim('speed',231,1);
    const boats=fleet();
    team.set({watch:true,waiting:true,countdown:60,boats});
    const watch=team.prepare(s,.016,1,true,{orbit:0,elev:0,zoom:1});
    team.paint(watch,.016,true);
    assert.equal(team.info().labels,30,w+' × '+h);
    if(w<=390)assert.ok(team.info().compact>0);
    const rects=blocks.slice();
    for(const label of canvas.sibling.children.filter(n=>n.dataset.seat&&!n.hidden)){
      const [x,y]=label.style.transform.match(/-?\d+/g).map(Number);
      const width=parseInt(label.style.width),height=label.className.includes('mini')?24:27;
      assert.ok(x>=0&&y>=0&&x+width<=w&&y+height<=h);
      for(const [u,v,l,k] of rects)assert.ok(x+width<=u||x>=u+l||y+height<=v||y>=v+k);
      rects.push([x,y,width,height]);
    }
  }
});

test('both board crews use one shared pixel batch and react to grip, stance, lean and bracing',()=>{
  const s=createSim('speed',888,1),scene=new T.Scene(),remote=remoteFleet(scene);
  const b={ship:'panel',seatId:1,x:0,z:0,y:0,heading:0,roll:0,pitch:0,health:1,
    stance:0,stroke:.34,strokeSide:1,lean:0,balance:1};
  const draw=()=>{
    remote.begin(s,0);remote.put(b,0,true,4);remote.end();
    const mesh=scene.getObjectByName('board riders');
    const heads=[],block=new T.Matrix4(),scale=new T.Vector3();
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,block);scale.setFromMatrixScale(block);
      if(Math.abs(scale.x-.244)<.001)heads.push(new T.Vector3().setFromMatrixPosition(block));
    }
    return heads;
  };
  const [rower,swimmer]=draw();
  assert.ok(rower.z<-.39&&rower.z>-.74&&rower.y>.28&&rower.y<.65);
  assert.ok(swimmer.z<-1.3&&swimmer.z>-1.95&&swimmer.x>.15&&swimmer.y>.09&&swimmer.y<.46);
  assert.equal(remote.info().vesselDraws,2);
  b.balance=0;assert.ok(draw()[1].z<swimmer.z);
  Object.assign(b,{ship:'surf',balance:1});
  const prone=draw();
  assert.equal(prone.length,1);
  b.stance=1;
  const standing=draw()[0];
  assert.ok(standing.y-prone[0].y>1);
  assert.ok(topOf(b)>1.6);
  b.braced=true;
  assert.ok(draw()[0].y<standing.y-.1);
  b.braced=false;b.lean=-.8;
  const left=draw()[0];b.lean=.8;
  assert.ok(draw()[0].x-left.x>.24);
  b.balance=0;
  const afloat=draw()[0];
  assert.ok(afloat.x>.67&&Math.abs(afloat.y-water(s,.91,.22))<.4);
  remote.begin(s,1);remote.end();
  assert.equal(scene.getObjectByName('board riders').visible,false);
  remote.dispose();
});

test('15 panels and 15 surfboards stay within the same 3 batches at each detail tier',()=>{
  const s=createSim('speed',124,1),scene=new T.Scene(),remote=remoteFleet(scene);
  const boats=fleet().map((b,i)=>({...b,ship:i%2?'panel':'surf',stance:i%3/2,
    lean:(i-15)/15,balance:1,stroke:(i%5)/5,strokeSide:i%2?1:-1}));
  const before=structuredClone({s,boats});
  for(const detail of [true,false]){
    remote.begin(s,.5);
    for(const b of boats)remote.put(b,waterline(s,b,detail),detail,48);
    remote.end();
    assert.equal(remote.info().vesselDraws,3);
    assert.ok(remote.info().triangles<(detail?25000:10000));
    for(const m of scene.children[0].children){
      if(!m.visible||!m.isInstancedMesh)continue;
      assert.ok(m.count<=m.instanceMatrix.count&&m.instanceMatrix.array.every(Number.isFinite));
      assert.ok(m.geometry.attributes.position.array.every(Number.isFinite));
    }
  }
  assert.deepEqual({s,boats},before);
  remote.dispose();
});

test('a remote free swimmer follows the dive once and has no hull or wreck batch',()=>{
  const s=createSim('swim',123,1),scene=new T.Scene(),remote=remoteFleet(scene);
  const boats=fleet().map((b,i)=>({...b,ship:'swim',stance:i/29,stroke:i/30,balance:1-i/29}));
  const before=structuredClone({s,boats});
  for(const near of [true,false]){
    remote.begin(s,0);
    for(const b of boats){
      const level=waterline(s,{...b,stance:0},near);
      const y=waterline(s,b,near);
      const depth=1.6*b.stance*b.stance*(3-2*b.stance);
      assert.ok(Math.abs(y+depth-level)<1e-7);
      assert.equal(waterline(s,{...b,y},near),y);
      remote.put(b,y,near,22);
    }
    remote.end();
    assert.equal(remote.info().vesselDraws,1);
    assert.ok(remote.info().triangles<10000);
    const pixels=scene.getObjectByName('board riders');
    assert.equal(pixels.count%30,0);
    assert.ok(pixels.instanceMatrix.array.every(Number.isFinite));
    assert.equal(scene.children[0].children.filter(c=>c.isInstancedMesh).length,1);
    const root=new T.Matrix4();
    pixels.getMatrixAt(pixels.count-pixels.count/30,root);
    const last=boats.at(-1),p=new T.Vector3().setFromMatrixPosition(root);
    assert.ok(Math.abs(p.x-last.x)<.18&&Math.abs(p.y-waterline(s,last,near))<.31);
  }
  assert.deepEqual({s,boats},before);
  remote.dispose();
});

test('a panel companion releases, lands on the local surface and vanishes on the shared tick',()=>{
  const s=createSim('panel',77,7),scene=new T.Scene(),remote=remoteFleet(scene);
  const boat={...fleet()[0],ship:'panel',x:0,z:0,heading:0,roll:.3,pitch:.22,lostAt:100,balance:0,lossSide:-1};
  function draw(age){
    const b={...boat,tick:boat.lostAt+age};
    remote.begin(s,0);remote.put(b,waterline(s,b,true),true,4);remote.end();
    const heads=[],mesh=scene.getObjectByName('board riders'),m=new T.Matrix4();
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,m);
      if(Math.abs(new T.Vector3().setFromMatrixScale(m).x-.244)<.001)
        heads.push(new T.Vector3().setFromMatrixPosition(m));
    }
    return heads;
  }
  assert.equal(draw(-1).length,2);
  const air=draw(35)[1],landed=draw(62)[1];
  assert.ok(air.y>water(s,air.x,air.z)+.84);
  assert.ok(Math.abs(landed.y-water(s,landed.x,landed.z))<.51);
  assert.ok(landed.x<-1.25);
  boat.lossSide=1;
  assert.ok(draw(62)[1].x>1.25);
  assert.equal(draw(287).length,2);
  assert.equal(draw(288).length,1);
  assert.equal(draw(0).length,2);
  remote.dispose();
});

test('spectators can orbit under a swimmer and return to the overhead view',t=>{
  dom(t);
  const s=createSim('speed',73,1),home=new T.Vector3(),camera=new T.PerspectiveCamera(59,1366/768,.065,9500);
  const team=createCoopFleet(new T.Scene(),new Node('canvas'),camera,home);
  const b={...fleet()[0],ship:'swim',x:0,z:0,stance:1,balance:.45};
  const data={watch:true,focus:b.seatId,self:0,boats:[b],supplies:[],events:[]};
  const draw=(elev)=>{
    team.set(data);
    const s1=team.prepare(s,.016,1,true,{orbit:0,elev,zoom:1});
    team.paint(s1,.016,true);
    return Math.atan2(camera.position.y-home.y,Math.hypot(camera.position.x-home.x,camera.position.z-home.z));
  };
  assert.ok(Math.abs(draw(-8)+75*Math.PI/180)<1e-6);
  assert.equal(team.tracked,b);
  assert.ok(camera.position.y<water(s,0,0)-1.6);
  assert.equal(team.info().vesselDraws,1);
  data.focus=0;
  assert.ok(draw(0)>1);
  assert.equal(team.tracked,null);
  team.clear();
});

test('the spectator can follow either board without camera jumps between prone and standing',t=>{
  dom(t);
  const s=createSim('speed',110,1),home=new T.Vector3(),camera=new T.PerspectiveCamera(59,1366/768,.065,9500);
  const team=createCoopFleet(new T.Scene(),new Node('canvas'),camera,home);
  const boat={...fleet()[0],ship:'surf',x:0,y:0,z:0,stance:0,balance:1};
  const draw=()=>{
    team.set({watch:true,waiting:true,focus:1,boats:[boat]});
    const view=team.prepare(s,.016,1,true,{orbit:0,elev:0,zoom:1});
    team.paint(view,.016,true);
    assert.equal(team.info().labels,1);
  };
  draw();
  const eye=camera.position.clone(),look=home.clone();
  assert.ok(eye.x<0);
  boat.stance=1;boat.lean=-.64;draw();
  assert.deepEqual(camera.position,eye);assert.deepEqual(home,look);
  boat.ship='panel';boat.stance=0;draw();
  assert.ok(camera.position.x>0);
  const rider=new T.Vector3(0,.38,-.52).project(camera);
  const swimmer=new T.Vector3(.33,.25,-1.56).project(camera);
  assert.ok(Math.abs(rider.x-swimmer.x)>.165);
});

test('driver and picker frame the moving limbs without changing any existing hull camera',async()=>{
  const {boardLens}=await import('../src/scene.js');
  const {boardPose}=await import('../src/fleet/board-pose.js');
  for(const id of hulls)assert.equal(boardLens(id,SHIPS[id].length,1.78,false,false,false),null);
  for(const id of ['panel','surf'])for(const preview of [false,true])for(const aspect of [.46,.77,1.33,16/9,2.35]){
    const L=SHIPS[id].length;
    const w=preview&&aspect>.8?.6:1,h=preview&&aspect<=.8?.52:1;
    const lens=boardLens(id,L,aspect,preview,false,false,w,h);
    const camera=new T.PerspectiveCamera(lens.fov,aspect,.065,9500);
    camera.setViewOffset(aspect*1000,1000,lens.shift*aspect*1000,0,aspect*1000,1000);
    camera.position.set(-Math.sin(lens.bearing)*lens.away,lens.lift,Math.cos(lens.bearing)*lens.away);
    camera.lookAt(0,lens.aim,0);camera.updateMatrixWorld();
    const axis=new T.Vector3(0,.1,-L*.5).project(camera).sub(new T.Vector3(0,.1,L*.5).project(camera));
    const span=Math.hypot(axis.x,axis.y/aspect)*.5;
    if(!preview){
      const horizon=angle=>new T.Vector3(2000*Math.sin(angle),0,-2000*Math.cos(angle)).project(camera);
      const sea=.5-.5*horizon(0).y;
      assert.ok(sea>.35&&sea<.45,'level horizon');
      // The distant creature spawns at -0.2 ± (0.16…0.30) radians.
      for(const bearing of [-.5,0,.1])assert.ok(Math.abs(horizon(bearing).x)<.92,'visible offshore silhouette');
      if(aspect===16/9)assert.ok(span>.22&&span<.34);
      if(aspect<.5)assert.ok(span>.22&&span<.48);
    }
    for(const role of id==='panel'?['panel','swimmer']:['surf']){
      const solve=boardPose(role);
      for(const stance of role==='surf'&&!preview?[0,.48,1]:[role==='surf'?1:0]){
        const pose=solve({t:.51,stance,stroke:.32,strokeSide:1,balance:1,lean:.18});
        const joints=[pose.head,pose.neck,pose.hip,...pose.limbs.flatMap(a=>[a.shoulder,a.wrist,a.knee,a.ankle])];
        for(const joint of joints){
          if(joint.y<-.1)continue;
          const p=joint.clone().project(camera);
          assert.ok(Math.abs(p.x)<w&&Math.abs(p.y)<h,[id,role,stance,preview,aspect,p.x,p.y].join(' '));
        }
        if(stance===1){
          const hands=pose.limbs.map(a=>a.wrist.clone().project(camera).x);
          assert.ok(Math.abs(hands[0]-hands[1])>.21,'arm silhouette');
        }
      }
    }
  }
});

test('small parties keep full blue teammate names on the edge, with compact fallback under crowding',()=>{
  const area={x:0,y:0,w:1280,h:720};
  const item={x:0,y:260,width:139,edge:true,fullName:true};
  const p=positionPlate(item,area,[]);
  assert.ok(!p.mini&&p.w===item.width&&p.x>=0);
  assert.equal(positionPlate({...item,fullName:false},area,[]).mini,true);
  assert.equal(positionPlate(item,{...area,w:125},[]).mini,true);
});
