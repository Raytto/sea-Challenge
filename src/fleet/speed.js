import {M, paint, plus, sides} from './kit.js';
import {hull, inlay} from './hull.js';
import {crew} from './crew.js';
import {bollard, bucket, nav, prop, shield, stencil} from './deck.js';

const vermilion=paint(0xf44515,.205,.26);
const scarlet=paint(0xbb1f0b,.24,.24);
const porcelain=paint(0xfff0d5,.24,.24);
const carbon=paint(0x161e25,.25,.47);
const hide=paint(0x5c3024,.54);
const dial=paint(0x8ee6ed,.32,.06,.87);

function propulsion(book,H,s) {
  const drive=book.part('drive',s<0?'port turbine':'starboard turbine',{weight:1.82});
  const x=s*.66;
  // Each inboard unit can be pulled out through its hatch. The silencer,
  // intake, lower unit, hub and blades travel together.
  drive.box(carbon,[x,.637,2.251],[.57,.198,1.684],.114,[.063,0,0]);
  drive.box(vermilion,[x,.703,2.165],[.539,.117,1.505],.086,[.061,0,0]);
  drive.box(M.ink,[x,.743,2.367],[.389,.044,.907],.048,[.061,0,0]);
  for(let i=0;i<8;i++) {
    const z=2.009+i*.101;
    drive.box(i===7?M.steel:carbon,[x,.783-(z-2.009)*.061,z],[.371,.026,.068],.012,[.37,0,0]);
  }
  drive.box(M.ink,[x,.715,2.942],[.427,.062,.08],.024,[.1,0,0]);
  drive.box(M.hot,[x,.722,2.979],[.295,.014,.014],.004);
  drive.glow([x,.724,3.008],0xff4018,.4,.44);
  drive.rod(M.graphite,[x,.198,3.211],[x,.198,3.607],.119,14);
  drive.rod(M.silver,[x,.198,3.515],[x,.198,3.63],.103,14);
  drive.rod(M.ink,[x,.198,3.618],[x,.198,3.635],.082,14);
  drive.box(M.graphite,[x*.718,-.127,3.558],[.255,.365,.274],.06);
  drive.rod(M.steel,[x*.718,-.227,3.541],[x*.718,-.227,3.81],.064,10);
  prop(drive,[x*.718,-.227,3.823],.187,s);
  const fin=book.part('rudder',s<0?'port trim blade':'starboard trim blade',{weight:1.53});
  const swivel=fin.joint('trim',[s*.906,.069,3.476]);
  swivel.rod(M.steel,[0,0,0],[0,-.42,0],.024,7);
  swivel.box(carbon,[0,-.246,.172],[.048,.491,.377],.018,[-.181,0,0]);
  swivel.box(M.silver,[0,-.024,.196],[.248,.025,.367],.027);
  book.tick.push(state=>{
    if(!fin.piece.free) swivel.node.rotation.y=-(state.steer||0)*.49;
  });
  H.stern.box(M.ink,[x,.653,2.219],[.607,.091,1.715],.101,[.069,0,0]);
}

function consoleAndCrew(book,H) {
  const pod=book.part('core','dashboard & smoked screen',{weight:.73});
  pod.box(M.ink,[0,.433,-1.104],[1.776,.59,.664],.119);
  pod.box(carbon,[0,.732,-.981],[1.812,.191,.641],.109,[.13,0,0]);
  pod.box(hide,[0,.714,-.661],[1.68,.086,.082],.034);
  pod.box(M.lamp,[0,.635,-.662],[1.651,.009,.022],.004);
  pod.box(M.ink,[.419,.848,-.788],[.672,.171,.251],.074,[-.251,0,0]);
  for(const x of [.22,.405,.59]) {
    pod.rod(M.silver,[x,.842,-.688],[x,.842,-.634],.067,12);
    pod.rod(M.ink,[x,.842,-.635],[x,.842,-.631],.06,12);
    pod.hoop(dial,[x,.842,-.628],.052,.003,2,14,4);
    pod.rod(M.hot,[x,.842,-.625],[x+.019,.878,-.625],.0035,5);
  }
  pod.box(carbon,[-.275,.82,-.712],[.414,.191,.051],.024,[-.356,0,0]);
  pod.box(dial,[-.275,.831,-.686],[.359,.134,.01],0,[-.356,0,0]);
  for(let i=0;i<4;i++) pod.box(M.tint,[-.28,.79+i*.026,-.664-i*.01],[.284-i*.012,.012,.007],0,[-.356,0,0]);
  const half=[
    [[0,.779,-1.316],[0,1.199,-.679]],
    [[.554,.779,-1.277],[.508,1.183,-.663]],
    [[.908,.746,-1.164],[.801,1.126,-.561]],
    [[1.092,.716,-.967],[1.006,1.044,-.361]],
    [[1.157,.718,-.341],[1.094,.951,.053]],
    [[1.163,.719,.288],[1.138,.853,.585]],
    [[1.128,.731,.916],[1.129,.746,.929]]
  ];
  for(const s of sides) {
    const side=H.side(s);
    const path=half.map(pair=>pair.map(([x,y,z])=>[s*x,y,z]));
    shield(pod,path.slice(0,4));
    shield(side,path.slice(3));
    const hip=[s*.419,.567,-.017];
    const seat=book.part('core',s>0?'helm chair':'port chair',{weight:.52});
    seat.rod(M.steel,[hip[0],.116,-.066],[hip[0],.406,-.066],.086,10);
    bucket(seat,hip,porcelain,hide);
    seat.box(vermilion,[hip[0],.775,.211],[.108,.264,.016],.007,[.132,0,0]);
    side.box(M.ink,[s*.89,.433,-.004],[.156,.194,1.629],.07);
    side.box(hide,[s*.882,.565,-.061],[.168,.091,1.41],.045);
    side.rod(M.silver,[s*.834,.622,-.245],[s*.834,.622,.242],.016);
    nav(side,H.edge(s,.803,.92,.032),s,.82);
    side.tube(M.silver,[H.edge(s,.286,.919,.039),H.edge(s,.395,.919,.092),H.edge(s,.707,.919,.06)],.014);
  }
  H.core.box(carbon,[0,.289,-.062],[.211,.332,.902],.062);
  H.core.rod(M.steel,[.055,.421,-.215],[.055,.587,-.181],.019);
  H.core.ball(vermilion,[.055,.594,-.181],.044,null,8,5);
  H.core.box(hide,[0,.444,.618],[1.601,.152,.469],.086);
  H.core.box(porcelain,[0,.638,.896],[1.697,.44,.145],.064,[.196,0,0]);
  for(let i=-3;i<=3;i++) H.core.box(hide,[i*.204,.653,.83],[.194,.307,.069],.026,[.196,0,0]);
  crew(book,[.419,.567,-.017],'seat',{vest:M.red,cap:porcelain,jacket:M.ink});
}

