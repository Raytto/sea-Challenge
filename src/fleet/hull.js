import { ShapeUtils, Vector2 } from 'three';
import { M, lerp, mix, sides } from './kit.js';

// When the aft shell is torn off, the drive and steering may still work.
// Mount these to the keel's internal engine bearers, not the departing skin.
function exposedFrame(core,at,fore,aft,floor,split,size) {
  const id=core.node.parent.userData.shipId;
  // Offset, height, termination, section radius and steering crossbar.
  const [x,y,z,r,beam]={
    kayak:[.041,.154,1.752,.016,.066], rib:[.221,.192,2.028,.04,.371],
    speed:[.657,.104,3.503,.069,.943], sail:[.127,.073,4.157,.048,.186],
    yacht:[.828,.043,7.065,.092,1.278]
  }[id];
  const frame=core.joint('engine bearers');
  frame.node.visible=false;
  frame.rod(M.steel,[-beam,y,z],[beam,y,z],r,8);
  for(const s of sides) {
    frame.box(M.graphite,[s*x,y,(aft+z)/2],[r*2.16,r*2.48,z-aft+.06],r*.44);
    frame.rod(M.steel,[s*x,y,aft],[s*x*.47,y+.054*size,z],r*.55,7);
    if(id==='speed'||id==='yacht') {
      const high=id==='speed'?.619:.738;
      for(const t of [.246,.758]) {
        frame.rod(M.graphite,[s*x,y,mix(aft,z,t)],[s*x,high,mix(aft,z,t)],r);
      }
      frame.rod(M.steel,[s*x,high,mix(aft,z,.227)],[s*x,high,mix(aft,z,.893)],r*.79);
      frame.rod(M.graphite,[s*x,y,z],[s*x,-.205,z],r*1.3);
    }
    if(id==='yacht') frame.rod(M.steel,[s*x,.703,6.911],[s*.393,.791,6.949],r*.74);
    if(id==='sail'||id==='yacht') frame.rod(M.steel,[s*beam,y,z],[s*beam*.94,-.117,z],r);
  }
  const cuts=[];
  for(const [key,depth,dir] of [['bow',fore,-1],['stern',aft,1]]) {
    const lip=core.joint('fractured '+key);
    lip.node.visible=false;
    const [,w,,keel]=at(depth), span=w*split*.98;
    for(let i=0;i<13;i++) {
      const a=span*(2*i/13-1), b=a+2*span/13, bend=(i*7%11)/10;
      const left=[a,floor,depth],right=[b,floor,depth];
      const end=[mix(a,b,.26+.48*bend),floor-(.24-.33*bend)*(floor-keel),depth+dir*(.022+.181*bend)*size];
      lip.cap(i%3===1?M.steel:M.charcoal,[left,right,end]);
      lip.rod(M.steel,right,end,.0041*size,5);
    }
    cuts.push([key,lip.node]);
  }
  // Beneath a missing chine, expose longitudinal stringers, broken skins,
  // live cable runs and torn ribs. They are attached to the surviving keel.
  for(const side of sides) {
    const key=side<0?'port':'starboard';
    const wall=core.joint(key+' exposed frames');
    wall.node.visible=false;
    const n=Math.max(5,Math.ceil((aft-fore)/(.536*size)));
    const scar=i=>.5+.5*Math.sin(i*22.067+side*1.74)*Math.cos(i*4.82);
    const point=(j,v,out=.032)=>{
      const z=mix(fore,aft,j/n);
      const [,w,h,k]=at(z),bottom=k+(h-k)*.168;
      return [side*w*(split+(1-split)*out),mix(bottom,floor,v),z];
    };
    const r=clampRadius(size,at((aft+fore)/2)[1]*(1-split));
    const rows=Array.from({length:n+1},(_,i)=>[point(i,.023),point(i,.995)]);
    wall.strip(M.graphite,rows);
    for(let j=0;j<n;j++) {
      const jag=scar(j);
      const upright=point(j+.093,.909,.221),foot=point(j+.036,.067,.158);
      wall.tube(M.steel,[foot,upright,point(j+.068+.146*jag,1.18+.36*jag,.36+jag*.22)],
        [r*.94,r*.82,r*.32],5);
      if(j%3!==1) wall.rod(M.charcoal,point(j+.038,.123,.104),point(j+.973,.788,.125),r*.641,5);
      const a=point(j,.892,.164),b=point(j+1,.901,.188);
      const jagged=point(j+.27+jag*.46,.982+.312*jag,.238+.414*jag);
      wall.cap(j%4===0?M.steel:M.cream,[a,jagged,b]);
      wall.cap(M.graphite,[a,point(j,.797,.09),jagged]);
      wall.rod(M.silver,b,jagged,r*.267,4);
      wall.cap(j%3?M.navy:M.rubber,[point(j,.016,.051),point(j+.323,.274+.151*jag,.226),point(j+1,.016,.051)]);
      if(j%4===2) {
        const line=[point(j+.048,.851,.319),point(j+.256,.461,.523),point(j+.521,.333,.583),
          point(j+.746,.387,.499),point(j+.974,.764,.312)];
        wall.tube(M.orange,line,r*.394,5);
      }
      if(j%4===0) wall.rod(M.brass,point(j+.123,.621,.19),point(j+.918,.66,.21),r*.463,5);
    }
    for(const h of [.242,.714]) {
      const points=Array.from({length:n+1},(_,j)=>point(j,h,.176));
      wall.tube(h>.5?M.rubber:M.steel,points,r*.612,5);
    }
    cuts.push([key,wall.node]);
  }
  core.book.tick.push(s=>{
    if(core.piece.free) return;
    frame.node.visible=!!s.dead||s.parts?.stern===0;
    for(const [key,node] of cuts) node.visible=!!s.dead||s.parts?.[key]===0;
  });
}

