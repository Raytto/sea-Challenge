import {paint,TAU,sides,plus,lerp,clamp,mix} from './kit.js';
import {W,DECK,CASTLE,GUN_Z,rigTime} from './galleon-wood.js';

const {sin,cos,PI}=Math;
const linen=paint(0xf0deb5,.74,.016,.041),bone=paint(0xd2b180,.66,.02,.015);
const indigo=paint(0x275270,.62,.026),navy=paint(0x192c45,.61,.03);
const scarlet=paint(0xc14322,.62,.012,.071),ochre=paint(0xe99937,.72,.013,.056);
const skin=[0xc48254,0xd9925d,0xae6039,0xe3a371].map(c=>paint(c,.58,.013));
const boots=paint(0x302220,.39,.071),hair=paint(0x291916,.63,.04);
const cloth=[scarlet,indigo,ochre,scarlet,indigo,ochre];

function coat(b,mat,rows,n=8){
  b.loft(mat,rows.map(([y,x,z])=>Array.from({length:n},(_,i)=>{
    const a=TAU*i/n;
    return [x*cos(a),y,z*sin(a)];
  })));
}

function legs(b,captain){
  const mat=captain?navy:indigo;
  for(const q of sides){
    const hip=[q*.106,.831,0], knee=[q*.19,.452,-.191+q*.086], foot=[q*.224,.089,q*.148+.027];
    b.tube(mat,[hip,lerp(hip,knee,.47),knee],[.092,.124,.079],8);
    b.tube(captain?boots:bone,[knee,lerp(knee,foot,.426),foot],[.083,.074,.048],7);
    b.rod(boots,lerp(knee,foot,.596),foot,[.071,.058],7);
    b.rod(W.bronze,lerp(knee,foot,.62),lerp(knee,foot,.683),.073,6);
    b.ball(boots,plus(foot,[0,-.029,-.061]),[.078,.057,.146],null,8,4);
  }
}

function uniform(b,i,captain,skinColor){
  const waistcoat=captain?navy:cloth[i], shirt=captain?indigo:linen;
  coat(b,shirt,[[-.055,.172,.121],[.186,.16,.12],[.385,.205,.121],[.47,.213,.111],[.539,.09,.079]]);
  coat(b,waistcoat,[[-.023,.188,.131],[.195,.172,.126],[.399,.218,.142],[.448,.196,.112]]);
  coat(b,captain?scarlet:W.dark,[[.028,.192,.134],[.108,.188,.138]]);
  b.box(W.brass,[.026,.069,-.137],[.103,.058,.026]);
  b.rod(skinColor,[0,.47,0],[0,.581,-.017],.068,7);
  for(const q of sides){
    b.tube(linen,[[q*.056,.526,-.079],[q*.087,.42,-.108],[q*.038,.281,-.141]],.026,5);
    b.rod(captain?W.gold:boots,[q*.137,.461,.088],[q*-.073,.214,.125],.022,4);
    if(captain){
      b.box(W.brass,[q*.199,.475,0],[.147,.058,.194]);
      b.box(W.gold,[q*.216,.445,0],[.137,.043,.222]);
    }
  }
  for(let j=0;j<4;j++) b.rod(W.gold,[0,.165+j*.063,-.131],[0,.165+j*.063,-.148],.016,5);
}

function head(b,i,captain,skinColor){
  const p=(x,y,z)=>[x,.671+y,-.035+z];
  const headcloth=captain?navy:i%3===0?indigo:scarlet;
  b.ball(skinColor,p(0,0,0),[.103,.132,.112],null,9,6);
  b.ball(hair,p(0,.034,.051),[.109,.114,.101],null,9,5);
  b.rod(skinColor,p(0,.022,-.101),p(0,-.025,-.126),[.014,.022],5);
  for(const side of sides){
    b.ball(skinColor,p(.102*side,-.004,.011),[.013,.03,.019],null,6,3);
    b.rod(hair,p(.016*side,.026,-.111),p(.067*side,.032,-.087),.008,4);
    b.ball(hair,p(.043*side,.011,-.103),[.013,.009,.009],null,5,3);
  }
  if(i%2===0||captain) b.ball(hair,p(0,-.079,-.041),[.087,.066,.083],null,8,5);
  if(captain){
    b.ball(navy,p(0,.109,.004),[.134,.095,.143],null,9,5);
    const brim=[[-.219,.126,.121],[0,.181,-.229],[.219,.126,.121]];
    const hem=brim.map(a=>p(...a));
    b.loft(W.blue,[[p(-.104,.066,.064),p(0,.071,-.136),p(.104,.066,.064)],hem],true);
    b.tube(W.gold,[...hem,hem[0]],.018,5);
    b.rod(W.brass,p(.123,.151,.014),p(.202,.304,.124),[.022,.009],5);
    b.ball(linen,p(.2,.293,.133),[.036,.112,.026],[.413,0,-.661],7,4);
  }else{
    b.rod(headcloth,p(0,.042,.003),p(0,.099,.019),.121,9);
    b.ball(headcloth,p(0,.108,.023),[.118,.052,.127],null,10,5);
    b.ball(headcloth,p(.052,.078,.151),.042,null,7,4);
    b.rod(headcloth,p(.057,.068,.154),p(.099,-.077,.183),[.028,.014],5);
    b.rod(headcloth,p(.034,.069,.153),p(.01,-.044,.224),[.024,.013],5);
  }
}

