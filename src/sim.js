// Sea Challenge · fixed-step sailing model shared with the replay verifier.
// SI units, +Y up. Heading zero aims along -Z. Positive yaw turns to starboard.
// A run depends ONLY on hull, integer seed and the sequence of 60 Hz input masks.

export const SHIPS = {
  //                 name           length  beam   maxSpeed thrust yaw    yawLag   fragility   pump
  kayak: {name:'独木筏',           length:3.8, beam:0.85, maxSpeed:3.6, thrust:1.22, yaw:1.68, yawLag:0.22, fragility:1.20, pump:0.008},
  rib:   {name:'冲锋舟',           length:5.4, beam:2.25, maxSpeed:15.2,thrust:5.9,  yaw:1.36, yawLag:0.24, fragility:1.02, pump:0.013},
  speed: {name:'快艇',             length:8,   beam:2.55, maxSpeed:22.8,thrust:7.1,  yaw:1.06, yawLag:0.30, fragility:1.00, pump:0.015},
  sail:  {name:'小型帆船',         length:9.2, beam:3.1,  maxSpeed:8.8, thrust:2.15, yaw:0.84, yawLag:0.43, fragility:0.97, pump:0.012},
  yacht: {name:'私人游艇',         length:16,  beam:4.6,  maxSpeed:16.4,thrust:3.7,  yaw:0.68, yawLag:0.56, fragility:0.84, pump:0.019},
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
// Envelope support including bend is < 132 m, zero with a flat derivative at
// either packet boundary. This keeps an infinite train free of seams and pops.
const PERIOD = 264;
const BEND = 36;

function setSea(s) {
  const i = s.intensity;
  s._scroll = s._origin - s._clock*s._celerity;
  s._height = 0.72 + 7.5*i + 84*i**2.35;
  s._width = 24 + i*48;
  // Even the weakest packet in a force-ten storm must still form a wall.
  s._storm = 0.5*smooth(clamp((i-0.65)/0.35));
  s._chop = 0.085 + 1.18*i + 0.82*i*i;
}

function packet(s,k) {
  const t = s._phase;
  const a = s._bendPhase + 2.29*k + 0.72*(sin(k*1.7+t)-sin(t));
  const b = t-1.611*k;
  const h = 0.998 + 0.125*sin(3.11*k + t) + 0.092*cos(1.2*k-t);
  return {a,b,h};
}
function bend(w,x) {
  return BEND*sin(0.024*x + w.a) + 4.2*sin(0.047*x + w.b);
}
function bendDX(w,x) {
  return 0.864*cos(0.024*x + w.a) + 0.1974*cos(0.047*x + w.b);
}
function heightAt(s,w,x) {
  const wave=w.h+(1.18-w.h)*s._storm;
  return s._height*(wave+0.066*sin(x*0.091+w.b)+0.038*cos(x*0.159-w.a));
}

export function water(s,x,z) {
  const r = z + s._scroll, k = floor(r/PERIOD+0.5);
  const w = k===s._next ? s._wave : k===s._next+1 && s._pastWave ? s._pastWave : packet(s,k);
  const d = r - PERIOD*k + bend(w,x);
  const width = s._width*(d > 0 ? 1.12 : 1.18);
  const u = d/width;
  let y = 0;
  if (abs(u)<1) {
    const f = 1-u*u;
    const trough = max(0,1-((u-0.60)*2.5)**2);
    y = heightAt(s,w,x)*(f*f*f - 0.073*trough*trough);
  }
  const t=s._clock, a=s._phase;
  // Five dispersive wave components, three opposing swell directions. The
  // fronts are intentionally not phase-locked to the large waves.
  const swell = sin(0.041*x + 0.105*z - 1.053*t + a)
    + 0.528*sin(-0.118*x + 0.164*z - 1.41*t)
    + 0.247*sin(0.302*x + 0.129*z - 1.80*t + 2*a)
    + 0.115*sin(-0.238*x + 0.556*z - 2.44*t + a)
    + 0.049*sin(0.811*x + 0.62*z - 3.17*t - a);
  return y + s._chop*swell;
}

// Keep this expression in sync with water(). The zw components are exact
// derivatives of the height, for normals without two extra height samples.
export const WAVE_GLSL = `
uniform vec4 uSeaPacket; // along-track offset, height, width, chop
uniform vec3 uSeaClock;  // time, seed phase, lateral phase
vec4 seaSurface(vec2 p) {
  float x=p.x, z=p.y, t=uSeaClock.x, phase=uSeaClock.y;
  float r=z+uSeaPacket.x, k=floor(r/264.0+0.5);
  float a=uSeaClock.z+2.29*k+0.72*(sin(k*1.7+phase)-sin(phase));
  float b=phase-1.611*k;
  float d=r-264.0*k+36.0*sin(0.024*x+a)+4.2*sin(0.047*x+b);
  float width=uSeaPacket.z*(d>0.0 ? 1.12 : 1.18);
  float u=d/width;
  float f=max(0.0,1.0-u*u), top=f*f*f;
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
  float swell=w1+0.528*w2+0.247*w3+0.115*w4+0.049*w5;
  float smaller=smoothstep(0.76,1.59,0.53*w1+0.47*w2+0.41*w3+0.37*w4+0.24*w5);
  float breaker=smoothstep(0.45,0.985,top+0.065*(w3+w4+w5));
  float whitecap=clamp(breaker+smaller*0.69,0.0,1.0)*smoothstep(0.0,0.60,uSeaPacket.w);
  float bendSlope=0.864*cos(0.024*x+a)+0.1974*cos(0.047*x+b);
  float ridgeSlope=0.006006*cos(0.091*x+b)-0.006042*sin(0.159*x-a);
  float envelopeSlope=(-6.0*u*f*f+1.825*trough*(u-0.60))/width;
  vec2 slope=uSeaPacket.y*(h*envelopeSlope*vec2(bendSlope,1.0)+vec2(ridgeSlope*envelope,0.0));
  slope+=uSeaPacket.w*(
    vec2(0.041,0.105)*cos(p1) + 0.528*vec2(-0.118,0.164)*cos(p2)
    +0.247*vec2(0.302,0.129)*cos(p3) + 0.115*vec2(-0.238,0.556)*cos(p4)
    +0.049*vec2(0.811,0.62)*cos(p5));
  return vec4(primary+uSeaPacket.w*swell,whitecap,slope);
}
vec2 seaSample(vec2 p) { return seaSurface(p).xy; }
float seaHeight(vec2 p) { return seaSample(p).x; }
float crest(vec2 p) { return seaSample(p).y; }
`;

export function updateWaves(uniforms,s) {
  const pack = (uniforms.uSeaPacket ??= {value:new Float32Array(4)}).value;
  pack[0]=s._scroll; pack[1]=s._height; pack[2]=s._width; pack[3]=s._chop;
  const clock = (uniforms.uSeaClock ??= {value:new Float32Array(3)}).value;
  clock[0]=s._clock; clock[1]=s._phase; clock[2]=s._bendPhase;
  return uniforms;
}

// Cinematic use only. Never moves the vessel or mutates the verified run clock.
export function advanceWaves(s,seconds) {
  s._clock += seconds;
  setSea(s);
}

function seaState(level,t) {
  return level > 0 ? clamp((level-1)/9) : min(1,0.43 + t/270);
}

function optimal(s,hull) {
  return hull.maxSpeed*(0.66-0.155*s.intensity);
}

export function createSim(id,seed,level=0) {
  if (typeof id!=='string' || !Object.hasOwn(SHIPS,id)) throw new RangeError('Unknown ship');
  if (!Number.isInteger(seed)) throw new TypeError('An integer seed is required');
  if (!Number.isFinite(level) || (level !== 0 && (level < 1 || level > 10)))
    throw new RangeError('Sea state must be 0 or 1…10');
  const s={
    id,seed,level,t:0,tick:0,intensity:seaState(level,0),
    x:0,y:0,z:0,heading:0,pitch:0,roll:0,speed:0,steer:0,throttle:0,
    vx:0,vz:0,yawRate:0,stroke:-1,strokeSide:-1,paddleDir:1,
    windHeading:0,sailAngle:0,brace:0,energy:1,
    parts:{bow:1,port:1,starboard:1,stern:1,drive:1,rudder:1},
    health:1,flood:0,capsizing:0,dead:false,reason:'',
    waveHeading:0,waveHeight:0,eta:0,optimal:0,hit:0,event:null,
    _clock:0,_celerity:26.0,_origin:0,_phase:noise(seed,1)*TAU,
    _bendPhase:Math.PI/2+(noise(seed,2)-0.5)*0.64,
    _next:0,_wave:null,_pastWave:null,_side:0,_heave:0,_heaveV:0,_rise:0,_surface:0,
    _pitchV:0,_rollV:0,_tipped:0,_spent:false,_sweep:0,_strokeTurn:0,_blade:0,
    _windSide:noise(seed,3)<0.5 ? -1 : 1,_power:0,_broach:0,
  };
  s._wave=packet(s,0);
  s._origin=113-bend(s._wave,0);
  setSea(s);
  s.optimal=optimal(s,SHIPS[id]);
  s.windHeading=s._windSide*1.28;
  floatHull(s,SHIPS[id],true);
  forecast(s);
  return s;
}

function distance(s) {
  return s.z+s._scroll-s._next*PERIOD+bend(s._wave,s.x);
}

// Predict the intersection with the actual bent wave, assuming constant
// velocity. This is a forecast, recomputed as soon as the helm/throttle moves.
function forecast(s) {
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

function input(s,mask) {
  const lever=(mask&2) ? -1 : (mask&1);
  const turn=((mask>>3)&1)-((mask>>2)&1);
  const sail=s.id==='sail';
  const kayak=s.id==='kayak';
  // Letting go is required to re-arm a spent brace. Holding it forever
  // cannot play the game, but a brief tap still has immediate effect.
  if (!(mask&16) && s.energy>0.16) s._spent=false;
  const engaged=(mask&16) && !s._spent;
  s.energy=clamp(fixed(s.energy+DT*(engaged ? -0.60 : (mask&16) ? 0 : 0.255)));
  if (s.energy===0) s._spent=true;
  s.brace=fixed(s.brace+((engaged ? 1 : 0)-s.brace)*(engaged ? 0.32 : 0.086));
  s.steer=fixed(s.steer+(turn-s.steer)*(kayak ? 0.21 : 0.145));
  const liveDrive=s.parts.drive>0;
  if (kayak) {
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
  } else {
    const request=liveDrive ? (sail ? max(0,lever) : lever) : 0;
    s.throttle=fixed(s.throttle+(request-s.throttle)*(sail ? 0.021 : 0.114));
    s._power=s.throttle;
  }
  return lever;
}

function navigate(s,hull,mask) {
  const lever=input(s,mask);
  const p=s.parts;
  const kayak=s.id==='kayak', sail=s.id==='sail';
  const i=s.intensity, scale=hull.maxSpeed;
  const f=s.speed/scale;
  const rudder=p.rudder===0 ? (kayak ? 0.48 : 0.06) : 0.78+0.22*p.rudder;
  const drive=p.drive===0 ? 0 : 0.68+0.32*p.drive;
  const drift=0.85+0.15*sin(s.t*0.773+s._phase);
  s.windHeading=s._windSide*(1.28+0.26*sin(0.067*s.t+s._phase));
  const wind=wrap(s.windHeading-s.heading);
  let push=s._power;
  if (sail) {
    // Beam reach is faster than running dead downwind. Close to the eye
    // of the wind the sail luffs and the skipper must tack.
    const reach=abs(sin(wind));
    const trim=(sin(wind)>0 ? -1 : 1)*(0.08+0.74*(1-cos(wind))*0.5);
    s.sailAngle=fixed(s.sailAngle+(trim*(0.48+0.52*s.throttle)-s.sailAngle)*0.033);
    push*=smooth(clamp((abs(wind)-0.24)/0.62))*(0.56+0.54*reach)*(0.84+i*0.25);
  } else if (push<0 && !kayak) {
    push*=s.speed>0 ? 1.46 : 0.25;
  }

  // A planing hull turns while the prop wash loads the rudder. At high
  // speed it retains transverse momentum, so a turn is not an instant snap.
  let response;
  if (kayak) response=(0.80*s._blade+0.39*s.steer*abs(f))*drive;
  else response=clamp(0.19+1.74*abs(f)+abs(push)*0.28,0,1)*(1-0.30*abs(f));
  if (f< -0.09 && !kayak) response*=-0.78;
  const rudderYaw=(kayak ? 1 : s.steer)*response*hull.yaw*rudder*(1-0.49*s.flood)*(1-0.37*s.brace);
  const paddleYaw=kayak ? -s.strokeSide*s._power*0.082 : 0;
  const driftYaw=0.035*(i+0.08)*(sin(0.53*s.t+s._phase)+0.43*sin(0.19*s.t)) +
    0.088*(p.port-p.starboard)*f;
  s._broach=fixed(s._broach*0.963);
  const target=rudderYaw+paddleYaw+driftYaw+s._broach;
  s.yawRate=fixed(s.yawRate+(target-s.yawRate)*DT/hull.yawLag);
  s.heading=fixed(wrap(s.heading+s.yawRate*DT));

  const pressure=s.brace*(0.42+0.46*max(0,f));
  const drag=f*(0.21+0.79*abs(f)+0.72*s.flood+(1-p.bow)*0.18+0.31*abs(s.yawRate)+pressure);
  let accel=hull.thrust*(push*drive*(1-0.4*s.brace)-drag);
  if (sail && lever<0) accel-=max(0,s.speed)*0.46;
  if (p.drive===0) accel-=s.speed*0.19;
  accel+=s._side*s.yawRate - sin(s.pitch)*(kayak ? 0.67 : 2.1);
  s.speed=fixed(clamp(s.speed+accel*DT,-scale*0.46,scale*1.08));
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
function floatHull(s,h,initial=false) {
  const x=s.x,z=s.z,dx=sin(s.heading),dz=-cos(s.heading);
  const l=h.length*0.405,b=h.beam*0.42;
  const keel=water(s,x,z);
  const bow=water(s,x+l*dx,z+l*dz), stern=water(s,x-l*dx,z-l*dz);
  const right=water(s,x-b*dz,z+b*dx), left=water(s,x+b*dz,z-b*dx);
  const p=s.parts;
  const surface=0.54*keel + 0.12*(bow+stern) + 0.11*(right+left);
  const ratio=s.speed/h.maxSpeed;
  const planing=(s.id==='speed' || s.id==='rib') ? smooth(clamp(ratio*1.65)) : 0;
  const pitching=atan((bow-stern)/(2*l)) + planing*(0.063+0.029*s.throttle)
    + (p.bow-p.stern)*0.055;
  const heel=s.id==='sail' ? sin(s.windHeading-s.heading)*s.throttle*(0.17+0.17*s.intensity) : 0;
  const bank=-s.yawRate*ratio*(0.051*h.maxSpeed)/(1+0.15*h.maxSpeed);
  const rolling=atan((right-left)*cos(pitching)/(2*b))+bank+heel
    + (p.starboard-p.port)*(0.12+0.20*s.flood);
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
    const righting=(1-0.32*s.flood)*(1+0.17*s.brace);
    const rollK=stiffness*0.68*righting;
    s._rollV=fixed(s._rollV+DT*rollK*(rollK*(rolling-s.roll)-1.46*damping*s._rollV));
    s.pitch=fixed(clamp(clamp(s.pitch+DT*s._pitchV,pitching-0.23,pitching+0.26),-1.42,1.42));
    if (s.capsizing) {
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
    const tipLimit=1.024+0.024*h.beam-0.265*s.flood+0.115*s.brace;
    const tip=abs(s.roll)>tipLimit ? 1 : -1.45;
    s._tipped=fixed(max(0,s._tipped+DT*tip));
    if (!s.capsizing && s._tipped>=0.36) s.capsizing=Math.sign(s.roll);
  }
  s._surface=fixed(surface);
  const volumeLost=0.09*(2-p.bow-p.stern)+0.13*(2-p.port-p.starboard);
  const draft=(s.flood*0.48+volumeLost)*b;
  s.y=fixed(surface+s._heave+0.043*b*planing-draft);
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
    const material=0.80+noise(s.seed,index)*0.40;
    const hit=0.86+0.28*noise(s.seed,index-99*s._next+621);
    index++;
    if (prev<=0) continue;
    s.parts[part]=max(0,fixed(prev-loss*stress[part]*material*hit));
    if (s.parts[part]===0) broken.push(part);
  }
  return broken;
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
  const exposure=0.57+1.94*beam+1.53*tail+1.18*stall+1.13*overspeed
    +0.35*clamp((abs(s.roll)-0.42)/0.58);
  const brace=1-s.brace*(0.35+0.25*max(0,face));
  const loss=fixed(seaLoad*hull.fragility*exposure*brace);
  const broken=fracture(s,loss,face,side,overspeed);
  s.health=max(0,fixed(s.health-loss));
  s.flood=min(1,fixed(s.flood+loss*(0.41+0.42*beam+0.39*tail+0.13*stall)));
  s.hit=clamp(0.035+loss*1.8+0.12*i);
  s.speed=fixed(s.speed*(1-min(0.65,loss*0.82+0.039*i)));
  // A glancing blow yaws the bow away from the sea and kicks the hull.
  s._broach=fixed(s._broach-side*min(1.55,2.3*loss+0.25*i));
  s._rollV=fixed(s._rollV+side*min(15,loss*15.7+i*1.4));
  s._pitchV=fixed(s._pitchV-face*min(3.2,loss*3.2));
  s.event={kind:'impact',tick:s.tick,broken,loss,angle,braced:s.brace>0.55,
    height,speed:ratio*s.optimal,optimal:s.optimal,number:1-s._next,
    quality:beam<0.18 && face>0 && stall<0.03 && overspeed<0.03
      ? (s.brace>0.55 ? 'perfect' : 'good')
      : tail>0.6 ? 'stern' : beam>0.34 ? 'beam' : overspeed>0.12 ? 'fast'
      : stall>0.15 ? 'slow' : 'glancing'};
  s._pastWave=s._wave;
  s._next--;
  s._wave=packet(s,s._next);
}

function ingress(s,h) {
  const p=s.parts;
  const leak=(p.bow===0 ? 0.032 : 0)+(p.stern===0 ? 0.037 : 0)
    + (p.port===0 ? 0.046 : 0)+(p.starboard===0 ? 0.046 : 0);
  const pump=h.pump*(p.drive>0 ? 1 : 0.16)*(0.54+0.46*clamp(abs(s.speed/s.optimal)));
  // A fast boat running with the sea risks being swamped from behind.
  // Sprinting in the propagation direction cannot delay all the impacts.
  const following=clamp((s.vz-2)/8)*s.intensity;
  const wash=following*(0.071+0.034*following);
  s.flood=clamp(fixed(s.flood+DT*(wash+leak*(0.42+0.58*s.intensity)-pump)));
  if (s.capsizing && abs(s.roll)>=1.59) s.reason='横浪掀翻了船身';
  else if (s.health<=0) {
    const quality=s.event?.quality;
    s.reason=quality==='beam' ? '横浪击穿了船舷' : quality==='stern' ? '追浪撞碎了船尾'
      : quality==='fast' ? '冲顶过快，船首撞裂' : quality==='slow' ? '失速后遭巨浪拍碎' : '龙骨断裂，船体解体';
  } else if (s.flood>=1) s.reason='船体进水，失去浮力';
  s.dead=!!s.reason;
}

export function step(s,mask=0) {
  if (s.dead) return s;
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
  floatHull(s,hull);
  if (distance(s)<=0) impact(s,hull);
  ingress(s,hull);
  forecast(s);
  return s;
}
