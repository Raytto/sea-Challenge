import * as T from 'three';
import {M, paint, plus, sides, clamp, lerp, mix} from './kit.js';
import {hull} from './hull.js';
import {crew} from './crew.js';
import {bollard, lifeRing, nav, pennant, poleLamp, ropeCoil, rudder, stencil, teak} from './deck.js';

const blue=paint(0x18364e,.259,.31), pale=paint(0xeeeada,.28,.13);
const dusk=paint(0x15304b,.64), cloth=paint(0xe6dfc7,.72,.01,.028);
const silk=paint(0xf5f2df,.681,.01,.037), gold=paint(0xf26422,.63,.01,.063);
const carbon=paint(0x26343e,.36,.57);
const mastZ=-1.087;

// The two sail cuts have different luffs, roaches and draft. Separate panels
// keep the reinforced reef bands and hems on the three-dimensional surface.
function membrane(b,pt,bands,stitch) {
  for(let i=1;i<bands.length;i++) {
    const [v0]=bands[i-1], [v1,mat]=bands[i], rows=[];
    for(let j=0;j<=4;j++) {
      const row=[];
      for(let k=0;k<=13;k++) row.push(pt(k/13,mix(v0,v1,j/4)));
      rows.push(row);
    }
    b.strip(mat,rows);
    if(stitch.includes(i)) b.tube(M.line,rows.at(-1),.008,5);
  }
  for(const u of [0,1]) {
    const edge=Array.from({length:18},(_,i)=>pt(u,i/17));
    b.tube(M.line,edge,.009,5);
  }
}

// Slide the main down its track and gather excess cloth in pleats along
// the boom. The headsail rolls onto its inclined forestay. Spars, fittings
// and upper markings keep their dimensions at every intermediate trim.
function reef(batch,head=false) {
  let original,last=1;
  return trim=>{
    if(trim===last) return;
    const mesh=batch.node.children.find(n=>n.isMesh);
    if(!mesh)return;
    const g=mesh.geometry, pos=g.attributes.position;
    if(!original){original=pos.array.slice();pos.setUsage(T.DynamicDrawUsage);}
    const drop=8.341*(1-trim), furl=1-trim;
    if(trim===1) pos.array.set(original);
    else for(let i=0;i<pos.count;i++){
      const j=i*3,x=original[j],y=original[j+1],z=original[j+2];
      if(head){
        const luff=y*(3.23/8.477), w=z-luff;
        const a=w*13.6+furl*4.5;
        const radius=Math.min(.043,Math.max(0,w*.32));
        pos.setXYZ(i,x*trim+Math.sin(a)*radius*furl,
          y, luff+w*trim+Math.cos(a)*radius*furl);
      }else{
        const foot=.066+.041*z;
        const free=y-foot-drop, folded=clamp(-free/.17);
        const ripple=Math.sin(9.63*y+z*.57);
        const pile=Math.min(.21,.048+drop*.029);
        pos.setXYZ(i, x*(1-.87*folded)+folded*ripple*pile*.74,
          foot+Math.max(0,free)+(folded*(.52+.37*Math.cos(6.41*y)))*pile,z);
      }
    }
    pos.needsUpdate=true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    last=trim;
  };
}

