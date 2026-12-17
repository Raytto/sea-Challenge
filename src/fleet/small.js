import {M, paint, lerp, sides} from './kit.js';
import {hull, inlay} from './hull.js';
import {crew} from './crew.js';
import {lifeRing, nav, poleLamp, prop, ropeCoil, rudder, shield, stencil} from './deck.js';

const mango=paint(0xff8b13,.315,.1), blaze=paint(0xe84310,.28,.1);
const orange=paint(0xf9530b,.58), vinyl=paint(0x202c31,.54), cool=paint(0x256e82,.61);
const slate=paint(0x38505a,.37,.17);

function bungee(b,H,a,z,rungs) {
  for(const s of sides) for(let j=0;j<rungs;j++){
    const start=H.edge(s,a+(z-a)*j/rungs,.613,.019), end=H.edge(-s,a+(z-a)*(j+1)/rungs,.613,.019);
    b.ball(M.ink,start,[.023,.014,.028],null,7,4);
    b.tube(M.ink,[start,lerp(start,end,.5),end],.0054,5);
  }
}

export function kayak(book) {
  const H=hull(book,[
    [-1.9,.018,.314,.212],[-1.784,.085,.287,.036],[-1.504,.183,.239,-.041],
    [-1.127,.283,.208,-.101],[-.707,.364,.187,-.121],[-.358,.404,.181,-.126],
    [.015,.425,.179,-.134],[.416,.404,.183,-.121],[.772,.362,.193,-.106],
    [1.09,.295,.207,-.081],[1.519,.166,.237,-.025],[1.784,.076,.26,.073],[1.9,.015,.279,.189]
  ],{fore:-.707,aft:.772,floor:.097,split:.642,upper:mango,body:blaze,deck:mango,
     rub:M.rubber,skin:blaze,chine:M.red,belt:M.orange,stripe:M.cream,size:.46});
  const {bow,core,stern}=H;
  bow.ball(M.rubber,[0,.217,-1.123],[.192,.029,.242],[.06,0,0],17,6);
  bow.ball(M.tread,[0,.232,-1.123],[.146,.024,.186],[.06,0,0],15,6);
  bow.rod(M.ink,[0,.241,-1.16],[0,.257,-1.085],.026,8);
  bungee(bow,H,-1.69,-1.367,3);
  bungee(bow,H,-.891,-.733,2);
  for(const s of sides) {
    inlay(bow,H,blaze,s,[-1.79,-1.504,-1.127,-.707],.662,.777);
    inlay(stern,H,blaze,s,[.772,1.09,1.519,1.784],.667,.777);
    const side=H.side(s);
    side.tube(M.ink,[-.682,-.358,.015,.416,.748].map(z=>H.edge(s,z,.794,.005)),.019,7);
    side.tube(M.cream,[H.edge(s,-.378,.85,.012),H.edge(s,-.298,.85,.013),H.edge(s,.421,.85,.011)],.008,6);
    side.tube(M.ink,[H.edge(s,.023,.935,.011),H.edge(s,.046,.942,.043),
      H.edge(s,.215,.941,.043),H.edge(s,.259,.936,.014)],.013,7);
    side.tube(M.rubber,[H.edge(s,-.566,.625,-.064),H.edge(s,-.391,.621,-.066),H.edge(s,-.106,.617,-.062)],.021,7);
    H.band(side,M.white,s,-.635,.227,[3.155,3.63],[3.9,3.69]);
    core.box(M.steel,[s*.131,.184,-.531],[.147,.038,.087],.022,[.97,0,0]);
    stern.tube(M.ink,[H.edge(s,.968,.544,.007),[s*.124,.356,1.046],[s*.061,.354,1.289],H.edge(s,1.399,.565,.008)],.011,7);
    stern.tube(M.ink,[H.edge(s,.791,.912,.013),H.edge(s,1.098,.906,.012),H.edge(s,1.496,.899,.015),[s*.059,.268,1.703]],.006,5);
  }
  core.box(M.ink,[0,.124,.195],[.437,.052,.47],.103);
  core.box(M.tread,[0,.173,.203],[.403,.053,.397],.098);
  core.box(M.ink,[0,.298,.407],[.383,.295,.074],.036,[.156,0,0]);
  core.box(slate,[0,.326,.446],[.285,.143,.051],.025,[.155,0,0]);
  core.tube(M.ink,[[-.201,.19,.433],[0,.445,.456],[.201,.191,.441]],.014,7);
  const cargo=book.part('stern','dry bag',{weight:.28});
  cargo.rod(cool,[0,.273,.919],[0,.293,1.318],[.108,.099],13);
  for(const z of [.972,1.188]) cargo.rod(M.rubber,[0,.277,z],[0,.279,z+.034],.112,12);
  cargo.tube(M.rubber,[[-.091,.342,1.31],[0,.358,1.37],[.091,.342,1.31]],.016,7);
  stern.tube(M.ink,[[-.067,.253,1.668],[0,.328,1.701],[.067,.253,1.668]],.015);
  poleLamp(stern,[.185,.22,1.105],.183,.011);
  stern.box(M.ink,[0,.267,1.764],[.122,.084,.149],.028);
  rudder(book,[0,.209,1.765],.447);
  crew(book,[0,.228,.227],'paddle',{jacket:cool,cap:M.white});
}