function clampRadius(size,gap) {
  return Math.min(.029*size,gap*.076);
}

// Longitudinal stations: [z, half beam, sheer, keel]. The chines on each
// component line up while attached. Every break face has a closed bulkhead.
function close(batch, mat, points, size) {
  const contour=points.map(p=>new Vector2(p[0],p[1]));
  for(const tri of ShapeUtils.triangulateShape(contour,[]))
    batch.cap(mat,tri.map(i=>points[i]));
  const [a,b] = [points[0],points.at(-1)];
  batch.rod(M.graphite,lerp(a,b,.09),lerp(a,b,.91),.012*size,5);
}

export function hull(book,stations,{
  fore, aft, floor, split=.68, rim=.84, upper=M.white, body=M.navy, belt=M.red,
  chine=M.ink, deck=M.white, liner=M.charcoal, rub=M.ink, skin=M.graphite,
  stripe=M.white, offset=.84, size=1
}) {
  const core=book.part('core','keel & cockpit sole',{weight:1.48});
  const bow=book.part('bow','forebody',{weight:.98});
  const stern=book.part('stern','transom',{weight:1.17});
  const port=book.part('port','port shell',{weight:.78});
  const starboard=book.part('starboard','starboard shell',{weight:.78});
  const side=s=>s<0 ? port:starboard;
  const z0=stations[0][0], z1=stations.at(-1)[0];
  const forward=stations.filter(p=>p[0]<=fore);
  const middle=stations.filter(p=>p[0]>=fore&&p[0]<=aft);
  const after=stations.filter(p=>p[0]>=aft);
  const at=z=>{
    if(z<=z0) return stations[0];
    for(let i=1;i<stations.length;i++){
      const l=stations[i-1],r=stations[i];
      if(z<=r[0]) return lerp(l,r,(z-l[0])/(r[0]-l[0]));
    }
    return stations.at(-1);
  };
  function profile([z,w,h,k],s,open) {
    const D=h-k, width=w*s;
    return [
      [width*split,k+D*.168,z], [width*(.42+.57*split),k+D*.277,z],
      [width*.925,k+D*.406,z], [width*.944,k+D*.472,z],
      [width*.973,k+D*(offset-.075),z], [width*.99,k+D*offset,z],
      [width,k+D*.902,z], [width*.997,k+D*.949,z], [width*.977,h,z],
      [width*rim,h,z], [width*split,open?floor:h,z]
    ];
  }
  function panel(batch,st,s,open) {
    const rows=st.map(p=>profile(p,s,open));
    const mats=[skin,chine,belt,body,stripe,upper,rub,upper,deck,open?liner:deck,liner];
    for(let i=0;i<mats.length;i++)
      batch.strip(mats[i],rows.map(r=>[r[i],r[(i+1)%r.length]]));
    for(const row of [rows[0],rows.at(-1)]) close(batch,liner,row,size);
  }
  function spine(batch,st,open) {
    const rows=st.map(([z,w,h,k])=>{
      const edge=k+(h-k)*.168, y=open?floor:h;
      return [[0,k,z],[w*split,edge,z],[w*split,y,z],[-w*split,y,z],[-w*split,edge,z]];
    });
    const mats=[skin,liner,open?liner:deck,liner,skin];
    for(let i=0;i<mats.length;i++)
      batch.strip(mats[i],rows.map(r=>[r[i],r[(i+1)%r.length]]));
    for(const row of [rows[0],rows.at(-1)]) close(batch,liner,row,size);
  }
  for(const [st,b] of [[forward,bow],[after,stern],[middle,core]]) {
    spine(b,st,b===core);
    for(const s of sides) panel(b===core?side(s):b,st,s,b===core);
  }

  exposedFrame(core,at,fore,aft,floor,split,size);

  // Hardware, paint and rub rails use the same station interpolation as the hull.
  function edge(s,z,f=.91,y=0) {
    const [,w,h]=at(z);
    return [s*w*f,h+y,z];
  }
  function outer(s,z,v,extra=.004*size) {
    const pr=profile(at(z),s,false);
    const i=Math.floor(v);
    const p=lerp(pr[i],pr[i+1],v-i);
    p[0]+=extra*s;
    return p;
  }
  function band(batch,mat,s,start,end,bottom,top,extra=.004*size) {
    const rows=[start,...stations.map(p=>p[0]).filter(z=>z>start&&z<end),end];
    batch.strip(mat,rows.map(z=>{
      const f=(z-start)/(end-start), low=mix(...bottom,f), high=mix(...top,f);
      return Array.from({length:5},(_,k)=>outer(s,z,mix(low,high,k/4),extra));
    }));
  }
  function railing(batch,s,zs,height,r,levels=1,lean=.012,stanchions=true) {
    const path=zs.map(z=>edge(s,z,.917,.003));
    const point=(p,t)=>[p[0]+s*lean*t,p[1]+height*t,p[2]];
    if(stanchions) for(const p of path) {
      batch.rod(M.silver,p,point(p,1),r*.82,7);
      batch.rod(M.steel,p,point(p,.104),r*1.45,7);
    }
    for(let i=1;i<=levels;i++) batch.tube(M.silver,path.map(p=>point(p,i/levels)),i===levels?r:r*.49);
  }
  return {core,bow,stern,side,port,starboard,at,edge,outer,band,railing,fore,aft,z0,z1};
}

// Conformal highlights and pinstripes running longitudinally on deck.
export function inlay(batch,H,mat,s,zs,f,g) {
  batch.strip(mat,zs.map(z=>[H.edge(s,z,f,.003),H.edge(s,z,g,.003)]));
}
