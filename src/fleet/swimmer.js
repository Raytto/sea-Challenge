import {Matrix4,Quaternion,Vector3} from 'three';
import {clamp,paint,sides} from './kit.js';
import {swimmerPose} from './swimmer-pose.js';

// The open-water racer has one continuous kneeskin, not the boots,
// flotation jacket or ankle tether used by the two board riders.
const navy=paint(0x0d2145,.45,.04),blue=paint(0x1752ac,.46,.05,.085);
const royal=paint(0x237ada,.44,.07,.125),ice=paint(0x6ce4fb,.32,.08,.22);
const orange=paint(0xff5b24,.46,.03,.22),red=paint(0xc63129,.51,.04,.107);
const yellow=paint(0xffd22f,.46,.03,.19),cream=paint(0xfff7dc,.41,.04,.25);
const skin=paint(0xe39562,.56,.015),warm=paint(0xc27047,.53,.02),shadow=paint(0x95452e,.52,.02);
const rubber=paint(0x0b1a2a,.34,.07),lens=paint(0x1a9dd1,.17,.37,.18);
const foam=paint(0xbdeefa,.32,.02,.41),white=paint(0xe4feff,.31,.05,.34);

function face(racer) {
  const h=racer.joint('head');
  h.box(skin,[0,-.007,-.002],[.229,.207,.212]);
  h.box(skin,[0,-.096,-.028],[.188,.063,.157]);
  h.box(warm,[0,-.112,-.019],[.163,.034,.153]);
  h.box(skin,[0,-.043,-.117],[.034,.036,.033]);
  h.box(shadow,[0,-.059,-.118],[.033,.008,.024]);
  const mouth=h.joint('inhale',[0,-.081,-.11]);
  mouth.box(shadow,[0,0,0],[.067,.011,.008]);
  mouth.box(rubber,[0,0,-.004],[.046,.007,.006]);
  // Stepped silicone cap with two swept yellow panels and a white crest.
  h.box(red,[0,.048,.021],[.254,.139,.224]);
  h.box(orange,[0,.09,.006],[.27,.094,.242]);
  h.box(orange,[0,.134,.009],[.226,.064,.19]);
  h.box(orange,[0,-.025,.105],[.232,.096,.063]);
  h.box(yellow,[0,.104,.123],[.197,.027,.024]);
  h.box(cream,[0,.156,.005],[.034,.028,.183]);
  h.box(cream,[0,.134,.098],[.034,.047,.024]);
  h.box(cream,[0,.103,.134],[.034,.042,.01]);
  h.box(rubber,[0,.016,.13],[.236,.036,.023]);
  h.box(ice,[0,.017,.145],[.067,.018,.01]);
  h.box(rubber,[0,.011,-.138],[.06,.025,.019]);
  for(const k of sides){
    h.box(warm,[k*.115,-.029,-.008],[.034,.059,.045]);
    h.box(skin,[k*.125,-.019,-.012],[.022,.042,.039]);
    h.box(yellow,[k*.134,-.018,-.013],[.011,.022,.021]);
    h.box(yellow,[k*.104,.122,.063],[.037,.067,.109]);
    h.box(yellow,[k*.128,.094,.018],[.021,.085,.109]);
    h.box(cream,[k*.134,.089,-.062],[.009,.051,.031]);
    h.box(rubber,[k*.124,.017,.001],[.027,.036,.251]);
    h.box(royal,[k*.136,.018,.036],[.009,.014,.142]);
    h.box(rubber,[k*.064,.009,-.12],[.114,.08,.052]);
    h.box(royal,[k*.064,.009,-.143],[.094,.059,.024]);
    h.box(lens,[k*.064,.009,-.154],[.079,.045,.016]);
    h.box(ice,[k*.06,.016,-.164],[.059,.016,.009]);
    h.box(white,[k*.077,.022,-.169],[.014,.014,.006]);
    h.box(warm,[k*.076,-.048,-.109],[.043,.013,.008]);
  }
  return {head:h.node,mouth:mouth.node};
}