function outboard(book) {
  const drive=book.part('drive','outboard motor',{weight:1.94});
  const tilt=drive.joint('transom pivot',[0,.235,2.017]);
  tilt.box(M.steel,[0,.011,.024],[.421,.276,.149],.036);
  tilt.box(M.graphite,[0,.081,.193],[.263,.478,.313],.073);
  tilt.rod(M.graphite,[0,.184,.334],[0,-.581,.334],[.127,.068],12);
  tilt.box(M.ink,[0,-.378,.359],[.269,.044,.482],.043);
  tilt.rod(M.steel,[0,-.553,.197],[0,-.553,.496],.067,11);
  prop(tilt,[0,-.553,.531],.176);
  tilt.box(M.rubber,[0,.283,.294],[.414,.127,.553],.062);
  tilt.box(M.graphite,[0,.482,.322],[.448,.394,.599],.176,[-.14,0,0],4);
  tilt.box(M.ink,[0,.514,.572],[.354,.221,.096],.043,[-.131,0,0]);
  tilt.box(M.red,[0,.413,.626],[.331,.034,.019],.007);
  tilt.box(M.silver,[0,.385,.631],[.333,.011,.019],.005);
  stencil(tilt,'90',[0,.512,.634],.106,M.white);
  for(const s of sides) {
    tilt.box(M.red,[s*.22,.491,.307],[.011,.053,.273],.005,[.431,0,0]);
    tilt.tube(M.ink,[[s*.068,.211,.124],[s*.204,.137,.017],[s*.318,.112,-.067],[s*.351,.048,-.269]],.025,7);
  }
  const steering=book.part('rudder','steering linkage',{weight:1.42});
  const arm=steering.joint('skeg pivot',[0,.235,2.017]);
  arm.box(M.graphite,[0,-.667,.298],[.042,.24,.189],.016,[-.349,0,0]);
  arm.rod(M.steel,[-.42,.075,.038],[.373,.075,.038],.019,9);
  arm.rod(M.graphite,[-.362,.075,.038],[.015,.075,.038],.043,9);
  book.tick.push(s=>{
    const turn=(s.steer||0)*-.493;
    if(!drive.piece.free) tilt.node.rotation.y=steering.piece.free?0:turn;
    if(!steering.piece.free) arm.node.rotation.y=drive.piece.free?0:turn;
  });
}

function tubeSection(b,path,r,mat=orange) {
  b.tube(mat,path,r,16);
  const radii=typeof r==='number'?path.map(()=>r):r;
  const xSide=Math.sign(path.at(-1)[0]);
  for(const dy of [-.081,.027]) {
    b.tube(vinyl,path.map(([x,y,z],i)=>[x+xSide*Math.max(0,radii[i]-.004),y+dy,z]),dy<0?.024:.032,8);
  }
}

