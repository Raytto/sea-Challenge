import {M, paint, sides, lerp, ringXZ, plus} from './kit.js';
import {hull} from './hull.js';
import {crew} from './crew.js';
import {bollard, bucket, lifeRing, nav, pennant, poleLamp, prop, ropeCoil, rudder, shield, stencil, teak} from './deck.js';

const ivory=paint(0xfcf5df,.233,.15);
const marine=paint(0x122c40,.234,.47);
const screen=paint(0x173544,.151,.39);
const bronze=paint(0xb78151,.354,.52);
const biscuit=paint(0xcda27a,.53);
const cushion=paint(0xe8dbbd,.56);
const interior=paint(0xffac4e,.355,.03,.92);
const warm=paint(0xffc272,.296,.04,1.87);
const brass=paint(0x9b703f,.342,.53);

function couch(b,x,y,z,w,d,back=true) {
  b.box(ivory,[x,y+.183,z],[w,.371,d],.093);
  const n=Math.ceil(w/.711);
  for(let i=0;i<n;i++) {
    const dx=x+w*((i+.5)/n-.5);
    b.box(cushion,[dx,y+.427,z],[w/n-.012,.139,d-.024],.082);
    if(back) b.box(biscuit,[dx,y+.687,z+d*.5-.033],[w/n-.014,.462,.165],.065,[.161,0,0]);
  }
}

function ladder(b,x,y,z,h,d,count) {
  for(const s of sides) {
    const a=x+s*.261;
    b.tube(M.silver,[[a,y-.007,z],[a,y+h,z-d],[a,y+h+.422,z-d-.074],[a,y+h+.486,z-d-.211]],.021,8);
  }
  for(let i=0;i<=count;i++) {
    const t=i/count;
    b.box(M.wood,[x,y+t*h,z-t*d],[.551,.041,.189],.018);
    b.box(M.silver,[x,y+t*h-.019,z-t*d+.091],[.548,.027,.021]);
  }
}

function bowLounge(book,H) {
  const pads=book.part('bow','foredeck loungers',{weight:.42});
  pads.box(ivory,[0,1.579,-4.731],[2.479,.152,2.06],.211,[.098,0,0]);
  for(let i=-1;i<=1;i++) {
    pads.box(cushion,[i*.742,1.705,-4.69],[.717,.172,1.853],.101,[.091,0,0]);
    pads.box(biscuit,[i*.742,1.773,-3.963],[.678,.183,.387],.092,[.282,0,0]);
    pads.box(ivory,[i*.742,1.833,-3.978],[.079,.11,.368],.015,[.285,0,0]);
  }
  H.bow.box(M.steel,[0,1.836,-7.09],[.451,.179,.643],.071,[.162,0,0]);
  H.bow.rod(M.silver,[0,1.885,-7.259],[0,1.968,-7.908],.069,9);
  H.bow.rod(marine,[0,1.936,-7.077],[0,2.034,-7.077],.143,10);
  ropeCoil(H.bow,[.361,1.792,-6.553],.305);
}



