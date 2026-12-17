import {Euler,Quaternion,Vector3} from 'three';
import {clamp,mix,sides,TAU} from './kit.js';

const vec=()=>new Vector3(),quat=()=>new Quaternion();
const {sin,cos,PI}=Math;
const smooth=x=>{const a=clamp(x);return a*a*(3-2*a)};

// One closed front-crawl cycle in twelfths. The local X component points
// outwards on each side. The two direction vectors specify the upper arm
// and forearm, followed by palm pitch and the roll of the thumb edge.
// Independent directions keep the elbow high on recovery without an IK
// singularity when the hand passes the shoulder or reaches full extension.
const cycle=[
  [.21,.34,-.918,  -.11,-.32,-.94,  -.46,.25], // hand entry
  [.095,.01,-.995, -.03,-.17,-.987, -.26,.12],
  [.324,-.28,-.91, -.12,-.74,-.66,  -.91,.06], // early vertical forearm
  [.66,-.58,-.46,  -.33,-.94,-.06, -1.41,.07],
  [.68,-.63,.292,  -.51,-.84,-.21, -1.59,.11], // pull under the chest
  [.51,-.47,.717,  -.45,-.85,.31,  -1.94,.16],
  [.29,-.08,.94,   -.08,-.55,.81,  -2.39,.41], // push past the hip
  [.28,.31,.91,     .13,-.86,.49,  -1.93,.84],
  [.57,.62,.54,     .21,-.85,.24,  -1.32,.69], // elbow-led recovery
  [.77,.67,.15,     .22,-.63,-.73,  -.83,.47],
  [.71,.57,-.49,    .02,-.49,-.86,  -.46,.36],
  [.41,.47,-.78,   -.14,-.35,-.93,  -.31,.31]
];
function sample(phase,out) {
  const n=cycle.length,p=phase*n,i=Math.floor(p),u=p-i;
  const a=cycle[(i+n-1)%n],b=cycle[i%n],c=cycle[(i+1)%n],d=cycle[(i+2)%n];
  const w0=-.5*u*(1-u)**2,w1=1-.5*u*u*(5-3*u),w2=.5*u*(1+4*u-3*u*u),w3=-.5*u*u*(1-u);
  for(let j=0;j<8;j++)out[j]=a[j]*w0+b[j]*w1+c[j]*w2+d[j]*w3;
}

// Same local skeleton contract as boardPose. Each factory owns its scratch
// vectors. Neither the close-up nor the distant crews mutate replay state.
export function swimmerPose() {
  const limbs=sides.map(side=>({side,phase:0,shoulder:vec(),elbow:vec(),wrist:vec(),
    handQ:quat(),hip:vec(),knee:vec(),ankle:vec(),footQ:quat()}));
  const pose={hip:vec(),neck:vec(),head:vec(),bodyQ:quat(),pelvisQ:quat(),headQ:quat(),
    breath:0,depth:0,sink:0,limbs};
  const {hip,neck,head,bodyQ,pelvisQ,headQ}=pose;
  const euler=new Euler(),v=vec(),data=new Float64Array(8);
  const turn=(q,x,y,z,order='ZXY')=>q.setFromEuler(euler.set(x,y,z,order));
  const link=(p,start,length,x,y,z)=>p.copy(start).addScaledVector(v.set(x,y,z).normalize(),length);

  return function solve(s,elapsed=0) {
    const end=s.dead?Math.max(0,elapsed):0,t=(s.t||0)+end;
    const coast=1-Math.exp(-3.9*end),rest=smooth(end/2.3);
    const phase=(clamp(s.stroke??0)+.171*coast)%1,a=TAU*phase;
    const depth=pose.depth=smooth(s.stance||0);
    const lean=clamp(s.lean||0,-1,1),brace=clamp(s.brace||0);
    const tired=smooth((.65-(s.balance??1))/.65);
    const effort=(1-.54*tired)*(1-.28*brace)*(1-coast);
    const roll=cos(a-1.11);
    const bank=(roll*.527*effort+.111*lean)*(1-.72*depth)+.22*rest;
    // Breathe on the recovering side, then return the eyes to the bottom
    // before the fingertips re-enter. Deeply submerged swimmers never gasp.
    const right=smooth((lean+.62)/.51);
    const side=roll>0?right:1-right;
    const inhale=smooth((Math.abs(roll)-.471)/.529)*mix(side,1,tired*.51);
    const breath=pose.breath=inhale*(1-depth)*(1-coast);
    const bob=.013*sin(2*a+.61)*effort+.007*sin(t*3.16);
    const pitch=.111+.054*breath-.168*depth-.043*brace+.624*rest;
    hip.set(.018*sin(a+.39)*effort,-.009+bob-.064*tired-.036*brace,-.071);
    turn(bodyQ,-PI/2+pitch,-.056*sin(a)*effort,bank);
    turn(pelvisQ,-PI/2+.037+.57*rest,0,.52*bank-.086*sin(a)*effort);
    neck.set(0,.598,0).applyQuaternion(bodyQ).add(hip);
    const look=.387*bank+Math.sign(roll)*1.515*breath;
    turn(headQ,-1.184-.267*depth+.089*breath+.35*rest,-.042*lean,look);
    head.set(0,.122,-.016).applyQuaternion(headQ).add(neck);
    head.x+=.042*bank+.021*Math.sign(roll)*breath;
    // Normal dive depth is already in the simulation's waterline. Only
    // the post-finish shot travels farther down, along world gravity.
    pose.sink=.19*end+.196*Math.min(end,4.6)**2+.86*Math.max(end-4.6,0);
    for(const limb of limbs) {
      const {side:k,shoulder,elbow,wrist,handQ,hip:joint,knee,ankle,footQ}=limb;
      const p=limb.phase=(phase+(k>0?.5:0))%1;
      shoulder.set(.225*k,.507,0).applyQuaternion(bodyQ).add(hip);
      sample(p,data);
      // Streamline both arms into the dive. Sweep around the ears instead
      // of folding a rearward arm straight through the body on the way in.
      const reach=depth*(1-.17*tired),arc=sin(PI*reach);
      const sag=tired*.289+brace*.073;
      const x=mix(data[0],.047,reach)+.72*arc;
      const y=mix(data[1]*(1-.24*tired)-sag,-.215,reach);
      link(elbow,shoulder,.364,k*mix(x,.41,coast),mix(y,-.858,coast),mix(mix(data[2],-.98,reach),.39,coast));
      const fx=mix(data[3],-.299,reach)+.267*arc;
      const fy=mix(data[4]-.196*tired,-.162,reach);
      link(wrist,elbow,.325,k*mix(fx,-.08,coast),mix(fy,-.924,coast),mix(mix(data[5],-.97,reach),.37,coast));
      turn(handQ,mix(mix(data[6],-.096,reach),-1.817,coast),
        .131*k*reach,k*data[7]*(1-reach)*(1-coast),'YXZ');

      // Three beats per leg per arm cycle. The thigh reverses first,
      // the flexing knee and a pointed foot follow it through the water.
      joint.set(.098*k,0,0).applyQuaternion(pelvisQ).add(hip);
      const kick=3*a+(k>0?PI:0);
      const thigh=-.155+.237*sin(kick)*effort-.18*tired-.69*rest+.123*depth;
      const shin=thigh+.079+.368*((1-cos(kick))*.5)**2*effort;
      link(knee,joint,.464,k*.058,sin(thigh),cos(thigh));
      link(ankle,knee,.443,-k*.045,sin(shin),cos(shin));
      turn(footQ,PI-shin+.041,k*.096,k*.087,'YXZ');
    }
    return pose;
  };
}
