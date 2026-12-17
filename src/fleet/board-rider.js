import {Quaternion,Vector3} from 'three';
import {M,clamp,paint,sides} from './kit.js';
import {boardPose,companionAge,companionSplash} from './board-pose.js';

const ink=paint(0x102139,.65), navy=paint(0x1c3453,.54), blue=paint(0x275276,.48);
const aqua=paint(0x23d4bf,.52,.04,.095), sea=paint(0x077884,.53), mint=paint(0x8affed,.38,.04,.13);
const orange=paint(0xff651e,.51,.04,.145), red=paint(0xc83c1c,.55), gold=paint(0xffb52f,.41,.05,.136);
const tape=paint(0xfff4cb,.37,.14,.32), coral=paint(0xff494a,.46,.04,.1), lens=paint(0x20c4e6,.18,.4,.16);
const spray=paint(0xb8eced,.28,.02,.32);
const skins={
  panel:[0xe4a576,0xb96c48,0x542922,0x974725,0xd77535],
  swimmer:[0xffcc9a,0xed9264,0xa36434,0xf1c268,0xffe8a1],
  surf:[0xc77b4e,0x95472e,0x1a1829,0x3b2840,0x674044]
};
for(const id in skins) skins[id]=skins[id].map((hex,i)=>paint(hex,.62,.02,id==='swimmer'?[.34,.19,.11,.23,.24][i]:0));
const up=new Vector3(0,1,0);

// Pixel blocks retain sharp edges even at the closest orbit. All of the
// coloured pixels on one moving bone bake down to one indexed mesh.
function face(rider,role) {
  const [skin,shadow,root,hair,glint]=skins[role];
  const h=rider.joint('head'), buddy=role==='swimmer', sport=role==='surf';
  h.box(skin,[0,.005,0],[.229,.213,.209]);
  h.box(skin,[0,-.094,-.034],[.177,.059,.138]);
  h.box(shadow,[0,-.116,-.015],[.146,.025,.109]);
  h.box(buddy?red:shadow,[0,-.067,-.108],[.077,.012,.012]);
  h.box(skin,[0,-.031,-.114],[.032,.035,.033]);
  h.box(shadow,[0,-.047,-.117],[.033,.009,.022]);
  for(const k of sides) {
    h.box(shadow,[k*.116,-.024,.004],[.03,.052,.049]);
    h.box(skin,[k*.121,-.016,.001],[.029,.049,.034]);
    h.box(M.white,[k*.059,.001,-.108],[.05,.032,.011]);
    h.box(buddy?ink:root,[k*.053,.001,-.116],[.024,.035,.009]);
    h.box(tape,[k*.047,.011,-.123],[.009,.009,.006]);
    h.box(root,[k*.06,.034,-.113],[.058,.014,.012],0,[0,0,k*.123]);
    h.box(sport?mint:shadow,[k*.079,-.033,-.108],[.036,.011,.01]);
    h.box(root,[k*.109,.037,.04],[.031,.094,.138]);
    h.box(hair,[k*.118,.064,.046],[.03,.074,.122]);
    h.box(root,[k*.101,.039,-.07],[.028,.052,.039]);
    if(buddy) h.box(aqua,[k*.135,-.018,-.004],[.011,.024,.026]);
  }
  h.box(root,[0,.025,.091],[.222,.174,.074]);
  for(let i=0;i<6;i++) {
    const x=(i-2.5)*.039;
    h.box(i%2?hair:root,[x,-.022-(i%3)*.008,.122],[.04,.078,.033]);
  }
  h.box(hair,[0,.112,.016],[.256,.089,.238]);
  h.box(hair,[.016,.153,.021],[.17,.049,.176]);
  for(let i=0;i<5;i++) {
    const x=(i-2)*.047;
    h.box(i%2?hair:root,[x,.082+.007*(i%3),-.106],[.048,.048+.011*(i%3),.047]);
    h.box(i%2?glint:hair,[x,.142,.021],[.046,.038,.179+.019*(i%3)]);
  }
  if(sport) {
    // Sun band and a pair of mirrored, pushed-up water goggles.
    h.box(gold,[0,.077,.008],[.276,.04,.281]);
    h.box(coral,[0,.066,.008],[.277,.014,.282]);
    for(const k of sides) {
      h.box(ink,[k*.061,.091,-.14],[.109,.069,.041]);
      h.box(lens,[k*.061,.092,-.163],[.083,.047,.012]);
      h.box(mint,[k*.067,.103,-.171],[.046,.009,.006]);
    }
    h.box(ink,[0,.078,-.14],[.03,.023,.025]);
  }
  if(buddy) {
    // Short sunlit fringe above a raised pair of swim goggles. Keep the
    // lenses above the brows so both eyes read in the dark ocean lighting.
    h.box(gold,[0,.078,.005],[.274,.031,.271]);
    h.box(sea,[0,.088,-.135],[.208,.046,.027]);
    for(const k of sides) {
      h.box(mint,[k*.059,.089,-.143],[.091,.058,.019]);
      h.box(lens,[k*.059,.085,-.154],[.071,.042,.012]);
      h.box(tape,[k*.062,.096,-.161],[.046,.01,.005]);
    }
    for(let i=0;i<4;i++) {
      h.box(i%2?hair:glint,[-.088+.053*i,.157+.013*i,-.063+.017*i],
        [.054,.032,.118],0,[-.17,0,.104]);
    }
  }
  const locks=[];
  for(const k of sides) {
    const b=h.joint('windswept fringe',[k*.054,.127,.06]);
    b.box(hair,[0,.007,.048],[.112,.071,.099]);
    b.box(hair,[-.022*k,-.014,.105],[.073,.061,.055]);
    b.box(glint,[.016*k,.042,.028],[.036,.012,.107]);
    b.box(root,[-.039*k,-.038,.127],[.044,.038,.045]);
    locks.push(b.node);
  }
  return {h:h.node,locks};
}

