import * as T from 'three';
import { TAU,sides,paint,plus,lerp,mix,clamp } from './kit.js';
import { W, DECK, MAST_Z, hash, rigTime, atMooring } from './galleon-wood.js';

const {sin,cos,abs,PI}=Math;
const linen=[0xeacfa0,0xe4c694,0xd8bd8f,0xf1dab1,0xe4cfa8,0xe9d2ab,0xe0ba89]
  .map(c=>paint(c,.82,.01,.035));
const shadow=paint(0x9b7854,.72,.01);
const edge=paint(0x8b3929,.71,.01,.033);
const ink=paint(0x183444,.71,.01,.017);
const flag=paint(0xa2261b,.67,.01,.065);
const clothGold=paint(0xf1b348,.68,.01,.083);
const rigging=[
  {top:14.2,radius:.176,ladder:2.59,tiers:[[9.12,8.68,3.86],[12.98,6.63,3.44]]},
  {top:16,radius:.207,ladder:3.01,tiers:[[10.46,10.27,4.56],[14.72,7.85,3.89]]},
  {top:12.88,radius:.159,ladder:2.764,tiers:[[9.12,6.11,2.84],[11.86,4.67,2.365]]}
];
const axis=new T.Vector3();

// Capture only this subassembly's vertices. A yard, its reef lines, seams and
// all canvas panels can deform in one indexed draw without per-frame meshes.
function deform(batch,start,precompute,update){
  const raw=batch.opaque.p;
  const bind=[];
  for(let i=start;i<raw.length;i+=3) bind.push(precompute(raw[i],raw[i+1],raw[i+2]));
  let attr;
  return (...params)=>{
    if(!attr){
      const mesh=batch.node.children.find(n=>n.isMesh);
      attr=mesh.geometry.attributes.position;
      attr.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled=false;
    }
    const pos=attr.array;
    for(let j=0;j<bind.length;j++) update(pos,start+3*j,bind[j],...params);
    attr.needsUpdate=true;
  };
}

function rosette(b,pt,scale){
  // An eight-point navigator's star and crescent painted directly on the sail.
  for(const side of sides){
    const m=(x,y)=>pt(x*scale,.464+y*scale,.048*side);
    for(let j=0;j<8;j++){
      const a=TAU*j/8,r=j%2?.146:.24, h=j%2?.273:.407;
      const u=cos(a)*r,v=sin(a)*h;
      for(const s of sides){
        const rows=[];
        for(let i=0;i<=6;i++){
          const t=i/6,p=1-t;
          rows.push([m(u*t,v*t),m(u*t+s*.045*sin(a)*p,v*t-s*.094*cos(a)*p)]);
        }
        b.strip(s<0?ink:edge,rows);
      }
    }
    const circle=[];
    for(let j=0;j<=32;j++){
      const a=TAU*j/32;
      circle.push([m(.164*cos(a),.295*sin(a)),m(.184*cos(a),.33*sin(a))]);
    }
    b.strip(ink,circle);
  }
}

