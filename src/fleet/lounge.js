import {M,paint,lerp,plus,sides,clamp} from './kit.js';
import {teak,bucket} from './deck.js';
import {flood} from './flood.js';

const ivory=paint(0xf8edda,.314,.12), cream=paint(0xedd7ae,.55);
const biscuit=paint(0xcd9255,.5), teakwood=paint(0xce7a37,.46);
const warm=paint(0xffb94f,.296,.04,1.23), cabinLight=paint(0xffda87,.284,.05,.72);
const shade=paint(0x204758,.194,.323), glassEdge=paint(0xc6eaf4,.21,.072,.45);
const red=paint(0xc84c26,.523,.07), bronze=paint(0x9e6635,.352,.56);
const low=s=>s.cabin?.listSide||s.cabin?.side||1;

// Preserve the six channels of basic hull damage. Salon equipment uses
// separate health channels, and the flybridge depends on its supporting roof.
export function fitting(book,key,name,kind,pivot,weight,options={}) {
  const support=key==='arch'||key==='seats'||options.upstairs;
  const breach=options.glassSide;
  const b=book.part('core',name,{
    weight,cabin:key,
    motion:{kind,pivot,side:low,...options},
    getHealth:s=>{
      const c=s.cabin;
      if(!c)return 1;
      if(support&&c.roof<=0)return 0;
      if(breach&&(c.glassSide||c.side||1)!==breach)return 1;
      return c[key]??1;
    }
  });
  b.node.userData.cabin=key;
  return b;
}

function diningChair(book,s) {
  const x=s<0?-.696:1.223;
  const pos=[x,.819,4.724];
  const chair=fitting(book,'table',s<0?'port folding chair':'starboard folding chair','roll',pos,.64,{
    slide:s===1?1.25:1.56,delay:s===1?.036:.166,duration:.439,angle:1.471,
    back:s===1?.547:.641,lift:.289,yaw:-s*.437,pitch:-.232,float:6.15,material:'wood'
  });
  const b=chair.joint('teak frame',pos);
  b.node.rotation.y=s*1.42;
  for(const side of sides) {
    const x=side*.205;
    b.rod(teakwood,[x,0,-.19],[x,.533,.19],.028);
    b.rod(teakwood,[x,0,.193],[x,.504,-.178],.028);
    b.rod(teakwood,[x,.441,.151],[x,.961,.237],.029);
    b.rod(bronze,[x,.507,-.157],[x,.677,-.152],.017);
    b.rod(teakwood,[x,.674,-.193],[x,.679,.213],.022);
    b.ball(M.silver,[x,.267,.004],.032,null,8,5);
  }
  b.box(red,[0,.452,0],[.441,.07,.434],.031);
  b.box(cream,[0,.834,.219],[.418,.231,.055],.023,[.132,0,0]);
  b.box(red,[0,.926,.227],[.409,.041,.058],.019,[.132,0,0]);
}