function torso(rider,role) {
  const suit=role==='surf', vest=role==='panel'?orange:aqua;
  const b=rider.joint('torso');
  b.box(ink,[0,.009,0],[.32,.167,.212]);
  b.box(navy,[0,.186,0],[.309,.284,.196]);
  b.box(ink,[0,.389,0],[.367,.229,.222]);
  b.box(suit?sea:navy,[0,.472,0],[.399,.088,.181]);
  b.box(ink,[0,.516,0],[.187,.063,.173]);
  b.box(skins[role][1],[0,.556,-.006],[.133,.104,.122]);
  if(suit) {
    b.box(sea,[0,.315,0],[.348,.255,.221]);
    b.box(aqua,[0,.409,0],[.386,.164,.236]);
    b.box(mint,[0,.477,0],[.345,.038,.239]);
    b.box(ink,[0,.376,.121],[.025,.264,.013]);
    b.box(ink,[0,.389,-.119],[.026,.251,.014]);
    b.box(gold,[0,.465,.13],[.018,.074,.011]);
    // A stepped wave on the back echoes the livery on the board.
    for(const k of sides) {
      b.box(navy,[k*.148,.245,0],[.039,.184,.224]);
      for(let i=0;i<3;i++) b.box(i===1?gold:ink,[k*(.064+.031*i),.362+.026*i,.123],[.033,.044,.014]);
      b.box(coral,[k*.128,.074,0],[.057,.061,.219]);
    }
  } else {
    const trim=role==='panel'?red:sea;
    b.box(trim,[0,.286,0],[.376,.368,.246]);
    b.box(vest,[0,.296,.094],[.389,.34,.088]);
    b.box(trim,[0,.481,.081],[.288,.074,.095]);
    for(const k of sides) {
      b.box(vest,[k*.107,.293,-.093],[.159,.361,.085]);
      b.box(vest,[k*.133,.475,0],[.101,.09,.211]);
      b.box(tape,[k*.119,.398,.146],[.059,.097,.019]);
      b.box(tape,[k*.119,.391,-.144],[.059,.088,.019]);
      b.box(trim,[k*.165,.329,.135],[.026,.151,.019]);
    }
    for(const h of [.157,.248]) {
      b.box(ink,[0,h,0],[.397,.038,.288]);
      b.box(M.steel,[0,h,-.15],[.062,.038,.02]);
      b.box(M.tread,[.1,h,.15],[.051,.045,.018]);
    }
    b.box(ink,[0,.361,.143],[.111,.076,.014]);
    for(let i=-1;i<=1;i++) b.box(tape,[.027*i,.361,.152],[.013,.047,.008],0,[0,0,-.32]);
  }
  return b.node;
}

