import * as T from 'three';
import {avatar,avatarLabel} from './coop-avatar.js';
import {remoteFleet,topOf,waterline} from './coop-remote.js';
import {timing} from './encounters.js';
import {SHIPS,water} from './sim.js';
import {isBoard,isRider} from './catalog.js';

const max=Math.max,min=Math.min,hypot=Math.hypot,abs=Math.abs,cos=Math.cos,sin=Math.sin,
  PI=Math.PI,ceil=Math.ceil,round=Math.round;
const clamp=(a,b,c)=>max(b,min(c,a));
const zone=(x,y,w,h)=>({x,y,w,h});
const overlap=(a,b)=>a.x<b.x+b.w+3&&b.x<a.x+a.w+3&&a.y<b.y+b.h+3&&b.y<a.y+a.h+3;
const smooth=x=>x*x*(3-2*x);
const num=id=>'#'+String(id).padStart(2,'0');
const fleetCSS=`
#coopLabels{position:fixed;inset:0;overflow:hidden;pointer-events:none;user-select:none;contain:strict;--label-rim:#c6f8ff61}
#coopLabels .plate,#coopLabels .echo{position:absolute;top:0;left:0;display:flex;align-items:center;justify-content:center;
 height:27px;border:1px solid var(--label-rim);border-radius:15px;gap:5px;box-shadow:0 2px 7px #01131dc4;
 white-space:nowrap;font:600 12px/1 var(--cn,sans-serif);color:#f5fdff;background:linear-gradient(100deg,#123142ed,#061521dc);text-shadow:0 1px 2px #000}
#coopLabels .plate{--label-rim:#64adff98;color:var(--mate,#84c4ff)}
#coopLabels .plate svg{margin-left:-4px;border-radius:50%;box-shadow:0 0 0 1px #66acff}
#coopLabels .plate bdi,#coopLabels .plate em{color:var(--mate,#84c4ff)}
#coopLabels bdi{font-weight:600;text-overflow:ellipsis;overflow:hidden}
#coopLabels .plate em{font:600 12px/1 var(--num,sans-serif)}
#coopLabels .plate.isAway{border-color:#ffb46d}
#coopLabels .plate.isAway:after{content:"";position:absolute;top:1px;right:-1px;width:6px;height:6px;border-radius:50%;background:#ffaf55;box-shadow:0 0 0 1px #031823}
#coopLabels .plate.mini{height:24px}
#coopLabels .plate.mini svg{margin:0}
#coopLabels .mini bdi,#coopLabels .mini em,#coopLabels .mini .vitals{display:none}
#coopLabels .plate.pinned,#coopLabels .plate[role=button]:hover{background:#0d424cf5;border-color:#8efdef;box-shadow:0 0 0 2px #74ffea36,0 2px 10px #051823}
#coopLabels .plate[role=button]{pointer-events:auto;cursor:pointer;touch-action:manipulation}
#coopLabels .vitals{position:absolute;left:20%;bottom:-1px;width:64%;height:2px;border-radius:2px;background:#ff9759;transform-origin:left}
#coopLabels .thread{position:absolute;top:0;left:0;height:1px;transform-origin:0 50%;background:linear-gradient(90deg,#c0faffad,#d9faff66);box-shadow:0 0 2px #031d28}
#coopLabels .thread:before{content:"";position:absolute;width:3px;height:3px;border-radius:50%;background:#daf8ff;left:-1px;top:-1px}
#coopLabels .bearingTip{position:absolute;left:50%;top:50%;width:9px;height:9px;border:solid #cafffd;border-width:2px 2px 0 0;filter:drop-shadow(0 0 2px #022031)}
#coopLabels .echo{border-color:#85ddc9c7;background:#073031eb;color:#a7ffdf;letter-spacing:.02em;font-variant-numeric:tabular-nums}
#coopLabels .echo.marked{color:#ffefc0;border-color:#ffdf86c4;background:#40301bed}
#coopLabels .echo.threat{color:#ffd5aa;border-color:#ffb470;background:#421909ef}
#coopLabels .echo.locked{color:#fff6ea;border-color:#ff8558;background:#8b2812f2}
#coopLabels .echo .bearingTip{border-color:currentColor}
`;