export function furniture(book,H) {
  // Actual table legs, capped teak leaves and two separate folding chairs.
  const pivot=[.201,.818,4.711];
  const table=fitting(book,'table','cockpit table','hinge',pivot,.771,{
    angle:.913,duration:.386,slide:.897,back:.648,lift:.225,pitch:-.298,float:5.38,material:'wood'
  });
  const wood=table.joint('tabletop',pivot);
  wood.rod(M.silver,[0,.004,0],[0,.699,0],.066,10);
  wood.rod(M.graphite,[0,.01,0],[0,.042,0],.161,12);
  wood.box(teakwood,[0,.712,0],[1.167,.112,.675],.134);
  wood.box(M.brass,[0,.752,0],[1.135,.026,.651],.117);
  teak(wood,[0,.779,0],.973,.546,.083);
  for(const x of [-.286,.292]){
    wood.rod(ivory,[x,.784,.054],[x,.893,.054],[.039,.052],9);
    wood.rod(bronze,[x,.891,.054],[x,.896,.054],.043,9);
    wood.hoop(ivory,[x+.046,.84,.054],.027,.008,2,10,5);
  }
  H.core.rod(M.steel,pivot,[.201,.826,4.711],.171,11);
  for(const s of sides) diningChair(book,s);

  // The lower settee rips off first at one mounting plate. The seat and back
  // then separate with different buoyancies and angular momenta.
  const p=[.019,.81,5.537];
  const frame=fitting(book,'bench','aft settee frame','hinge',p,1.189,{
    duration:.542,angle:.691,back:.933,pitch:-.401,slide:.839,float:2.16,material:'wood'
  });
  frame.box(ivory,[.019,.998,5.537],[1.841,.36,.583],.123);
  frame.box(M.wood,[.019,1.188,5.537],[1.827,.049,.566],.059);
  for(const s of sides) {
    frame.rod(M.silver,[s*.751,1.091,5.718],[s*.751,1.774,5.827],.027);
    H.core.box(M.steel,[s*.751,.823,5.718],[.111,.017,.151]);
    const pad=fitting(book,'bench',s<0?'aft cushion left':'aft cushion right','slide',[s*.461,1.19,5.537],.218,{
      duration:.399,delay:s<0?.076:0,slide:1.294,lift:.361,angle:.991,yaw:s*.846,back:.741,float:9.55
    });
    pad.box(cream,[s*.452,1.267,5.501],[.889,.147,.524],.074);
    pad.box(red,[s*.452,1.281,5.509],[.861,.055,.532],.026);
  }
  const back=fitting(book,'bench','aft settee backrest','roll',[0,1.179,5.691],.351,{
    duration:.529,delay:.196,angle:1.629,slide:1.446,lift:.492,pitch:.531,back:.911,float:7.37
  });
  back.box(teakwood,[0,1.496,5.806],[1.809,.497,.073],.031,[.114,0,0]);
  for(let i=-1;i<=1;i++)back.box(biscuit,[i*.593,1.512,5.765],[.579,.498,.188],.083,[.128,0,0]);
  back.rod(ivory,[-.874,1.76,5.801],[.874,1.76,5.801],.019);
}

export function upperSeats(book,deck,colors){
  // The fixed helm chair and control pedestal stay with the bridge structure.
  for(const x of [-.184,.601]) {
    const b=x>0?deck:fitting(book,'seats','pilot passenger chair','roll',[x,3.063,.093],.719,{
      duration:.497,angle:1.233,delay:.116,back:1.037,slide:1.691,lift:.387,float:4.31
    });
    b.rod(M.steel,[x,3.043,.091],[x,3.393,.091],.083,9);
    bucket(b,[x,3.553,.143],colors.ivory,colors.biscuit);
  }
  const sofa=fitting(book,'seats','bridge sofa base','hinge',[0,3.069,3.114],.897,{
    slide:.793,angle:.783,back:.914,pitch:-.452,duration:.492,delay:.121,float:3.02,material:'wood'
  });
  sofa.box(cream,[.149,3.263,3.144],[2.497,.371,.708],.109);
  sofa.box(teakwood,[.149,3.492,3.41],[2.398,.41,.123],.059,[.17,0,0]);
  for(let i=0;i<3;i++) {
    const x=.139+(i-1)*.817;
    const p=fitting(book,'seats','bridge seat '+i,'roll',[x,3.451,3.119],.296,{
      delay:.065*i,duration:.399+i*.031,slide:1.116+.262*i,angle:1.604,
      back:.521+.37*i,yaw:.39*(i-1),pitch:-.684,lift:.547,float:8.77
    });
    p.box(cream,[x,3.523,3.092],[.803,.152,.682],.061);
    p.box(i===1?red:biscuit,[x,3.771,3.414],[.804,.467,.213],.083,[.182,0,0]);
    p.rod(ivory,[x-.371,3.961,3.548],[x+.371,3.961,3.548],.014);
    if(i===0)p.box(M.navy,[x+.094,3.716,3.184],[.421,.292,.19],.084,[.317,.281,.057]);
  }
  const sun=fitting(book,'seats','port sun cushion','slide',[-1.154,3.667,1.726],.246,{
    delay:.059,duration:.361,slide:1.394,back:.94,lift:.292,pitch:.354,float:9.2
  });
  deck.box(ivory,[-1.154,3.391,1.726],[.578,.614,2.241],.116);
  sun.box(biscuit,[-1.154,3.716,1.731],[.582,.107,2.194],.071);
  sun.box(cream,[-1.154,3.832,1.006],[.537,.168,.45],.063);
}