function extremities(rider,k,role) {
  const name=k<0?'left ':'right ', suit=role==='surf', skin=skins[role][0];
  const arm=rider.joint(name+'upper arm'),fore=rider.joint(name+'forearm'),hand=rider.joint(name+'hand');
  const thigh=rider.joint(name+'thigh'),shin=rider.joint(name+'shin'),foot=rider.joint(name+'foot');
  const primary=suit?aqua:blue, edge=suit?coral:gold;
  arm.box(navy,[0,.419,0],[.124,1.038,.136]);
  arm.box(primary,[0,.163,0],[.135,.484,.147]);
  arm.box(tape,[0,.321,0],[.137,.096,.149]);
  arm.box(suit?sea:ink,[0,.639,0],[.128,.205,.14]);
  fore.box(ink,[0,.374,0],[.116,1.016,.117]);
  fore.box(suit?gold:blue,[0,.041,0],[.134,.316,.136]);
  fore.box(navy,[0,.733,0],[.096,.428,.097]);
  fore.box(edge,[0,.775,0],[.105,.122,.109]);
  fore.box(M.rubber,[0,.898,0],[.092,.094,.094]);
  hand.box(skin,[0,0,-.042],[.094,.063,.127]);
  hand.box(skin,[0,-.031,-.049],[.079,.023,.086]);
  hand.box(suit?sea:ink,[0,.012,-.01],[.098,.054,.073]);
  hand.box(suit?gold:tape,[0,.038,-.013],[.064,.012,.032]);
  for(let i=0;i<4;i++) hand.box(skin,[(i-1.5)*.023,-.009,-.119],[.021,.044,i===0||i===3?.062:.087]);
  hand.box(skin,[-k*.052,-.013,-.063],[.038,.046,.073],0,[0,k*.359,0]);
  thigh.box(ink,[0,.466,0],[.152,1.083,.166]);
  thigh.box(navy,[0,.246,0],[.165,.587,.17]);
  thigh.box(suit?sea:blue,[0,.52,0],[.157,.136,.172]);
  thigh.box(suit?aqua:M.tread,[0,.613,0],[.155,.068,.17]);
  shin.box(ink,[0,.355,0],[.128,.93,.136]);
  shin.box(suit?gold:blue,[0,.029,0],[.156,.316,.158]);
  shin.box(suit?coral:M.tread,[0,.142,0],[.158,.072,.16]);
  shin.box(navy,[0,.769,0],[.105,.486,.115]);
  shin.box(suit?aqua:M.ice,[0,.773,0],[.111,.116,.121]);
  if(suit&&k>0) shin.box(coral,[0,.927,0],[.124,.137,.13]);
  foot.box(ink,[0,-.019,-.034],[.112,.093,.185]);
  foot.box(suit?gold:M.tread,[0,-.034,-.123],[.115,.059,.112]);
  foot.box(M.rubber,[0,-.062,-.06],[.119,.019,.246]);
  foot.box(suit?sea:blue,[0,.012,-.038],[.113,.027,.083]);
  return {arm:arm.node,fore:fore.node,hand:hand.node,thigh:thigh.node,shin:shin.node,foot:foot.node};
}

