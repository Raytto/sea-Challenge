import { sides, TAU, mix, lerp, plus } from './kit.js';
import { W, DECK, CASTLE, GUN_Z, flankKey, hash, lantern, hawser } from './galleon-wood.js';

// A narrow entry, a deep round bilge, tumblehome at the gun deck and a
// broad square stern. Each section ends at a real frame, including the
// removable boards on both sides of every gun station.
const frames = [
  // keel station, half breadth, depth, sheer above the waist
  [-12.51,.085,.28,.86], [-12.08,.62,-.34,.69], [-11.3,1.25,-.93,.55],
  [-10.31,1.99,-1.44,.42], [-9,2.56,-1.82,.29], [-7.4,2.99,-2.06,.145],
  [-6.18,3.24,-2.22,.06],[-5.55,3.32,-2.29,.015],[-4.7,3.38,-2.32,0],
  [-3.6,3.44,-2.35,0],[-2.35,3.47,-2.36,0],[0,3.49,-2.36,0],
  [2.16,3.47,-2.35,0],[3.15,3.44,-2.33,0],[4.92,3.39,-2.29,.03],
  [6.12,3.32,-2.24,.087],[7.4,3.22,-2.11,.19],[8.65,3.10,-1.95,.35],
  [9.72,2.98,-1.72,.465],[10.86,2.81,-1.27,.532],
  [11.84,2.63,-.665,.59],[12.63,2.47,-.124,.646]
];
const FRONT=-8.65, REAR=8.65, LOW=.395;
const first=frames[0][0],last=frames.at(-1)[0];
const berth=.83;
function station(z){
  if(z<=first) return frames[0];
  for(let i=1;i<frames.length;i++){
    const a=frames[i-1],b=frames[i];
    if(z<=b[0]) return lerp(a,b,(z-a[0])/(b[0]-a[0]));
  }
  return frames.at(-1);
}
function steps(a,b){
  return [a,...frames.map(row=>row[0]).filter(z=>z>a+.001&&z<b-.001),b];
}
function rim(s,z,y,d=0){
  const [,w,,h]=station(z);
  return [s*(w*(1-.017*(y-LOW)-.008*(y-LOW)**2)+d),y,z];
}
function sheer(s,z,o=0,d=0){return rim(s,z,2.72+station(z)[3]+o,d)}
function liner(s,z,y,d=0){
  return rim(s,z,y,Math.max(-station(z)[1]*.71, -.202)+d);
}

function bottom(b,a,c){
  const rows=steps(a,c).map(station);
  const pt=([z,w,keel],s,f)=>[
    s*w*Math.sqrt(Math.max(0,1-(1-f)**2))*(.94+.06*f), mix(keel,LOW,f),z
  ];
  for(const s of sides){
    for(let i=0;i<9;i++){
      const col=[W.tar,W.pitch,W.dark,W.pitchRed,W.pitchRed,W.pitchRed,W.dark,W.teal,W.pitch][i];
      b.strip(col,rows.map(row=>[pt(row,s,i/9),pt(row,s,(i+1)/9)]));
    }
    for(const t of [.657,.87]){
      b.tube(t<.8?W.bronze:W.tar,rows.map(row=>pt(row,s,t)),.034,5);
    }
  }
  b.strip(W.dark,rows.map(row=>sides.map(s=>pt(row,s,1))));
  for(const row of [rows[0],rows.at(-1)]){
    b.cap(W.truss,Array.from({length:19},(_,i)=>pt(row,i>9?1:-1,Math.abs(i-9)/9)));
  }
  b.tube(W.pitch,rows.map(([z,,keel])=>[0,keel,z]),.096,6);
}

