import {M,TAU,mix,paint,sides} from './kit.js';
import {boardRider} from './board-rider.js';

const gold=paint(0xf8ba52,.23,.58,.138), bronze=paint(0xa96528,.32,.52);
const trim=paint(0x572820,.49), deep=paint(0x341c18,.61), oak=paint(0x9a4828,.44);
const honey=paint(0xc76d36,.39), heart=paint(0x7a3520,.52), split=paint(0xe19958,.73);
const aqua=paint(0x24e4e4,.26,.12,.134), reef=paint(0x087cb2,.29,.1,.05);
const coral=paint(0xff484a,.31,.07,.16), navy=paint(0x142c53,.46), pad=paint(0x235272,.73);
const white=paint(0xf4f9ea,.26,.04,.063), amber=paint(0xffbd35,.34,.06,.12);
const rail=k=>k<0?'port':'starboard';

function board(book,material) {
  const wood=material==='wood';
  return (key,name,side=0)=>book.part(key,name,{weight:wood?.68:.43,
    motion:{kind:'board',material,side,float:wood?7.7:12.5}});
}

// Splintered return walls only become visible on the retained centre when
// the corresponding outboard section has parted. No extra physics parts.
function seams(core,width,front,back,top,wood) {
  const faces=[];
  const pale=wood?split:white, dark=wood?heart:pad;
  for(const k of sides)for(const end of [false,true]){
    const key=end?(k<0?'bow':'stern'):rail(k);
    const b=core.joint(key+' broken core');
    const at=(u,h,out)=>end?[mix(-width,width,u),top-h,(k<0?front:back)+k*out]:
      [k*(width+out),top-h,mix(front,back,u)];
    const n=end?9:17;
    for(let i=0;i<n;i++){
      const a=i/n,c=(i+1)/n,v=.54+.39*Math.sin(i*7.31+3*k);
      const tip=at(mix(a,c,v),.036+v*.028,.019+.091*v);
      const lo=at(a,.087,.001),hi=at(c,.01,.001);
      b.cap(i%3?dark:pale,[lo,hi,tip]);
      b.rod(pale,at(a,.013,0),tip,[.009,.002],4);
      b.rod(i%3?dark:pale,lo,tip,[.008,.001],4);
    }
    faces.push([key,b.node]);
  }
  core.book.tick.push(s=>{
    if(core.piece.free)return;
    for(const [key,node] of faces) {
      const join=wood&&(key==='bow'?'rudder':key==='stern'?'drive':null);
      const intact=join&&s.parts?.[join]!==0&&!s.dead;
      if(join)node.position.z=intact?(key==='bow'?-.175:.187):0;
      node.visible=!!s.dead||s.parts?.[key]===0||!!(join&&!intact);
    }
  });
}

function grain(b,x,y,z,w,d,n=13) {
  for(let i=0;i<n;i++){
    const u=x+w*((i+.5)/n-.5),v=z+.211*d*Math.sin(17.99*i);
    const r=(.136+.099*Math.cos(3.11*i))*d, a=.0019+.001*Math.cos(14.4*i);
    b.quad(i%4?heart:honey,[u,y,v-r],[u+a,y,v-.04*r],[u+.006,y,v+r],[u-a,y,v+.03*r]);
  }
}

// Turned brass flower over a dark carved recess. Alternating raised facets
// catch the light from both directions as the timber rolls on a crest.
function rosette(b,x,z,y,r,n=8) {
  b.rod(trim,[x,y-.009,z],[x,y,z],r,16);
  b.hoop(gold,[x,y+.005,z],r*.91,r*.051,1,20,5);
  for(let i=0;i<n;i++){
    const p=(angle,radius,h)=>[x+Math.sin((i+angle)*TAU/n)*r*radius,y+h,z+Math.cos((i+angle)*TAU/n)*r*radius];
    const root=p(0,.071,.015),end=p(0,.816,.007),crest=p(0,.446,.029);
    for(const k of sides) b.quad(k>0?gold:bronze,root,p(k*.353,.49,.006),end,crest);
  }
  b.rod(gold,[x,y+.012,z],[x,y+.036,z],r*.15,9);
}