export function speed(book) {
  const H=hull(book,[
    [-4,.028,1.015,.758],[-3.831,.275,.986,.288],[-3.456,.616,.909,-.015],
    [-3.065,.841,.846,-.156],[-2.57,1.024,.801,-.279],[-2.008,1.164,.748,-.351],
    [-1.38,1.232,.696,-.406],[-.644,1.263,.671,-.419],[.365,1.275,.688,-.396],
    [1.05,1.258,.718,-.389],[1.852,1.216,.724,-.372],[2.697,1.166,.643,-.339],
    [3.291,1.116,.608,-.306],[3.516,1.078,.571,-.277]
  ],{fore:-1.38,aft:1.05,floor:.115,split:.723,upper:vermilion,body:vermilion,
     belt:scarlet,deck:vermilion,rub:carbon,chine:carbon,skin:M.ink,stripe:porcelain,size:1.03});
  for(const s of sides) {
    const nose=[-3.99,-3.831,-3.456,-3.065,-2.57,-2.008,-1.38];
    inlay(H.bow,H,porcelain,s,nose,.043,.196);
    inlay(H.bow,H,scarlet,s,nose,.214,.232);
    const rear=[1.05,1.852,2.697,3.291,3.516];
    inlay(H.stern,H,porcelain,s,rear,.043,.196);
    inlay(H.stern,H,scarlet,s,rear,.214,.232);
    H.band(H.bow,porcelain,s,-3.661,H.fore,[4.13,3.07],[4.65,3.693]);
    H.band(H.side(s),porcelain,s,H.fore,.789,[3.07,4.14],[3.693,4.204]);
    H.band(H.stern,carbon,s,1.102,3.467,[3.212,3.375],[3.367,4.035]);
    H.bow.tube(M.silver,[H.edge(s,-3.191,.812,.005),H.edge(s,-3.086,.807,.08),
      H.edge(s,-2.58,.82,.092),H.edge(s,-1.852,.824,.064),H.edge(s,-1.803,.83,.008)],.015);
    bollard(H.bow,H.edge(s,-2.116,.907),.78);
    bollard(H.stern,H.edge(s,2.71,.838),.9);
    H.stern.tube(M.silver,[H.edge(s,1.556,.868),H.edge(s,1.623,.864,.081),
      H.edge(s,2.005,.856,.085),H.edge(s,2.527,.848,.061),H.edge(s,2.613,.835,.021)],.018);
    H.stern.box(carbon,[s*.691,.429,3.526],[.692,.156,.069],.032);
    for(const dy of [.038,-.038]) {
      H.stern.box(M.hot,[s*.683,.432+dy,3.567],[.59,.028,.018],.007);
    }
    H.stern.glow([s*.72,.445,3.593],0xff491b,.726,.66);
    H.stern.box(M.lamp,[s*.954,.468,3.58],[.089,.049,.03],.008);
    H.stern.glow([s*.949,.459,3.605],0xffb448,.464,.81);
    H.stern.box(M.ink,[s*.767,.313,3.422],[.316,.096,.239],.033);
    propulsion(book,H,s);
  }
  H.bow.box(carbon,[0,.796,-2.479],[.681,.061,.692],.137,[.082,0,0]);
  H.bow.box(M.tint,[0,.833,-2.479],[.61,.023,.621],.114,[.082,0,0]);
  stencil(H.bow,'08',[0,.857,-2.479],.263,porcelain,[1,0,0],[0,.082,-1]);
  H.bow.box(M.silver,[0,.996,-3.773],[.164,.031,.185],.032);
  H.bow.box(M.whiteLed,[0,.985,-3.889],[.173,.041,.047],.01);
  H.bow.glow([0,.994,-3.913],0xffe4b0,.705,.76);
  H.stern.box(carbon,[0,.375,3.527],[.667,.25,.065],.037);
  stencil(H.stern,'SC 08',[0,.389,3.566],.118,M.whiteLed);
  H.stern.box(M.graphite,[0,.231,3.751],[.712,.079,.487],.087);
  for(let i=0;i<5;i++) H.stern.box(M.tread,[0,.279,3.58+.084*i],[.639,.026,.063],.017);
  H.stern.box(M.lamp,[0,.229,3.998],[.48,.032,.015],.007);
  H.stern.glow([0,.243,4.016],0xffb858,.685,.69);
  consoleAndCrew(book,H);
}