function deck(b,a,c,y){
  const knots=steps(a,c);
  const width=z=>rim(1,z,y)[0];
  // Veneer seams reveal a darker watertight deck below. Strakes run straight
  // to their ends, so they do not pinch together on the curved bow.
  b.strip(W.tar,knots.map(z=>sides.map(s=>[s*width(z),y-.011,z])));
  for(const z of [a,c]) b.box(W.truss,[0,y-.096,z],[width(z)*2,.176,.045]);
  for(let i=0;i<13;i++) for(const s of sides){
    const x0=i*.265+.005, x1=x0+.254;
    let left=a;
    const index=(i+14*s)*31;
    for(let j=0;left<c-.016;j++){
      const right=Math.min(c,left+(j?3.9+hash(index+j)*1.85:1.3+hash(index-j)*3.75));
      if(right<=left+.02) break;
      const zs=steps(left+.008,right-.008);
      const cuts=zs.slice();
      for(let k=1;k<zs.length;k++){
        const l=zs[k-1],r=zs[k],w=width(l),v=width(r);
        for(const x of [x0,x1]) if((w-x)*(v-x)<0) cuts.push(mix(l,r,(x-w)/(v-w)));
      }
      const rows=cuts.sort((l,r)=>l-r).filter(z=>width(z)>=x0-.0001);
      if(rows.length>1){
        const mat=W.teak[Math.floor(hash(index+3.6*j)*W.teak.length)];
        b.strip(mat,rows.map(z=>[[s*x0,y,z],[s*Math.min(x1,width(z)),y,z]]));
      }
      left=right;
    }
  }
  for(const side of sides) {
    b.tube(W.oak,knots.map(z=>rim(side,z,y+.022,-.092)),.061,5);
  }
}

function sideWall(b,s,start,end,cut=false){
  const zs=steps(start,end);
  const ht=(z,j)=>mix(LOW,2.72+station(z)[3],j);
  // A cannon embrasure is an actual gap in the bulwark, including its
  // gunwale. Tearing the whole panel opens the side down to the bilge.
  const shape=(a,c,max)=>{
    const row=steps(a,c);
    b.strip(W.pitch,row.map(z=>[rim(s,z,LOW,-.027),rim(s,z,ht(z,max),-.027)]));
    b.strip(W.dark,row.map(z=>[liner(s,z,LOW),liner(s,z,ht(z,max))]));
    b.strip(W.oak,row.map(z=>[rim(s,z,ht(z,max)),liner(s,z,ht(z,max))]));
    for(let k=0;k<10 && k*.1<max;k++){
      const color=k===2||k===6?W.sea:k===7?W.teal:W.planks[Math.floor(hash(a*9+k*2+s)*7)];
      b.strip(color,row.map(z=>[
        rim(s,z,ht(z,k*.1)+.005),rim(s,z,ht(z,Math.min(max,(k+1)*.1))-.007)
      ]));
    }
    for(const z of [a,c]) b.quad(W.oak,rim(s,z,LOW),liner(s,z,LOW),liner(s,z,ht(z,max)),rim(s,z,ht(z,max)));
    if(max>.98){
      b.tube(W.tar,row.map(z=>sheer(s,z,-.043,-.075)),.118,6);
      b.tube(W.brass,row.map(z=>sheer(s,z,-.055,.035)),.025,4);
    }
  };
  if(cut){
    const z=(start+end)/2;
    shape(start,z-.405,1);
    shape(z-.405,z+.405,.741);
    shape(z+.405,end,1);
    for(const q of sides){
      const x=z+q*.412;
      b.rod(W.bronze,rim(s,x,2.087,.023),rim(s,x,2.711,.019),.056,5);
    }
    b.rod(W.brass,rim(s,z-.412,2.11,.024),rim(s,z+.412,2.11,.024),.037,5);
  } else shape(start,end,1);
  for(const [f,off,r,mat] of [[.12,0,.102,W.tar],[.189,.012,.023,W.brass],[.555,.008,.084,W.pitch],
    [.613,.009,.035,W.gold],[.719,.01,.029,W.bronze]]){
    b.tube(mat,zs.map(z=>rim(s,z,ht(z,f),off)),r,6);
  }
  const n=Math.ceil((end-start)/1.22);
  for(let i=0;i<n;i++){
    const z=mix(start+.064,end-.045,i/n);
    if(cut&&i!==0) continue;
    const [x]=liner(s,z,DECK);
    const h=2.69+station(z)[3], mid=1.85;
    b.rod(W.oak,[x,mid,z],liner(s,z,h),.084,5);
    b.rod(W.iron,rim(s,z,.69,.003),rim(s,z,h-.106,.003),.037,5);
    for(const y of [1.12,h-.26]) b.rod(W.brass,rim(s,z,y),rim(s,z,y,.051),.049,5);
  }
}