function field(b,x,z,w,d) {
  b.box(trim,[x,.074,z],[w,.022,d],.025);
  b.box(heart,[x,.085,z],[w-.046,.022,d-.046],.027);
  b.box(oak,[x,.096,z],[w-.093,.019,d-.093],.019);
  grain(b,x,.106,z,w-.112,d-.125);
  for(const k of sides){
    for(const [offset,y,r,c] of [[.011,.092,.013,honey],[.038,.096,.006,gold],[.054,.102,.007,heart]]) {
      const dx=w/2-offset,dz=d/2-offset;
      b.tube(c,[[x+k*dx,y,z-dz+.024],[x+k*(dx-.024),y,z-dz],[x-k*(dx-.024),y,z-dz],
        [x-k*dx,y,z-dz+.024],[x-k*dx,y,z+dz-.024]].map(([u,h,v])=>[u,h,z+k*(v-z)]),r,6);
    }
  }
}

function moulding(b,k) {
  const x=.447*k;
  b.box(heart,[x,.008,-.06],[.406,.142,1.56],.009);
  field(b,.395*k,-.06,.278,1.536);
  for(let i=0;i<3;i++) {
    const u=(.551+.038*i)*k;
    b.box(i===1?bronze:oak,[u,.083,-.06],[.046,.043,1.553],.008);
    b.rod(i===1?gold:honey,[u,.103,-.82],[u,.103,.7],.009,7);
  }
  for(const z of [-.652,.532]) rosette(b,.394*k,z,.112,.078);
  for(let i=0;i<5;i++){
    const z=-.46+i*.2;
    const at=(u,v,h=.11)=>[k*(.395+u),h,z+v];
    for(const j of sides) {
      const root=at(0,-.091),tip=at(0,.091);
      b.quad(j>0?honey:heart,root,at(.064*j,0),tip,at(.006,0,.124));
      b.tube(gold,[root,at(.071*j,0),tip],.0045,5);
    }
    b.rod(bronze,at(0,0,.122),at(0,0,.131),.02,8);
  }
  // Slotted rivets, return flanges and the old inset brass straps.
  for(const z of [-.731,.157,.638]) {
    b.box(bronze,[.589*k,.108,z],[.116,.013,.075],.008);
    b.box(gold,[.641*k,.054,z],[.016,.113,.076],.006);
    for(const x of [.562,.613]){
      b.rod(gold,[x*k,.114,z],[x*k,.126,z],.013,8);
      b.box(heart,[x*k,.126,z],[.021,.003,.003],0,[0,.4,0]);
    }
  }
}

function brokenEnd(b) {
  // Each pair gives neighbouring fibres a different fracture length.
  // The saw-toothed end is a closed section with fresh exposed end grain.
  const lengths=[1.061,1.128,1.042,1.198,1.078,1.225,1.182,1.251,1.105,1.242,1.162,
    1.263,1.112,1.217,1.191,1.3,1.106,1.155,1.04,1.142,1.099,1.202,1.093,1.152];
  const n=lengths.length-1;
  for(let i=0;i<n;i++) {
    const row=j=>{
      const x=1.3*j/n-.65,z=lengths[j];
      return [[x,-.063,.72],[x,-.063,z-.016],[x,.05,z],[x,.083,z-.015],[x,.083,.72]];
    };
    const a=row(i),c=row(i+1);
    for(let j=0;j<5;j++) {
      const next=(j+1)%5;
      b.quad([heart,i%3?oak:split,split,i%4?oak:heart,trim][j],a[j],c[j],c[next],a[next]);
    }
    if(!i)b.cap(heart,a);
    if(i===n-1)b.cap(heart,c);
    b.cap(i%3?honey:trim,[a[3],[a[3][0]+.012,.084,a[3][2]-.021],[a[3][0]+.01,.084,.915]]);
  }
  field(b,0,.857,1.253,.236);
  for(const k of sides) {
    rosette(b,k*.492,.855,.112,.079);
    for(let j=0;j<4;j++) {
      const x=k*(.243+j*.051);
      b.box(j%2?gold:bronze,[x,.112,.85],[.033,.018,.088],0,[0,k*.37,0]);
    }
  }
  b.box(trim,[0,-.059,.806],[1.281,.033,.083],.008);
}