function membrane(b,tier,mi,ti){
  const [height,w,h]=tier,top=height-DECK,half=w*.5;
  const start=b.opaque.p.length, phase=mi*2.17+ti*9.15;
  const n=mi===1?20:16, m=9;
  const pt=(u,v,z=0)=>[u*half,top-v*h,-.119+z];
  // Short canvas widths are laced individually. Ragged loose corners and
  // missing cloth between some seams leave daylight through the sail.
  const grid=(j,k)=>{
    const u=j*2/n-1,v=k/m;
    const wear=hash(j+13.4*mi+8.8*ti);
    const notch=k===m?(wear<.15?.115:wear*.033):0;
    return pt(u,v-notch);
  };
  for(let j=0;j<n;j++){
    const color=linen[Math.floor(hash(phase+j*3.7)*linen.length)];
    const hole=(j===1 && ti===0)||(j===n-4&&mi===0&&ti===1);
    const c=(j===0||j===n-1)?edge:color;
    const rows=[];
    for(let k=0;k<m;k++){
      const p=grid(j,k),q=grid(j+1,k),r=grid(j+1,k+1),s=grid(j,k+1);
      if(hole&&k===6) {
        if(rows.length>1) b.strip(c,rows);
        rows.length=0;
        const cut=lerp(p,r,.71);
        b.cap(c,[p,q,cut]);
        b.cap(c,[s,lerp(s,r,.43),lerp(s,p,.718)]);
      } else if(k===m-1&&hash(phase+2*j)<.081) {
        b.cap(c,[p,q,s]);
      } else {
        if(!rows.length) rows.push([p,q]);
        rows.push([s,r]);
      }
    }
    if(rows.length>1)b.strip(c,rows);
    const seam=Array.from({length:m+1},(_,k)=>grid(j,k));
    if(j===0||j===n-1||j%2===0) b.tube(j===0?W.draw:shadow,seam,j===0?.023:.012,4,false);
  }
  b.tube(W.draw,Array.from({length:m+1},(_,k)=>grid(n,k)),.02,4);
  b.tube(shadow,Array.from({length:n+1},(_,i)=>grid(i,m)),.019,4,false);
  for(const s of sides){
    for(const v of [.292,.711]){
      b.strip(v>.5?shadow:W.draw,Array.from({length:n+1},(_,j)=>{
        const x=j*2/n-1;
        return [pt(x,v,s*.018),pt(x,v+.011,s*.018)];
      }));
    }
  }
  if(mi===1&&ti===0) rosette(b,pt,1);
  // Sails shorten by gathering their bunt into broad folds under the spar.
  // Their hems stay attached, including when billowing or losing whole strips.
  const movement=deform(b,start,(x,y,z)=>{
    const u=x/half,v=(top-y)/h,a=(v*PI);
    const fold=sin(u*25+phase);
    const rip=clamp((hash(Math.round((u+1)*n/2)+phase)-.32)*1.51);
    return {x,u,v,z,depth:h*v,cut:rip*v,
      curl:(1-u*u)*v*v,
      billow:sin(a)*(.82-.64*u*u)+.138*(1-u*u)*v,
      twist:sin(u*31+a*2.36+phase)*.053,
      ripple:cos(phase+u*8.2+a*3.1),flake:sin(phase+u*8.2+a*3.1),
      bundle:.195*sin(a*2.8+fold*.72)+.081*fold};
  },(out,idx,p,area,damage,load,a,c)=>{
    const gathered=1-area;
    const travel=p.depth*area*(1-damage*(.23+p.cut*.68));
    const flutter=(p.ripple*a+p.flake*c)*p.v*(.038+load*.051+damage*.109);
    const twist=(mi===2&&ti===0)?.13*(p.u+.94):0;
    out[idx]=p.x*(1-p.v*(.037+.046*area)) + flutter*.33;
    out[idx+1]=top-travel*(1-twist)+area*(p.curl*.367+flutter)-gathered*(p.v*.412+.171*p.bundle);
    out[idx+2]=p.z-area*(p.billow*(.46+.53*load)+p.twist+flutter)+gathered*p.bundle;
  });
  return (area,damage,load,t)=>{
    const a=t*(3.1+1.6*load)+phase;
    movement(area,damage,load,sin(a),cos(a));
  };
}

function forestaysail(b){
  // A triangular staysail between the sprit and foretop gives the vessel a
  // sailing silhouette even when viewed end-on to the square yards.
  const start=b.opaque.p.length;
  const n=12;
  const pt=(u,v,d=0)=>[u,.065+v,d];
  for(let j=0;j<n;j++){
    const rows=[];
    for(let i=0;i<=8;i++){
      const v=i/8;
      rows.push([pt(j/n,v),pt((j+1)/n,v)]);
    }
    b.strip(j===0?edge:linen[(3*j)%linen.length],rows);
  }
  for(const side of sides) for(const v of [0,.41,.77]){
    b.strip(shadow,Array.from({length:n+1},(_,j)=>[pt(j/n,v,side*.018),pt(j/n,v+.012,side*.018)]));
  }
  return deform(b,start,(x,y,z)=>({u:x,v:y-.065,d:z}),(p,j,k,area,wear,sheet,t,broken)=>{
    const height=k.v, base=1-height;
    const full=(.044+area*.956)*(1-wear*.44);
    const swing=sin(k.u*PI)*base*.531*full;
    const path=base*(1-broken);
    p[j]=swing+sheet*1.252*k.u*path+sin(13*k.u-3.6*t)*.062*path+k.d;
    p[j+1]=10.96-height*.02-8.421*base+.216*k.u*path;
    p[j+2]=-5.175*path-.037+3.942*k.u*path*full-.242*swing;
  });
}

function pennant(b,mi,top){
  const length=[1.57,2.46,1.41][mi],h=[.44,.72,.39][mi];
  const start=b.opaque.p.length;
  const pt=(t,r)=>[.076*t,top-.067-h*r*(1-t*.31),length*(t-.248*t**4*(1-abs(r-.5)*2))];
  const n=13;
  for(let i=0;i<n;i++){
    const a=i/n,c=(i+1)/n;
    for(const [r0,r1,color] of [[0,.115,clothGold],[.115,.5,flag],[.5,.885,flag],[.885,1,clothGold]]){
      b.quad(color,pt(a,r0),pt(c,r0),pt(c,r1),pt(a,r1));
    }
  }
  return deform(b,start,(x,y,z)=>({x,y,z,f:z/length}),(p,i,q,t,wind)=>{
    const v=q.f,wrinkle=sin(v*10.1-5.64*t+mi*2.58);
    p[i]=q.x+v*(.36*wrinkle+sin(2.65*t+mi)*.18+wind*.472);
    p[i+1]=q.y-v*(.147+.085*cos(v*8.81-5.64*t+.118*mi));
    p[i+2]=q.z+v*.071*wrinkle;
  });
}