function fracturedEdge(book,side,s,i,z){
  const torn=side.joint('splintered gun port '+i);
  torn.node.visible=false;
  for(const dir of sides) for(let k=0;k<10;k++){
    const t=z+dir*berth, y=LOW+k*.22;
    const a=rim(s,t,y,-.054), c=liner(s,t,y+.2);
    const point=rim(s,t-dir*(.064+.262*hash(31*i+k*7+dir)),y+.12,.095*(k%2-.5));
    torn.cap(k%3?W.scar:W.oak,[a,c,point]);
    torn.cap(W.oak,[a,rim(s,t,y+.206),point]);
  }
  book.tick.push(state=>{
    if(!side.piece.free) torn.node.visible=(state.rig?.panels?.[i]?.hp??1)<=0;
  });
}

function sections(book){
  const panels=[];
  const planks={kind:'panel',duration:.36,material:'wood',float:7};
  const core=book.part('core','oaken keel & gun deck',{weight:2.9,motion:{...planks,float:1}});
  const bow=book.part('bow','forecastle & beakhead',{weight:1.78,motion:{...planks,duration:.54,float:4.5}});
  const stern=book.part('stern','captain’s gallery',{weight:2.18,motion:{...planks,duration:.61,float:4.2}});
  for(const [b,a,c,y] of [[bow,first,FRONT,2.11],[core,FRONT,REAR,DECK],[stern,REAR,last,CASTLE]]){
    bottom(b,a,c);
    deck(b,a,c,y);
    if(b!==core) for(const side of sides) sideWall(b,side,a,c);
  }
  for(const side of sides){
    const key=flankKey(side);
    const shell=book.part(key,key+' wale and ribs',{weight:1.25,motion:{...planks,side}});
    let a=FRONT;
    for(let k=0;k<GUN_Z.length;k++){
      const z=GUN_Z[k], index=2*k+(side>0?1:0);
      sideWall(shell,side,a,z-berth);
      const panel=book.part(key,'panel '+index,{
        weight:.76,
        motion:{kind:'rig',rig:'panel',index,material:'wood',side,float:7},
        getHealth:s=>Math.min(s.parts?.[key]??1,s.rig?.panels?.[index]?.hp??1)
      });
      panels[index]=panel;
      sideWall(panel,side,z-berth,z+berth,true);
      fracturedEdge(book,shell,side,index,z);
      a=z+berth;
    }
    sideWall(shell,side,a,REAR);
  }
  return {core,bow,stern,panels};
}

function stepsUp(b,z,d,y,h){
  b.box(W.truss,[0,y+h*.5,z],[2*Math.abs(rim(1,z,y)[0])-.05,h,.17]);
  const count=Math.ceil(h/.17);
  for(let i=0;i<count;i++){
    const dz=z-d*(count-i)*.234;
    b.box(W.oak,[0,y+h*(i+1)/count-.045,dz],[2.26,.092,.253]);
    b.box(W.brass,[0,y+h*(i+1)/count-.025,dz-d*.13],[2.22,.032,.023]);
  }
  for(const s of sides) b.rod(W.dark,[s*1.12,y-.045,z-count*.234*d],[s*1.12,y+h,z],.079,5);
}