// Fit the projected bow, stern and mast tops, not just waterline centres.
// Outliers keep their bearings and can still be selected by name.
export function overview(boats,aspect,yaw=0,pitch=1.08,tangent=Math.tan(PI/8)){
  let cluster=boats.filter(b=>!b.dead&&SHIPS[b.ship]);
  if(!cluster.length)return {x:0,y:0,z:0,distance:96};
  if(cluster.length>2){
    const median=key=>cluster.map(b=>b[key]).sort((a,b)=>a-b)[cluster.length>>1];
    const mx=median('x'),mz=median('z');
    const r=cluster.map(b=>hypot(b.x-mx,b.z-mz)).sort((a,b)=>a-b);
    const cap=clamp(2.38*r[cluster.length>>1],130,290);
    const centre=cluster.filter(b=>hypot(b.x-mx,b.z-mz)<=cap);
    if(centre.length)cluster=centre;
  }
  const extent=(key,low)=>cluster.map(b=>b[key]+(low?-.5:.5)*SHIPS[b.ship].length);
  const midpoint=key=>.5*(min(...extent(key,true))+max(...extent(key,false)));
  const x=midpoint('x'),z=midpoint('z'),y=2.7;
  const dx=sin(yaw),dz=cos(yaw),up=sin(pitch),plan=cos(pitch);
  let distance=34;
  for(const b of cluster){
    const h=SHIPS[b.ship],a=b.heading||0;
    for(const along of sides)for(const side of sides){
      const u=b.x-x+sin(a)*h.length*.54*along+cos(a)*h.beam*.54*side;
      const v=b.z-z-cos(a)*h.length*.54*along+sin(a)*h.beam*.54*side;
      const across=u*dz+v*dx,ahead=u*dx-v*dz;
      for(const level of [-y,topOf(b)-y]){
        const depth=ahead*plan-level*up,height=ahead*up+level*plan;
        distance=max(distance,max(abs(across)/aspect,abs(height))*1.15/tangent-depth);
      }
    }
  }
  return {x,y,z,distance};
}
const sides=[-1,1];

export function attackClock(m,tick){
  const action=timing[m.phase];
  if(!action||!m.dangerRadius)return null;
  const elapsed=tick-m.started;
  if(elapsed<0||elapsed>=action.contact)return null;
  return {locked:!!m.locked||elapsed>=action.lock,
    progress:elapsed/action.contact,seconds:ceil((action.contact-elapsed)/6)/10};
}

export function seatLabels(boats,roster=boats){
  const byId=new Map();
  for(const b of roster)byId.set(b.seatId,b.displayName);
  for(const b of boats)byId.set(b.seatId,b.displayName);
  const seen=new Set(),repeated=new Set();
  for(const name of byId.values()){
    if(seen.has(name))repeated.add(name);
    seen.add(name);
  }
  return boats.map(b=>({name:b.displayName||'船只',suffix:!b.displayName||repeated.has(b.displayName)?num(b.seatId):''}));
}