function suit(racer) {
  const torso=racer.joint('torso'),pelvis=racer.joint('pelvis');
  pelvis.box(navy,[0,.014,0],[.337,.19,.218]);
  pelvis.box(blue,[0,-.048,.011],[.343,.117,.21]);
  torso.box(navy,[0,.171,0],[.321,.292,.205]);
  torso.box(blue,[0,.327,0],[.372,.256,.236]);
  torso.box(royal,[0,.436,0],[.423,.167,.255]);
  torso.box(orange,[0,.501,0],[.455,.115,.241]);
  torso.box(red,[0,.543,0],[.321,.061,.19]);
  torso.box(rubber,[0,.564,0],[.21,.046,.176]);
  torso.box(warm,[0,.604,0],[.141,.104,.139]);
  torso.box(cream,[0,.494,.126],[.242,.026,.012]);
  torso.box(navy,[0,.345,.127],[.217,.192,.021]);
  torso.box(blue,[0,.167,.108],[.14,.132,.017]);
  torso.box(yellow,[0,.18,.119],[.019,.092,.009]);
  torso.box(navy,[0,.359,-.123],[.03,.31,.015]);
  for(const k of sides){
    torso.box(royal,[k*.144,.193,0],[.052,.181,.218]);
    torso.box(orange,[k*.176,.319,0],[.039,.139,.24]);
    torso.box(yellow,[k*.147,.406,.124],[.033,.126,.015]);
    torso.box(ice,[k*.124,.28,.121],[.025,.111,.013]);
    for(let i=0;i<3;i++){
      torso.box(i===1?yellow:orange,[k*(.155-.032*i),.232-.031*i,.111],[.034,.042,.012]);
    }
    pelvis.box(orange,[k*.15,-.01,.041],[.048,.149,.129]);
  }
  // A readable race number faces the chase camera when the body rolls.
  const bib=['1110111','1010001','1010010','1010010','1110010'];
  for(let y=0;y<bib.length;y++)for(let x=0;x<bib[y].length;x++)if(bib[y][x]==='1'){
    torso.box(x<3?cream:yellow,[(x-3)*.026,.349+(2-y)*.029,.142],[.026,.029,.012]);
  }
  return {torso:torso.node,pelvis:pelvis.node};
}

function limb(racer,k) {
  const name=k<0?'left ':'right ';
  const arm=racer.joint(name+'upper arm'),fore=racer.joint(name+'forearm'),hand=racer.joint(name+'hand');
  const thigh=racer.joint(name+'thigh'),shin=racer.joint(name+'shin'),foot=racer.joint(name+'foot');
  arm.box(skin,[0,.503,0],[.136,1.029,.141]);
  arm.box(orange,[0,.122,0],[.164,.489,.161]);
  arm.box(red,[0,.311,0],[.151,.169,.157]);
  arm.box(yellow,[0,.263,0],[.159,.063,.162]);
  arm.box(navy,[0,.383,0],[.154,.109,.154]);
  arm.box(warm,[0,.876,0],[.126,.308,.134]);
  fore.box(skin,[0,.25,0],[.122,.772,.126]);
  fore.box(skin,[0,.713,0],[.096,.545,.105]);
  fore.box(warm,[0,.933,0],[.088,.144,.094]);
  if(k<0){
    fore.box(yellow,[0,.807,0],[.114,.156,.121]);
    fore.box(rubber,[0,.816,.06],[.071,.191,.029]);
    fore.box(ice,[0,.819,.078],[.05,.097,.008]);
  } else {
    fore.box(blue,[0,.811,0],[.102,.093,.114]);
    fore.box(cream,[0,.816,0],[.104,.031,.116]);
  }
  hand.box(skin,[0,-.001,-.043],[.103,.061,.13]);
  for(let i=0;i<4;i++) {
    const d=[.09,.103,.098,.072][i];
    hand.box(skin,[k*(i-1.5)*.025,-.006,-.085-d*.5],[.023,.041,d]);
  }
  hand.box(warm,[-.059*k,-.012,-.061],[.034,.044,.084],0,[0,k*.38,0]);
  thigh.box(navy,[0,.461,0],[.168,1.062,.173]);
  thigh.box(blue,[0,.246,0],[.178,.615,.18]);
  thigh.box(royal,[k*.074,.519,0],[.027,.489,.16]);
  thigh.box(orange,[k*.055,.264,-.091],[.038,.536,.012]);
  thigh.box(yellow,[0,.714,0],[.173,.074,.18]);
  thigh.box(royal,[0,.803,0],[.172,.097,.176]);
  shin.box(warm,[0,.025,0],[.141,.26,.149]);
  shin.box(skin,[0,.329,.003],[.128,.531,.14]);
  shin.box(skin,[0,.711,0],[.098,.54,.105]);
  shin.box(warm,[0,.943,0],[.092,.151,.101]);
  foot.box(warm,[0,-.012,.001],[.099,.098,.111]);
  foot.box(skin,[0,-.023,-.067],[.111,.084,.143]);
  foot.box(skin,[0,-.037,-.139],[.121,.059,.087]);
  for(let i=0;i<5;i++){
    foot.box(i?skin:warm,[k*(i-2)*.024,-.037,-.186+i*.004],[.022,.041,.047-i*.003]);
  }
  return {arm:arm.node,fore:fore.node,hand:hand.node,thigh:thigh.node,shin:shin.node,foot:foot.node};
}