function wash(rider,k) {
  const b=rider.joint('paddle spray');
  for(let i=0;i<9;i++){
    const size=.012+.006*(i%4);
    b.box(i%3?spray:M.white,[k*(i%3)*.046,(i%3)*.025+.046*Math.sin(i*3.8),.032*i],
      [size,size,.061],0,[.18+i*.048,.12*k,0]);
  }
  return b.node;
}

function landingSpray(rider) {
  const plume=rider.joint('companion splash'),rim=rider.joint('companion ripples');
  for(let i=0;i<17;i++){
    const angle=i*2*Math.PI/17,x=Math.sin(angle),z=Math.cos(angle);
    const h=.17+.31*(.5+.5*Math.sin(18.42*i));
    plume.rod(i%3?spray:M.white,[.18*x,0,.18*z],[.39*x,h*.67,.39*z],[.064,.018],4);
    plume.box(spray,[.47*x,h,.47*z],[.028,.042,.03],0,[.41*x,.33*i,.41*z]);
    rim.rod(spray,[.45*x,0,.45*z],[.45*x+.112*z,0,.45*z-.112*x],.017,4);
  }
  return p=>{
    const age=clamp((p.lost-companionSplash+.086)/.551);
    for(const b of [plume,rim]){
      b.node.visible=p.impact>0;
      b.node.position.set(p.hip.x,.018,p.hip.z);
    }
    plume.node.scale.set(.521+age,.994*p.impact,.521+age);
    rim.node.scale.set(.612+age*1.9,p.impact,.612+age*1.9);
  };
}

// Keep a thrown swimmer in the scene as one articulated figure. The wreck
// integrator never needs to create fragments or replay a launch impulse.
function looseCompanion(b) {
  const root=b.node.parent,plume=landingSpray(b);
  const horizontal=new Quaternion(),point=new Vector3();
  let moving=false,opacity=1;
  function fade(value) {
    if(opacity===value)return;
    opacity=value;
    b.node.traverse(n=>{
      if(!n.isMesh)return;
      if(!n.material.alphaHash){
        n.material.alphaHash=true;
        n.material.needsUpdate=true;
      }
      n.material.opacity=value;
    });
  }
  return {
    recall() {
      if(!moving)return;
      root.add(b.node);
      b.node.position.set(0,0,0);b.node.quaternion.identity();
      b.node.visible=true;
      moving=b.piece.free=b.node.userData.free=false;
      fade(1);
    },
    show(s,p,water) {
      plume(p);
      if(p.lost<0)return;
      moving=b.piece.free=b.node.userData.free=true;
      b.node.visible=p.visible;
      if(!p.visible) {
        b.node.removeFromParent();
        return;
      }
      if(b.node.parent!==root.parent)root.parent.add(b.node);
      horizontal.setFromAxisAngle(up,-s.heading);
      b.node.quaternion.copy(root.quaternion).slerp(horizontal,p.level);
      b.node.position.copy(root.position);
      if(p.level&&water){
        point.set(p.hip.x,0,p.hip.z).applyQuaternion(horizontal).add(root.position);
        b.node.position.y+=p.level*(water(point.x,point.z)-root.position.y);
      }
      fade(p.opacity);
    }
  };
}

// A continuous cord between the rear ankle cuff and the leash cup. Each
// link shares its endpoints with its neighbours through the entire pop-up.
function leash(rider) {
  const links=[];
  for(let i=0;i<8;i++){
    const b=rider.joint('ankle leash '+i);
    b.rod(i===0||i===7?gold:coral,[0,0,0],[0,1,0],i===0||i===7?.012:.007,5);
    links.push(b.node);
  }
  const start=new Vector3(),last=new Vector3(),next=new Vector3();
  return (s,leg,join)=>{
    const on=!s.dead&&s.parts?.stern!==0;
    start.copy(leg.ankle).lerp(leg.knee,.07);
    last.copy(start);
    for(let i=0;i<links.length;i++){
      const b=links[i],a=(i+1)/links.length;
      b.visible=on;
      if(!on) continue;
      next.set(.074,.129,1.114).lerp(start,1-a);
      next.x+=(.319-.14*start.x)*Math.sin(Math.PI*a);
      next.y+=.058*Math.sin(Math.PI*a)+.014*Math.sin(Math.PI*2*a)*Math.sin(4*(s.t||0));
      next.z+=.103*Math.sin(a*Math.PI);
      join(b,last,next); last.copy(next);
    }
  };
}