function spar(b,i,top,r,h){
  b.tube(W.oak,[[0,0,0],[0,h-.27,0],[0,h+.48,0],[0,top-.092,0]],[r,r*.787,r*.628,r*.35],12);
  for(let j=0;j<10;j++){
    const y=(top-.32)*j/10+.267,radius=r*(j>6?.82:.99);
    b.rod(j%3===1?W.brass:W.iron,[0,y,0],[0,y+.081,0],radius,9);
  }
  // Open combat top with a timber floor, projecting trestle and guard rim.
  const rad=i===2?.502:.681;
  b.rod(W.truss,[0,h-.426,0],[0,h-.044,0],[r*1.52,rad],10);
  b.rod(W.brass,[0,h-.077,0],[0,h+.013,0],rad+.045,10);
  b.hoop(W.oak,[0,h+.432,0],rad,.045,1,12,5);
  for(let j=0;j<8;j++){
    const a=j*PI/4,x=cos(a)*rad,z=sin(a)*rad;
    b.rod(W.dark,[x,h,z],[x,h+.428,z],.031,4);
  }
  b.rod(W.brass,[0,top-.393,0],[0,top,0],r*.447,8);
  b.ball(W.gold,[0,top-.033,0],r*.573,null,7,4);
  if(i===1){
    b.rod(W.fire,[0,top-.284,0],[0,top-.141,0],.094,8);
    b.glow([0,top-.203,0],0xffb94b,1.99,.68);
  }
}

function shrouds(b,ship,i,z,h,ladder,top) {
  const start=b.opaque.p.length;
  for(const s of sides){
    const x=s*ladder;
    const lo=v=>[x,.911,v*1.024];
    const hi=v=>[s*.51,h-.089,v*.294];
    for(let j=0;j<4;j++){
      const k=j/1.5-1, a=lo(k),c=hi(k);
      b.rod(W.stay,a,c,j===0||j===3?.036:.024,5);
      b.rod(W.hemp,a,lerp(a,c,.064),.053,5);
      b.rod(W.truss,[x,.674,a[2]],a,.048,5);
      const foot=[x,DECK+.694,z+a[2]];
      const pin=plus(foot,[0,-.171,0]);
      ship.core.rod(W.truss,[x,DECK,z+a[2]],pin,.066,5);
      ship.core.rod(W.iron,pin,foot,.048,6);
      ship.core.rod(W.truss,plus(foot,[-.056,0,0]),plus(foot,[.056,0,0]),.116,7);
      ship.core.rod(W.brass,plus(foot,[-.072,0,0]),plus(foot,[.072,0,0]),.047,6);
    }
    const count=i===1?16:12;
    for(let j=1;j<count;j++){
      const v=j/count;
      b.rod(W.hemp,lerp(lo(-1),hi(-1),v),lerp(lo(1),hi(1),v),.017,4);
    }
    b.rod(W.stay,lo(.81),[0,top-.87,0],.021,5);
    b.rod(W.stay,[s*.41,h+.062,0],[0,top-.58,0],.024,5);
    if(i!==1){
      const p=i===0?[s*.079,4.25-DECK,-12.71-z]:[s*2.19,3.131-DECK,12.55-z];
      b.rod(W.stay,p,[0,top-1.34,0],.036,5);
      b.rod(W.hemp,p,[0,h-.123,0],.024,5);
    }else{
      b.rod(W.stay,[s*2.661,.869,-5.94],[0,h-.192,0],.023,5);
      b.rod(W.stay,[s*2.502,.869,6.27],[0,h-.177,0],.027,5);
    }
  }
  return deform(b,start,(x,y,z)=>({x,y,z,q:clamp(1-y/h)}),(dest,k,p,t,broken)=>{
    // Once released the ends lash in the air rather than rotating rigidly
    // through the hull as if the deck were still fastened to the mast.
    const q=broken*p.q;
    dest[k]=p.x*(1-q*.931)+q*.411*sin(t*7.8+p.y*3.8);
    dest[k+1]=p.y-q*(.691+.244*cos(t*4.33+p.z*2.2));
    dest[k+2]=p.z*(1-q*.864)+q*.639*cos(t*6.21+p.x*2.7);
  });
}

