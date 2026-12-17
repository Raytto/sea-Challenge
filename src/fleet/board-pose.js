import {Euler,Quaternion,Vector3} from 'three';
import {clamp,mix,sides} from './kit.js';

const pi=Math.PI, sin=Math.sin, cos=Math.cos;
export const companionSplash=62/60;
export function companionAge(s){
  const tick=s.tick??60*(s.t||0);
  return Number.isFinite(s.lostAt)&&s.lostAt>=0&&tick>=s.lostAt?(tick-s.lostAt)/60:-1;
}
const vec=()=>new Vector3(), quat=()=>new Quaternion();
function ease(a,b,v) {
  const u=clamp((v-a)/(b-a));
  return u*u*(3-2*u);
}

// Shared by the detailed deck figures and the distant, instanced crews.
// All joints are in board space. +X is starboard, -Z is the nose. The hips
// and chest turn independently so that the eyes still follow the break.
export function boardPose(role) {
  const surf=role==='surf', swimmer=role==='swimmer';
  const limbs=sides.map(side=>({
    side,shoulder:vec(),elbow:vec(),wrist:vec(),handQ:quat(),
    hip:vec(),knee:vec(),ankle:vec(),footQ:quat()
  }));
  const pose={hip:vec(),neck:vec(),head:vec(),bodyQ:quat(),headQ:quat(),limbs,
    lost:-1,level:0,impact:0,opacity:1,visible:true};
  const {hip,head,neck,bodyQ,headQ}=pose;
  const axis=vec(),pole=vec(),target=vec(),q=quat(),pelvis=quat(),euler=new Euler();
  const turn=(out,x,y,z,order='YXZ')=>out.setFromEuler(euler.set(x,y,z,order));

  // Two circles intersect on the plane perpendicular to the reach vector.
  // Constrain reach first so the upper/lower bones never telescope.
  function bend(root,mid,end,a,b) {
    axis.subVectors(end,root);
    const length=clamp(axis.length(),Math.abs(a-b)+.001,a+b-.0001);
    axis.normalize();
    end.copy(root).addScaledVector(axis,length);
    const along=(a*a-b*b+length*length)/(2*length);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    mid.copy(root).addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
  }

  // The optional final blend runs only after the wreck has separated the
  // entire person. It moves the arms into a scull and the feet into a kick.
  return function solve(s,afloat=0,elapsed=0) {
    const t=(s.t||0)+elapsed;
    const lean=clamp(s.lean||0,-1,1), brace=clamp(s.brace||0);
    const slip=1-ease(0,.45,s.balance??1);
    const fall=clamp(lean*1.06-.46*(s.roll||0)+.57*sin(8.1*t),-1,1)*slip;
    const stance=surf?clamp(s.stance||0):0;
    const plant=ease(0,.19,stance),press=ease(.13,.46,stance);
    const hop=ease(.36,.66,stance),rise=ease(.65,1,stance);
    const open=ease(.439,.826,stance),pivot=ease(.43,.82,stance);
    const phase=clamp(s.stroke??-1), side=s.strokeSide||1, dir=s.paddleDir||1;
    const entry=ease(0,.145,phase), exit=ease(.628,.975,phase);
    const pull=ease(.105,.68,phase), dip=entry*(1-exit)*(1-plant);
    const load=sin(pi*phase)*(1-plant);
    const sweep=clamp(Math.abs(s._strokeTurn||0)*(1-(s._sweep??1)));
    const heave=sin(3.26*t), sway=sin(2.52*t+.4);
    const yaw=swimmer?pi:0;
    // Reconstruct the entire throw from the simulation tick, even when
    // seeking into a replay or receiving the first distant crew sample.
    const age=swimmer?companionAge(s):-1;
    const lost=pose.lost=age>=0?age+elapsed:-1;
    // After separation, balance belongs to the remaining rider. Its
    // immediate drop must not drag the other swimmer's hands off the rail.
    const grip=lost<0?slip:0;
    const direction=s.lossSide===-1?-1:1;
    const air=lost<0?0:sin(pi*clamp((lost-.13)/(companionSplash-.13)));
    if(swimmer) {
      // Face the board, with the shoulders mostly submerged and the fingers
      // hooked over the moulding. A broken cross rail exposes the next edge.
      const rail=s.parts?.bow===0?-.84:-1.30;
      hip.set(.338+.023*sway+.035*lean,-.356+.027*heave-.084*grip,rail-.439-.189*grip);
      turn(bodyQ,-.345+.062*sway,pi+.056*heave,.067*lean+.06*heave);
      turn(headQ,.084+.057*heave,pi+.33+.14*sway,.072*sway);
      turn(pelvis,0,pi,.063*sway);
      pose.visible=lost<4.8;
      pose.opacity=1-ease(3.82,4.8,lost);
      pose.level=ease(.086,.395,lost);
      pose.impact=ease(companionSplash-.086,companionSplash+.04,lost)*
        (1-ease(companionSplash+.046,companionSplash+.465,lost));
      if(lost>=0) {
        afloat=0;
        const lift=ease(0,.13,lost),flight=clamp((lost-.13)/(companionSplash-.13));
        const drift=Math.max(0,lost-companionSplash),release=ease(.031,.294,lost);
        const travel=clamp((lost-.071)/(companionSplash-.071));
        const arc=4.905*(companionSplash-.13)**2*flight*(1-flight);
        hip.x=mix(hip.x,direction*1.76,travel)+direction*(.57*drift+.27*(1-Math.exp(-5*drift)));
        hip.z=mix(hip.z,-.86,flight*flight)+1.38*drift;
        hip.y=mix(hip.y,-.166,lift)+arc-.254*flight-.41*sin(pi*clamp(drift/.45))
          +ease(0,.43,drift)*(.029*heave+.054*sin(8*drift)*(1-ease(.45,1.65,drift)));
        // The lower shoulder trails the loose hand, then the vest rights
        // the torso after the first brief dip beneath the surface.
        const bank=direction*(.711*air-.139*flight)+.091*sway;
        bodyQ.slerp(turn(q,-.243+.174*air,pi-.433*direction,bank),release);
        headQ.slerp(turn(q,.144-.147*air,pi-.584*direction+.11*heave,.76*bank),release);
        turn(pelvis,0,pi-.344*direction*release,.063*sway+.45*bank*release);
      }
    } else {
      const deck=surf?.081:.114;
      const crouch=rise*(.18*brace+.076*Math.abs(lean)+.013*heave);
      const shift=.052*side*load+.029*lean;
      hip.set(mix(shift,.091*lean+.025*sway,pivot)+(.026+.115*rise)*fall,
        deck+.113+.113*press+.301*hop+.268*rise-crouch,
        .118-.106*press+.055*rise);
      const pitch=-1.346+.025*heave+.066*load-.11*brace*(1-press);
      const bank=-lean*(.083+.193*rise)-.097*side*load-(.08+.38*rise)*fall+.033*sway;
      turn(bodyQ,pitch+(-.784-pitch)*press+.251*hop+(.34-.17*brace)*rise,
        -.909*pivot-.154*side*dir*(2*pull-1)*load,bank-.12*pivot,'ZXY');
      turn(headQ,mix(-.376-.146*brace,-.088-.148*brace,open)+.029*sway,
        -.225*lean-.249*side*load-.221*pivot,.44*bank);
      turn(pelvis,0,-1.307*pivot,.02*heave);
      // Project the lowest corners of the hip block and flotation vest
      // onto the deck. A hard turn can lift one shoulder by several pixels.
      axis.set(0,1,0).applyQuaternion(q.copy(bodyQ).invert());
      const x=Math.abs(axis.x),z=Math.abs(axis.z),y=axis.y;
      const heel=.16*x+.106*z+.074*y;
      const chest=surf?.184*x+.111*z-.275*y:.199*x+.158*z-.138*y;
      hip.y=Math.max(hip.y,deck+Math.max(heel,chest));
    }
    if(afloat) {
      hip.lerp(target.set(0,-.442+.029*heave,0),afloat);
      bodyQ.slerp(turn(q,-.204+.078*sway,yaw,.11*heave),afloat);
      headQ.slerp(turn(q,.042,yaw-.24*sway,.085*heave),afloat);
      pelvis.slerp(turn(q,0,yaw,.08*sway),afloat);
    }
    neck.set(0,.544,0).applyQuaternion(bodyQ).add(hip);
    head.set(0,.096,-.023).applyQuaternion(headQ).add(neck);
    for(const limb of limbs) {
      const {side:k,shoulder,elbow,wrist,handQ,hip:joint,knee,ankle,footQ}=limb;
      shoulder.set(k*.203,.458,0).applyQuaternion(bodyQ).add(hip);
      joint.set(k*.098,0,0).applyQuaternion(pelvis).add(hip);
      const kick=k*sin(7.41*t+.53);
      if(swimmer) {
        const rail=s.parts?.bow===0?-.84:-1.30;
        wrist.set(.338-k*.211,.16-.054*grip,rail-.012-.157*grip);
        turn(handQ,-.044-.8*grip,pi,.065*k);
        pole.set(-k*.83,-.58,-.29);
        if(lost>=0) {
          const first=k===-direction;
          const letGo=first?ease(.017,.178,lost):ease(.082,.243,lost);
          const raise=air*(first?.53:.39);
          wrist.lerp(target.copy(shoulder).add(axis.set(-k*(.396+.049*sway),
            -.086+raise+.074*k*heave,.183+.106*k*sway)),letGo);
          handQ.slerp(turn(q,-.487+.905*air,pi-.978*k,-.46*k*air),letGo);
          pole.lerp(target.set(-k*.719,-.406+.57*air,-.679),letGo);
        }
      } else {
        // Reach, catch, push past the waist, then recover elbow first. The
        // far hand steadies the board while the active hand is submerged.
        const active=k===side;
        const wet=active?dip:0;
        const recovery=active?sin(pi*ease(.63,1,phase)):0;
        const rail=surf?.456:.752;
        const reachX=rail+(surf?.052+.079*sweep:.007+.028*sweep)*wet+.043*recovery;
        const reachY=mix((surf?.156:.181)+.019*heave+.216*recovery,surf?-.022:.118,wet);
        const radius=.659**2-(reachX-k*shoulder.x)**2-(reachY-shoulder.y)**2;
        const reach=Math.min(surf?.482:.327,Math.sqrt(Math.max(.009,radius)));
        const along=dir*(2*pull-1)*reach*(1-.21*sweep);
        wrist.set(k*reachX,reachY,
          mix(-.452+.037*sway-(active?0:.128*load),shoulder.z+along,wet)+.059*recovery);
        turn(handQ,-.285-1.178*wet+.233*recovery,-k*(.174+.25*wet),-.17*k);
        // Palms plant flat either side of the rib cage, then lift and
        // separate fore/aft. Both feet land before the final extension.
        wrist.lerp(target.set(k*.24,.12,-.218),plant);
        handQ.slerp(turn(q,0,-.086*k,0),plant);
        wrist.lerp(target.copy(shoulder).add(axis.set(k*.544,
          -.162-.064*k-.179*k*lean+.054*k*heave-.118*brace,k*.256-.047)),open);
        handQ.slerp(turn(q,-.294-.19*k*lean,k<0?1.043:-2.024,-.221*k),open);
        pole.set((.74-.44*wet)*k,.688+.19*recovery+.266*wet,.45);
        pole.lerp(target.set(.792*k,.223,.729),plant);
        pole.lerp(target.set(-.31,-.846,.294*k),open);
      }
      if(afloat) {
        const facing=swimmer?-1:1;
        wrist.lerp(target.set(k*facing*(.579+.042*heave),-.128+.081*k*heave,
          -.216*facing+.246*k*sway),afloat);
        handQ.slerp(turn(q,-.463,yaw-.863*k,-.27*k),afloat);
        pole.lerp(target.set(k*facing*.89,-.54,.33*facing),afloat);
      }
      bend(shoulder,elbow,wrist,.354,.326);

      // The back leg tucks first. Independent landing times avoid crossing
      // shins, and leave the rider with a low, staggered regular stance.
      const front=k<0;
      const land=front?ease(.369,.791,stance):ease(.34,.62,stance);
      const lift=sin(pi*land), trail=1-press;
      const deck=surf?.081:.114;
      ankle.set(k*.119,deck+.096+(.023+.018*kick)*trail,.953-.106*press);
      ankle.lerp(target.set(front?-.061:-.071,front?.149:.157,front?-.31:.517),land);
      ankle.x+=k*.073*lift;
      ankle.y+=.193*lift;
      turn(footQ,mix(3.154,2*pi,land),mix(-k*.068,front?-.887:-1.482,land),0);
      if(front) {
        // Move the lead knee around the outside of the chest before it
        // crosses the stringer. A linearly interpolated pole can line up
        // with the folded leg and flip the knee between adjacent frames.
        const angle=mix(pi+.152,.812,ease(.472,.765,stance));
        axis.subVectors(ankle,joint).normalize();
        pole.set(1,0,0).addScaledVector(axis,-axis.x).normalize();
        target.crossVectors(pole,axis);
        pole.multiplyScalar(cos(angle)).addScaledVector(target,sin(angle));
      } else pole.set(.867+.116*land,.128-.068*land,-.135+.404*land);
      const swim=swimmer?1:afloat;
      if(swim) {
        const facing=swimmer?-1:1;
        ankle.lerp(target.copy(hip).add(axis.set(facing*k*(.136+.14*air),-.572+.119*kick+.38*air,
          facing*(.46+.124*kick+.125*air))),swim);
        turn(q,-.796+.186*kick,yaw-.283*k,0);
        footQ.slerp(q,swim);
        pole.lerp(target.set(.28*k*facing,-.28,-facing),swim);
      }
      bend(joint,knee,ankle,.434,.418);
    }
    return pose;
  };
}