export function boardRider(book,role) {
  const swimmer=role==='swimmer';
  const b=book.part('core',swimmer?'swimmer':'skipper',{person:true,weight:.21});
  b.node.userData.person=true;
  const body=torso(b,role),{h,locks}=face(b,role);
  const joints=sides.map(k=>extremities(b,k,role)),solve=boardPose(role);
  const foam=swimmer?null:sides.map(k=>wash(b,k));
  const companion=swimmer?looseCompanion(b):null;
  const cord=role==='surf'?leash(b):null;
  const direction=new Vector3(),origin=new Vector3(),level=new Quaternion(),horizon=new Quaternion();
  function join(node,a,z){
    node.position.copy(a);
    direction.subVectors(z,a);
    node.scale.y=direction.length();
    node.quaternion.setFromUnitVectors(up,direction.normalize());
  }
  let elapsed=0;
  book.tick.push((s,dt,water)=>{
    const loose=swimmer&&companionAge(s)>=0;
    if(!loose)companion?.recall();
    if(loose)elapsed=s.dead?(s._aftermath??elapsed+dt):0;
    else if(b.piece.free&&!b.node.parent?.parent) return;
    else if(b.piece.free&&dt>0) {
      elapsed+=dt;
      // Let the body right itself in the moving debris frame. Keep the
      // original pose on the release frame, including during slow replay.
      const f=1-Math.exp(-4.71*dt);
      b.node.position.lerp(origin,f);
      level.copy(b.node.parent.quaternion).invert();
      level.multiply(horizon.setFromAxisAngle(up,-(s.heading||0)));
      b.node.quaternion.slerp(level,f);
    } else if(!b.piece.free)elapsed=0;
    const float=clamp(elapsed*1.53),t=(s.t||0)+elapsed;
    const pose=solve(s,float*float*(3-2*float),elapsed);
    companion?.show(s,pose,water);
    if(!pose.visible)return;
    body.position.copy(pose.hip);body.quaternion.copy(pose.bodyQ);
    h.position.copy(pose.head);h.quaternion.copy(pose.headQ);
    for(let i=0;i<locks.length;i++) {
      const wind=.116+clamp(Math.abs(s.speed||0)/5)*.214;
      locks[i].rotation.set(-.164-wind*Math.sin(10.42*t+i*2.1),.147*Math.sin(6.28*t+i),.116*Math.cos(9.2*t+i));
    }
    for(let i=0;i<2;i++){
      const l=pose.limbs[i],j=joints[i];
      join(j.arm,l.shoulder,l.elbow);join(j.fore,l.elbow,l.wrist);
      join(j.thigh,l.hip,l.knee);join(j.shin,l.knee,l.ankle);
      j.hand.position.copy(l.wrist);j.hand.quaternion.copy(l.handQ);
      j.foot.position.copy(l.ankle);j.foot.quaternion.copy(l.footQ);
      if(foam) {
        const wash=foam[i],p=clamp(s.stroke??-1);
        const strength=clamp((p-.083)*8)*clamp((.853-p)*6)*(1-clamp((s.stance||0)*7));
        wash.visible=!s.dead&&l.side===(s.strokeSide||1)&&strength>0;
        wash.scale.setScalar(wash.visible?strength:0);
        wash.position.set(l.wrist.x,.043,l.wrist.z);
        wash.rotation.y=(s.paddleDir||1)<0?Math.PI:0;
      }
    }
    if(cord)cord(s,pose.limbs[1],join);
  });
}