function canvas(book) {
  const foot=2.39;
  const sail=book.part('drive','boom and mainsail',{mast:true,weight:.39});
  const main=sail.joint('boom',[0,foot,mastZ]);
  main.rod(carbon,[0,0,0],[0,.122,3.42],[.061,.046],11);
  main.rod(M.silver,[0,-.598,.076],[0,-.011,1.128],.025,8);
  main.rod(M.ink,[0,.116,3.177],[0,.118,3.443],.058,9);
  function pt(u,v) {
    const w=3.312*Math.pow(1-v,.854)+.061;
    const camber=.126*w*Math.sin(Math.PI*u)*(.884+.17*Math.cos(4*v));
    const x=-camber*(.075+.925*clamp(10*v));
    return [x,.06+v*8.238+.134*u*(1-v)+.039*Math.sin(Math.PI*u)*(1-v),.072+w*u];
  }
  const broad=main.joint('reefed main');
  membrane(broad,pt,[[0],[.062,dusk],[.091,silk],[.124,gold],[.244,cloth],
    [.392,silk],[.507,cloth],[.641,silk],[.767,cloth],[.781,dusk],[.914,silk],[1,gold]],[1,3,4,5,6,7,8,10]);
  for(const v of [.244,.392,.507,.641,.767,.914]) {
    const line=Array.from({length:6},(_,i)=>pt(.64+i*.072,v));
    broad.tube(paint(0xbcb6a4,.74),line,.013,5);
  }
  for(const u of [.038,.26,.52,.761,.975]) {
    const clew=pt(u,0);
    main.rod(M.steel,clew,[0,.122*u,clew[2]],.012);
  }
  // Both insignia conform to the sail draft. A flat label here would
  // intersect the cloth and show through backwards on the opposite tack.
  for(const s of sides) {
    const uv=(u,v)=>plus(pt(u,v),[s*.024,0,0]);
    function fin(mat,left,right,tip,high) {
      const rows=[];
      for(let i=0;i<=12;i++) {
        const q=i/12;
        rows.push(Array.from({length:9},(_,j)=>uv(mix(mix(left,right,j/8),tip,q*.993),mix(.408,high,q))));
      }
      broad.strip(mat,rows);
    }
    fin(dusk,.182,.563,.67,.591);
    fin(gold,.616,.829,.685,.534);
    stencil(broad,'SC 09',[0,0,0],.316,dusk,[1,0,0],[0,1,0],([x,y])=>uv(.485-s*.403*x,.322+.121*y));
    broad.rod(M.red,uv(.824,.388),uv(.993,.391),.017,6);
  }

  const jib=book.part('drive','headsail and forestay',{mast:true,weight:.34});
  const bow=[0,1.125,-4.317], top=[0,9.602,mastZ];
  const forestay=new T.Vector3(...top).sub(new T.Vector3(...bow)).normalize();
  const genoa=jib.joint('jib',bow);
  const jibShape=(u,v)=>[
    -.268*(1-v)*Math.sin(Math.PI*u),
    .072+v*8.361+.429*(1-v)*u,
    .035+v*3.155+u*(.054+2.831*(1-v))
  ];
  genoa.rod(M.steel,[0,0,0],[0,8.477,3.23],.013);
  const fore=genoa.joint('furled jib');
  membrane(fore,jibShape,[[0],[.045,gold],[.217,cloth],[.387,silk],[.586,cloth],[.701,silk],
    [.749,dusk],[.784,gold],[1,silk]],[1,2,3,4,5,7]);
  const sheet=sail.joint('mainsheet',[0,1.157,1.392]);
  sheet.rod(M.line,[0,0,0],[0,1,0],.014,6);
  const up=new T.Vector3(0,1,0), end=new T.Vector3();
  const reefMain=reef(broad),furlJib=reef(fore,true);
  book.tick.push(state=>{
    if(sail.piece.free||jib.piece.free) return;
    const angle=clamp(state.sailAngle??.247,-.93,.93);
    const trim=clamp(state.sailTrim??state.throttle??1);
    reefMain(trim);furlJib(trim);
    main.node.rotation.y=angle;
    genoa.node.quaternion.setFromAxisAngle(forestay,angle*.56);
    end.set(0,.103,3.11).applyQuaternion(main.node.quaternion).add(main.node.position).sub(sheet.node.position);
    sheet.node.scale.y=end.length();
    sheet.node.quaternion.setFromUnitVectors(up,end.normalize());
  });
}