function arabesque(b,s,y,z){
  // Mirror an S-scroll across the central boss. Raised leaves on the
  // outside of each turn catch glancing light from the two stern lamps.
  const at=(x,h,u=0)=>[s*x,y+h,z+.112+u];
  const spine=[];
  for(let j=0;j<=24;j++){
    const t=j/24;
    spine.push(at(.355+t*1.664, .213+.119*Math.sin(t*TAU*1.52-.58)));
  }
  b.tube(W.brass,spine,.031,5);
  for(let k=0;k<3;k++){
    const center=.618+.557*k, dir=k===1?-1:1;
    const curl=[];
    for(let j=0;j<=16;j++){
      const t=j/16, r=.167*(1-t*.81),a=(.87-t*1.17)*TAU;
      curl.push(at(center+r*Math.cos(a),.20+dir*r*Math.sin(a),.021));
    }
    b.tube(W.gold,curl,.021,5);
    for(const h of sides){
      const leaf=at(center+h*.203,.213+.045*h*dir,.017);
      const bud=at(center+h*.28,.198+.157*h*dir,.035);
      const mid=at(center+h*.203,.198+.145*h*dir,.051);
      b.cap(W.gold,[leaf,mid,bud]);
      b.cap(W.bronze,[leaf,bud,at(center+h*.26,.213+.059*h*dir)]);
    }
  }
}

function sternGallery(b){
  const z=last;
  b.quad(W.teal,[-2.46,LOW,z],[2.46,LOW,z],[2.23,CASTLE,z],[-2.23,CASTLE,z]);
  for(const y of [.55,.755,1.956,2.172,2.339]){
    const row=[];
    for(let i=-5;i<=5;i++) row.push([i*(.501-.012*y),y+.097*(i/5)**2,z+.06]);
    b.tube(y===.755||y===2.172?W.gold:W.oak,row,y===.55?.117:.054,7);
  }
  // Seven fully mullioned arched lancets, each backed by a warm cabin.
  for(let i=-3;i<=3;i++){
    const x=i*.617,y=.868+.072*(i/3)**2;
    const p=(u,v,w=.021)=>[x+u,y+v,z+w];
    const arc=Array.from({length:9},(_,j)=>p(-Math.cos(j*Math.PI/8)*.245,.76+Math.sin(j*Math.PI/8)*.225,.058));
    b.cap(i%3===0?W.wick:i%2?W.glow:W.ember,[p(-.245,0),...arc,p(.245,0)]);
    b.tube(W.brass,[p(-.245,0,.068),...arc,p(.245,0,.068)],.043,6);
    for(const d of [.294,.593,.763]) b.rod(W.pitch,p(-.245,d,.074),p(.245,d,.074),.022,4);
    b.rod(W.pitch,p(0,0,.074),p(0,.966,.074),.026,4);
    for(const s of sides) b.rod(W.pitch,p(0,.764,.075),p(s*.166,.913,.075),.018,4);
    b.rod(W.bronze,p(.309,-.008,.08),p(.309,1.073,.08),.05,6);
    if(Math.abs(i)===2) b.glow(p(0,.52,.16),0xff8719,2.32,.41);
  }
  const h=CASTLE;
  b.box(W.sea,[0,h+.222,z-.043],[4.53,.444,.172]);
  b.box(W.oak,[0,h+.439,z-.033],[4.69,.132,.223]);
  b.box(W.gold,[0,h+.415,z+.095],[4.615,.052,.032]);
  for(const s of sides) {
    arabesque(b,s,h,z);
    const x=s*2.193;
    b.rod(W.truss,[x,.535,z+.034],[x,3.256,z+.035],.132,7);
    for(const y of [.91,1.821,2.512,3.134]) b.rod(W.brass,[x,y,z+.035],[x,y+.08,z+.035],.158,8);
    lantern(b,[x,3.556,z+.033],1.23);
    // Raised quarter rails with turned balusters leave the helmsman visible.
    const rail=[];
    for(let i=0;i<=7;i++){
      const t=i/7, depth=mix(9.12,12.531,t);
      const p=sheer(s,depth,-.05,-.07);
      const end=plus(p,[0,.264+.165*t,0]);
      b.rod(W.oak,p,end,[.057,.046],5);
      b.rod(W.brass,lerp(p,end,.37),lerp(p,end,.59),.071,5);
      rail.push(end);
    }
    b.tube(W.brass,rail,.05,6);
    for(const depth of [9.627,10.521,11.415,12.234]){
      const corners=[[0,0,-.267],[0,.531,-.267],[0,.531,.267],[0,0,.267]]
        .map(([,dy,dz])=>rim(s,depth+dz,1.12+dy,.075));
      b.cap(W.glow,corners);
      b.tube(W.brass,[...corners,corners[0]],.04,5);
      b.rod(W.pitch,rim(s,depth,1.12,.089),rim(s,depth,1.65,.09),.023,4);
    }
  }
  const p=[0,h+.24,z+.141];
  b.rod(W.blue,plus(p,[0,0,-.02]),plus(p,[0,0,.024]),.33,16);
  b.hoop(W.brass,p,.344,.035,2,20,5);
  for(let i=0;i<8;i++){
    const a=i*TAU/8,d=i%2?.221:.413;
    const pt=(q,r,z)=>plus(p,[Math.sin(q)*r,Math.cos(q)*r,z]);
    b.cap(W.gold,[pt(a-.74,.091,.042),pt(a,d,.059),pt(a,.03,.087)]);
    b.cap(W.bronze,[pt(a+.74,.091,.042),pt(a,d,.059),pt(a,.03,.087)]);
  }
  b.ball(W.gold,plus(p,[0,0,.097]),.065,null,8,4);
}

