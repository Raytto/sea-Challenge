import * as T from 'three';
import {M, sides, plus, lerp, TAU, clamp, v3, paint} from './kit.js';

const up=new T.Vector3(0,1,0), right=new T.Vector3(1,0,0);
const skin=paint(0xbd835c,.63), suit=paint(0x183443,.73), dry=paint(0x2b444d,.66);
const safety=paint(0xff5914,.57,.01,.084), flash=paint(0xe7e4bb,.51,.01,.21);
const grip=paint(0x303538,.51);
const point=(x,y,z)=>new T.Vector3(x,y,z);

function shape(b,m,levels) {
  b.loft(m,levels.map(([y,x,z,d=0])=>{
    const row=[];
    for(let i=0;i<12;i++){
      const a=TAU*i/12;
      row.push([Math.cos(a)*x,y,Math.sin(a)*z+d]);
    }
    return row;
  }));
}

function body(b,life,jacket,helm,capColor) {
  shape(b,jacket,[[0,.153,.107],[.08,.155,.101],[.254,.163,.119],[.421,.211,.126],[.49,.184,.097],[.531,.088,.081]]);
  shape(b,life,[[.097,.172,.137],[.16,.189,.145],[.384,.204,.153],[.45,.191,.143],[.485,.148,.113]]);
  for(const h of [.14,.242]){
    shape(b,M.ink,[[h,.193,.154],[h+.031,.2,.156]]);
    b.box(M.steel,[.041,h+.016,.152],[.067,.027,.019],.007);
  }
  for(const s of sides) {
    const x=s*.115;
    b.tube(life,[[x,.371,-.112],[x,.497,-.057],[x,.515,.012],[x,.475,.084],[x,.386,.113]],.047,8);
    b.box(flash,[x,.369,.131],[.063,.109,.013],.005,[.03,s*.32,-s*.072]);
    b.box(M.ink,[x,.291,.124],[.064,.034,.017],.005,[0,s*.35,0]);
    b.rod(M.ink,[s*.058,.438,.135],[s*.058,.27,.154],.005,5);
  }
  b.box(M.ink,[0,.349,.153],[.083,.053,.008]);
  for(let i=-1;i<2;i++) b.box(flash,[i*.018,.348,.159],[.007,.027,.004],0,[0,0,-.32]);
  b.rod(skin,[0,.465,0],[0,.578,-.021],.065,9);
  b.hoop(jacket,[0,.527,0],.092,.031,1,13);
  const head=b.joint('look',[0,.557,-.025]);
  head.ball(skin,[0,.084,-.018],[.092,.121,.11]);
  head.box(M.ink,[0,.095,-.112],[.172,.044,.031],.012);
  for(const s of sides){
    head.ball(skin,[s*.089,.069,-.005],[.013,.031,.014],null,7,5);
    head.rod(M.ink,[s*.089,.105,-.107],[s*.094,.102,.031],.01,5);
  }
  if(helm) {
    head.ball(M.rubber,[0,.133,0],[.119,.108,.141]);
    head.ball(capColor,[0,.146,.003],[.12,.106,.14]);
    head.ball(M.tint,[0,.101,-.077],[.115,.066,.078]);
    head.box(M.ink,[0,.103,.124],[.133,.038,.018],.007);
    head.box(flash,[0,.105,.135],[.096,.015,.008]);
    for(const s of sides) {
      head.rod(M.graphite,[s*.1,.09,-.018],[s*.07,.003,-.041],.012);
      head.tube(M.ink,[[s*.044,.217,-.088],[s*.044,.24,-.023],[s*.044,.243,.022],[s*.044,.209,.101]],.011,6);
      head.ball(M.ink,[s*.108,.084,.004],[.018,.042,.045],null,8,5);
    }
  } else {
    head.ball(M.charcoal,[0,.11,.049],[.093,.085,.074]);
    head.ball(capColor,[0,.155,.002],[.108,.068,.126]);
    head.ball(capColor,[0,.13,-.122],[.106,.013,.084],[.095,0,0],10,5);
    head.box(M.cream,[0,.119,.123],[.082,.014,.012]);
  }
  return head.node;
}