// Labels use CSS pixels even when the renderer scales its drawing buffer.
// Try short vertical shifts, then horizontal offsets and finally a compact face.
export function positionPlate(item,area,used){
  const {x,y,width,edge,urgent}=item,h=27;
  const left=area.x,right=left+area.w,top=area.y,bottom=top+area.h;
  const initial=edge?y-h/2:y-h-8;
  const at=(w,dx,dy,mini)=>{
    const bh=mini?24:h;
    const p=zone(clamp(round(x-w/2+dx),ceil(left),Math.floor(right-w)),clamp(round(initial+dy),ceil(top),Math.floor(bottom-bh)),w,bh);
    if(w>area.w||bh>area.h||used.some(rect=>overlap(p,rect)))return null;
    p.mini=mini;used.push(p);return p;
  };
  for(const mini of [false,true]){
    if(mini&&urgent)break;
    const w=mini?24:width;
    if(edge&&!urgent&&!mini&&!item.fullName)continue;
    const hint=item.slot?.hint;
    if(hint&&hint.mini===mini&&hypot(hint.dx,hint.dy)<70){
      const p=at(w,hint.dx,hint.dy,mini);
      if(p)return p;
    }
    for(const dy of [0,-31,-62,38]){
      const p=at(w,0,dy,mini);
      if(p)return p;
    }
    const shift=mini?31:min(66,w*.69);
    for(const dy of [0,-31,38,-62])for(const sign of sides){
      const p=at(w,sign*shift,dy,mini);
      if(p)return p;
    }
    if(urgent||mini)for(const dy of [-93,69,-124,100])for(const sign of [0,-1,1]){
      const p=at(w,sign*(w+8),dy,mini);
      if(p)return p;
    }
  }
  // Dense portrait view: find the nearest remaining gap along occupied
  // edges. This recovers small pockets that a fixed row offset cannot hit.
  const w=urgent?width:24,bh=urgent?h:24,base=x-w*.5;
  if(w>area.w||bh>area.h)return null;
  const rows=[clamp(round(initial),ceil(top),Math.floor(bottom-bh)),ceil(top),Math.floor(bottom-bh)];
  for(const r of used)rows.push(ceil(r.y+r.h+3),Math.floor(r.y-bh-3));
  let best=null,score=Infinity;
  for(const ry of new Set(rows)){
    if(ry<top||ry+bh>bottom||(initial-ry)**2>score)continue;
    const spans=used.filter(r=>r.y<ry+bh+3&&r.y+r.h+3>ry).sort((a,b)=>a.x-b.x);
    let lx=ceil(left);
    for(let i=0;i<=spans.length;i++){
      const block=spans[i],rx=Math.floor((block?min(right,block.x-3):right)-w);
      if(lx<=rx){
        const px=clamp(round(base),lx,rx),cost=(px-base)**2+(initial-ry)**2;
        if(cost<score){score=cost;best=zone(px,ry,w,bh)}
      }
      if(block)lx=max(lx,ceil(block.x+block.w+3));
    }
  }
  if(best&&(urgent||score<=180**2)){
    best.mini=!urgent;used.push(best);return best;
  }
  return null;
}

function element(tag,cls,parent){
  const n=document.createElement(tag);
  n.className=cls;parent.append(n);
  return n;
}
function setPosition(el,x,y){el.style.transform='translate('+round(x)+'px,'+round(y)+'px)'}
function placePlate(slot,item,p){
  const {label,line,tip}=slot;
  if(!p){label.hidden=line.hidden=true;return}
  slot.hint={mini:p.mini,dx:p.x+p.w*.5-item.x,dy:p.y-(item.edge?item.y-p.h*.5:item.y-p.h-8)};
  const tx=clamp(item.x,p.x+9,p.x+p.w-9),ty=clamp(item.y,p.y,p.y+p.h);
  const dx=tx-item.x,dy=ty-item.y,len=hypot(dx,dy);
  tip.hidden=!item.edge;
  line.hidden=item.edge||len<6||len>=188;
  if(item.edge){
    const d=min((.5*p.w+7)/max(.01,abs(cos(item.angle))),(.5*p.h+7)/max(.01,abs(sin(item.angle))));
    tip.style.transform='translate(-50%,-50%) rotate('+item.angle+'rad) translateX('+d+'px) rotate(45deg)';
  }else if(!line.hidden){
    line.style.width=round(len)+'px';
    line.style.transform='translate('+round(item.x)+'px,'+round(item.y)+'px) rotate('+Math.atan2(dy,dx)+'rad)';
  }
  label.classList.toggle('mini',p.mini);label.style.width=p.w+'px';
  label.hidden=false;setPosition(label,p.x,p.y);
}

