import {swell as districtSwell,FIELD_GLSL} from './tide.js';
import {galleonHull,rigNew,rigMotion,rigImpact,rigFlood} from './galleon.js';
import {initEncounters,resetEncounters,moveEncounters,resolveEncounters} from './encounters.js';

// Sea Challenge · fixed-step sailing model shared with the replay verifier.
// SI units, +Y up. Heading zero aims along -Z. Positive yaw turns to starboard.
// A run depends ONLY on hull, integer seed and the sequence of 60 Hz input masks.

// One tuning knob, shared by the fixed-step client and replay service.
// Retain the original forces on the water and the keel. Scale structural
// fatigue only once, whether it originates in wind, water or a tentacle.
export const HULL_HARDNESS=3;

export const SHIPS = {
  galleon:galleonHull,
  //                 name           length  beam   maxSpeed thrust yaw    yawLag   fragility   pump
  kayak: {name:'独木筏',           length:3.8, beam:0.85, maxSpeed:3.6, thrust:1.22, yaw:1.68, yawLag:0.22, fragility:1.20, pump:0.008},
  rib:   {name:'冲锋舟',           length:5.4, beam:2.25, maxSpeed:15.2,thrust:5.9,  yaw:1.36, yawLag:0.24, fragility:1.02, pump:0.013},
  speed: {name:'快艇',             length:8,   beam:2.55, maxSpeed:22.8,thrust:7.1,  yaw:1.06, yawLag:0.30, fragility:1.00, pump:0.015},
  sail:  {name:'小型帆船',         length:9.2, beam:3.1,  maxSpeed:8.8, thrust:2.15, yaw:0.84, yawLag:0.43, fragility:0.97, pump:0.012},
  yacht: {name:'私人游艇',         length:16,  beam:4.6,  maxSpeed:16.4,thrust:3.7,  yaw:0.68, yawLag:0.56, fragility:0.84, pump:0.019},
  panel: {name:'ROSE 版',          length:2.60,beam:1.30, maxSpeed:2.65,thrust:1.34, yaw:1.27, yawLag:0.21, fragility:1.40, pump:0.011},
  surf:  {name:'冲浪板',           length:2.45,beam:0.64, maxSpeed:8.4, thrust:4.7,  yaw:1.56, yawLag:0.17, fragility:1.12, pump:0.032},
  swim:  {name:'自由泳',           length:1.98,beam:0.62, maxSpeed:2.35,thrust:1.62, yaw:1.96, yawLag:0.18, fragility:1.22, pump:0},
};

const DT = 1/60, TAU = Math.PI*2;
const {sin,cos,atan,abs,min,max,round,floor} = Math;
const clamp = (x, lo=0, hi=1) => x < lo ? lo : x > hi ? hi : x;
const wrap = a => a - TAU*floor(a/TAU + 0.5);
const fixed = v => round(v*1e6)*1e-6;
const smooth = a => a*a*(3-2*a);