function leg(b,s,hip,style) {
  const stand=style==='stand', low=style==='paddle';
  const start=plus(hip,[s*.097,.012,-.011]);
  const knee=plus(hip,[s*(low?.155:.144),stand?-.391:low?.139:-.052,stand?-.127:low?-.385:-.401]);
  const ankle=plus(hip,[s*(stand?.179:.114),stand?-.759:low?.017:-.383,stand?.014:low?-.734:-.478]);
  b.tube(suit,[start,lerp(start,knee,.36),knee],[.091,.093,.071],9);
  b.ball(suit,knee,[.071,.079,.085],null,8,5);
  b.tube(dry,[knee,lerp(knee,ankle,.4),ankle],[.073,.078,.049],8);
  b.ball(M.rubber,plus(ankle,[0,-.015,-.051]),[.061,.061,.127],[low?-.57:0,s*-.12,0],9,6);
}

function arm(b,s,jacket) {
  const side=s<0?'left':'right';
  const top=b.joint(side+' upper arm'), fore=b.joint(side+' forearm');
  top.tube(jacket,[[0,-.055,0],[0,.211,0],[0,.66,0],[0,1.04,0]],[.068,.082,.067,.057],10);
  top.rod(M.ink,[0,.32,0],[0,.491,0],.082,9);
  top.rod(flash,[0,.361,0],[0,.438,0],.083,9);
  fore.ball(jacket,[0,0,0],[.059,.197,.058],null,9,5);
  fore.tube(jacket,[[0,0,0],[0,.272,0],[0,.804,0]],[.055,.064,.043],9);
  fore.rod(M.ink,[0,.714,0],[0,.899,0],.048,9);
  fore.rod(M.orange,[0,.764,0],[0,.827,0],.049,9);
  fore.ball(grip,[0,.982,0],[.047,.168,.053],null,8,6);
  fore.ball(M.ink,[s*-.031,.958,-.024],[.027,.101,.031],null,8,5);
  const dir=point(0,0,0),elbow=point(0,0,0),pole=point(0,0,0);
  function link(node,a,b) {
    dir.subVectors(b,a);
    node.scale.y=dir.length();
    node.position.copy(a);
    node.quaternion.setFromUnitVectors(up,dir.normalize());
  }
  // Two-bone IK, with the elbow pole outside and behind each shoulder.
  return (shoulder,hand)=>{
    dir.subVectors(hand,shoulder);
    const len=Math.max(.001,dir.length()), a=.302, b=.326;
    dir.multiplyScalar(1/len);
    const along=clamp((a*a-b*b+len*len)/(2*len),.01,len);
    const h=Math.sqrt(Math.max(0,a*a-along*along));
    pole.set(s*.52,-.96,.65);
    pole.addScaledVector(dir,-dir.dot(pole)).normalize();
    elbow.copy(shoulder).addScaledVector(dir,along).addScaledVector(pole,h);
    link(top.node,shoulder,elbow);
    link(fore.node,elbow,hand);
  };
}

function paddle(book) {
  const shafts=sides.map(s=>{
    const b=book.part('drive',s<0?'port paddle':'starboard paddle',{weight:.43,handheld:true});
    b.rod(M.graphite,[0,0,0],[s*.874,0,0],.016,10);
    b.rod(M.steel,[0,0,0],[s*.052,0,0],.017,10);
    b.rod(M.rubber,[s*.285,0,0],[s*.441,0,0],.019,9);
    b.rod(M.orange,[s*.545,0,0],[s*.584,0,0],.018,9);
    b.rod(M.ink,[s*.632,0,0],[s*.648,0,0],.041,10);
    const blade=(x,w,depth)=>[[s*x,-w,depth],[s*x,0,depth+.019],[s*x,w,depth],[s*x,0,depth-.008]];
    b.loft(M.amber,[blade(.697,.023,0),blade(.79,.071,.004),blade(1.02,.097,.023),blade(1.105,.084,.04),blade(1.14,.049,.047)]);
    b.rod(M.ink,[s*.71,0,.013],[s*1.04,0,.041],[.014,.005]);
    b.rod(M.orange,[s*1.095,-.077,.038],[s*1.095,.077,.038],.012,6);
    return b;
  });
  return shafts;
}