function borderPoint(x,y,behind,area){
  const x0=area.x+area.w*.5,y0=area.y+area.h*.5;
  const dx=(x-x0)*(behind?-1:1),dy=(y-y0)*(behind?-1:1);
  const off=behind||abs(dx)>area.w*.5||abs(dy)>area.h*.5;
  if(!off)return {x,y,edge:false};
  const scale=min((area.w*.5-15)/max(.01,abs(dx)),(area.h*.5-15)/max(.01,abs(dy)));
  return {x:x0+dx*scale,y:y0+dy*scale,angle:Math.atan2(dy,dx),edge:true};
}
function safeScreen(w,h,watch){
  const blocked=[],area=zone(13,15,w-26,h-30);
  const selector='[data-coop-avoid],#hud #journey,#hud #helmGuide,#hud #damage,#hud #velocity,#hud #challengeId,#hud .hud-tools,#hud #station,#hud #pads>div,#padHint,#signal';
  for(const node of document.querySelectorAll(selector)){
    const r=node.getBoundingClientRect();
    if(r.width<1||r.height<1||r.width>=w*.97&&r.height>=h*.92)continue;
    blocked.push(zone(r.left-3,r.top-3,r.width+6,r.height+6));
    if(!watch||!node.hasAttribute('data-coop-avoid'))continue;
    if(r.height>h*.32&&r.left+r.width<w*.42&&r.top<h*.3){
      const left=r.left+r.width+10;
      if(left>area.x){area.w-=left-area.x;area.x=left}
    }else if(r.width>w*.38&&r.top>h*.52)area.h=min(area.h,r.top-area.y-12);
    else if(r.height>h*.3&&r.left>w*.53)area.w=min(area.w,r.left-area.x-12);
    else if(r.width>w*.38&&r.bottom<h*.3&&r.bottom+10>area.y){
      area.h-=r.bottom+10-area.y;area.y=r.bottom+10;
    }
  }
  return {area,blocked};
}

function watchCamera(camera,home){
  const goal=new T.Vector3(),offset=new T.Vector3(),eye=new T.Vector3(),before=new T.Vector3();
  let descent=1,initialized=false,tracked=null,basePitch=1.08;
  return {
    get tracked(){return tracked},
    get basePitch(){return basePitch},
    clear(land){
      if(land&&initialized){
        before.copy(camera.position).sub(home).clampLength(20,105);
        before.y=max(16,before.y);descent=0;
      }else descent=1;
      initialized=false;tracked=null;basePitch=1.08;
    },
    land(dt,quiet){
      if(descent>=1)return;
      descent=quiet?1:min(1,descent+dt/.84);
      camera.position.lerp(eye.copy(home).add(before),1-smooth(descent));
      camera.lookAt(home);
    },
    place(s,data,dt,controls,area,quiet){
      const focus=data.boats.find(b=>b.seatId===data.focus&&!b.dead)||null;
      tracked=focus;
      const {orbit,elev,zoom}=controls,w=innerWidth,h=innerHeight;
      const swim=focus?.ship==='swim',board=isRider(focus?.ship);
      const yaw=orbit+(focus?(focus.heading||0)+(focus.ship==='surf'?.91:board?-.91:-.55):0);
      basePitch=board?.43:focus?.55:1.08;
      const pitch=clamp(basePitch+elev,focus?-75*PI/180:.29,81*PI/180);
      const fov=focus?54:45,tangent=Math.tan(fov*PI/360);
      let distance;
      if(focus){
        const hull=SHIPS[focus.ship];
        const aim=swim?.21:board?(focus.ship==='panel'?.34:.615):topOf(focus)*.31;
        goal.set(focus.x,waterline(s,focus,true)+aim,focus.z);
        if(board){
          const fraction=area.w<.92*area.h?.43:.324;
          distance=hull.length*max(1.23,.8*h/(area.w*2*tangent*fraction),1.04*h/(area.h*2*tangent));
        }else distance=max(hull.length*1.36+3.8,(hull.length*.49+1.56)*h/max(1,area.w)/tangent);
      }else{
        const fleet=overview(data.boats,area.w/area.h,yaw,pitch,tangent);
        goal.set(fleet.x,water(s,fleet.x,fleet.z)+fleet.y,fleet.z);
        distance=fleet.distance*h/area.h;
      }
      distance*=zoom;
      offset.set(-sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch)).multiplyScalar(distance);
      const blend=initialized&&!quiet?1-Math.exp(-max(0,dt)*9):1;
      home.lerp(goal,blend);
      camera.position.lerp(eye.copy(goal).add(offset),blend);
      camera.fov=fov;
      camera.setViewOffset(w,h,(w-area.w)/2-area.x,(h-area.h)/2-area.y,w,h);
      camera.lookAt(home);initialized=true;
    }
  };
}