function crossbar(b,[height,width],top,ti){
  const y=height-DECK,w=width*.5;
  for(const s of sides){
    const p=(u,h=0)=>[s*u*w,y+h,-.133];
    b.rod(W.oak,p(0),p(1),[.124,.062],8);
    b.rod(W.bronze,p(.122),p(.141),.136,7);
    b.rod(W.draw,p(.911),p(.946),.085,7);
    b.rod(W.brass,p(.977),p(1.014),.073,7);
    b.rod(W.stay,p(.94),[0,Math.min(top-.361,y+(ti?1.041:3.197)),0],.026,5);
    b.rod(W.hemp,p(.982),[0,Math.min(top-.084,y+(ti?1.293:3.86)),0],.015,4);
    const pulley=p(.889,-.139);
    b.rod(W.iron,p(.887),pulley,.029,5);
    b.rod(W.truss,plus(pulley,[0,0,-.055]),plus(pulley,[0,0,.053]),.122,8);
    b.rod(W.gold,plus(pulley,[0,0,-.063]),plus(pulley,[0,0,.061]),.05,6);
    b.tube(W.rope,[p(.86,-.15),p(.71,-.39),p(.541,-.458),p(.318,-.364),p(.165,-.084)],.021,4);
  }
}

function makeMast(book,ship,i){
  const {top:peak,radius,ladder,tiers}=rigging[i], z=MAST_Z[i];
  const top=peak-DECK,h=tiers[0][0]-DECK+.471;
  const parent=book.part('drive','mast '+i,{
    mast:true,weight:i===1?1.18:.93,
    motion:{kind:'rig',rig:'mast',index:i,material:'wood',float:8},
    getHealth:s=>{
      const m=s.rig?.masts?.[i];
      return m?m.off?0:Math.max(.08,m.hp??1):s.parts?.drive??1;
    }
  });
  ship.core.rod(W.truss,[0,DECK-.023,z],[0,DECK+.23,z],[radius*1.96,radius*1.46],10);
  ship.core.rod(W.brass,[0,DECK+.17,z],[0,DECK+.215,z],radius*1.575,10);
  const trunk=parent.joint('mast pivot '+i,[0,DECK,z]);
  spar(trunk,i,top,radius,h);
  const ratlines=shrouds(trunk,ship,i,z,h,ladder,top);
  const fore=i===0?trunk.joint('triangular forestaysail'):null;
  const jib=fore?forestaysail(fore):null;
  const spars=trunk.joint('yardarms '+i);
  const cloth=spars.joint('reefable canvas '+i);
  const animate=tiers.map((tier,j)=>{
    crossbar(spars,tier,top,j);
    return membrane(cloth,tier,i,j);
  });
  const banner=pennant(cloth,i,top);
  let lastT=-100,lastArea=-1,lastTear=-1,lastBounds=-1,snapped=false;
  book.tick.push(s=>{
    if(parent.piece.free) return;
    const m=s.rig?.masts?.[i],t=rigTime(s),moored=atMooring(s);
    const tilt=m?.tilt??0, loose=m?.hp===0, area=clamp(m?.area??1);
    const pressure=moored?.591+.123*sin(t*1.41+i):clamp(m?.load??.42,0,1.86);
    const lost=1-clamp(m?.sail??1);
    const sheet=moored?-.36+.047*i+.068*sin(t*.86+i*.29):(m?.sheet??s.sailAngle??0);
    axis.set(m?.dz??0,0,-(m?.dx??1));
    if(axis.lengthSq()<.001) axis.set(0,0,-1);
    trunk.node.quaternion.setFromAxisAngle(axis.normalize(),tilt);
    spars.node.rotation.y=sheet + sin(t*2.41+i)*(.012+pressure*.024);
    const torn=loose?clamp(.17+tilt*2.65):0;
    if(loose||snapped) ratlines(t,torn);
    snapped=loose;
    if(t-lastT<.030&&t>=lastT&&lastArea===area&&lastTear===lost&&!loose) return;
    for(const move of animate) move(area,lost,pressure,t);
    banner(t,sheet);
    if(jib) {
      jib(area,lost,sheet,t,torn);
      const geo=fore.node.children[0].geometry;
      geo.computeVertexNormals();
    }
    const geo=cloth.node.children[0].geometry;
    geo.computeVertexNormals();
    if(lastArea<0 || m?.off || Math.abs(lastBounds-area)>.06 || (area!==lastBounds&&(area===0||area===1))){
      geo.computeBoundingBox();
      if(fore) fore.node.children[0].geometry.computeBoundingBox();
      lastBounds=area;
    }
    lastArea=area;lastTear=lost;lastT=t;
  });
}

export function buildRig(book,ship){
  for(let i=0;i<3;i++) makeMast(book,ship,i);
}