function helm(book,hip,standing) {
  const base=book.part('core','helm',{weight:1.24}), r=standing?.261:.155;
  const p=plus(hip,[0,standing?.203:.282,standing?-.422:-.461]);
  base.rod(M.steel,plus(p,[0,0,-.186]),p,.04,8);
  const wheel=base.joint('wheel',p);
  wheel.hoop(standing?M.silver:M.rubber,[0,0,0],r,.016,2);
  wheel.rod(M.steel,[0,0,-.031],[0,0,.021],.045,11);
  for(let j=0;j<(standing?6:3);j++){
    const a=j*TAU/(standing?6:3);
    wheel.rod(M.steel,[0,0,.012],[r*Math.cos(a),r*Math.sin(a),0],.009);
  }
  return {base,wheel,r,p};
}

// A crew member is a single buoyant object in a wreck. Limb joints are
// animated while aboard, never separate fragments.
export function crew(book,hip,style='seat',colors={}) {
  const b=book.part('core','skipper',{person:true,weight:.13});
  const rowing=style==='paddle', standing=style==='stand';
  const jacket=colors.jacket||dry, trunk=b.joint('torso',hip);
  const head=body(trunk,colors.vest||safety,jacket,colors.helmet!==false,colors.cap||M.white);
  const arms=sides.map(s=>arm(b,s,jacket));
  for(const s of sides) leg(b,s,hip,style);
  const shafts=rowing?paddle(book):null;
  const control=rowing?null:helm(book,hip,standing);
  const center=point(0,0,0), axis=point(0,0,0), origin=v3(hip);
  const shoulders=sides.map(()=>point(0,0,0)), hand=point(0,0,0);
  const gripSpan=.359;
  book.tick.push(s=>{
    if(b.piece.free) return;
    const steer=s.steer||0, t=s.t||0;
    let turn=-steer*.135, lean=-.104, bank=clamp(-(s.roll||0)*.39,-.29,.29), twist=0;
    const broken=rowing&&(shafts[0].piece.free||s.parts?.drive===0);
    if(rowing) {
      const p=clamp(s.stroke??-1), side=s.strokeSide||1;
      const pull=clamp((p-.076)/.636), entry=Math.sin(Math.PI*p);
      const sweep=(s.paddleDir||1)*(pull*2-1)*Math.min(1,entry*2.12);
      const dip=clamp(Math.sin(Math.PI*clamp((p-.024)/.842))*1.27);
      const angle=dip*.745, f=.483*sweep;
      axis.set(Math.cos(angle)*Math.cos(f),-side*Math.sin(angle),side*Math.cos(angle)*Math.sin(f));
      center.set(side*(.139*dip+.025*entry),.431-.047*dip+.061*Math.sin(p*TAU),-.395+.069*sweep).add(origin);
      lean=-.152+.172*sweep;
      turn=-side*sweep*.528;
      bank-=side*.111*dip;
      twist=side*(1-entry)*.64;
    } else {
      center.set(...control.p);
      const a=-steer*.728;
      axis.set(Math.cos(a),Math.sin(a),0);
      control.wheel.node.rotation.z=a;
      lean-=clamp(Math.abs(s.speed||0)/38)*.18;
      bank+=steer*.09;
    }
    trunk.node.rotation.set(lean,turn,bank,'YXZ');
    head.rotation.set(-lean*.68,-turn*.67-steer*.28,-bank*.61,'YXZ');
    for(let i=0;i<2;i++) shoulders[i].set(sides[i]*.184,.447,0).applyQuaternion(trunk.node.quaternion).add(origin);
    if(rowing&&!broken) {
      // Keep both gloves on the same rigid shaft; reach limits move the shaft
      // as a whole instead of stretching arms during catch and recovery.
      for(let pass=0;pass<2;pass++) for(let i=0;i<2;i++){
        hand.copy(center).addScaledVector(axis,sides[i]*gripSpan).sub(shoulders[i]);
        if(hand.lengthSq()>.626*.626) center.addScaledVector(hand,.626/hand.length()-1);
      }
      for(const shaft of shafts) {
        shaft.node.position.copy(center);
        shaft.node.quaternion.setFromUnitVectors(right,axis);
        shaft.node.rotateX(twist);
      }
    }
    for(let i=0;i<2;i++) {
      if(broken) hand.set(sides[i]*.163,.185+.013*Math.sin(t*4),-.201).add(origin);
      else hand.copy(center).addScaledVector(axis,sides[i]*(rowing?gripSpan:control.r));
      arms[i](shoulders[i],hand);
    }
  });
  return b;
}