function groundTackle(b,s){
  // A catted iron anchor hangs outside each shoulder. Its crown and two
  // broad palms follow the actual curve of the bow rather than a flat decal.
  const p=(u,h,v=.182)=>rim(s,-9.875+u+.191*(h-1.45),h,v);
  b.rod(W.iron,p(0,.524),p(0,2.361),[.093,.067],8);
  b.rod(W.brass,p(0,.606),p(0,.739),.11,7);
  b.rod(W.bronze,p(-.61,2.07),p(.61,2.07),.087,7);
  for(const d of sides){
    b.rod(W.iron,p(.517*d,2.07),p(.658*d,2.07),.103,7);
    const arm=[];
    for(let n=0;n<=5;n++){
      const t=n/5;
      arm.push(p(d*.686*t,.612+t*t*.467,.211));
    }
    b.tube(W.steel,arm,[.104,.098,.091,.084,.078,.051],7);
    const edge=[p(.52*d,1.148,.143),p(.787*d,1.35,.172),p(.823*d,.987,.208)];
    b.cap(W.iron,edge);
    for(let j=0;j<3;j++) b.cap(W.steel,[edge[j],edge[(j+1)%3],p(.66*d,1.051,.267)]);
  }
  b.hoop(W.iron,p(0,2.399),.176,.044,0,13,5);
  const ring=p(0,2.486), pin=sheer(s,-9.324,.086,-.021);
  b.rod(W.hemp,ring,pin,.042,6);
  for(let j=0;j<=4;j++) b.hoop(W.steel,lerp(ring,pin,j/4),.097,.023,j%2?2:0,8,4);
  b.rod(W.oak,plus(pin,[-s*.291,0,0]),plus(pin,[s*.267,0,0]),.091,7);
  const eye=p(-.523,1.688,.118);
  b.rod(W.black,plus(eye,[-s*.084,0,0]),eye,.132,9);
  b.hoop(W.bronze,eye,.136,.031,0,12,5);
  b.tube(W.hemp,[eye,p(-.41,1.431),p(-.178,1.412),p(.043,1.912)],.036,5);
}