export function createCoopFleet(scene,canvas,camera,home){
  const fleet=remoteFleet(scene),shot=watchCamera(camera,home);
  const layer=document.createElement('div');
  layer.id='coopLabels';layer.hidden=true;canvas.after(layer);
  element('style','',layer).textContent=fleetCSS;
  const slots=new Map(),marks=new Map(),targets=[],markers=[];
  const delivered=new Set(),pending=[];
  const measuring=document.createElement('canvas').getContext('2d');
  measuring.font='600 12px "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';
  const vp=new T.Matrix4(),clip=new T.Frustum(),bound=new T.Sphere(),pos=new T.Vector3();
  let data=null,watching=false,focus=0,phase=0,room=null,waiting=false,night=0;
  let proxy,screen,nextLayout=0,width=0,height=0,pressed=null,labels=0,compact=0;
  function project(x,y,z){
    pos.set(x,y,z).applyMatrix4(vp);
    if(!Number.isFinite(pos.x+pos.y+pos.z))return {x:width*.5,y:height,behind:false};
    return {x:width*(.5+.5*pos.x),y:height*(.5-.5*pos.y),behind:pos.z>=1||pos.z<=-1};
  }
  function focusAt(e){
    const start=pressed;pressed=null;
    if(!watching||start?.id!==e.pointerId||hypot(e.clientX-start.x,e.clientY-start.y)>7)return;
    let nearest=Infinity,id=0;
    for(const {head,stern,radius,seatId} of targets){
      const dx=stern.x-head.x,dy=stern.y-head.y;
      const u=clamp(((e.clientX-head.x)*dx+(e.clientY-head.y)*dy)/max(.001,dx*dx+dy*dy),0,1);
      const d=hypot(head.x+u*dx-e.clientX,head.y+u*dy-e.clientY);
      if(d<radius&&d<nearest){id=seatId;nearest=d}
    }
    if(id)data.onFocus?.(id);
  }
  canvas.addEventListener('pointerdown',e=>{
    pressed=watching&&e.button===0&&e.isPrimary!==false?{x:e.clientX,y:e.clientY,id:e.pointerId}:null;
  });
  canvas.addEventListener('pointermove',e=>{
    if(pressed&&hypot(e.clientX-pressed.x,e.clientY-pressed.y)>7)pressed=null;
  });
  canvas.addEventListener('pointerup',focusAt);
  canvas.addEventListener('pointercancel',()=>{pressed=null});

  function remove(table,id){
    const {label,line}=table.get(id);
    label.remove();line.remove();table.delete(id);
  }
  function clear(land=false){
    for(const id of slots.keys())remove(slots,id);
    for(const id of marks.keys())remove(marks,id);
    layer.hidden=true;labels=compact=0;
    fleet.clear();shot.clear(land);camera.clearViewOffset();
    data=proxy=screen=pressed=null;focus=0;
    delivered.clear();pending.length=0;
    markers.length=targets.length=0;watching=waiting=false;room=null;night=0;
  }
  function set(d){
    if(!d){clear();return true}
    const changed=data&&(room!==d.roomId||watching!==!!d.watch||waiting!==!!d.waiting);
    if(changed)clear(watching&&!d.watch);
    const reset=!data||focus!==(d.focus||0);
    data=d;room=d.roomId;watching=!!d.watch;focus=d.focus||0;waiting=!!d.waiting;
    // Replays can sample a single snapshot many times at slow speed.
    for(const e of d.events||[]){
      if(!['Sunk','Abandoned','CollisionResolved'].includes(e.type))continue;
      const key=e.eventId??e.roomEventSeq??e;
      if(delivered.has(key))continue;
      delivered.add(key);pending.push(e);
      if(delivered.size>96)delivered.delete(delivered.values().next().value);
    }
    if(reset)nextLayout=0;
    const countdown=d.countdown??60;
    night=waiting?smooth(clamp(countdown/10,0,1)):0;
    return reset;
  }
  function makeSlot(table,id,boat){
    const line=element('div','thread',layer),label=element('div',boat?'plate':'echo',layer);
    const title=element('bdi','',label),tip=element('i','bearingTip',label);
    line.hidden=tip.hidden=label.hidden=true;
    const slot={label,line,title,tip,stamp:'',death:null};
    if(boat){
      slot.short=element('em','',label);slot.health=element('span','vitals',label);
      label.dataset.seat=String(id);
      label.setAttribute('role',watching?'button':'img');
      if(watching){
        label.onclick=()=>data?.onFocus?.(id);
        label.tabIndex=-1;
      }
    }
    table.set(id,slot);return slot;
  }
  function boatSlot(b,identity,time){
    let slot=slots.get(b.seatId);
    if(slot&&(slot.life!==b.lifeId||slot.ship!==b.ship)){
      remove(slots,b.seatId);slot=null;
    }
    if(!slot){
      slot=makeSlot(slots,b.seatId,true);
      slot.life=b.lifeId;slot.ship=b.ship;slot.height=topOf(b);
      if(b.dead)slot.death=time-3;
    }
    slot.live=true;
    if(b.dead){slot.death??=time;return slot}
    slot.last=b;
    slot.death=null;
    const stamp=[identity.name,identity.suffix,b.avatarId,b.avatarSetVersion,b.offline].join('|');
    if(stamp!==slot.stamp){
      slot.stamp=stamp;
      slot.label.querySelector('svg')?.remove();
      slot.label.prepend(avatar(b.avatarId,22,b.avatarSetVersion));
      slot.title.textContent=identity.name;slot.short.textContent=identity.suffix;
      slot.short.hidden=!identity.suffix;
      const title=identity.name+identity.suffix+' · '+avatarLabel(b.avatarId,b.avatarSetVersion)+(b.offline?' · 暂时失联':'');
      slot.label.setAttribute('aria-label',(watching?'跟随 ':'')+title);
      slot.label.title=title;slot.label.classList.toggle('isAway',!!b.offline);
      slot.width=ceil(measuring.measureText(identity.name).width)+43+(identity.suffix?30:0);
    }
    const hp=b.health??1;
    slot.health.hidden=hp>.75;
    if(hp<=.75)slot.health.style.transform='scaleX('+clamp(hp,.03,1)+')';
    slot.label.classList.toggle('pinned',focus===b.seatId);
    return slot;
  }
  function mark(id,x,y,z,title,width,cls,priority,urgent){
    const slot=marks.get(id)||makeSlot(marks,id,false);slot.live=true;
    if(slot.stamp!==title){slot.stamp=title;slot.title.textContent=title}
    if(slot.label.className!==cls)slot.label.className=cls;
    const p=project(x,y,z);
    const coord=borderPoint(p.x,p.y,p.behind,screen.area);
    markers.push({...coord,slot,width,priority,urgent,icon:false});
  }
  function signals(s,tick){
    for(const m of s.monsters){
      const clock=attackClock(m,tick);
      if(!clock)continue;
      const x=m.targetX,z=m.targetZ,r=m.dangerRadius;
      const label=(m.phase==='slam'?'重击':'轻扫')+(clock.locked?'锁定':'预警')+' · '+clock.seconds.toFixed(1)+'s';
      fleet.warning(x,z,r,clock.locked,clock.progress);
      mark('strike'+m.attackId,x,water(s,x,z)+1.02,z,label,116,clock.locked?'echo threat locked':'echo threat',-5000,true);
    }
    for(const item of data.supplies||[]){
      if(item.claimed||item.expires<=tick)continue;
      const {x,z,marked}=item,distance=hypot(x-s.x,z-s.z);
      const y=fleet.wood(item);
      const title=(marked?'已标记':'浮木')+' · '+round(distance)+'m'+(marked?' · '+ceil((item.expires-tick)/60)+'s':'');
      mark('wood'+item.id,x,y+.55,z,title,marked?141:101,marked?'echo marked':'echo',
        marked?-190:11+distance,true);
    }
  }

  function drawBoat(s,b,identity,dt){
    const h=SHIPS[b.ship];
    if(!h||b.seatId===data.self)return;
    const slot=boatSlot(b,identity,phase);
    const sink=b.dead?clamp((phase-slot.death)/1.84,0,1):0;
    if(sink>=1){slot.label.hidden=slot.line.hidden=true;return}
    const selectedBoat=b.seatId===focus;
    const distance=hypot(b.x-s.x,b.z-s.z),height=topOf(b);
    const gap=distance-.5*(h.length+(watching?0:SHIPS[s.id].length));
    const viewGap=watching?hypot(camera.position.x-b.x,camera.position.y-s.y,camera.position.z-b.z)-h.length*.5:gap;
    const near=selectedBoat||viewGap<(slot.near?37:31);
    slot.near=near;
    const y=waterline(s,b,near)-sink*sink*(height+h.beam+2);
    bound.center.set(b.x,y+height*.36,b.z);
    const detached=b.ship==='panel'&&b.lostAt>=0&&(b.tick??s.tick)>=b.lostAt;
    bound.radius=b.ship==='panel'?(detached?6.8:2.81):b.ship==='swim'?1.62:max(h.length*.65,height*.75);
    const visible=clip.intersectsSphere(bound);
    if(visible&&distance<885)fleet.put(b,y,near,distance,sink);
    if(b.dead){slot.label.hidden=slot.line.hidden=true;return}
    // Anchor to the higher of the visible deck and mast. After a break a
    // slow descent keeps the text upright and clear of the damaged ship.
    slot.height=height>=slot.height?height:max(height,slot.height-dt*7.7);
    const a=b.heading||0,dx=sin(a)*h.length*.47,dz=-cos(a)*h.length*.47;
    const deck=h.beam*.34,slope=sin(b.pitch||0)*h.length*.47;
    const head=b.ship==='panel'&&!detached?project(b.x+1.56*sin(a)+.33*cos(a),y+.42+1.56*sin(b.pitch||0),b.z-1.56*cos(a)+.33*sin(a)):
      project(b.x+dx,y+deck+slope,b.z+dz);
    const stern=project(b.x-dx,y+deck-slope,b.z-dz);
    const center=project(b.x,y+deck,b.z);
    const chin=b.ship==='swim'?.72:isBoard(b.ship)?.56*(1-(b.stance||0)):0;
    const top=project(b.x+sin(a)*chin,y+max(deck,slot.height*max(.25,cos(b.roll||0)))+sin(b.pitch||0)*chin,b.z-cos(a)*chin);
    const highest=min(...[head,stern,top,center].filter(p=>!p.behind).map(p=>p.y));
    const anchor=borderPoint(center.x,center.y,center.behind,screen.area);
    if(!anchor.edge&&Number.isFinite(highest))anchor.y=clamp(highest,screen.area.y+31,screen.area.y+screen.area.h);
    if(watching&&visible&&!head.behind&&!stern.behind){
      const radius=clamp(heightPixels(h.beam,b.x,y,b.z)*.65,10,45);
      targets.push({head,stern,radius,seatId:b.seatId});
    }
    const approach=((b.vx-s.vx)*(s.x-b.x)+(b.vz-s.vz)*(s.z-b.z))/max(distance,1);
    const risk=!watching&&gap<max(8,approach*.82);
    const priority=selectedBoat?-1000:risk?-360:anchor.edge?2450:Math.floor(distance/4)*4;
    markers.push({...anchor,slot,width:slot.width,priority:priority+b.seatId*.001,urgent:selectedBoat,icon:true,fullName:data.boats.length<=6||risk});
  }
  function heightPixels(size,x,y,z){
    return size*height/(2*Math.tan(camera.fov*PI/360)*max(1,hypot(camera.position.x-x,camera.position.y-y,camera.position.z-z)));
  }
  function present(){
    labels=compact=0;
    const occupied=screen.blocked.slice();
    markers.sort((a,b)=>a.priority-b.priority);
    for(const item of markers){
      const p=positionPlate(item,screen.area,occupied);
      if(p&&item.icon){labels++;if(p.mini)compact++}
      placePlate(item.slot,item,p);
    }
    for(const table of [slots,marks])for(const [id,slot] of table)if(!slot.live)remove(table,id);
  }
  function prepare(s,dt,time,quiet,controls){
    phase=time;
    if(!screen||width!==innerWidth||height!==innerHeight||time>=nextLayout){
      width=innerWidth;height=innerHeight;
      screen=safeScreen(width,height,watching);
      nextLayout=time+.24;
    }
    if(!watching){
      shot.land(dt,quiet);return s;
    }
    shot.place(s,data,dt,controls,screen.area,quiet);
    // A view origin for the water grid and mist, never an occupied vessel.
    if(!proxy||Object.getPrototypeOf(proxy)!==s){
      proxy=Object.assign(Object.create(s),{seatId:0,speed:0,vx:0,vz:0,heading:0,pitch:0,roll:0,yawRate:0,_side:0,
        event:null,hit:0,breaker:null,dead:false,flood:0,cabin:null,rig:null});
    }
    proxy.x=home.x;proxy.z=home.z;
    proxy.y=proxy._surface=water(s,home.x,home.z);
    return proxy;
  }
  function paint(s,dt,quiet,dive=0){
    if(layer.hidden!==(dive>.16))layer.hidden=dive>.16;
    camera.updateMatrixWorld();
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    clip.setFromProjectionMatrix(vp);
    markers.length=targets.length=0;
    for(const table of [slots,marks])for(const slot of table.values())slot.live=false;
    fleet.begin(s,phase,pending,quiet);
    // Roster updates normally remove a victim immediately. Finish the local
    // sinking shot using the last pose, without reviving a previous life.
    for(const e of pending){
      if(e.type!=='Sunk'&&e.type!=='Abandoned')continue;
      const slot=slots.get(e.seatId);
      if(!slot?.last||slot.ghost||slot.life!==e.lifeId)continue;
      slot.ghost={...slot.last,dead:true};slot.death=phase;
    }
    pending.length=0;
    const identities=seatLabels(data.boats,data.roster||data.boats);
    for(let i=0;i<data.boats.length;i++){
      const b=data.boats[i],ghost=slots.get(b.seatId)?.ghost;
      drawBoat(s,ghost&&ghost.lifeId===b.lifeId?ghost:b,identities[i],dt);
    }
    for(const slot of slots.values()){
      if(!slot.live&&slot.ghost&&phase-slot.death<1.84)drawBoat(s,slot.ghost,null,dt);
    }
    signals(s,data.tick??s.tick);
    fleet.end();present();
  }
  function prime(s){
    // One instance primes the batched hull, swimmer, and dynamic foam
    // shader variants behind the cover. Never join a room or show a tag.
    fleet.begin(s,0);
    fleet.put({ship:'surf',x:0,z:0,vx:0,vz:-5,heading:0,stance:.4,lean:0},0,true,0);
    fleet.end();
  }
  return {set,clear,prepare,paint,prime,get watch(){return watching},get active(){return !!data},
    get tracked(){return shot.tracked},get basePitch(){return shot.basePitch},
    get night(){return night},get focused(){return !!focus},
    info:()=>({...fleet.info(),labels,compact,watching,focus,night,signals:marks.size})};
}