function arms(torso,i,captain,color){
  const sleeve=captain?navy:linen;
  return sides.map(q=>{
    const arm=torso.joint((q<0?'left':'right')+' cuff',[q*.202,.404,0]);
    const elbow=[q*.083,captain?-.181:-.305,-.179];
    const hand=captain?[q*.073,.011,-.447]:[q*-.082,-.431,-.472];
    arm.tube(sleeve,[[0,.046,0],[q*.029,-.031,-.011],lerp([0,0,0],elbow,.74),elbow],[.069,.083,.071,.057],7);
    arm.rod(captain?W.brass:bone,lerp([0,0,0],elbow,.63),lerp([0,0,0],elbow,.871),.076,7);
    arm.rod(captain?navy:color,elbow,hand,[.061,.042],7);
    arm.rod(captain?W.gold:boots,lerp(elbow,hand,.674),lerp(elbow,hand,.847),.052,6);
    arm.ball(captain?boots:color,hand,[.055,.059,.074],null,7,4);
    if(!captain){
      // Pulling a handline over the breech, separate from the main tackle.
      arm.rod(W.rope,hand,plus(hand,[0,-.118,-.027]),.019,4);
    }
    return arm.node;
  });
}

function sailor(book,i,helm){
  const captain=i===6,dir=i%2===0?-1:1;
  const name=captain?'skipper':'crew '+i;
  const crew=book.part('core',name,{person:true,weight:.14,
    motion:{kind:'rig',rig:'crew',index:i,material:'crew',float:11}});
  const x=captain?0:dir*1.05,y=captain?CASTLE:DECK,z=captain?10.913:GUN_Z[i>>1];
  const body=crew.joint('sailor '+i,[x,y,z]),torso=body.joint('sailor coat '+i,[0,.814,0]);
  const color=skin[i%skin.length];
  legs(body,captain);
  uniform(torso,i,captain,color);
  head(torso,i,captain,color);
  const armsAt=arms(torso,i,captain,color);
  const phase=i*1.742;
  let escape=0;
  book.tick.push((s,dt)=>{
    if(crew.piece.free) return;
    const c=s.rig?.crew?.[i],t=rigTime(s),r=s.roll||0;
    const down=clamp(c?.down??0);
    const fall=down*down*(3-2*down);
    const work=c?.work??.14,turn=s.steer||0;
    const shift=sin(t*3.511+phase),lift=sin(t*3.511+phase+.761);
    const balance=clamp(-r*.41,-.47,.47);
    const yaw=captain?0:-dir*(PI*.5+.126*sin(t*1.321+phase));
    // Each sailor folds onto one side along the vessel rather than vanishing
    // or splitting into loose limbs on impact.
    // Jump down to the surviving gun deck as soon as the gallery tears
    // loose. Offset the landing to clear the foot of the mizzenmast.
    if(captain && !s.dead) escape=s.parts?.stern===0?clamp(escape+dt*2.21):0;
    body.node.position.set((c?.x??x)+escape*.892,
      y+.006+.183*fall-escape*(CASTLE-DECK)+.641*sin(PI*escape),
      z+.042*shift*work*(1-fall)-escape*3.652);
    body.node.rotation.set(.09*fall,yaw,dir*(i>=4?-1:1)*fall*1.55,'YZX');
    const bend=(captain?-.082:-.184+.111*work*lift+dir*balance*.52);
    torso.node.rotation.set(mix(bend,-.294,fall),captain?-turn*.139:shift*.097*(1-fall),
      (captain?balance*.54:.064*shift)*(1-fall),'YXZ');
    torso.node.position.y=.814-(captain?0:.041*work*(1+shift))*(1-fall);
    for(let q=0;q<2;q++){
      const hand=armsAt[q];
      hand.rotation.x=captain?(q?-.37:.37)*turn:mix(.161*lift*work-.053,-.62,fall);
      hand.rotation.z=captain?turn*.113:mix(.014*shift,q?-.31:.37,fall);
    }
    if(captain&&!escape) helm.rotation.z=-turn*1.09;
  });
}

function wheel(stern){
  const z=10.373,y=CASTLE+1.161;
  stern.box(W.truss,[0,CASTLE+.623,z-.17],[.264,1.242,.235]);
  stern.rod(W.brass,[0,y,z-.351],[0,y,z+.126],.068,8);
  const b=stern.joint('great wheel',[0,y,z]);
  b.hoop(W.oak,[0,0,0],.351,.041,2,25,6);
  b.hoop(W.brass,[0,0,.035],.351,.014,2,25,4);
  b.rod(W.bronze,[0,0,-.042],[0,0,.051],.119,9);
  for(let j=0;j<8;j++){
    const a=j*TAU/8,p=r=>[r*sin(a),r*cos(a),0];
    b.rod(W.oak,p(.099),p(.51),.026,6);
    b.rod(W.gold,p(.416),p(.507),.033,6);
  }
  return b.node;
}

export function buildCompany(book,ship){
  const helm=wheel(ship.stern);
  for(let i=0;i<7;i++) sailor(book,i,helm);
}