function salon(book,H) {
  const house=book.part('core','salon',{weight:1.84});
  const roof=book.part('core','salon roof',{weight:1.13});
  house.loft(ivory,[
    ringXZ(0,.711,.171,3.921,7.395,.498),
    ringXZ(0,1.338,.106,3.883,7.522,.577),
    ringXZ(0,1.611,.164,3.739,7.252,.581)
  ]);
  house.loft(screen,[
    ringXZ(0,1.578,.098,3.763,7.277,.621),
    ringXZ(0,1.803,.252,3.719,6.89,.622),
    ringXZ(0,2.773,.881,3.364,5.411,.609)
  ]);
  // Sculpted window frames follow the rake of the windshield.
  for(const s of sides) {
    house.tube(M.silver,[[s*1.209,1.612,-3.512],[s*1.101,2.118,-2.716],[s*1.029,2.782,-1.859]],.031,7);
    house.tube(ivory,[[s*1.893,1.513,-2.963],[s*1.844,1.862,-2.432],[s*1.665,2.807,-1.281]],.059,8);
    house.tube(ivory,[[s*1.903,1.508,2.872],[s*1.832,1.91,2.718],[s*1.673,2.812,2.164]],.097,8);
    const p=(z,t,d)=>[s*(1.899-.203*t+d),1.607+1.142*t,z];
    for(let i=0;i<4;i++) {
      const z=-1.817+i*1.133;
      const pane=[p(z,.079,0),p(z+.467,.909,0),p(z+1.362,.909,0),p(z+1.058,.079,0)];
      house.cap(i===2?interior:marine,pane);
      house.rod(M.silver,pane[0],pane[1],.023,7);
      house.rod(M.steel,pane[1],pane[2],.019);
      house.rod(i===2?warm:bronze,pane[0],pane[3],.014);
      if(i===2) for(let j=1;j<=5;j++) house.rod(bronze,lerp(pane[0],pane[3],j/6),lerp(pane[1],pane[2],j/6),.012);
    }
    house.tube(M.silver,[[s*1.956,1.291,-2.842],[s*1.964,1.274,-.852],[s*1.969,1.241,2.882]],.033);
    house.box(warm,[s*1.966,1.203,.004],[.032,.031,5.397],.014);
    const side=H.side(s);
    for(let i=0;i<5;i++) {
      const z=-1.79+i*1.309;
      side.box(bronze,H.edge(s,z,.881,.024),[.068,.057,.211],.023);
      side.box(M.lamp,H.edge(s,z,.882,.048),[.057,.028,.157],.013);
    }
  }
  house.rod(ivory,[0,1.592,-3.571],[0,2.748,-1.847],.038);
  house.box(marine,[0,1.972,3.794],[3.348,1.739,.259],.112);
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.767;
    house.box(i===1||i===2?warm:interior,[x,1.932,3.934],[.713,1.431,.032],.015);
    for(const h of [1.467,2.477]) house.box(bronze,[x,h,3.954],[.711,.037,.026],.009);
    if(i===0||i===3) for(let j=0;j<5;j++) house.box(brass,[x+(j-2)*.123,1.941,3.956],[.033,1.381,.024]);
    else house.box(M.silver,[Math.sign(x)*.133,1.879,3.977],[.029,.299,.037],.012);
  }
  house.box(M.wood,[0,1.018,3.827],[3.341,.239,.376],.057);
  house.box(M.lamp,[0,1.102,4.023],[3.19,.024,.022]);
  house.glow([0,2.19,4.056],0xffb04e,2.696,.3);
  roof.loft(ivory,[
    ringXZ(0,2.719,.835,3.775,6.201,.434),
    ringXZ(0,2.824,1.12,4.024,7.103,.49),
    ringXZ(0,2.98,1.122,3.949,6.994,.464),
    ringXZ(0,3.042,1.138,3.841,6.832,.461)
  ]);
  roof.box(warm,[0,2.839,4.676],[3.047,.032,.018],.008);
  for(const s of sides) {
    roof.box(marine,[s*2.003,2.867,1.061],[.025,.063,5.847],.012);
    roof.rod(M.silver,[s*1.611,.957,4.116],[s*1.694,2.797,4.251],.044,8);
    roof.rod(M.ink,[s*1.58,2.735,4.209],[s*1.581,2.796,4.209],.112,9);
    roof.rod(M.lamp,[s*1.58,2.722,4.21],[s*1.581,2.748,4.21],.084,9);
    roof.glow([s*1.58,2.684,4.271],0xffb463,1.019,.56);
  }
  teak(H.core,[0,.799,4.941],3.259,1.982,.143);
  couch(H.core,.059,.813,5.523,1.815,.689);
  const table=book.part('core','cockpit table',{weight:.78});
  table.rod(M.silver,[.022,.774,4.732],[.022,1.404,4.732],.073,9);
  table.box(M.wood,[.022,1.417,4.732],[1.355,.067,.583],.178);
  teak(table,[.022,1.451,4.732],1.063,.559,.091);
  ladder(book.part('core','bridge ladder',{weight:.92}),-1.348,.857,4.679,2.249,.579,8);
}