function figurehead(b){
  b.rod(W.oak,[0,2.11,-9.54],[0,4.38,-12.82],[.149,.089],8);
  for(let i=0;i<4;i++){
    const path=v=>[0,2.11+2.27*v,-9.54-3.28*v];
    b.rod(W.brass,path(.37+.194*i),path(.41+.194*i),.158-.013*i,8);
  }
  b.tube(W.truss,[[0,.044,-11.94],[0,1.31,-12.47],[0,2.62,-12.71],[0,3.42,-12.82]],[.168,.184,.153,.064],7);
  for(const s of sides) {
    groundTackle(b,s);
    const curl=[];
    for(let j=0;j<=10;j++){
      const t=j/10;
      curl.push([s*(.121+t*.8),2.71-.66*Math.sin(Math.PI*t),-12.77+t*1.47]);
    }
    b.tube(W.gold,curl,.065,5);
    b.rod(W.hemp,[0,4.33,-12.77],sheer(s,-9.46),.031,5);
    b.rod(W.hemp,[0,4.21,-12.62],[s*.077,1.06,-12.45],.026,5);
    // A winged sea serpent carved into the projecting stem.
    for(let k=0;k<5;k++){
      const height=3.64-k*.172,z=-12.72+.125*k;
      b.cap(k%2?W.brass:W.gold,[[s*.063,2.92,z],[s*(.61+.106*k),height,z+.83],
        [s*(.411+.078*k),height-.118,z+.73],[s*.103,2.68,z+.04]]);
    }
    b.ball(W.teal,[s*.111,3.14,-12.866],.043,null,6,4);
  }
  b.ball(W.brass,[0,3.07,-12.77],[.142,.254,.212],[-.49,0,0],9,5);
  b.rod(W.gold,[0,3.26,-12.84],[0,3.53,-12.69],[.074,.004],6);
}

function fittings(core,bow,stern){
  stepsUp(stern,REAR,1,DECK,CASTLE-DECK);
  stepsUp(bow,FRONT,-1,DECK,2.11-DECK);
  for(const [z,width,depth] of [[-1.3,1.22,.86],[5.6,1.65,1.53]]){
    core.box(W.pitch,[0,DECK+.053,z],[width,.106,depth]);
    for(let i=0;i<=7;i++){
      const x=(i/7-.5)*width,d=z+(i/7-.5)*depth;
      core.box(W.oak,[x,DECK+.113,z],[.058,.032,depth]);
      core.box(W.oak,[0,DECK+.122,d],[width,.031,.058]);
    }
  }
  for(const s of sides){
    for(const [b,x,y,z] of [[bow,1.28,2.11,-9.56],[stern,1.684,CASTLE,9.323],[core,2.39,DECK,5.371]]){
      const r=.34, p=h=>[x*s,y+h,z];
      b.tube(W.cask,[p(0),p(.195),p(.48),p(.743),p(.925)],[r*.84,r,r*1.045,r,r*.84],10);
      for(const h of [.104,.328,.597,.822]) b.rod(W.iron,p(h-.023),p(h+.023),h<.2||h>.7?.332:.36,10);
      b.rod(W.oak,p(.924),p(.944),.291,10);
      b.rod(W.brass,[x*s+.137,y+.934,z],[x*s+.137,y+.963,z],.047,6);
    }
    hawser(stern,[s*1.51,CASTLE,11.607],.37);
    hawser(core,[s*2.177,DECK,-6.263],.361);
    const post=sheer(s,-10.72,.061,-.13);
    bow.rod(W.iron,post,plus(post,[0,.423,0]),.065,6);
    lantern(bow,plus(post,[0,.655,0]),.86);
  }
}

function rudder(book){
  const p=book.part('rudder','sternpost & steering blade',{weight:1.13,motion:{kind:'hinge',duration:.67,pivot:[0,1.05,12.62],angle:.74,material:'wood',float:4}});
  const blade=p.joint('weather helm',[0,.32,12.62]);
  blade.rod(W.iron,[0,-1.943,0],[0,.39,0],.085,8);
  blade.box(W.oak,[0,-1.059,.144],[.199,1.944,.318]);
  for(let j=0;j<4;j++) blade.box(W.bronze,[0,-.075-.506*j,.102],[.211,.077,.395]);
  book.tick.push(s=>{
    if(!p.piece.free) blade.node.rotation.y=-(s.steer||0)*.51;
  });
}

export function galleonHull(book){
  const ship=sections(book);
  sternGallery(ship.stern);
  figurehead(ship.bow);
  fittings(ship.core,ship.bow,ship.stern);
  rudder(book);
  return ship;
}