export function panel(book) {
  const build=board(book,'wood');
  const core=build('core','carved field'),bow=build('bow','fanlight cross rail');
  const stern=build('stern','splintered sill'),drive=build('drive','foot rail'),grip=build('rudder','brass grip');
  core.box(heart,[0,.006,-.066],[.488,.14,1.198],.009);
  field(core,0,-.066,.474,1.166);
  for(const k of sides){
    const b=build(rail(k),rail(k)+' moulding',k);
    moulding(b,k);
    core.rod(bronze,[k*.208,-.056,-.652],[k*.208,-.056,.518],.017,6);
  }
  seams(core,.244,-.665,.533,.098,true);
  drive.box(trim,[0,.009,.626],[.488,.145,.187],.013);
  for(let i=0;i<4;i++) {
    drive.box(i%2?oak:honey,[0,.09,.558+.045*i],[.483,.041,.041],.008);
  }
  grip.box(oak,[0,.007,-.7525],[.488,.141,.175],.008);
  grip.box(bronze,[0,.081,-.759],[.422,.014,.119],.014);
  grip.tube(gold,[[-.146,.087,-.747],[-.146,.144,-.747],[-.12,.168,-.747],
    [.12,.168,-.747],[.146,.144,-.747],[.146,.087,-.747]],.018,8);
  bow.box(oak,[0,.008,-1.07],[1.3,.142,.46],.018);
  field(bow,0,-1.039,1.254,.342);
  bow.box(heart,[0,.092,-1.25],[1.291,.05,.084],.011);
  bow.rod(gold,[-.637,.114,-1.247],[.637,.114,-1.247],.009,8);
  rosette(bow,0,-1.04,.115,.13,10);
  for(const k of sides) {
    rosette(bow,k*.49,-1.04,.11,.094);
    for(let i=0;i<5;i++){
      const x=k*(.176+.044*i);
      bow.box(i%2?gold:bronze,[x,.115,-1.039],[.023,.019,.151-.008*i],0,[0,k*(i-1)*.16,0]);
    }
  }
  brokenEnd(stern);
  boardRider(book,'panel');
  boardRider(book,'swimmer');
}

// Longitudinal stations of the hand-shaped foam blank. Each one records
// distance, half breadth and deck height. The flat standing area is shared
// by the two plates and the central stringer. Only the tips have rocker.
const nose=[[-1.225,.011,.218],[-1.192,.067,.184],[-1.131,.119,.151],[-1.048,.171,.122],
  [-.958,.211,.101],[-.857,.242,.086],[-.736,.268,.079],[-.64,.283,.077]];
const middle=[nose.at(-1),[-.446,.306,.077],[-.211,.318,.077],[.012,.32,.077],
  [.231,.315,.077],[.483,.3,.077],[.687,.275,.077],[.818,.249,.08]];
const tail=[middle.at(-1),[.946,.224,.087],[1.051,.2,.098],[1.14,.179,.112],
  [1.201,.157,.123],[1.225,.127,.128]];
const stringer=.18;

function foil(b,stations,type) {
  const full=type==='end',half=type==='half';
  function row([z,w,y]) {
    const span=full?w*.82:stringer;
    const thick=full?Math.min(.109,.027+w*.384):.109;
    return [[-span,y,z],[span,y,z],[span,y-thick,z],[-span,y-thick,z]];
  }
  if(!half){
    b.loft(white,stations.map(row),true);
    for(const h of [0,1]) b.strip(amber,stations.map(st=>{
      const y=row(st)[1+h][1]+(h?-.001:.001),z=st[0];
      return [[-.005,y,z],[.005,y,z]];
    }));
  }
  if(type==='core')return;
  for(const k of sides) {
    if(half&&k!==b.piece.motion.side)continue;
    const rows=stations.map(st=>{
      const [z,w,y]=st,lower=row(st)[2][1],start=full?w*.82:stringer;
      const thick=y-lower;
      return [[start,y],[.842*w,y],[.904*w,y-.076*thick],[.979*w,y-.24*thick],
        [w,y-.46*thick],[.974*w,y-.72*thick],[.892*w,y-.946*thick],[.821*w,lower],[start,lower]]
        .map(([x,h])=>[x*k,h,z]);
    });
    const bands=[white,k<0?coral:aqua,navy,coral,coral,aqua,reef,white];
    for(let i=0;i<bands.length;i++) b.strip(bands[i],rows.map(a=>[a[i],a[i+1]]));
    if(half)b.strip(pad,rows.map(a=>[a[0],a.at(-1)]));
    for(const row of [rows[0],rows.at(-1)]) b.cap(white,row);
  }
}

// Read the actual piecewise-linear rocker so the painted motifs follow the
// board all the way out to the tip. A stripe never crosses a break seam.
function stripe(b,stations,color,path,lift=.0017) {
  const p=path.map(([z,x,u])=>{
    const i=stations.findIndex(r=>r[0]>=z);
    const a=stations[Math.max(0,i-1)],c=stations[Math.max(1,i)];
    const y=mix(a[2],c[2],(z-a[0])/(c[0]-a[0]))+lift;
    return [[x,y,z],[u,y,z]];
  });
  b.strip(color,p);
}