function bridge(book) {
  const deck=book.part('core','flybridge',{weight:1.197});
  teak(deck,[0,3.064,1.187],3.085,5.381,.151);
  deck.box(ivory,[0,3.251,-.927],[3.113,.483,1.417],.339);
  const wind=[];
  for(const i of [-1,-.853,-.583,0,.583,.853,1]){
    const z=Math.pow(Math.abs(i),3)*.825;
    wind.push([[i*1.571,3.458,-1.709+z],[i*1.535,3.994,-1.085+z]]);
  }
  shield(deck,wind,M.steel);
  for(const s of sides) {
    deck.box(ivory,[s*1.588,3.264,.928],[.265,.481,4.294],.106);
    deck.box(marine,[s*1.736,3.273,1.128],[.023,.071,3.601],.009);
    shield(deck,[wind[s<0?0:6],[[s*1.631,3.478,.511],[s*1.641,3.713,1.007]],[[s*1.652,3.481,1.757],[s*1.653,3.552,1.783]]],M.steel);
    nav(deck,[s*1.602,3.503,1.846],s,1.572);
    deck.tube(M.silver,[[s*1.673,3.081,2.721],[s*1.678,3.776,2.851],
      [s*1.679,3.772,3.657],[s*1.542,3.775,3.846],[s*.589,3.775,3.862],[s*.589,3.089,3.861]],.022,8);
    deck.rod(M.silver,[s*1.678,3.497,2.836],[s*1.679,3.494,3.702],.014);
    deck.rod(M.silver,[s*1.597,3.498,3.824],[s*.583,3.496,3.861],.014);
    deck.rod(M.silver,[s*1.576,3.084,3.741],[s*1.585,3.768,3.763],.022);
  }
  deck.box(marine,[.612,3.704,-.651],[1.131,.414,.564],.137,[-.293,0,0]);
  for(const x of [.343,.843]) deck.box(M.led,[x,3.761,-.331],[.413,.199,.029],.013,[-.292,0,0]);
  for(const x of [-.184,.601]) {
    deck.rod(M.steel,[x,3.043,.091],[x,3.393,.091],.083,9);
    bucket(deck,[x,3.553,.143],ivory,biscuit);
  }
  crew(book,[.601,3.553,.143],'seat',{jacket:M.cream,helmet:false,vest:M.navy,cap:M.white});
  couch(deck,.169,3.081,3.141,2.531,.711);
  deck.box(ivory,[-1.154,3.391,1.726],[.578,.614,2.241],.116);
  deck.box(biscuit,[-1.154,3.716,1.731],[.582,.107,2.194],.071);
  lifeRing(deck,[1.059,3.579,3.889],.258);
  const arch=book.part('core','radar arch',{weight:1.33});
  for(const s of sides) {
    const ring=(x,h,z,w,d)=>ringXZ(s*x,h,z,w,d,.061);
    arch.loft(ivory,[ring(1.553,3.247,2.211,.232,.951),ring(1.531,3.61,2.348,.197,.795),
      ring(1.339,4.694,2.849,.184,.537),ring(1.199,4.875,2.907,.321,.553)]);
    arch.strip(marine,[[[s*1.659,3.523,2.201],[s*1.659,3.523,2.583]],
      [[s*1.452,4.675,2.787],[s*1.452,4.675,2.991]]]);
    arch.rod(M.steel,[s*.956,5.016,2.807],[s*.956,5.269,2.807],.056);
    arch.ball(ivory,[s*.956,5.357,2.807],[.195,.217,.195],null,12,8);
    arch.hoop(M.steel,[s*.956,5.298,2.807],.191,.011,1,15,6);
    arch.rod(M.graphite,[s*1.28,5.036,2.797],[s*1.363,6.045,3.059],[.016,.004],6);
  }
  arch.box(ivory,[0,4.921,2.745],[3.174,.211,1.033],.317,[-.039,0,0]);
  arch.box(M.lamp,[0,4.868,3.269],[1.244,.041,.013],.006);
  arch.glow([0,4.841,3.308],0xffb95a,1.534,.481);
  arch.rod(M.steel,[0,4.991,2.729],[0,5.689,2.729],.047,9);
  arch.box(marine,[0,5.188,2.729],[.739,.144,.421],.093);
  arch.box(ivory,[0,5.29,2.729],[.771,.148,.469],.134);
  poleLamp(arch,[0,5.611,2.729],.361,.026,M.whiteLed,0xffd991);
  pennant(arch,[0,5.767,2.802],1.114);
}

