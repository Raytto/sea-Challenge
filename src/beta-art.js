import * as T from 'three';
import {water,breakerAt} from './sim.js';
import {remoteFleet} from './coop-remote.js';
import {REEF} from './beta-reef.js';
import {course,halfGate,schedule} from './beta-rules.js';
const {sin,cos,min,max,PI,hypot}=Math,TAU=2*PI;
const coral=0xff6342,amber=0xffb53a,pale=0xfff6db,teal=0x56ffdd,ink=0x122541;
const sides=[-1,1];

export function trialObjects(scene,g){
  const root=new T.Group();scene.add(root);
  const race=g.mode==='pearls',board=g.mode==='raft',s=g.s;
  const remotes=__ONLINE__&&race&&g.reef.players.length>1?remoteFleet(scene):null;
  const unlit=new T.MeshBasicMaterial({toneMapped:false});
  const solid=new T.MeshStandardMaterial({metalness:.14,roughness:.53});
  const tower=race?new T.MeshStandardMaterial({transparent:true,depthWrite:false,roughness:.7}):solid;
  const color=new T.Color(),frame=new T.Object3D(),piece=new T.Object3D();
  function batch(shape,n,mat){
    const m=new T.InstancedMesh(shape,mat,n);m.frustumCulled=false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);m.count=0;root.add(m);
    return (c,x,y,z,w,h,d,a=0,b=0,r=0)=>{
      if(m.count>=n)return;
      piece.position.set(x,y,z);piece.scale.set(w,h,d);piece.rotation.set(a,b,r);
      piece.updateMatrix();piece.matrix.premultiply(frame.matrix);
      m.setMatrixAt(m.count,piece.matrix);m.setColorAt(m.count++,color.setHex(c));
    };
  }
  const box=batch(new T.BoxGeometry(),350,solid),glow=batch(new T.BoxGeometry(),360,unlit);
  const round=batch(new T.SphereGeometry(.5,14,10),98,solid);
  const drum=batch(new T.CylinderGeometry(.45,.53,1,14),45,tower);
  const curve=batch(new T.TorusGeometry(1,.057,6,30),70,unlit);
  function at(x,y,z,pitch=0,yaw=0,roll=0){
    frame.position.set(x,y,z);frame.rotation.set(pitch,yaw,roll,'YXZ');frame.updateMatrix();
  }
  const sea=(x,z)=>water(s,x,z);
  const aboard=()=>at(s.x,s.y,s.z,s.pitch,-s.heading,s.roll);
  const marks=[];
  function mark(x,y,z,text,c='#ffce7f',tag='spot',id){
    marks.push({x,y,z,text,c,tag,id});
  }
  function ring(x,z,r,c,n=32){
    // Follow the actual water, including a shock wave crossing the bank.
    for(let i=0;i<n;i++){
      const a=TAU*i/n,u=x+sin(a)*r,v=z+cos(a)*r;
      at(u,sea(u,v)+.18,v,0,a);
      glow(c,0,0,0,r*4.7/n,.2,.29);
    }
  }
  function delivery(){
    aboard();
    box(ink,0,1,2.29,1.48,.6,.96);
    box(0xe9e4cc,0,1.1,2.29,1.38,.55,.96);
    box(0x119da4,0,1.37,2.29,1.49,.14,1);
    for(const k of sides)box(0x213945,k*.47,1.16,2.29,.11,.61,1.01);
    for(const k of sides){
      glow(coral,0,1.46,2.29,k>0?.14:.52,.018,k<0?.14:.52);
      glow(coral,0,1.11,2.785,k>0?.095:.33,k<0?.095:.33,.02);
    }
    if(g.stage>=course.length)return;
    const aim=course[g.stage];
    const gate=x=>breakerAt(s,x).z;
    for(const k of sides){
      const x=aim+k*halfGate,z=gate(x),y=sea(x,z),c=k===1?amber:teal;
      at(x,y,z);
      drum(ink,0,.2,0,2.9,2.2,2.9);drum(c,0,1.43,0,2,.62,2);
      drum(pale,0,2,0,1.5,.76,1.5);
      curve(c,0,1.24,0,1.69,1.69,1.69,PI/2);
      glow(c,0,4.38,0,.29,5.22,.29);
      for(const d of sides)glow(c,-k*1.04,6.55+d*.55,0,2.49,.48,.39,0,0,k*d*.54);
      glow(pale,0,7.72,0,.59,.67,.59);
      mark(x,y+7.7,z,'',k===1?'#ffb34f':'#69ffec','light');
    }
    for(let j=-7;j<=7;j++){
      const x=aim+j,z=gate(x);
      at(x,sea(x,z)+.26,z);glow(j<0?teal:amber,0,0,0,.76,.14,.25);
    }
    const z=gate(aim);
    mark(aim,sea(aim,z)+7.3,z,'浪门 '+(g.stage+1)+' / 7','#adfff2','gate');
  }
  function collect(camera,dt){
    // Fade only the obstruction between the camera and a boat. The amber
    // harbour boundary stays solid, so a hidden bank remains easy to find.
    const v=camera.position,span=hypot(v.x,v.z);
    let occlusion=0;
    if(span>.01)for(const p of g.reef.players){
      if(!p.active)continue;
      const past=-(p.x*v.x+p.z*v.z)/span;
      const dist=Math.abs(p.x*v.z-p.z*v.x)/span;
      if(past>0&&dist<6&&past*v.y/(span+past)<13.2){
        occlusion=max(occlusion,min(1,(6-dist)*.45,past*.4));
      }
    }
    const target=1-.856*occlusion;
    tower.opacity+=(target-tower.opacity)*(dt?1-Math.exp(-dt*18):1);
    tower.depthWrite=tower.opacity>.97;
    const r=g.reef,a=r.attack,h=sea(0,0);
    at(0,h,0);
    drum(ink,0,.7,0,5,2.4,5);
    for(let i=0;i<5;i++)drum(i%2?coral:pale,0,2.4+i*1.65,0,3-i*.34,1.66,3-i*.34);
    drum(ink,0,10.12,0,3.15,.55,3.15);
    if(tower.opacity>.66)glow(0xffefac,0,11.12,0,1.46,1.6,1.46);
    drum(coral,0,12.14,0,2.15,.63,2.15);
    if(tower.opacity>.66)for(const k of sides)glow(amber,0,11.18,k*2.3,.18,.14,4.1,0,k*s.t);
    if(tower.opacity>.66)mark(0,h+11.25,0,'', '#ffbd49','light');
    if(tower.opacity>.66)mark(0,h+14,0,'灯塔','#ffcf81','bank');
    ring(0,0,REEF.bank,amber,40);
    ring(0,0,REEF.radius,0x5d9eb1,72);
    for(const list of [r.pearls,r.drops])for(const b of list){
      if(b.ready>g.tick&&!b.until)continue;
      const {x,z}=b,y=sea(x,z)+1.85+.28*sin(s.t*3+x),c=b.until?0xff6aca:teal;
      at(x,y,z,0,s.t*.72+x);
      round(0x643889,0,0,0,2.08,2.08,2.08);
      curve(c,0,0,0,1.28,1.28,1.28,PI*.31,0,0);
      glow(pale,.33,.54,.78,.31,.32,.28);
      glow(c,0,-1.46,0,.10,1.62,.1);
      curve(c,0,-1.38,0,1.64,1.64,1.64,PI/2);
      mark(x,y,z,'',b.until?'#ff8dd7':'#5dffe5','light');
    }
    if(a&&g.tick-a.start<320){
      const locked=g.tick-a.start>=210;
      ring(a.x,a.z,a.r,locked?0xff444d:0xff9471,56);
      ring(a.x,a.z,a.r*max(.05,1-(g.tick-a.start)/300),0xff736f);
    }
    remotes?.begin(s,s.t);
    r.players.forEach((p,i)=>{
      if(!p.active)return;
      const {x,z,heading}=p,dx=sin(heading),dz=-cos(heading);
      const self=i===g.seat,h=self?s.y:sea(x,z);
      if(!self){
        const pitch=Math.atan((sea(x+dx*3,z+dz*3)-sea(x-dx*3,z-dz*3))/6);
        remotes?.put({x,z,heading,pitch,ship:'speed',vx:p.vx,vz:p.vz,speed:hypot(p.vx,p.vz),throttle:1},h,true,hypot(s.x-x,s.z-z));
        mark(x,h+4.6,z,g.names[i].displayName+'  ·  '+p.carried,'#83caff','other',i);
      }
      at(x,h,z,0,-heading);
      for(let j=0;j<p.carried;j++){
        const a=j*TAU/p.carried+s.t*1.36;
        const u=sin(a)*2.7,v=cos(a)*2.7;
        round(0x592579,u,2.25,v,.72,.72,.72);
        curve(0xf7a6ff,u,2.25,v,.47,.47,.47,0,-a);
      }
      if(p.dash)for(const k of sides)glow(teal,k*.7,.41,4.98,.29,.18,4);
    });
    remotes?.end();
  }

  function guest(kind,x,y,z,f){
    const drake=kind==='duck',cat=kind==='cat',c=drake?0xffcd21:cat?0xf48530:ink;
    if(kind==='case'){
      box(0x94442e,x,y,z,.34,.45,.27);
      box(0x663222,x,y+.26,z,.16,.07,.05);
      for(const k of sides)box(amber,x+k*.095,y,z,.045,.458,.277);
      glow(0xffedb5,x,y,z+.143,.085,.09,.01,0,0,.2);return;
    }
    box(c,x,y-.01,z,.27,.32,.26);
    box(pale,x,y-.007,z+.103,.19,.26,.09);
    box(c,x,y+.194,z,.324,.26,.295);
    box(cat?0xffb15b:pale,x,y+.156,z+.14,.27,.147,.02);
    for(const k of sides){
      if(cat){
        box(c,x+k*.104,y+.338,z,.09,.087,.087,0,0,k*.32);
        box(0x823e28,x+k*.095,y+.30,z+.149,.046,.055,.015);
      }else box(c,x+k*.163,y+.064,z,.08,.21,.14,0,0,k*f);
      box(ink,x+k*.072,y+.192,z+.16,.046,.053,.018);
      glow(pale,x+k*.072,y+.203,z+.17,.016,.017,.01);
      box(0xff8e29,x+k*.08,y-.163,z+.037,.129,.049,.24);
    }
    box(cat?0x683523:coral,x,y+.134,z+.178,cat?.05:drake?.211:.127,.058,.084);
    if(!cat&&!drake)box(0xe43031,x,y+.055,z,.318,.071,.286);
  }
  function balance(){
    aboard();
    for(const b of g.seats){
      const u=(g.tick-b.off)/60;
      if(b.off&&u>1.8)continue;
      const x=b.off?b.xOut+b.sideOut*u*2.45:b.x;
      const y=b.off?b.y+1.95*u-3.6*u*u:b.y+max(0,.04-(g.tick-b.born)*.002);
      guest(b.kind,x,y,b.z,.72+.56*sin(s.t*8+b.born));
    }
    const next=schedule[g.arrived];
    if(next){
      const [sec,dir,kind]=next,u=sec-s.t;
      if(u>=0&&u<2.2){
        const r=min(1,u/.9),z=1.03-g.seats.filter(b=>b.side===dir&&!b.off).length%5*.43;
        guest(kind,dir*(.5+r*(.39+.39*u)),.32+sin(PI*r)*.81+r*(-.26+.06*sin(s.t*7)),z*r*.14+z*(1-r),1.15);
      }
    }
    if(g.lock)for(const k of sides)glow(teal,k*.65,.07,0,.018,.027,2.43);
  }
  function draw(camera,home,dt,orbit,elev,zoom,high){
    marks.length=0;
    for(const m of root.children)m.count=0;
    // Fixed compass mount. A turn never yanks the lens around the boat.
    const scale=zoom*(high?1.5:1)*max(1,.84/camera.aspect);
    const u=(board?3.93:race?29:13.6)*scale;
    const a=max(-1.51,min(1.52,(board?.196:race?(high?.95:.29):.217)+elev));
    const r=cos(a)*u;
    home.set(s.x,s.y+(board?.33:race?0:1.14),s.z);
    camera.position.set(s.x-r*sin(orbit),home.y+u*sin(a),s.z+r*cos(orbit));
    camera.fov=board?56:race?69:61;
    camera.setViewOffset(innerWidth,innerHeight,0,innerHeight*(board?-.103:race?(high?0:-.062):-.086),innerWidth,innerHeight);
    camera.lookAt(home);camera.updateMatrixWorld();
    if(board)balance();else if(race)collect(camera,dt);else delivery();
    for(const m of root.children){
      m.visible=m.count>0;
      if(m.visible){m.instanceMatrix.needsUpdate=true;m.instanceColor.needsUpdate=true}
    }
    g.drawOverlay(camera,marks,orbit);
  }
  function dispose(){
    remotes?.dispose();
    root.removeFromParent();
    for(const m of root.children){m.geometry.dispose();m.dispose()}
    if(race)tower.dispose();
    unlit.dispose();solid.dispose();
  }
  return {draw,dispose};
}