function rig(book,H) {
  const foot=1.204;
  H.core.rod(M.steel,[0,foot-.07,mastZ],[0,foot+.314,mastZ],.121,12);
  const lower=book.part('drive','mast foot & shrouds',{mast:true,weight:1.32});
  lower.rod(M.silver,[0,foot+.214,mastZ],[0,5.521,mastZ],[.086,.068],12);
  lower.rod(carbon,[0,foot+.282,mastZ],[0,foot+.527,mastZ],.094,10);
  lower.rod(M.graphite,[0,2.325,mastZ],[0,2.51,mastZ],.097,10);
  lower.rod(M.steel,[-1.013,5.392,mastZ],[1.013,5.392,mastZ],.031);
  lower.rod(M.whiteLed,[0,3.031,mastZ],[0,3.17,mastZ],.089,10);
  lower.glow([0,3.096,mastZ+.092],0xffd489,.781,.63);
  const high=book.part('drive','masthead & stays',{mast:true,weight:1.074});
  high.rod(M.silver,[0,5.521,mastZ],[0,11.018,mastZ],[.068,.039],11);
  high.rod(M.graphite,[0,10.753,mastZ],[0,11.049,mastZ],.05,9);
  for(const s of sides) {
    const anchor=H.edge(s,-.701,.936,.009);
    const elbow=[s*1.008,5.39,mastZ];
    lower.rod(M.steel,anchor,elbow,.012,5);
    lower.rod(M.graphite,anchor,[0,5.273,mastZ],.009,5);
    lower.rod(M.silver,anchor,lerp(anchor,elbow,.073),.023,6);
    high.rod(M.line,elbow,[0,10.48,mastZ],.009,5);
    high.rod(M.steel,[s*.813,.887,4.318],[0,10.84,mastZ],.008,5);
  }
  poleLamp(high,[0,11.038,mastZ],.014,.031,M.whiteLed,0xffdc95);
  pennant(high,[0,10.805,mastZ],.92);
  canvas(book);
}

function house(book,H) {
  const cabin=book.part('core','coach roof',{weight:1.07});
  cabin.box(pale,[0,.869,-.479],[1.983,.514,3.811],.391);
  cabin.box(blue,[0,1.062,-.461],[2.044,.246,3.655],.411);
  cabin.box(pale,[0,1.197,-.462],[2.108,.122,3.724],.424);
  cabin.box(carbon,[0,1.264,-1.795],[.701,.068,.651],.119);
  cabin.box(M.tint,[0,1.301,-1.795],[.618,.023,.582],.101);
  cabin.box(M.ink,[0,1.251,.928],[.918,.069,.856],.091);
  cabin.box(M.tint,[0,1.29,.912],[.849,.023,.811],.074);
  cabin.box(M.wood,[0,.906,1.439],[.802,.654,.078],.035);
  cabin.box(M.tint,[0,1.071,1.49],[.741,.247,.039],.016);
  cabin.box(M.lamp,[0,1.087,1.512],[.677,.183,.012],.005);
  cabin.box(M.steel,[0,1.053,1.523],[.026,.234,.015]);
  cabin.glow([0,1.09,1.55],0xffb25b,1.085,.34);
  for(const s of sides) {
    for(let i=0;i<3;i++) {
      const z=-1.473+i*.984;
      cabin.box(M.tint,[s*1.026,1.069,z],[.033,.184,.765],.012);
      cabin.box(i===1?M.lamp:M.ice,[s*1.046,1.078,z],[.013,.074,.682],.006);
    }
    cabin.tube(M.silver,[[s*.811,1.249,-1.755],[s*.811,1.335,-1.667],
      [s*.811,1.335,.731],[s*.811,1.241,.817]],.016);
    cabin.tube(M.line,[[s*.131,1.302,mastZ],[s*.289,1.292,-.911],
      [s*.704,1.292,.772],[s*.721,1.208,1.391],[s*.799,.954,1.623]],.012);
    const side=H.side(s);
    side.box(pale,[s*.884,.742,2.322],[.434,.28,1.937],.085);
    teak(side,[s*.893,.894,2.322],.383,1.747,.092);
    side.rod(M.steel,[s*.913,.91,1.671],[s*.913,1.078,1.671],[.075,.054],10);
    side.rod(M.ink,[s*.913,1.041,1.671],[s*.913,1.081,1.671],.077,10);
    side.rod(M.line,[s*.913,.956,1.671],[s*.913,.996,1.671],.079,11);
    side.box(M.lamp,[s*.668,.74,2.241],[.025,.023,1.438]);
  }
  teak(H.core,[0,.574,2.368],1.334,1.834,.091);
  H.core.rod(pale,[0,.577,2.174],[0,1.592,2.174],[.196,.136],12);
  H.core.box(carbon,[0,1.615,2.167],[.456,.162,.264],.066);
  H.core.box(M.led,[0,1.639,2.308],[.281,.091,.016],.007);
  crew(book,[0,1.402,2.761],'stand',{vest:M.amber,jacket:M.navy,helmet:false,cap:M.white});
}