export function rib(book) {
  const H=hull(book,[
    [-2.678,.102,.47,.301],[-2.534,.394,.417,.042],[-2.306,.607,.377,-.101],
    [-1.806,.772,.326,-.243],[-1.306,.844,.313,-.268],[-.652,.873,.302,-.282],
    [.518,.876,.301,-.281],[1.333,.872,.292,-.268],[2.013,.822,.285,-.243]
  ],{fore:-1.306,aft:1.333,floor:.142,split:.72,upper:vinyl,body:slate,deck:slate,
    belt:M.ink,chine:M.rubber,stripe:M.ink,skin:M.graphite,liner:vinyl,size:.78});
  for(const s of sides) {
    const side=H.side(s);
    const p=(x,y,z)=>[s*x,y,z];
    tubeSection(H.bow,[p(.001,.461,-2.516),p(.274,.456,-2.452),p(.533,.408,-2.274),
      p(.732,.351,-2.016),p(.841,.312,-1.668),p(.876,.283,-1.306)],[.182,.199,.215,.234,.241,.249]);
    tubeSection(side,[p(.876,.283,-1.306),p(.876,.256,-.756),p(.876,.249,.281),p(.876,.246,1.333)],.249);
    tubeSection(H.stern,[p(.876,.246,1.333),p(.876,.245,1.854),p(.876,.245,2.227),p(.876,.245,2.448)],[.249,.249,.242,.124]);
    H.stern.rod(vinyl,p(.876,.245,2.39),p(.876,.245,2.463),[.169,.125],14);
    H.stern.rod(M.silver,p(.876,.245,2.462),p(.876,.245,2.471),.085,12);
    H.stern.rod(M.ink,p(.876,.245,2.469),p(.876,.245,2.482),.047,10);
    for(const z of [-1.156,-.951,.281,1.182,1.844]) {
      const b=z>H.aft?H.stern:side, y=.25+.029*Math.max(0,-z-.4);
      b.rod(vinyl,p(.876,y,z-.055),p(.876,y,z+.055),.255,16);
      b.box(M.steel,p(.879,y+.25,z),[.127,.028,.076],.011);
      b.hoop(M.silver,p(.897,y+.292,z),.036,.009,2,10,5);
    }
    side.tube(M.line,[p(.894,.563,-1.155),p(.925,.517,-.648),p(.953,.474,-.323),p(.896,.545,.281),
      p(.94,.493,.728),p(.896,.545,1.182)],.012,6);
    for(const z of [-.431,.831]) {
      side.box(vinyl,p(.918,.489,z),[.18,.032,.431],.043,[0,0,-s*.17]);
      side.tube(M.rubber,[p(.917,.507,z-.151),p(.918,.564,z-.131),p(.918,.565,z+.134),p(.918,.506,z+.151)],.019,7);
    }
    side.box(M.cream,p(1.027,.444,-.756),[.082,.02,.146],.01,[0,0,-s*.65]);
    H.stern.tube(M.steel,[p(.737,.325,1.418),p(.719,.647,1.451),p(.711,.696,1.541),
      p(.698,.696,1.897),p(.691,.641,1.968),p(.687,.309,2.024)],.021,8);
    H.stern.box(M.ink,p(.597,.313,2.009),[.25,.189,.151],.023);
    H.stern.box(M.hot,p(.597,.359,2.091),[.196,.053,.024],.009);
    H.stern.glow(p(.597,.36,2.108),0xff491c,.567,.71);
    nav(H.bow,p(.673,.508,-1.901),s,.77);
    H.core.box(M.tread,p(.47,.159,.015),[.275,.028,2.479],.012);
    for(let i=0;i<12;i++) H.core.box(M.rubber,p(.47,.181,-1.158+i*.205),[.24,.017,.027]);
  }
  H.bow.box(vinyl,[0,.384,-2.109],[.595,.122,.473],.098,[.084,0,0]);
  H.bow.box(M.steel,[0,.614,-2.484],[.223,.107,.147],.048);
  H.bow.hoop(M.silver,[0,.696,-2.477],.056,.014,2,14,6);
  ropeCoil(H.bow,[0,.352,-1.631],.247);
  const console=book.part('core','rescue console',{weight:1.09});
  console.box(slate,[0,.512,-.594],[.653,.727,.52],.068);
  console.box(M.ink,[0,.858,-.584],[.674,.139,.548],.053,[.093,0,0]);
  console.box(M.tint,[0,.858,-.302],[.531,.164,.051],.023,[-.31,0,0]);
  console.box(M.led,[-.109,.861,-.271],[.217,.11,.021],.008,[-.31,0,0]);
  for(const x of [.088,.207]) console.rod(M.lamp,[x,.848,-.304],[x,.848,-.268],.038,8);
  shield(console,[-.313,0,.313].map(x=>[[x,.914,-.812],[x*.947,1.267,-.561]]),M.steel);
  for(const s of sides) console.tube(M.silver,[[s*.351,.212,-.873],[s*.351,.905,-.864],
    [s*.331,1.288,-.561],[s*.33,1.298,-.494],[s*.341,.864,-.29]],.019,7);
  H.core.box(M.graphite,[0,.328,.361],[.414,.346,.658],.06);
  H.core.box(M.rubber,[0,.497,.328],[.431,.099,.61],.061);
  H.core.box(slate,[0,.512,.643],[.419,.356,.08],.024,[.117,0,0]);
  H.core.box(M.tread,[0,.527,.681],[.374,.292,.062],.019,[.117,0,0]);
  H.core.box(M.rubber,[0,.293,1.122],[1.258,.265,.437],.058);
  H.core.box(slate,[0,.445,1.126],[1.236,.121,.421],.062);
  crew(book,[0,.593,.256],'seat',{jacket:M.navy,vest:M.amber,cap:M.orange});
  const arch=book.part('stern','rescue frame',{weight:.82});
  arch.tube(M.silver,[[-.56,.297,1.63],[-.56,.764,1.63],[-.5,.849,1.63],
    [.512,.849,1.63],[.567,.773,1.63],[.567,.306,1.63]],.027,8);
  arch.box(M.tread,[0,.597,1.564],[1.057,.376,.135],.056);
  lifeRing(arch,[-.496,.832,1.691],.203);
  arch.tube(M.steel,[[.368,.298,1.694],[.411,1.31,1.776],[.451,1.389,1.791],
    [.681,1.39,1.793],[.747,1.312,1.793],[.68,.33,1.921]],.021,8);
  arch.box(M.ink,[.562,1.409,1.785],[.379,.063,.193],.027);
  arch.box(M.lamp,[.562,1.391,1.886],[.258,.049,.023],.008);
  arch.glow([.562,1.405,1.922],0xffcc73,.964,.77);
  poleLamp(arch,[.529,1.426,1.782],.284,.019,M.hot,0xff501b);
  arch.rod(M.graphite,[.697,1.432,1.773],[.721,2.032,1.828],[.011,.003]);
  outboard(book);
}