// A broken pane actually leaves a hole. The attached fringe, the pieces
// leaving the frame and the pre-fracture spiderweb all share the same cuts.
function cutPane(book,house,name,corners,finish,side,seed) {
  const map=(u,v)=>lerp(lerp(corners[0],corners[1],u),lerp(corners[3],corners[2],u),v);
  const center=map(.482,.533);
  const edge=house.joint(name+' torn edges'), cracks=house.joint(name+' crack');
  edge.node.visible=cracks.node.visible=false;
  const ring=[], jag=[], count=6;
  for(let k=0;k<4;k++) for(let j=0;j<count;j++){
    const x=lerp(corners[k],corners[(k+1)%4],j/count);
    const l=.039+.162*(.5+.5*Math.sin((k*count+j)*13.137+seed*7.16))+(j%2?.115:.012);
    ring.push(x);jag.push(lerp(x,center,l));
  }
  const leaves=[];
  for(let k=0;k<3;k++){
    const pivot=jag[k*8];
    leaves.push(fitting(book,'glass',name+' shard '+k,'glass',pivot,1.72,{
      glassSide:side,side:side||low,delay:k*.039,duration:.113,angle:.451,
      slide:side?.127:.043,back:side?.027:.262,pitch:(k-1)*.55,material:'glass',float:0
    }));
  }
  const epsilon=side?[side*.009,0,0]:[0,0,.009];
  for(let i=0;i<ring.length;i++) {
    const j=(i+1)%ring.length;
    edge.quad(i%3===0?M.ice:shade,ring[i],ring[j],jag[j],jag[i]);
    edge.rod(glassEdge,jag[i],jag[j],.007,4);
    leaves[Math.floor(i/8)].cap(finish,[center,ring[i],ring[j]]);
    if(i%3===0) {
      const mid=lerp(center,jag[i],.594);
      mid[1]+=.047*Math.sin(3.7*i);
      cracks.tube(glassEdge,[plus(center,epsilon),plus(mid,epsilon),plus(jag[i],epsilon)],.0068,4);
      cracks.rod(M.ice,plus(mid,epsilon),plus(lerp(center,jag[j],.784),epsilon),.006,4);
    }
  }
  book.tick.push(s=>{
    const c=s.cabin, active=!!c&&(!side||(c.glassSide||c.side||1)===side);
    cracks.node.visible=active&&c.glass<.564&&c.glass>0;
    edge.node.visible=active&&c.glass<=0;
  });
}