export function sail(book) {
  const H=hull(book,[
    [-4.6,.031,1.148,.541],[-4.38,.236,1.083,-.024],[-3.794,.658,.997,-.261],
    [-3.044,.998,.944,-.416],[-2.43,1.222,.896,-.508],[-1.638,1.418,.851,-.568],
    [-.821,1.525,.833,-.611],[.031,1.55,.817,-.597],[1.092,1.532,.778,-.53],
    [2.238,1.444,.744,-.414],[3.41,1.281,.722,-.252],[4.093,1.142,.706,-.151],[4.461,1.038,.687,-.092]
  ],{fore:-1.638,aft:3.41,floor:.561,split:.72,upper:pale,body:blue,belt:M.red,deck:pale,
     stripe:M.white,liner:pale,skin:M.graphite,rub:blue,chine:M.ink,size:1.17});
  const keel=book.part('core','ballast keel',{weight:2.27});
  keel.box(blue,[0,-.969,.169],[.134,1.169,1.413],.051,[-.19,0,0]);
  keel.ball(M.graphite,[0,-1.551,.286],[.17,.138,1.068],null,15,8);
  rudder(book,[0,-.034,4.133],1.46);
  for(const s of sides) {
    H.railing(H.bow,s,[-4.369,-3.757,-2.687,-1.638],.486,.013,2);
    H.railing(H.side(s),s,[-1.638,-.142,1.321,2.54,3.41],.486,.013,2);
    H.railing(H.stern,s,[3.41,4.094,4.35],.486,.018,2);
    H.band(H.side(s),M.white,s,.063,3.166,[3.221,3.121],[3.444,3.172]);
    H.band(H.bow,M.red,s,-4.156,-1.721,[3.727,3.55],[3.87,3.581]);
    nav(H.bow,H.edge(s,-3.558,.874,.021),s,1.05);
    bollard(H.bow,H.edge(s,-3.447,.652),1.13);
    bollard(H.stern,H.edge(s,3.736,.79),1.17);
    H.stern.tube(M.silver,[H.edge(s,4.344,.914,.478),[s*.411,1.164,4.362],[s*.39,.695,4.336]],.019,8);
    H.stern.box(M.ink,[s*.804,.522,4.475],[.265,.114,.051],.024);
    H.stern.box(M.lamp,[s*.804,.528,4.509],[.211,.065,.026],.012);
    H.stern.glow([s*.804,.533,4.544],0xffbd52,.709,.721);
  }
  H.bow.box(M.steel,[0,1.109,-4.34],[.12,.071,.433],.032,[.163,0,0]);
  ropeCoil(H.bow,[0,.957,-3.106],.293);
  H.bow.box(M.graphite,[0,.947,-2.841],[.616,.067,.502],.084,[.08,0,0]);
  lifeRing(H.stern,[-.671,1.091,4.401],.239);
  poleLamp(H.stern,[.759,.703,4.241],.747,.022);
  H.stern.box(blue,[0,.411,4.468],[.998,.319,.036],.016);
  stencil(H.stern,'SC 09',[0,.438,4.497],.163,M.white);
  H.stern.box(pale,[0,.167,4.48],[1.365,.066,.238],.031);
  teak(H.stern,[0,.213,4.468],1.214,.226,.101);
  house(book,H);
  rig(book,H);
}