function transom(book,H) {
  const stern=H.stern;
  stern.loft(ivory,[ringXZ(0,.497,6.319,2.078,1.288,.179),
    ringXZ(0,1.112,6.317,2.09,1.036,.161),ringXZ(0,1.721,6.04,1.996,.514,.142)]);
  const b=stern.joint('transom letters',[0,1.372,6.674]);
  b.node.rotation.x=-.723;
  b.box(marine,[0,0,0],[1.879,.548,.09],.042);
  stencil(b,'SC 52',[0,0,.061],.247,warm);
  stern.box(M.wood,[0,1.763,6.058],[1.941,.073,.498],.128);
  stern.box(M.ink,[0,.791,6.948],[1.712,.318,.119],.048);
  stern.box(M.lamp,[0,.969,6.964],[1.528,.033,.047],.015);
  for(const s of sides) {
    const shipSide=H.side(s);
    shipSide.box(ivory,[s*1.773,1.168,4.718],[.478,.654,2.378],.199);
    shipSide.box(M.wood,[s*1.773,1.514,4.858],[.419,.079,2.093],.137);
    shipSide.box(marine,[s*1.988,1.286,4.753],[.047,.087,2.094],.02);
    const cap=(x,h,z,w,d)=>ringXZ(s*x,h,z,w,d,.146);
    stern.loft(ivory,[cap(1.657,.406,6.413,.521,1.593),
      cap(1.711,.949,6.179,.509,1.269),cap(1.728,1.528,5.968,.473,.793)]);
    stern.box(marine,[s*1.73,1.019,6.742],[.415,.32,.135],.049,[.313,0,0]);
    stern.box(M.hot,[s*1.728,1.017,6.821],[.309,.059,.035],.014);
    stern.glow([s*1.73,1.029,6.851],0xff3b16,.864,.674);
    stern.tube(M.silver,[[s*1.619,.457,7.173],[s*1.642,1.126,7.061],
      [s*1.667,1.492,6.724],[s*1.69,1.708,6.144],[s*1.712,1.542,5.883]],.026);
    for(let i=0;i<5;i++){
      const z=6.039+i*.247, y=H.at(z-.128)[2]+.054;
      const x=s*1.268;
      stern.box(ivory,[x,y-.092,z],[.509,.216,.284],.037);
      stern.box(M.wood,[x,y+.024,z],[.489,.044,.27],.016);
      stern.box(M.lamp,[x,y-.012,z+.147],[.388,.024,.014]);
    }
    const pod=book.part('drive',s<0?'port diesel':'starboard diesel',{weight:1.936});
    pod.box(M.graphite,[s*.423,.795,6.956],[.757,.324,.121],.054);
    for(let i=0;i<4;i++) pod.box(M.steel,[s*.423,.687+.072*i,7.028],[.679,.024,.039],.011,[.351,0,0]);
    pod.rod(M.ink,[s*.819,-.136,6.641],[s*.819,-.279,7.279],[.238,.187],12);
    pod.rod(M.silver,[s*.809,-.29,7.087],[s*.809,-.361,7.488],.086,11);
    prop(pod,[s*.809,-.361,7.551],.293,s);
    rudder(book,[s*1.247,-.079,7.021],1.311);
  }
  const swim=book.part('stern','swim platform',{weight:.83});
  swim.box(ivory,[0,.288,7.468],[3.729,.154,1.039],.331);
  teak(swim,[0,.372,7.466],3.419,.944,.127);
  swim.box(marine,[0,.272,7.988],[3.173,.069,.024],.011);
  for(const s of sides) {
    swim.box(M.lamp,[s*1.194,.281,8.008],[.562,.031,.026],.011);
    swim.glow([s*1.19,.279,8.046],0xffc068,.894,.67);
  }
}

export function yacht(book) {
  const H=hull(book,[
    [-8,.056,2.031,.673],[-7.717,.474,1.964,.136],[-7.155,1.011,1.841,-.287],
    [-6.312,1.536,1.727,-.556],[-5.226,1.951,1.583,-.75],[-4.035,2.156,1.492,-.849],
    [-2.966,2.26,1.388,-.873],[-1.531,2.296,1.314,-.866],[.143,2.3,1.253,-.816],
    [2.397,2.274,1.166,-.746],[4.311,2.184,1.111,-.671],[5.961,2.044,1.047,-.52],
    [6.412,1.987,.838,-.466],[6.814,1.903,.587,-.419],[7.114,1.79,.343,-.384]
  ],{fore:-2.966,aft:5.961,floor:.733,split:.729,upper:ivory,body:marine,belt:bronze,
     deck:ivory,stripe:ivory,liner:ivory,chine:marine,rub:marine,skin:M.graphite,size:1.61});
  for(const s of sides) {
    const mid=H.side(s);
    H.railing(H.bow,s,[-7.731,-7.179,-6.381,-5.251,-4.181,-2.966],.574,.023,2,.051);
    H.railing(mid,s,[-2.966,-1.561,-.291,1.079,2.411,3.762,5.341],.574,.023,2,.051);
    H.band(H.bow,ivory,s,-7.479,-3.091,[3.754,3.418],[3.824,3.519]);
    H.band(mid,ivory,s,-2.814,5.747,[3.407,3.126],[3.49,3.171]);
    H.band(mid,M.ink,s,-2.757,3.681,[3.831,3.611],[4.883,4.673]);
    for(let i=0;i<6;i++){
      const a=-2.639+1.049*i;
      H.band(mid,i===2||i===4?interior:screen,s,a,a+.814,[3.973-i*.032,3.96-i*.032],[4.728-i*.032,4.716-i*.032],.023);
      const win=[H.outer(s,a,3.933-i*.032,.033),H.outer(s,a+.133,4.786-i*.032,.033)];
      mid.rod(M.silver,...win,.012);
    }
    bollard(H.bow,H.edge(s,-6.71,.718),1.431);
    bollard(mid,H.edge(s,2.102,.906),1.359);
    for(const z of [-6.232,-5.382,-4.497]) {
      const p=H.outer(s,z,3.671,.021);
      H.bow.hoop(M.silver,p,.133,.021,0,18);
      H.bow.rod(screen,p,plus(p,[s*.021,0,0]),.128,17);
    }
  }
  bowLounge(book,H);
  salon(book,H);
  bridge(book);
  transom(book,H);
}