function noise(seed,n) {
  let x = (seed ^ Math.imul(n + 0x9e3779b9,0x7f4a7c15)) >>> 0;
  x = Math.imul(x ^ (x >>> 16),0x7feb352d);
  x = Math.imul(x ^ (x >>> 15),0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// Wave geometry. D is positive on the approaching face. All crests travel
// towards +Z. They refract across X, so every run and every crest has its own
// local normal. D=0 is the *actual* moving crest, used for both impact and HUD.
// A regular crest occupies a 264 m cell. The rogue swell has a second,
// broader profile crossing the cell boundaries with zero slope at its ends.
const PERIOD = 264;
const BEND = 36;

function setSea(s) {
  const i = s.intensity;
  s._scroll = s._origin - s._clock*s._celerity;
  s._height = 0.72 + 7.5*i + 84*i**2.35;
  s._width = 24 + i*48;
  // Only challenge seas carry isolated, independently scheduled rogue waves.
  // Smaller chop, local wind and adjacent crests do not jump with the rogue.
  s._pulse=s.level?0:36+47*i;
  s._span=153+35*i;
  s._storm = 0.5*smooth(clamp((i-0.65)/0.35));
  s._chop = 0.085 + 1.18*i + 0.82*i*i;
}

function packet(s,k) {
  const t = s._phase;
  const a = s._bendPhase + 2.29*k + 0.72*(sin(k*1.7+t)-sin(t));
  const b = t-1.611*k;
  const h = 0.998 + 0.125*sin(3.11*k + t) + 0.092*cos(1.2*k-t);
  // Within each group of four rows one of the middle two is exceptional.
  // The exact same 16 bits are decoded in the water shader. Adjacent giants
  // stay at least three rows apart, with either two, three or four quiet rows.
  const group=floor((-k-2)/4);
  const row=group<0?1:-3-4*group-((s._pattern>>>(group&15))&1);
  const giant=s.level===0 && group>=0 && row===k;
  return {a,b,h,giant,neighbor:group>=0&&abs(row-k)===1?row:null};
}
function bend(w,x) {
  return BEND*sin(0.024*x + w.a) + 4.2*sin(0.047*x + w.b);
}
function bendDX(w,x) {
  return 0.864*cos(0.024*x + w.a) + 0.1974*cos(0.047*x + w.b);
}
function ordinary(s,w,x) {
  const wave=w.h+(1.18-w.h)*s._storm;
  return s._height*(wave+0.066*sin(x*0.091+w.b)+0.038*cos(x*0.159-w.a));
}


// Low-frequency cross-crest modulation keeps the ridge continuous across
// the entire horizon. The shorter, wind-broken crown still sits on top.
function shoulder(s,w,x) {
  return s._pulse*(1+.118*cos(w.b*1.17)+.060*sin(.006*x+w.a));
}
function heightAt(s,w,x) {
  return ordinary(s,w,x)+(w.giant?shoulder(s,w,x):0);
}

function swellAt(s,w,d,x,k) {
  if(!s._pulse)return 0;
  if(!w.giant){
    // Only a displaced outer flank can overlap the adjacent regular row.
    if(w.neighbor===null||abs(d-PERIOD*w.neighbor)>s._span*1.06+40.2)return 0;
    k=w.neighbor;
    w=w.neighbor===s._next?s._wave:w.neighbor===s._next+1&&s._pastWave?
      s._pastWave:packet(s,w.neighbor);
  }
  const q=d-PERIOD*k+bend(w,x);
  const u=q/(s._span*(q>0?.94:1.06));
  if(abs(u)>=1)return 0;
  const f=1-u*u;
  return shoulder(s,w,x)*f*f;
}

// A whip makes a packet, not a single expanding white decal. Smooth compact
// crests alternate with troughs. All five buoyancy samples see this field,
// including when a skipper has dodged the direct strike.
function ring(u) {
  if (u<=-1 || u>=1) return 0;
  const f=1-u*u; return f*f*f;
}
export function impactSea(s,x,z) {
  let y=0;
  for (const r of s.splashes) {
    const age=s._clock+(s._aftermath||0)-r.tick/60;
    if (age<=0 || age>=8) continue;
    const dx=x-r.x,dz=z-r.z;
    // The arm sweeps laterally, producing a slightly elongated wave.
    const d=Math.sqrt(dx*dx+.82*dz*dz+.19*dx*dz+.36);
    const u=(d-age*(12+8*r.power))/(3.3+3.8*r.power)
      +.082*sin(.26*dx+.62*dz-age*1.4)+.055*sin(.53*dx-.41*dz+age);
    if (u>=1 || u<=-5) continue;
    const gain=(.89+5.38*r.power)*smooth(clamp(age*4))*
      (1-smooth(clamp((age-4.8)/3.2)))/(1+.017*d);
    y+=gain*(ring(u)-.44*ring(u+1)+.71*ring(u+2)-.33*ring(u+3)+.42*ring(u+4));
  }
  return y;
}

export function water(s,x,z) {
  const r = z + s._scroll, k = floor(r/PERIOD+0.5);
  const w = k===s._next ? s._wave : k===s._next+1 && s._pastWave ? s._pastWave : packet(s,k);
  const d = r - PERIOD*k + bend(w,x);
  const width = s._width*(d > 0 ? 1.12 : 1.18);
  const u = d/width;
  let y = 0,top=0;
  if (abs(u)<1) {
    const f = 1-u*u;
    const trough = max(0,1-((u-0.60)*2.5)**2);
    // Variable crest radius, with a finite derivative even at the sharpest peak.
    const peak=(.075+.245*s.intensity)*(.55+.45*cos(w.b*1.73));
    top = f*f*f*(1-peak*(1-Math.exp(-6.1*(Math.sqrt(u*u+.0016)-.04))));
    y = ordinary(s,w,x)*(top - 0.073*trough*trough);
  }
  y+=swellAt(s,w,r,x,k);
  const t=s._clock, a=s._phase;
  // Crossing groundswell (80–210 m wavelengths) carrying shorter seas.
  // A bound second harmonic sharpens each windward crest. Unlike the
  // packet envelope, this field continues through every interval.
  const g1=sin(.018*x+.027*z-.564*t-1.3*a);
  const g2=sin(-.029*x+.037*z-.678*t+2.4*a);
  const g3=sin(.065*x+.034*z-.848*t-.6*a);
  const g4=sin(-.047*x+.069*z-.905*t+1.8*a);
  const deep=1.93*g1+1.36*g2+.89*g3+.71*g4+.46*(g1*g1+g2*g2-1);
  const w1=sin(.041*x+.105*z-1.053*t+a),w2=sin(-.118*x+.164*z-1.41*t);
  const w3=sin(.302*x+.129*z-1.80*t+2*a);
  const swell = 1.24*w1+.71*w2+.33*w3+.28*(w1*w1+w2*w2-1)
    + .134*sin(-.238*x+.556*z-2.44*t+a)
    + .067*sin(.811*x+.62*z-3.17*t-a)
    + .087*sin(-.513*x+.197*z-2.32*t+3.5*a);
  const district=s.tide?districtSwell(s.tide,x,z,t):0;
  return y+s._chop*(swell+deep*(1-.82*top)+district)+(s.splashes?.length?impactSea(s,x,z):0);
}

// Keep this expression in sync with water(). The zw components are exact
// derivatives of the height, for normals without two extra height samples.
export const WAVE_GLSL = FIELD_GLSL+`
uniform vec4 uSeaPacket; // along-track offset, height, width, chop
uniform vec3 uSeaClock;  // time, seed phase, lateral phase
uniform vec3 uTrain;     // isolated swell height, half span and row pattern
uniform vec4 uWash[3];   // source x/z, seconds after contact, kinetic load
vec2 ring(float u) {
  float f=max(0.,1.-u*u);
  return vec2(f,-6.*u)*f*f;
}
vec4 impactSea(vec2 p) {
  vec4 pulse=vec4(0.);
  for(int i=0;i<3;i++) {
    vec4 src=uWash[i];
    float age=src.z;
    if(age<=0. || age>=8.) continue;
    vec2 r=p-src.xy;
    vec2 g=vec2(r.x+.095*r.y,.82*r.y+.095*r.x);
    float d=sqrt(dot(r,g)+.36), width=3.3+3.8*src.w;
    vec2 a=vec2(.26,.62),b=vec2(.53,-.41);
    float l=dot(a,r)-age*1.4,m=dot(b,r)+age;
    float q=(d-age*(12.+8.*src.w))/width+.082*sin(l)+.055*sin(m);
    if(q>=1. || q<=-5.) continue;
    vec2 pair=ring(q)-.44*ring(q+1.)+.71*ring(q+2.)-.33*ring(q+3.)+.42*ring(q+4.);
    float k=1./(1.+.017*d);
    float life=smoothstep(0.,.25,age)*(1.-smoothstep(4.8,8.,age));
    float gain=(.89+5.38*src.w)*life*k;
    vec2 dq=g/(width*d)+.082*cos(l)*a+.055*cos(m)*b;
    pulse+=vec4(gain*pair.x,life*smoothstep(.03,.74,pair.x)*(.37+.64*k),
                gain*(pair.y*dq-.017*k*pair.x*g/d));
  }
  return pulse;
}
// The broad section is sampled independently of the narrow breaking tip.
// Its derivatives keep lighting and hull buoyancy on the same profile.
vec3 deepSwell(float r,float x,float k,float phase) {
  if(uTrain.x<=0. || k>-2.)return vec3(0.);
  int group=int(floor((-k-2.)*.25));
  float row=float(-3-4*group-((int(uTrain.z)>>(group&15))&1));
  float q=r-264.*row;
  if(abs(q)>uTrain.y*1.06+40.2)return vec3(0.);
  float a=uSeaClock.z+2.29*row+.72*(sin(row*1.7+phase)-sin(phase));
  float b=phase-1.611*row;
  float ax=.024*x+a,bx=.047*x+b;
  q+=36.*sin(ax)+4.2*sin(bx);
  float width=uTrain.y*(q>0.?.94:1.06);
  float v=q/width,g=max(0.,1.-v*v),u=.006*x+a;
  float h=uTrain.x*(1.+.118*cos(b*1.17)+.060*sin(u));
  float tilt=-4.*v*g*h/width;
  return vec3(h*g*g,(.864*cos(ax)+.1974*cos(bx))*tilt+.00036*uTrain.x*cos(u)*g*g,tilt);
}
vec4 seaSurface(vec2 p) {
  float x=p.x, z=p.y, t=uSeaClock.x, phase=uSeaClock.y;
  float r=z+uSeaPacket.x, k=floor(r/264.0+0.5);
  float a=uSeaClock.z+2.29*k+0.72*(sin(k*1.7+phase)-sin(phase));
  float b=phase-1.611*k;
  float d=r-264.0*k+36.0*sin(0.024*x+a)+4.2*sin(0.047*x+b);
  float width=uSeaPacket.z*(d>0.0 ? 1.12 : 1.18);
  float u=d/width;
  float f=max(0.0,1.0-u*u), radius=sqrt(u*u+.0016);
  float peakShape=(.075+.245*(uSeaPacket.z-24.)/48.)*(.55+.45*cos(b*1.73));
  float taper=exp(-6.1*(radius-.04));
  float relief=1.-peakShape*(1.-taper), top=f*f*f*relief;
  float trough=max(0.0,1.0-(u-0.60)*(u-0.60)*6.25);
  float wave=0.998+0.125*sin(3.11*k+phase)+0.092*cos(1.2*k-phase);
  float h=mix(wave,1.18,0.5*smoothstep(55.2,72.0,uSeaPacket.z))
         +0.066*sin(x*0.091+b)+0.038*cos(x*0.159-a);
  float envelope=top-0.073*trough*trough;
  float primary=uSeaPacket.y*h*envelope;
  float p1=0.041*x+0.105*z-1.053*t+phase;
  float p2=-0.118*x+0.164*z-1.41*t;
  float p3=0.302*x+0.129*z-1.80*t+2.0*phase;
  float p4=-0.238*x+0.556*z-2.44*t+phase;
  float p5=0.811*x+0.62*z-3.17*t-phase;
  float w1=sin(p1),w2=sin(p2),w3=sin(p3),w4=sin(p4),w5=sin(p5);
  float p6=-.513*x+.197*z-2.32*t+3.5*phase;
  float a1=.018*x+.027*z-.564*t-1.3*phase, a2=-.029*x+.037*z-.678*t+2.4*phase;
  float a3=.065*x+.034*z-.848*t-.6*phase, a4=-.047*x+.069*z-.905*t+1.8*phase;
  float g1=sin(a1),g2=sin(a2),g3=sin(a3),g4=sin(a4);
  float deep=1.93*g1+1.36*g2+.89*g3+.71*g4+.46*(g1*g1+g2*g2-1.);
  float swell=1.24*w1+.71*w2+.33*w3+.28*(w1*w1+w2*w2-1.)+.134*w4+.067*w5+.087*sin(p6);
  float smaller=smoothstep(.59,1.51,.61*w1+.5*w2+.40*w3+.34*w4+.21*w5+.19*g3+.15*g4);
  float breaker=smoothstep(.53,.96,top+.072*(w3+w4+w5));
  breaker=max(breaker,.99*smoothstep(.89,.989,top));
  float whitecap=clamp(breaker+smaller*.86,0.,1.)*smoothstep(.06,.70,uSeaPacket.w);
  float bendSlope=.864*cos(.024*x+a)+.1974*cos(.047*x+b);
  float ridgeSlope=.006006*cos(.091*x+b)-.006042*sin(.159*x-a);
  float topSlope=-u*f*f*(6.*relief+f*peakShape*6.1*taper/radius)/width;
  float envelopeSlope=topSlope+1.825*trough*(u-.60)/width;
  vec2 slope=uSeaPacket.y*(h*envelopeSlope*vec2(bendSlope,1.)+vec2(ridgeSlope*envelope,0.));
  vec2 broad=(1.93+.92*g1)*vec2(.018,.027)*cos(a1)+(1.36+.92*g2)*vec2(-.029,.037)*cos(a2)
    +.89*vec2(.065,.034)*cos(a3)+.71*vec2(-.047,.069)*cos(a4);
  slope+=uSeaPacket.w*(
    (1.-.82*top)*broad-.82*deep*topSlope*vec2(bendSlope,1.)
    +(1.24+.56*w1)*vec2(.041,.105)*cos(p1)+(.71+.56*w2)*vec2(-.118,.164)*cos(p2)
    +.33*vec2(.302,.129)*cos(p3)+.134*vec2(-.238,.556)*cos(p4)
    +.067*vec2(.811,.62)*cos(p5)+.087*vec2(-.513,.197)*cos(p6));
  vec3 bulk=deepSwell(r,x,k,phase);
  primary+=bulk.x;
  slope+=bulk.yz;
  if(uTide>0.){
    vec3 district=tideHeight(p,t);
    primary+=district.x*uSeaPacket.w;
    slope+=district.yz*uSeaPacket.w;
    whitecap=max(whitecap,.56*smoothstep(.6,1.15,district.x+.22*w2)*smoothstep(.12,.84,uSeaPacket.w));
  }
  vec4 wash=impactSea(p);
  return vec4(primary+uSeaPacket.w*(swell+deep*(1.-.82*top))+wash.x,min(1.,whitecap+wash.y),slope+wash.zw);
}
vec2 seaSample(vec2 p) { return seaSurface(p).xy; }
float seaHeight(vec2 p) { return seaSample(p).x; }
float crest(vec2 p) { return seaSample(p).y; }
`;

export function updateWaves(uniforms,s) {
  (uniforms.uTide??={value:0}).value=s.tide||0;
  const pack = (uniforms.uSeaPacket ??= {value:new Float32Array(4)}).value;
  pack[0]=s._scroll; pack[1]=s._height; pack[2]=s._width; pack[3]=s._chop;
  const clock = (uniforms.uSeaClock ??= {value:new Float32Array(3)}).value;
  clock[0]=s._clock; clock[1]=s._phase; clock[2]=s._bendPhase;
  const train=(uniforms.uTrain ??= {value:new Float32Array(3)}).value;
  train[0]=s._pulse;train[1]=s._span;train[2]=s._pattern;
  const wash=(uniforms.uWash ??= {value:new Float32Array(12)}).value;
  wash.fill(0);
  for (let i=0;i<(s.splashes?.length||0);i++) {
    const r=s.splashes[i],j=i*4;
    wash[j]=r.x;wash[j+1]=r.z;
    wash[j+2]=s._clock+(s._aftermath||0)-r.tick/60;wash[j+3]=r.power;
  }
  return uniforms;
}

// Cinematic use only. Never moves the vessel or mutates the verified run clock.
export function advanceWaves(s,seconds) {
  s._clock += seconds;
  setSea(s);
}

function seaState(level,t) {
  if (level>0) return clamp((level-1)/9);
  // The first two crests ease the skipper into the growing storm.
  if (t<10) return 0.18+0.022*t;
  if (t<15) return 0.40+(0.43+15/270-0.40)*(t-10)/5;
  // Keep a rising background sea with room for a conspicuous lull even
  // late in a run. The extra height belongs to a row, never a time window.
  return min(.78,.43+15/270+(t-15)/502);
}

function optimal(s,hull) {
  if (s.id==='surf') return 3.3+.25*s.intensity+s.stance*(1.18+.94*s.intensity);
  if (s.id==='panel'&&s.lostAt>=0) return hull.maxSpeed*(.66-.155*s.intensity)*.84;
  if (s.id==='swim') return 1.86-.18*s.intensity;
  return hull.maxSpeed*(0.66-0.155*s.intensity);
}

export function createSim(id,seed,level=0,world=null) {
  if (typeof id!=='string' || !Object.hasOwn(SHIPS,id)) throw new RangeError('Unknown ship');
  if (!Number.isInteger(seed)) throw new TypeError('An integer seed is required');
  if (!Number.isFinite(level) || (level !== 0 && (level < 1 || level > 10)))
    throw new RangeError('Sea state must be 0 or 1…10');
  const s={
    id,seed,level,hardness:HULL_HARDNESS,t:0,tick:0,intensity:seaState(level,0),
    x:0,y:0,z:0,heading:0,pitch:0,roll:0,speed:0,steer:0,throttle:0,
    vx:0,vz:0,yawRate:0,stroke:-1,strokeSide:-1,paddleDir:1,
    windHeading:0,sailAngle:0,brace:0,energy:1,
    parts:{bow:1,port:1,starboard:1,stern:1,drive:1,rudder:1},
    health:1,flood:0,capsizing:0,dead:false,reason:'',
    waveHeading:0,waveHeight:0,eta:0,optimal:0,hit:0,event:null,breaker:null,_drenched:null,
    tide:world?.tide||0,_clock:0,_pattern:floor(noise(seed,4)*65536),_celerity:26.0,_origin:0,_phase:noise(seed,1)*TAU,
    _bendPhase:Math.PI/2+(noise(seed,2)-0.5)*0.64,
    _next:0,_wave:null,_pastWave:null,_side:0,_heave:0,_heaveV:0,_rise:0,_surface:0,
    _pitchV:0,_rollV:0,_tipped:0,_spent:false,_braceTicks:0,_released:60,_primed:false,
    _sweep:0,_strokeTurn:0,_blade:0,
    _windSide:noise(seed,3)<0.5 ? -1 : 1,_power:0,_broach:0,
  };
  if (id==='panel'||id==='surf'||id==='swim') {
    s.stance=0;s.balance=1;s.lean=0;
  }
  if (id==='panel') {s.lostAt=-1;s.lossSide=1;}
  if (id==='swim') s.stroke=0;
  if (id==='yacht') s.cabin={
    table:1,bench:1,seats:1,arch:1,glass:1,roof:1,water:0,side:0,listSide:0,
    glassSide:0,heelTime:0,knocked:false,righting:false,knockTime:0,rescue:0,
    recovered:0,last:null,breaks:[],flow:0,reserve:1,_shock:0,_grace:0,_list:0,
  };
  s._wave=packet(s,0);
  s._origin=113-bend(s._wave,0);
  setSea(s);
  s.optimal=optimal(s,SHIPS[id]);
  if (id==='galleon') s.rig=rigNew(s);
  if (id==='sail') s.sailTrim=s.throttle=1;
  floatHull(s,SHIPS[id],true);
  forecast(s);
  windAt(s,true);
  if (world) {
    s.monsters=world.monsters;
    s.splashes=world.splashes;
    s.monsterLevel=world.monsterLevel;
    s.strike=null;
    s.strikes=[];
  } else initEncounters(s,SHIPS[id]);
  return s;
}

export function setMonsterLevel(s,n) {
  return resetEncounters(s,SHIPS[s.id],n);
}

function distance(s) {
  return s.z+s._scroll-s._next*PERIOD+bend(s._wave,s.x);
}

// Predict the intersection with the actual bent wave, assuming constant
// velocity. This is a forecast, recomputed as soon as the helm/throttle moves.
export function forecast(s) {
  const w=s._wave;
  const base=s.z+s._scroll-s._next*PERIOD;
  const rate=max(0.5,s._celerity-s.vz);
  let eta=(base+bend(w,s.x))/rate;
  for (let j=0;j<4;j++) {
    const x=s.x+s.vx*eta;
    const error=base+bend(w,x)-rate*eta;
    if (abs(error)<0.015) break;
    eta=max(0,eta+clamp(error/max(2,rate-bendDX(w,x)*s.vx),-2,2));
  }
  const x=s.x+s.vx*eta;
  s.eta=eta;
  s.waveHeading=-atan(bendDX(w,x));
  s.waveHeight=heightAt(s,w,x);
}

// A discontinuous clock or position change needs a new local wave cursor.
// The shared phase stays fixed. The largest possible lateral bend is 40.2 m,
// so at most one row below the upper bound can be the first incoming crest.
export function syncSea(s,tick,launch=false) {
  s.tick=tick;
  s._clock=s.t=tick/60;
  s.intensity=seaState(s.level,s.t);
  setSea(s);
  s._next=floor((s.z+s._scroll+40.2)/PERIOD);
  s._wave=packet(s,s._next);
  if (distance(s)<=0) s._wave=packet(s,--s._next);
  s._pastWave=packet(s,s._next+1);
  s.optimal=optimal(s,SHIPS[s.id]);
  if (launch) floatHull(s,SHIPS[s.id],true);
  forecast(s);
  if (launch) windAt(s,true);
  return s;
}

function input(s,mask) {
  const lever=(mask&2) ? -1 : (mask&1);
  const turn=((mask>>3)&1)-((mask>>2)&1);
  const sail=s.id==='sail';
  const kayak=s.id==='kayak';
  // Letting go is required to re-arm a spent brace. Holding it forever
  // cannot play the game, but a brief tap still has immediate effect.
  if (!(mask&16) && s.energy>0.16) s._spent=false;
  const engaged=(mask&16) && !s._spent;
  if (mask&16) {
    if (!s._braceTicks) s._primed=s._released>=60 && s.energy>=0.90;
    s._braceTicks++;
    s._released=0;
  } else {
    s._braceTicks=0;
    s._primed=false;
    s._released=min(60,s._released+1);
  }
  s.energy=clamp(fixed(s.energy+DT*(engaged ? -0.60 : (mask&16) ? 0 : 0.255)));
  if (s.energy===0) s._spent=true;
  s.brace=fixed(s.brace+((engaged ? 1 : 0)-s.brace)*(engaged ? 0.32 : 0.086));
  s.steer=fixed(s.steer+(turn-s.steer)*(kayak ? 0.21 : 0.145));
  const liveDrive=s.parts.drive>0;
  if (s.id==='swim') {
    frontCrawl(s,lever,turn,engaged);
  } else if (s.stance!==undefined) {
    paddleBoard(s,lever,turn,liveDrive);
  } else if (kayak) {
    // A tap commits to one stroke. Add acceleration only while the blade is
    // in the water. An outside sweep can turn the boat even from a stop.
    if (s.stroke===-1 && (turn || lever) && liveDrive) {
      s.paddleDir=lever || 1;
      s.strokeSide=turn ? -turn*s.paddleDir : -s.strokeSide;
      s._strokeTurn=turn;
      s._sweep=lever ? 1 : 0.23;
      s.stroke=0;
    }
    if (!liveDrive) s.stroke=-1;
    const phase=clamp((s.stroke-0.065)/0.58);
    const pull=1-cos(TAU*phase);
    s._blade=s._strokeTurn*pull;
    s.throttle=fixed(s.paddleDir*pull*s._sweep*0.5);
    s._power=s.throttle*(2/0.58);
    if (s.stroke>=0) {
      s.stroke=fixed(s.stroke+1/50);
      if (s.stroke>=1) s.stroke=-1;
    }
  } else if (sail) {
    // A cleated sheet holds its last setting when the control is released.
    s.sailTrim=liveDrive ? clamp(fixed(s.sailTrim+lever*DT*0.52)) : 0;
    s.throttle=s._power=s.sailTrim;
  } else if (!s.rig) {
    const request=liveDrive ? lever : 0;
    s.throttle=fixed(s.throttle+(request-s.throttle)*0.114);
    s._power=s.throttle;
  }
  return lever;
}

// A single phase drives both arm pulls, the kick rhythm and side breathing.
// Zero is left hand entry, .5 is right hand entry. Keep a slow sculling
// cycle when coasting and streamline into a short dive on a fresh brace.
function frontCrawl(s,lever,turn,engaged) {
  s.stance=fixed(clamp(s.stance+DT*(engaged?3.2:-2.6)));
  const depth=smooth(s.stance);
  const demand=lever<0?-.38:lever;
  s.throttle=fixed(s.throttle+.16*(demand-s.throttle));
  const effort=abs(s.throttle);
  const cadence=(.22+.76*effort+.11*abs(turn))*(.81+.19*s.balance);
  s.stroke=fixed(s.stroke+DT*cadence)%1;
  s.strokeSide=s.stroke<.5?-1:1;
  s.paddleDir=s.throttle<0?-1:1;
  s._strokeTurn=turn;s._sweep=effort;
  const phase=TAU*s.stroke;
  s.lean=fixed(cos(phase-1.11)*(1-depth));
  s._blade=fixed(turn*effort);
  const pull=.90+.26*cos(2*phase-3.7)+.055*cos(6*phase);
  const drive=pull*(1-depth)+.64*depth;
  s._power=fixed(s.throttle*drive*(.63+.37*s.balance));
}

// The approaching face compresses the rider's legs. Once committed, the
// board rides over that same bent row and settles down its trailing slope.
// Derive the release from the local crest position, without a ride timer.
function takeOff(s) {
  const approaching=s.eta<1.05;
  const ratio=s.speed/s.optimal;
  const ready=approaching&&s.eta>.40&&s.waveHeight>.42&&s.balance>.28
    &&cos(s.waveHeading-s.heading)>.82&&abs(s.roll)<.68
    &&ratio>.65&&ratio<1.41&&s.parts.drive>0;
  let riding=s.stance>0&&approaching;
  if (s.stance>0&&!approaching&&s._pastWave) {
    const behind=s.z+s._scroll-(s._next+1)*PERIOD+bend(s._pastWave,s.x);
    riding=behind<=0&&behind>-(51+.47*s._width);
  }
  s.stance=fixed(clamp(s.stance+DT*(ready||riding?2.52:-.93)));
}

function paddleBoard(s,lever,turn,live) {
  const surf=s.id==='surf';
  if (surf) takeOff(s);
  const feet=smooth(clamp((s.stance-.38)/.52));
  if (!live||s.stance>=.52) s.stroke=-1;
  else if (s.stroke<0&&(lever||turn)) {
    s.paddleDir=lever||1;
    s.strokeSide=turn?-turn*s.paddleDir:-s.strokeSide;
    s._strokeTurn=turn;
    s._sweep=lever?1:.14;
    s.stroke=0;
  }
  // A continuous kick supports alternating pulls. A single tap completes
  // the pull, while braking or changing direction starts on the next one.
  const pulling=s.stroke>=0;
  const pull=pulling?.5-.5*cos(TAU*clamp((s.stroke-.045)/.70)):0;
  s._blade=fixed(pull*s._strokeTurn);
  const kick=pulling?s.paddleDir*s._sweep*(.34+.66*pull):0;
  if (pulling) {
    s.stroke=fixed(s.stroke+1/(surf?36:46));
    if (s.stroke>=1) s.stroke=-1;
  }
  s.throttle=fixed(kick*(1-feet)+feet*lever);
  const riding=(lever<0?-.12:.80+.35*s.intensity+.26*lever)*(.56+.44*s.balance);
  const paddling=surf?.47:s.lostAt>=0?1.02:1.43;
  s._power=fixed(paddling*kick*(1-feet)+feet*riding);
  const load=turn*(.22+.56*s.stance)+sin(s.roll)*.50;
  s.lean=fixed(clamp(s.lean+.14*(load-s.lean),-1,1));
}

// Directions are measured toward the incoming sea/air. The dominant wave
// train and wind share a fetch, with a small crosswind and inertia as the
// local crest bends. Crossing swells are free to travel off that bearing.
function windAt(s,initial=false) {
  const target=s.waveHeading+s._windSide*(.47-.16*s.intensity)
    +.068*sin(.17*s.t+s._phase)+.038*sin(.91*s.t);
  const turn=clamp(.042*wrap(target-s.windHeading),-.014,.014);
  s.windHeading=fixed(initial?target:s.windHeading+turn);
}

function navigate(s,hull,mask) {
  const lever=input(s,mask);
  const p=s.parts;
  const kayak=s.id==='kayak', sail=s.id==='sail';
  const board=s.stance!==undefined;
  const i=s.intensity, scale=hull.maxSpeed;
  const f=s.speed/scale;
  const rudder=p.rudder===0 ? (kayak||board ? 0.48 : 0.06) : 0.78+0.22*p.rudder;
  const ventilated=s.cabin ? smooth(clamp((abs(s.roll)-0.84)/0.79)) : 0;
  // Rig motion already includes sheet damage and surviving oarsmen.
  const drive=s.rig ? 1 : (p.drive===0 ? 0 : 0.68+0.32*p.drive)*
    (s.cabin ? (1-0.95*ventilated)*(1-0.55*s.cabin.water) : 1);
  const drift=0.85+0.15*sin(s.t*0.773+s._phase);
  windAt(s);
  const wind=wrap(s.windHeading-s.heading);
  const turn=((mask>>3)&1)-((mask>>2)&1);
  const rig=s.rig ? rigMotion(s,lever,turn,wind,mask) : null;
  if (rig) s.rig.list=rig.list;
  let push=rig ? rig.power : s._power;
  if (sail) {
    // Beam reach is faster than running dead downwind. Close to the eye
    // of the wind the sail luffs and the skipper must tack.
    const reach=abs(sin(wind));
    const trim=(sin(wind)>0 ? -1 : 1)*(0.08+0.74*(1-cos(wind))*0.5);
    s.sailAngle=fixed(s.sailAngle+(trim*(0.48+0.52*s.throttle)-s.sailAngle)*0.033);
    push*=smooth(clamp((abs(wind)-0.24)/0.62))*(0.56+0.54*reach)*(0.84+i*0.25);
  } else if (push<0 && !kayak && !board && !rig) {
    push*=s.speed>0 ? 1.46 : 0.25;
  }

  // A planing hull turns while the prop wash loads the rudder. At high
  // speed it retains transverse momentum, so a turn is not an instant snap.
  let response;
  if (kayak) response=(0.80*s._blade+0.39*s.steer*abs(f))*drive;
  else if (board) response=.69+.31*min(1,abs(f))+.09*abs(s._blade);
  else response=clamp(0.19+1.74*abs(f)+abs(push)*0.28,0,1)*(1-0.30*abs(f));
  if (f< -0.09 && !kayak&&!board) response*=-0.78;
  if (s.cabin) response*=1-0.8*ventilated;
  const rudderYaw=(kayak ? 1 : s.steer)*response*hull.yaw*rudder*(1-0.49*s.flood)*(1-0.37*s.brace)
    *(rig ? rig.rudder : 1);
  const paddleYaw=kayak ? -s.strokeSide*s._power*0.082 :
    board&&s.stroke>=0 ? -s.strokeSide*s._power*.041 : 0;
  const driftYaw=0.035*(i+0.08)*(sin(0.53*s.t+s._phase)+0.43*sin(0.19*s.t)) +
    0.088*(p.port-p.starboard)*f;
  s._broach=fixed(s._broach*0.963);
  // With too much sail aloft, weather helm turns the bow up into the wind.
  const weatherHelm=sail ? 0.27*sin(wind)*i*clamp((s.throttle-0.65)/0.35) : 0;
  const target=rudderYaw+paddleYaw+driftYaw+s._broach+weatherHelm;
  s.yawRate=fixed(s.yawRate+(target-s.yawRate)*DT/hull.yawLag);
  s.heading=fixed(wrap(s.heading+s.yawRate*DT));

  const pressure=s.brace*(0.42+0.46*max(0,f));
  const drag=f*(0.21+0.79*abs(f)+0.72*s.flood+(1-p.bow)*0.18+0.31*abs(s.yawRate)+pressure+(rig ? rig.drag : 0));
  let accel=hull.thrust*(push*drive*(1-0.4*s.brace)-drag);
  if (p.drive===0) accel-=s.speed*0.19;
  if (s.cabin) accel-=s.speed*(0.62*ventilated+0.13*s.cabin.water);
  accel+=s._side*s.yawRate - sin(s.pitch)*(kayak||board ? 0.67 : sail ? 1.0 : 2.1);
  if (s.id==='surf') accel-=(1-s.stance)*max(0,s.speed-4.25)*.88;
  // A sudden reversal at speed can pull the board out of the second
  // rider's hands. Measure the actual change, including the speed limit.
  const previous=s.speed;
  s.speed=fixed(clamp(s.speed+accel*DT,-scale*0.46,scale*1.08));
  if(s.id==='panel'&&abs(s.speed-previous)*(1-.90*s.brace)>2.30*DT)
    loseCompanion(s,s.strokeSide);
  // Rotating the hull does not rotate all of its momentum. The keel
  // gradually cancels sideslip, with noticeably looser grip on fast craft.
  const grip= (sail ? 5.2 : kayak ? 3.3 : 4.2)*(0.71+0.29*p.rudder);
  const cross=-0.41*sin(wind)*i+0.48*sin(s.roll);
  s._side=fixed(clamp(s._side+DT*(-s.speed*s.yawRate-grip*s._side+cross),-6.8,6.8));
  const sinH=sin(s.heading), cosH=cos(s.heading);
  // Through-water speed is measured along the hull, not its projection onto
  // a chart. On a wall of water the orbital surge pushes back even at WOT.
  const along=s.speed*cos(s.pitch);
  const surge=9.6*i*i*(1-cos(s.pitch)**2*cos(s.roll)**2);
  s.vx=fixed(along*sinH+s._side*cosH + i*0.49*sin(s.t*0.144+s._phase));
  s.vz=fixed(-along*cosH+s._side*sinH + i*drift + surge);
  s.x=fixed(s.x+s.vx*DT);
  s.z=fixed(s.z+s.vz*DT);
}

// Five buoyancy stations along the keel and chines. Pitch/roll are derived
// from their relative heights, not an animation on a time line. Vertical
// inertia is integrated in the moving surface frame to keep enough reserve
// buoyancy when an exceptionally steep wall passes below a very small hull.
export function floatHull(s,h,initial=false) {
  const x=s.x,z=s.z,dx=sin(s.heading),dz=-cos(s.heading);
  const l=h.length*0.405,b=h.beam*0.42;
  const keel=water(s,x,z);
  const bow=water(s,x+l*dx,z+l*dz), stern=water(s,x-l*dx,z-l*dz);
  const right=water(s,x-b*dz,z+b*dx), left=water(s,x+b*dz,z-b*dx);
  const p=s.parts;
  const surface=0.54*keel + 0.12*(bow+stern) + 0.11*(right+left);
  if (initial==='contact') {
    // Only translate an already integrated hull to the corrected position.
    // Running the springs or the capsize timer twice would inject energy.
    const corrected=fixed(surface);
    s.y=fixed(s.y+corrected-s._surface);
    s._surface=corrected;
    return;
  }
  const ratio=s.speed/h.maxSpeed;
  const planing=(s.id==='speed' || s.id==='rib') ? smooth(clamp(ratio*1.65)) :
    s.id==='surf' ? s.stance*smooth(clamp(ratio*1.45)) : 0;
  const submerge=s.id==='swim'?smooth(s.stance):0;
  const pitching=atan((bow-stern)/(2*l))*(1-.61*submerge) + planing*(0.063+0.029*s.throttle)
    + (p.bow-p.stern)*0.055;
  const heel=s.id==='sail' ? sin(s.windHeading-s.heading)*s.throttle*(0.17+0.39*s.intensity) : 0;
  const bank=-s.yawRate*ratio*(0.051*h.maxSpeed)/(1+0.15*h.maxSpeed);
  const rail=s.id==='surf' ? -.20*s.lean*s.stance*(1-.44*s.brace) : 0;
  const rolling=atan((right-left)*cos(pitching)/(2*b))*(1-.68*submerge)+bank+heel+rail
    + (p.starboard-p.port)*(0.12+0.20*s.flood)+(s.rig ? s.rig.list : 0);
  if (initial) {
    s.pitch=fixed(pitching);
    s.roll=fixed(rolling);
  } else {
    const fall=(surface-s._surface)/DT;
    const lift=s._rise-fall;
    s._rise=fixed(fall);
    const stiffness=clamp(17.5-h.length*0.45,9,16);
    const damping=0.76+0.21*s.brace;
    s._pitchV=fixed(s._pitchV+DT*stiffness*(stiffness*(pitching-s.pitch)-2*damping*s._pitchV));
    const righting=(1-0.32*s.flood)*(1+0.17*s.brace)*(s.cabin ? 1-0.44*s.cabin.water : 1);
    const rollK=stiffness*0.68*righting;
    const target=s.cabin ? rolling*(1-0.55*s.cabin._grace/168)-s.cabin._list*0.38 : rolling;
    if (!s.cabin?.knocked) {
      s._rollV=fixed(s._rollV+DT*rollK*(rollK*(target-s.roll)-1.46*damping*s._rollV));
    }
    s.pitch=fixed(clamp(clamp(s.pitch+DT*s._pitchV,pitching-0.23,pitching+0.26),-1.42,1.42));
    if (s.cabin?.knocked) {
      rollYacht(s,target);
    } else if (s.capsizing) {
      s.roll=fixed(s.roll+DT*s.capsizing*1.62);
    } else {
      s.roll=fixed(clamp(s.roll+DT*s._rollV,-1.66,1.66));
    }
    // Hulls launch over a sharp crest and settle back into the trough.
    // At the bottom of a plunge the water pushes back, limiting immersion.
    const lash=clamp(lift,-3,3)*(0.054+0.12*max(0,ratio));
    s._heaveV=fixed(clamp(s._heaveV+lash-DT*(79*s._heave+9.2*s._heaveV),-6,6));
    s._heave=fixed(clamp(s._heave+s._heaveV*DT,-0.066*b,0.42+0.15*b));
    if (s._heave<=-0.066*b) s._heaveV=max(0,s._heaveV);
    // A brief gust can be survived. If a loaded gunwale stays underwater,
    // flooding removes the remaining righting arm and the hull rolls over.
    const tipLimit=1.024+0.024*h.beam-0.265*s.flood+0.115*s.brace
      -(s.cabin ? s.cabin.water*0.28 : 0);
    const tip=abs(s.roll)>tipLimit ? 1 : -1.45;
    s._tipped=fixed(max(0,s._tipped+DT*tip));
    if (s.cabin) {
      const c=s.cabin;
      c._grace=max(0,c._grace-1);
      if (c._grace) s._tipped=0;
      if (!c.knocked && !c._grace && (s._tipped>=0.33*Math.sqrt(s.hardness) ||
          (abs(s.roll)>tipLimit && abs(s._rollV)>2.1 && s._rollV*s.roll>0))) {
        c.knocked=true;
        c.righting=false;
        c.rescue=c.knockTime=0;
        s.capsizing=Math.sign(s.roll);
        s._rollV=fixed(s.capsizing*clamp(s._rollV*s.capsizing,0.69,2.35));
      }
    } else if (s.stance===undefined&&!s.capsizing&&s._tipped>=0.36*Math.sqrt(s.hardness)) s.capsizing=Math.sign(s.roll);
  }
  s._surface=fixed(surface);
  const volumeLost=0.09*(2-p.bow-p.stern)+0.13*(2-p.port-p.starboard);
  const draft=(s.flood*0.48+volumeLost)*b;
  s.y=fixed(surface+s._heave+0.043*b*planing-draft);
  if (s.id==='swim') s.y=fixed(surface+.64*s._heave-1.60*submerge);
  if (s.cabin) {
    const c=s.cabin;
    const sink=b*c.water*(0.41+0.32*c.water)*(1-0.30*sin(s.roll)**2);
    s.y=fixed(s.y-sink);
  }
}

// The yacht may float on its side. Its remaining reserve buoyancy, ballast
// and countersteer determine whether the skipper can right it. The steering
// input toward the high rail opposes the heel. Holding the opposite rudder
// works against the ballast transfer.
function rollYacht(s,seaAngle) {
  const c=s.cabin, flip=s.capsizing;
  c.knockTime=fixed(c.knockTime+DT);
  if (!c.righting) {
    const torque=(0.88+0.31*s.steer*flip)*(1-0.58*c.water-0.19*s.flood);
    c.rescue=clamp(fixed(c.rescue+DT*(s.brace*torque-0.038*(1-s.brace))));
    if (c.rescue===1) c.righting=true;
  }
  const target=c.righting ? 0.31*seaAngle :
    flip*(1.89+0.33*c.water-0.14*c.rescue)+0.13*seaAngle;
  const k=(c.righting ? 3.65 : 3.1)*(1-0.26*c.water);
  s._rollV=fixed(s._rollV+DT*k*(k*(target-s.roll)-1.57*s._rollV));
  s.roll=fixed(clamp(s.roll+DT*s._rollV,-2.38,2.38));
  if (c.righting && abs(s.roll)<0.38) {
    c.knocked=c.righting=false;
    c.recovered++;
    // The transferred ballast settles over the next few seconds, damping
    // a second roll as the same breaker passes underneath the vessel.
    c._grace=168;
    s._tipped=s.capsizing=0;
  }
}

// Project the lower edge of a real saloon window into the same wave field
// as the hull. A banked yacht tracking a steep but smooth face can stay dry.
function sillDepth(s,side) {
  const x=1.84*side, y=1.62, z=0.25;
  const beam=x*cos(s.roll)-y*sin(s.roll), up=y*cos(s.roll)+x*sin(s.roll);
  const aft=up*sin(s.pitch)+z*cos(s.pitch);
  const worldX=s.x+beam*cos(s.heading)-aft*sin(s.heading);
  const worldZ=s.z+beam*sin(s.heading)+aft*cos(s.heading);
  return water(s,worldX,worldZ)-s.y-up*cos(s.pitch)+z*sin(s.pitch);
}

function wear(s,part,rate,side) {
  const c=s.cabin;
  if (!c[part]) return;
  c[part]=max(0,fixed(c[part]-DT*rate/s.hardness));
  if (!c[part]) {
    c.last={tick:s.tick,part,side};
    c.breaks.push(c.last);
    if (part==='glass') c.glassSide=side;
  }
}

// Independent load paths for deck fittings, saloon glazing and the canopy.
// The pressure pulse from the hull dissipates through the structure. High
// roll velocity whips the arch; continued immersion attacks glazing and
// finally the roof fasteners. No part is scheduled by elapsed run time.
function cabinDamage(s) {
  const c=s.cabin;
  const port=sillDepth(s,-1), starboard=sillDepth(s,1);
  const wet=clamp((max(port,starboard)+0.04)/1.24);
  const heel=smooth(clamp((abs(s.roll)-0.49)/0.97));
  const whip=clamp((abs(s._rollV)-0.64)/2.7);
  c.listSide=abs(s.roll)>0.08 ? -Math.sign(s.roll) : 0;
  if (wet>0.05) c.side=port>starboard ? -1 : 1;
  else if (heel>0.57) c.side=c.listSide;
  c.heelTime=abs(s.roll)>0.785 ? fixed(c.heelTime+DT) : 0;
  const side=c.listSide || c.side || 1;
  const pulse=c._shock;
  c._shock=pulse<0.00005 ? 0 : fixed(pulse*0.977);
  wear(s,'table',1.84*pulse+1.21*heel+0.65*whip+0.52*wet,side);
  wear(s,'bench',1.19*pulse+0.48*heel+0.35*whip+0.24*wet,side);
  wear(s,'seats',0.83*pulse+0.28*heel+0.20*whip+0.18*wet,side);
  wear(s,'arch',0.61*pulse+0.17*heel+0.43*whip+0.10*wet,side);
  wear(s,'glass',0.63*pulse+0.045*heel+0.06*whip+0.94*wet,c.side || side);
  // When inverted, a submerged hardtop loses its rear support as soon as
  // the radar arch tears off, exposing the whole canopy to the current.
  const submerged=c.knocked && !c.arch ? 1.04*wet : 0;
  wear(s,'roof',0.43*pulse+0.068*heel+0.06*whip+0.10*wet+(1-c.glass)*wet*(c.arch ? 0.07 : 0.141)+submerged,side);

  const opening=c.glass===0 ? 1 : 0.05*(1-c.glass);
  const pump=(!c.knocked && s.parts.drive>0) ? 0.032*(1-0.8*heel) : 0;
  const inflow=(0.012+0.142*opening+(c.roof===0 ? 0.066 : 0))*wet*(1-0.47*s.brace);
  c.flow=fixed(inflow);
  c.water=clamp(fixed(c.water+DT*(inflow-pump)));
  c._list=fixed(c._list+DT*2.1*((c.listSide || c.side)*c.water-c._list));
}

// Independent structural sections. Broadside loading attacks the exposed
// tube / chine; overrunning the crest strains the bow; a breaking wave from
// astern can tear away propulsion and steering long before the keel fails.
function fracture(s,loss,face,side,overspeed) {
  const head=max(0,face), aft=max(0,-face), beam=abs(side);
  const paddle=s.id==='kayak', mast=s.id==='sail';
  const stress={
    bow:0.43+1.65*head*head+0.61*overspeed,
    port:0.42+2.25*max(0,-side)+0.12*head,
    starboard:0.42+2.25*max(0,side)+0.12*head,
    stern:0.44+2.18*aft+0.13*beam,
    drive:mast ? 1.29+1.1*beam+0.32*s.intensity
      : paddle ? 0.94+0.52*beam+0.29*aft
      : 0.61+1.38*aft+0.64*overspeed+0.22*beam,
    rudder:0.54+0.72*beam+1.24*aft+0.21*abs(s.steer),
  };
  const broken=[];
  let index=10;
  for (const part in stress) {
    const prev=s.parts[part];
    const damageSeed=s._damageSeed??s.seed;
    const material=0.80+noise(damageSeed,index)*0.40;
    const hit=0.86+0.28*noise(damageSeed,index-99*s._next+621);
    index++;
    if (prev<=0) continue;
    s.parts[part]=max(0,fixed(prev-loss*stress[part]*material*hit));
    if (s.parts[part]===0) broken.push(part);
  }
  return broken;
}

// At barely any way through the water, a hull loses dynamic lift and its
// damaged foredeck can no longer shed a breaking sea. This is continuous in
// actual speed. A drifting wreck and a skipper regaining speed behave differently.
function adrift(ratio) {
  return smooth(clamp((0.45-abs(ratio))/0.35));
}


export function lipForce(s,w) {
  return w.giant?min(1,s.intensity+.27):s.intensity;
}
export function lipHeight(s,w) {
  return s._height+(w.giant?s._pulse*.62:0);
}

// A plunging lip can overhang the height field. Its free edge follows the
// same wind, local crest and ballistic drop as the mesh in ocean.js. The
// continuous field underneath still supports the floating hull.
export function breakerAt(s,x,k=s._next) {
  const w=k===s._next?s._wave:packet(s,k);
  const z=PERIOD*k-s._scroll-bend(w,x);
  const wind=smooth(clamp((lipForce(s,w)-.27)/.51));
  const squall=.56+.22*cos(w.b*1.73)+.17*sin(x*.037+w.a)+.14*cos(x*.079+w.b);
  const into=cos(s.windHeading+atan(bendDX(w,x)));
  const roll=wind*smooth(clamp((squall-.19)/.53))*(.72+.28*max(0,into));
  const reach=min(28,lipHeight(s,w)*.59)*roll;
  if (reach<.05) return {x,z,roll,reach};
  const phase=x*.031+w.b*.67+s._clock*1.28;
  const fall=smooth(clamp(.53+.73*sin(phase)+.11*sin(.17*x+2.3*s._clock)));
  const high=water(s,x,z),nose=z+reach*(1-.115*fall);
  const ahead=water(s,x,nose);
  const tip=high+reach*.18+(ahead-high-reach*.34)*fall;
  return {x,z,roll,reach,fall,high,nose,ahead,tip};
}

function strikeDeck(s,hull) {
  if (s.intensity<.31 || s._drenched===s._next || distance(s)>hull.length+32) return;
  const angle=wrap(-atan(bendDX(s._wave,s.x))-s.heading);
  const face=cos(angle),side=sin(angle);
  const along=face*hull.length*.36,athwart=side*hull.beam*.406;
  const x=s.x+sin(s.heading)*along+cos(s.heading)*athwart;
  const z=s.z-cos(s.heading)*along+sin(s.heading)*athwart;
  const lip=breakerAt(s,x);
  if (lip.reach<.95 || z>lip.nose+.42 || z<lip.z+.31*lip.reach) return;
  const freeboard=hull.beam*.33;
  const deck=s.y+freeboard+along*sin(s.pitch)+athwart*sin(s.roll)*cos(s.pitch);
  if (lip.fall<.56 || lip.tip>max(deck,lip.ahead+freeboard)+.24) return;
  // One wash per crest even if the vessel surfs the forward edge.
  s._drenched=s._next;
  const part=abs(face)>.707?(face>0?'bow':'stern'):(side<0?'port':'starboard');
  const impulse=(.032+.145*lipForce(s,s._wave)**2)*lip.roll*lip.fall
    *(.59+.87*abs(side)+.49*max(0,-face))*(1-.68*s.brace);
  const loss=fixed(impulse*hull.fragility/s.hardness);
  const hp=s.parts[part];
  s.parts[part]=max(0,fixed(hp-loss*2.28));
  s.health=max(0,fixed(s.health-loss));
  s.flood=clamp(fixed(s.flood+loss*(1.24+.67*abs(side))));
  if (s.cabin) s.cabin._shock=fixed(s.cabin._shock+impulse*2.8);
  s._pitchV=fixed(s._pitchV-face*impulse*6.6);
  if(!s.cabin?.knocked)s._rollV=fixed(s._rollV+side*impulse*9.5);
  s.hit=max(s.hit,clamp(impulse*3));
  s.breaker={tick:s.tick,number:1-s._next,part,loss,force:fixed(impulse),
    broken:hp>0&&s.parts[part]===0,x:fixed(x),y:fixed(deck),z:fixed(z),
    localX:fixed(athwart),localZ:fixed(-along),localY:fixed(freeboard)};
}

function impact(s,hull) {
  const bearing=-atan(bendDX(s._wave,s.x));
  const angle=wrap(bearing-s.heading),face=cos(angle),side=sin(angle);
  const beam=side*side, tail=max(0,-face);
  const ratio=s.speed/s.optimal;
  const stall=clamp((0.74-ratio)/0.74,0,1.24);
  const overspeed=clamp((ratio-1.25)/0.65,0,1.40);
  const height=heightAt(s,s._wave,s.x);
  const i=s.intensity;
  const seaLoad=(0.002+0.292*i**1.46)*(height/s._height);
  const driftLoad=0.72*min(1,0.12/seaLoad)*smooth(clamp((i-0.20)/0.20));
  const sailLoad=s.id==='sail' ? 0.84*clamp((s.throttle-0.72)/0.28)*abs(sin(s.windHeading-s.heading)) : 0;
  const exposure=0.57+1.94*beam+1.53*tail+1.18*stall+1.13*overspeed
    +(0.10*hull.beam+driftLoad)*adrift(ratio)+sailLoad
    +0.35*clamp((abs(s.roll)-0.42)/0.58);
  const brace=1-s.brace*(0.35+0.25*max(0,face));
  // Catch the crest with the bow lifting, just as the ballast comes on.
  // Setting it early drags the bow down. A fresh charge and a full second
  // off the control keep tapping and holding from earning this reduction.
  const finesse=s._primed && s.id!=='rib' && s.id!=='sail'
    ? fixed(clamp((11-abs(s._braceTicks-12))/5)
      *clamp((0.17-abs(angle))/0.085)
      *clamp((0.24-abs(ratio-0.975))/0.125))
    : 0;
  // A long, overhanging crest holds a broadside under load and punishes
  // a bow driven over the top at full throttle. Proper trim avoids this.
  const pounding=s._wave.giant ? 1+.31*overspeed+.19*beam : 1;
  // A low board sheds part of the crest over its rider. The rider still
  // takes the full balance/grip test, independently of structural hardness.
  const rawLoad=seaLoad*hull.fragility*exposure*pounding*brace*(1-0.80*finesse)
    *(s.stance===undefined?1:.64);
  // On the yacht some lateral impact energy goes into throwing the hull
  // over and tearing loose the upper decks rather than crushing the keel.
  const transfer=s.cabin ? smooth(clamp((beam-0.32)/0.52))*smooth(clamp((i-0.36)/0.4)) : 0;
  let loss=fixed(rawLoad*(1-0.57*transfer));
  if (s.rig) loss=rigImpact(s,loss,angle,height,ratio);
  if (s.cabin) {
    const c=s.cabin;
    c._shock=fixed(c._shock+rawLoad*(1.13+0.38*beam+0.25*tail));
    c.side=Math.sign(side) || c.side || 1;
  }
  const impulse=loss;
  loss=fixed(impulse/s.hardness);
  const broken=fracture(s,loss,face,side,overspeed);
  s.health=max(0,fixed(s.health-loss));
  s.flood=min(1,fixed(s.flood+loss*(0.41+0.42*beam+0.39*tail+0.13*stall)*(1-0.61*transfer)));
  s.hit=clamp(0.035+impulse*1.8+0.12*i);
  s.speed=fixed(s.speed*(1-min(0.65,impulse*0.82+0.039*i)));
  // A glancing blow yaws the bow away from the sea and kicks the hull.
  s._broach=fixed(s._broach-side*min(1.55,2.3*impulse+0.25*i));
  if (!s.cabin?.knocked) s._rollV=fixed(s._rollV+side*min(s.cabin ? 8.8 : 15,(s.cabin ? rawLoad : impulse)*15.7+i*1.4));
  s._pitchV=fixed(s._pitchV-face*min(3.2,impulse*3.2));
  s.event={kind:'impact',tick:s.tick,broken,loss,angle,finesse,braced:s.brace>0.55,
    height,giant:s._wave.giant,speed:ratio*s.optimal,optimal:s.optimal,number:1-s._next,
    quality:beam<0.18 && face>0 && stall<0.03 && overspeed<0.03
      ? (s.brace>0.55 ? 'perfect' : 'good')
      : tail>0.6 ? 'stern' : beam>0.34 ? 'beam' : overspeed>0.12 ? 'fast'
      : stall>0.15 ? 'slow' : 'glancing'};
  clearCrest(s);
}

function clearCrest(s) {
  s._pastWave=s._wave;
  s._next--;
  s._wave=packet(s,s._next);
}

// The swimmer has stamina and oxygen, but no hull, deck or breakable
// body parts. Submerging before the crest reduces both the impulse and
// the splash over the face. A late key press cannot dodge a passed wave.
function swimCrest(s) {
  const angle=wrap(-atan(bendDX(s._wave,s.x))-s.heading);
  const face=cos(angle),side=sin(angle),beam=side*side;
  const ratio=s.speed/s.optimal,stall=clamp(1-ratio);
  const height=heightAt(s,s._wave,s.x),giant=s._wave.giant;
  const depth=smooth(s.stance);
  const sea=.30+.88*s.intensity+.0038*height+(giant?.15:0);
  const exposure=.078+.11*stall+.064*beam+.059*max(0,-face)+.036*max(0,ratio-1.16);
  // A swimmer carrying speed can pass under the lip. Diving in place
  // leaves more of the body exposed to the returning current.
  const finesse=s._primed&&s._braceTicks>=18&&s._braceTicks<=50&&face>.84&&ratio>.64?1:0;
  const loss=fixed(sea*exposure*(1-(.83-.29*stall)*depth)*(1-.46*finesse));
  const braced=depth>.66;
  s.event={kind:'impact',tick:s.tick,broken:[],loss,angle,finesse,braced,
    height,giant,speed:s.speed,optimal:s.optimal,number:1-s._next,
    quality:braced?'perfect':face<0?'stern':beam>.34?'beam':stall>.32?'slow':'good'};
  s.health=fixed(max(0,s.health-loss));
  s.balance=fixed(clamp(s.balance-loss*.78));
  s.hit=clamp(loss*3.1);
  s.speed=fixed(s.speed*(1-min(.65,1.25*loss)));
  s._broach=fixed(s._broach-side*loss*2.4);
  s._rollV=fixed(s._rollV+side*loss*7);
  s._pitchV=fixed(s._pitchV-face*loss*3.3);
  clearCrest(s);
}

function finishSwim(s) {
  const depth=smooth(s.stance),effort=abs(s.throttle);
  const air=smooth(clamp((abs(s.lean)-.44)/.56))*clamp(1-depth*5);
  const inhale=.53*air*(1-.46*s.intensity);
  const demand=.012+.023*effort+.012*s.intensity+depth*(.36+.06*effort);
  const fatigue=(.0048+.0015*effort+.003*s.intensity+.002*abs(s.steer))*clamp(2.9*s.intensity);
  const strike=s.strike?.tick===s.tick?s.strike:null;
  const bump=s.collision?.tick===s.tick?s.collision.loss:0;
  if (strike) {
    // The common arm resolves one impulse against the support capsule.
    // Discard its material-cut record before rendering or replication.
    strike.broken=[];
    s.strikes.length=0;
    for(const part in s.parts) s.parts[part]=1;
  }
  s.flood=0;
  if(s.balance>0) s.balance=fixed(clamp(s.balance+DT*(inhale-demand)-.36*bump-.28*(strike?.force||0)));
  s.health=fixed(max(0,s.health-DT*fatigue));
  if(!s.balance) s.reason='氧气耗尽，没能及时换气';
  else if(!s.health) s.reason=strike?'触腕击中，体力耗尽':'体力耗尽，无法继续游动';
  s.dead=!!s.reason;
}

function loseCompanion(s,side) {
  if(s.lostAt>=0||!s.health||s.flood>=1) return;
  s.lostAt=s.tick;
  s.lossSide=side;
}

// One companion, one loss. Combine the acceleration of a tight turn,
// rapid heave and angular motion with instantaneous wave/contact loads.
// The remaining rider has a brief chance to get a new hold on the panel.
function companion(s,loss) {
  if(s.lostAt>=0||!s.health||s.flood>=1) return;
  const wave=s.event?.tick===s.tick?s.event:null;
  const arm=s.strike?.tick===s.tick?s.strike:null;
  const contact=s.collision?.tick===s.tick?s.collision:null;
  const lip=s.breaker?.tick===s.tick?s.breaker:null;
  const jerk=max(abs(s.speed*s.yawRate)/2.68,abs(s._rollV)/4,
    abs(s._rise)/24+.09*abs(s._pitchV));
  const wash=wave?wave.height*.055+.37*abs(sin(wave.angle)):0;
  const shock=max(jerk,wash)*(1-.90*s.brace);
  const blow=max((arm?.force||0)*10,(contact?.loss||0)*10,(lip?.force||0)*11);
  if(max(shock,blow,loss*2.2)<1&&loss<s.balance) return;
  loseCompanion(s,-(contact?.side||arm?.side||Math.sign(sin(wave?.angle||0))
    ||Math.sign(s._rollV)||Math.sign(s.yawRate)||1));
}

// The rider and the board have independent limits. A plank can be sound
// when the swimmer loses their grip. A planted surfer can carve a turn,
// but the sideways load rises with both speed and yaw rate. A low stance
// shortens the lever arm. Treat each pulse once on its authoritative tick.
function balanceBoard(s) {
  if (!s.balance) return;
  const surf=s.id==='surf',i=s.intensity;
  const tilt=max(0,abs(s.roll)-.39)+.34*max(0,abs(s.pitch)-.71);
  const whip=max(0,abs(s._rollV)-2.4);
  const carve=max(0,abs(s.yawRate*s.speed)-3.3);
  const load=(.49+.25*s.stance)*tilt+.032*whip
    +s.stance*(.13*carve+.046*abs(s._side));
  // The swimmer holds on to the forward moulding. A splintered rail
  // gives less purchase under load. A marked plank can bridge that gap.
  const edge=surf?0:(1-s.parts.bow)**2*(s.patches?.bow>s.tick?.34:1);
  const rest=(.15-.042*i)*(1-.64*s.stance)+.06*s.brace-edge*i*.27;
  const protection=1-.70*s.brace;
  let loss=DT*load*protection;
  const e=s.event;
  if (e?.tick===s.tick) {
    const beam=sin(e.angle)**2,tail=max(0,-cos(e.angle));
    const ratio=e.speed/e.optimal;
    const stall=clamp((.77-ratio)/.77,0,1.3);
    const excess=clamp((ratio-1.35)/.59,0,1.25);
    const size=min(1.36,.30*i+.70*e.height/64)**.65;
    const risk=surf ? .19+.92*beam+.94*tail+.95*stall+.65*excess+.24*(1-s.stance)
      : .34+.84*beam+.63*tail+.70*stall+.33*excess;
    const overhang=.010*max(0,e.height-72)+(e.giant?.18:0);
    loss+=(size*risk+overhang)*protection*(1-.46*e.finesse);
  }
  if (s.breaker?.tick===s.tick) loss+=s.breaker.force*.76;
  if (s.strike?.tick===s.tick) loss+=s.strike.force*(.56+.18*s.stance);
  if (s.collision?.tick===s.tick) loss+=s.collision.loss*(1.1+.32*s.stance);
  if (!surf) companion(s,loss);
  if (!surf&&s.lostAt>=0) {
    const age=s.tick-s.lostAt;
    const grip=s.balance+.8*DT*rest-loss-(age===0?.14:0);
    s.balance=fixed(clamp(grip,age<90?.18:0,.78));
  } else s.balance=fixed(clamp(s.balance+DT*rest-loss));
}

function ingress(s,h) {
  const p=s.parts;
  // A temporary plank over a breach does not reattach the missing hull.
  const patch=s.patches;
  const leak=(p.bow===0 && !(patch?.bow>s.tick) ? 0.032 : 0)
    +(p.stern===0 && !(patch?.stern>s.tick) ? 0.037 : 0)
    +(p.port===0 && !(patch?.port>s.tick) ? 0.046 : 0)
    +(p.starboard===0 && !(patch?.starboard>s.tick) ? 0.046 : 0);
  const pump=h.pump*(p.drive>0 ? 1 : 0.16)*(0.54+0.46*clamp(abs(s.speed/s.optimal)));
  // A fast boat running with the sea risks being swamped from behind.
  // Sprinting in the propagation direction cannot delay all the impacts.
  const following=clamp((s.vz-2)/8)*s.intensity*(s.cabin?.knocked ? 0.12 : 1);
  const deck=0.03*(0.29+0.35*min(2.7,h.beam));
  const overtopping=deck*adrift(s.speed/s.optimal)*min(1,s.intensity*1.9)**2
    *(1-p.bow)**2*(1-0.58*s.brace);
  const wash=overtopping+following*(0.071+0.034*following);
  s.flood=clamp(fixed(s.flood+DT*(wash+leak*(0.42+0.58*s.intensity)-pump)));
  if (s.rig) rigFlood(s);
  if (s.cabin) s.cabin.reserve=clamp(fixed(1-s.flood-0.66*s.cabin.water-0.34*s.cabin.water**3));
  if (s.balance===0) s.reason=s.id==='surf'?'失去平衡，从冲浪板上跌落':'没能抓牢板沿，脱手落水';
  else if (s.stance!==undefined&&s.health<=0) s.reason=s.id==='surf'?'冲浪板折断':'木板破裂，无法继续漂浮';
  else if (s.stance!==undefined&&s.flood>=1) s.reason='板身浸水，失去浮力';
  else if (s.stance!==undefined&&s.capsizing&&abs(s.roll)>=1.59) s.reason='横浪掀翻了'+(s.id==='surf'?'冲浪板':'木板');
  else if (s.strike?.tick===s.tick && s.health<=0) {
    s.reason=s.strike.kind==='slam'?'克苏鲁的触腕抽碎了船体':'克苏鲁的触腕扫断了受损的龙骨';
  } else if(s.breaker?.tick===s.tick && s.health<=0) s.reason='翻卷的浪头砸穿了甲板';
  else if (!s.cabin && s.capsizing && abs(s.roll)>=1.59) s.reason='横浪掀翻了船身';
  else if (s.health<=0) {
    const quality=s.event?.quality;
    s.reason=quality==='beam' ? '横浪击穿了船舷' : quality==='stern' ? '追浪撞碎了船尾'
      : quality==='fast' ? '冲顶过快，船首撞裂' : quality==='slow' ? '失速后遭巨浪拍碎' : '龙骨断裂，船体解体';
  } else if (s.cabin?.reserve===0 && s.cabin.water>0.10) s.reason='舷窗破裂，船舱进水沉没';
  else if (s.flood>=1 || s.cabin?.reserve===0) s.reason='船体进水，失去浮力';
  s.dead=!!s.reason;
}

// Keep the classic order below. The room owner inserts a common contact
// solve after all tentative poses, before resolving any ship's hazards.
export function beginStep(s,mask) {
  s.tick++;
  s.t=s.tick/60;
  s._clock=s.t;
  s.hit=max(0,s.hit-1.85*DT);
  const target=seaState(s.level,s.t);
  s.intensity=s.level>0 ? s.intensity+clamp(target-s.intensity,-DT*0.41,DT*0.41) : target;
  setSea(s);
  const hull=SHIPS[s.id];
  s.optimal=optimal(s,hull);
  navigate(s,hull,mask);
}

export function crossSea(s,hull,collect=false) {
  if (s.id==='swim') {
    if (distance(s)<=0) swimCrest(s);
    return;
  }
  strikeDeck(s,hull);
  if (distance(s)<=0 && (collect || s.health>0)) impact(s,hull);
}

export function finishStep(s,hull) {
  if (s.id==='swim') return finishSwim(s);
  if (s.cabin) cabinDamage(s);
  if (s.stance!==undefined) balanceBoard(s);
  ingress(s,hull);
}

export function step(s,mask=0) {
  if (s.dead) return s;
  if (s.splashes.length && s.splashes[0].tick<=s.tick+1-480) s.splashes.shift();
  const hull=SHIPS[s.id];
  beginStep(s,mask);
  moveEncounters(s,hull);
  floatHull(s,hull);
  crossSea(s,hull);
  if (s.health>0) resolveEncounters(s,hull,water);
  finishStep(s,hull);
  forecast(s);
  return s;
}