export function cabinWalls(book,H,house) {
  // An open lower helm, sole, benches, lit bulkhead and wall frames. There
  // is no opaque placeholder block behind the windows.
  house.box(ivory,[0,.929,.263],[3.755,.434,7.201],.271);
  teak(house,[0,1.158,.802],3.418,5.977,.16);
  house.box(M.navy,[0,1.213,-1.187],[1.716,.087,1.311],.106);
  house.box(M.wood,[.594,1.566,-1.894],[1.286,.864,.411],.121);
  house.box(M.ink,[.578,1.993,-1.847],[1.233,.16,.399],.061,[-.184,0,0]);
  house.box(M.led,[.577,1.988,-1.619],[.769,.096,.024],.012);
  house.rod(M.silver,[.601,1.153,-1.039],[.601,1.512,-1.039],.083,9);
  bucket(house,[.601,1.664,-1.039],ivory,biscuit);
  for(const s of sides) {
    house.box(ivory,[s*1.805,1.391,.344],[.134,.543,6.803],.062);
    house.box(M.wood,[s*1.762,1.613,.38],[.197,.083,6.728],.037);
    house.box(biscuit,[s*1.248,1.351,1.746],[.717,.396,2.219],.141);
    house.box(cream,[s*1.481,1.674,1.747],[.198,.552,2.184],.087);
    house.box(warm,[s*1.701,1.748,1.864],[.03,.029,1.547]);
    house.tube(M.silver,[[s*1.956,1.291,-2.842],[s*1.964,1.274,-.852],[s*1.969,1.241,2.882]],.033);
    house.box(warm,[s*1.915,1.203,.004],[.032,.031,5.397],.014);
    const side=H.side(s);
    for(let i=0;i<5;i++) {
      const z=-1.79+i*1.309;
      side.box(bronze,H.edge(s,z,.881,.024),[.068,.057,.211],.023);
      side.box(M.lamp,H.edge(s,z,.882,.048),[.057,.028,.157],.013);
    }
  }
  house.box(M.wood,[0,1.391,-3.061],[3.521,.569,.413],.081);
  const front=(s,t)=>[s*(1.858-.182*t),1.604+t*1.139,-3.283+t*1.478];
  house.quad(shade,front(-1,0),front(1,0),front(1,1),front(-1,1));
  for(const s of [-1,0,1])house.rod(ivory,front(s,0),front(s,1),s?.062:.039);
  const zAtSill=[-3.283,-2.263,-1.291,-.409,1.074,2.361,3.776];
  const zAtTop=[-1.805,-1.164,-.415,.097,1.393,2.606,3.754];
  for(const s of sides) {
    function p(i,up) {
      return [s*(up?1.676:1.858),up?2.743:1.604,up?zAtTop[i]:zAtSill[i]];
    }
    for(let i=0;i<6;i++) {
      const panel=[p(i,0),p(i+1,0),p(i+1,1),p(i,1)];
      if(i===3) cutPane(book,house,s<0?'port window':'starboard window',panel,cabinLight,s,s+2);
      else house.cap(i===4?M.tint:shade,panel);
      house.rod(i===5?ivory:M.silver,panel[1],panel[2],i===5?.071:.031);
      house.rod(bronze,panel[2],panel[3],.034);
      if(i===3) house.rod(warm,panel[0],panel[1],.016);
    }
    house.tube(ivory,[p(6,0),[s*1.611,1.173,3.877],[s*1.581,2.744,3.837]],.071,8);
    house.box(cream,[s*1.712,1.37,3.779],[.337,.439,.209],.068);
    house.box(warm,[s*1.223,1.935,3.824],[.581,1.49,.032],.011);
    for(let j=0;j<4;j++)house.box(M.wood,[s*(1.004+j*.147),1.93,3.854],[.033,1.498,.034]);
    house.box(bronze,[s*.909,1.934,3.873],[.081,1.648,.098],.014);
    house.box(ivory,[s*1.576,1.913,3.849],[.081,1.644,.078],.021);
  }
  house.box(M.wood,[0,1.021,3.825],[3.341,.239,.376],.057);
  house.box(M.lamp,[0,1.102,4.023],[3.19,.024,.022]);
  house.box(M.wood,[0,2.704,3.832],[3.28,.103,.12],.044);
  house.box(M.lamp,[0,2.649,3.894],[3.018,.027,.033],.009);
  cutPane(book,house,'patio doors',[[-.909,1.144,3.88],[.909,1.144,3.88],
    [.909,2.676,3.88],[-.909,2.676,3.88]],warm,0,1);
  const stile=fitting(book,'glass','sliding door stile','hinge',[0,1.149,3.896],1.173,{
    angle:.931,pitch:.66,slide:.238,back:.722,delay:.109,duration:.343,material:'iron'
  });
  stile.box(M.graphite,[0,1.913,3.894],[.056,1.598,.062],.018);
  for(const s of sides) stile.rod(M.silver,[0,1.838,3.929],[s*.201,1.838,3.955],.019);
  const jagged=house.joint('broken roof girders');
  for(const s of sides) for(let i=0;i<6;i++) {
    const z=zAtTop[i+1],x=s*1.688;
    jagged.tube(M.steel,[[x,2.621,z],[x,2.765,z],[x+s*(i%2?.192:-.111),2.804+i*.043,z+.171]],.029);
    jagged.cap(ivory,[[x,2.737,z],[x,2.737,z-.33],[x+s*.086,2.963,z-.081]]);
  }
  book.tick.push(s=>{
    jagged.node.visible=!!s.cabin&&s.cabin.roof<=0;
    house.piece.light=1-clamp((s.cabin?.water||0)*1.33)*.77;
  });
  flood(book,house);
}

export function relocateHelm(book,driver) {
  const helm=book.pieces.find(p=>p.name==='helm');
  // If the upper control station goes overboard, the crew is retained at
  // the sheltered secondary wheel, which shares the original steering pose.
  book.tick.push(s=>{
    if(driver.piece.free)return;
    const lower=s.cabin?.roof===0;
    driver.node.position.set(0,lower?-1.889:0,lower?-1.182:0);
    helm.node.position.copy(driver.node.position);
    driver.node.userData.station=lower?'salon':'flybridge';
  });
}