function livery(b) {
  // A curling, angular breaker wraps a small tangerine sun on the nose.
  stripe(b,nose,coral,[[-1.131,-.022,.014],[-1.048,-.083,.099],[-.958,-.081,.139],[-.857,.012,.105]]);
  stripe(b,nose,amber,[[-1.048,-.051,.062],[-.958,-.057,.097],[-.91,-.014,.072]],.0023);
  stripe(b,nose,navy,[[-1.048,-.117,-.111],[-.958,-.157,-.089],[-.857,-.192,.033],
    [-.736,-.205,.121],[-.64,-.207,.209]],.0031);
  stripe(b,nose,reef,[[-.958,-.155,-.107],[-.857,-.176,.002],[-.736,-.183,.09],[-.64,-.099,.164]],.0039);
  stripe(b,nose,aqua,[[-.958,-.126,-.119],[-.857,-.156,-.073],[-.736,-.136,.018],[-.64,-.058,.113]],.0047);
  stripe(b,nose,white,[[-.958,-.108,-.028],[-.91,-.087,.069],[-.857,-.035,.089],[-.893,.019,.061]],.0055);
  stripe(b,nose,aqua,[[-.958,.096,.098],[-.857,.114,.17],[-.736,.179,.215],[-.64,.22,.225]],.0037);
}

function footpad(b,x,z,w,d) {
  b.box(navy,[x,.08,z],[w,.009,d],.012);
  const cols=Math.floor(w/.033),rows=Math.floor(d/.033);
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++){
    const u=x+.033*(i-(cols-1)/2),v=z+.033*(j-(rows-1)/2);
    b.box(i===0&&j%4===2?reef:pad,[u,.086,v],[.022,.004,.022],0,[0,Math.PI/4,0]);
  }
}

function fins(b) {
  for(const k of [-1,0,1]){
    const x=k*.139,z=k?.639:.765;
    const section=(dy,dz,w,r)=>[[x-r,-.025-dy,z+dz],[x,-.025-dy,z+dz-w],
      [x+r,-.025-dy,z+dz],[x,-.025-dy,z+dz+w]];
    b.box(navy,[x,-.032,z],[.048,.011,.169],.011);
    b.loft(k?coral:reef,[section(0,0,.081,.012),section(.043,.024,.062,.009),
      section(.101,.067,.038,.006),section(k?.131:.166,.121,.011,.004)]);
    b.rod(white,[x,-.026,z-.076],[x,-.121,z+.033],.004,5);
  }
}

export function surf(book) {
  const build=board(book,'foam');
  const core=build('core','foam stringer'),bow=build('bow','painted nose'),stern=build('stern','squash tail');
  foil(bow,nose,'end');foil(core,middle,'core');foil(stern,tail,'end');
  seams(core,stringer,-.64,.818,.077,false);
  livery(bow);
  for(const k of sides){
    const side=build(rail(k),rail(k)+' rail',k);
    foil(side,middle,'half');
    for(let i=0;i<5;i++){
      const z=-.533+i*.252;
      stripe(side,middle,[coral,aqua,navy,aqua,coral][i],[[z,k*.186,k*.219],
        [z+.072,k*.186,k*.242],[z+.164,k*.217,k*.228]]);
    }
    stripe(stern,tail,k<0?aqua:coral,[[.818,k*.117,k*.202],[.946,k*.083,k*.177],
      [1.051,k*.053,k*.154],[1.14,k*.031,k*.13],[1.201,k*.018,k*.119],[1.225,k*.008,k*.102]]);
    stripe(stern,tail,navy,[[.818,k*.056,k*.082],[.946,k*.027,k*.05],[1.051,k*.02,k*.031],[1.14,0,k*.006]]);
  }
  const traction=build('drive','diamond traction pad');
  for(const k of sides)footpad(traction,k*.091,.577,.169,.394);
  traction.box(navy,[0,.094,.775],[.346,.038,.061],.014,[-.32,0,0]);
  traction.box(coral,[0,.113,.772],[.296,.007,.027],.004,[-.32,0,0]);
  fins(build('rudder','swept thruster fins'));
  stern.rod(M.steel,[.074,.105,1.114],[.074,.122,1.114],.034,13);
  stern.rod(M.ink,[.074,.121,1.114],[.074,.124,1.114],.023,11);
  stern.rod(M.silver,[.074,.127,1.09],[.074,.127,1.138],.005,7);
  boardRider(book,'surf');
}