function froth(racer,name,k) {
  const b=racer.joint(name);
  for(let i=0;i<11;i++){
    const x=k*((i%4)*.041-.034),z=.023*i;
    const r=.015+.011*(i%3);
    b.box(i%3?foam:white,[x,.014+.079*Math.sin(i*3.71)**4,z],[r,r,.037+r],0,[i*.16,k*.23,0]);
  }
  return b.node;
}
function waterEffects(racer) {
  const hands=sides.map(k=>froth(racer,'hand wash',k));
  const feet=sides.map(k=>froth(racer,'flutter kick',k));
  const bubbles=racer.joint('exhalation');
  for(let i=0;i<11;i++){
    const r=.011+.005*(i%3);
    bubbles.box(i%3?ice:foam,[.049*Math.sin(4.12*i),i*.04,.049*i],[r,r,r]);
  }
  function place(b,x,y,z,size) {
    b.visible=size>.016;
    b.position.set(x,y,z);
    b.scale.setScalar(size);
  }
  return (s,p)=>{
    const strength=s.dead?0:(1-p.depth)*(.52+.48*clamp(s.balance??1));
    for(let i=0;i<2;i++){
      const {phase,wrist,ankle}=p.limbs[i];
      const enter=(phase+.052)%1<.2,age=enter?(phase+.052)%1/.2:(phase-.53)/.206;
      const splash=Math.sin(Math.PI*clamp(age))*strength;
      place(hands[i],wrist.x,.029,enter?-1.345:wrist.z-.028,splash);
      // Water leaves the shin before the toes. Extend that white trail
      // astern as the ankle clears the surface.
      const kick=strength*clamp((ankle.y+.037)*5.1);
      place(feet[i],ankle.x,.014,ankle.z+.072-.181*kick,kick);
      feet[i].scale.z*=1.71;
    }
    place(bubbles.node,p.head.x+.127,p.head.y-.108,p.head.z+.041,
      s.dead?0:p.depth*(.67+.285*Math.sin(9.7*(s.t||0))));
  };
}

export function swim(book) {
  const racer=book.part('core','freestyle swimmer',{person:true});
  racer.node.userData.person=true;
  const root=racer.node.parent,solve=swimmerPose(),{head,mouth}=face(racer),{torso,pelvis}=suit(racer);
  const joints=sides.map(k=>limb(racer,k)),spray=waterEffects(racer);
  const x=new Vector3(),y=new Vector3(),z=new Vector3(),basis=new Matrix4(),inverse=new Quaternion();
  function bone(node,from,to) {
    y.subVectors(to,from);
    node.scale.y=y.length();
    y.normalize();
    x.set(1,0,0).addScaledVector(y,-y.x).normalize();
    z.crossVectors(x,y);
    node.quaternion.setFromRotationMatrix(basis.makeBasis(x,y,z));
    node.position.copy(from);
  }
  let elapsed=0;
  book.tick.push((s,dt)=>{
    elapsed=s.dead?(s._aftermath??elapsed+dt):0;
    const p=solve(s,elapsed);
    racer.node.position.set(0,-p.sink,0).applyQuaternion(inverse.copy(root.quaternion).invert());
    torso.position.copy(p.hip);torso.quaternion.copy(p.bodyQ);
    pelvis.position.copy(p.hip);pelvis.quaternion.copy(p.pelvisQ);
    head.position.copy(p.head);head.quaternion.copy(p.headQ);
    mouth.scale.y=1+1.87*p.breath;
    for(let i=0;i<2;i++){
      const l=p.limbs[i],j=joints[i];
      bone(j.arm,l.shoulder,l.elbow);bone(j.fore,l.elbow,l.wrist);
      bone(j.thigh,l.hip,l.knee);bone(j.shin,l.knee,l.ankle);
      j.hand.position.copy(l.wrist);j.hand.quaternion.copy(l.handQ);
      j.foot.position.copy(l.ankle);j.foot.quaternion.copy(l.footQ);
    }
    spray(s,p);
  });
}
