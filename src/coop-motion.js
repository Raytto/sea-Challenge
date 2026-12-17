// Presentation only. Server ticks and recorded inputs always remain integers.
// All velocities are metres or radians per second, including across yaw wrap.
import {SHIPS} from './sim.js';
const {min,max,exp,hypot,abs,sin,cos,PI}=Math;
const cap=(v,n)=>max(-n,min(n,v));
const angle=a=>a-2*PI*Math.floor(a/(2*PI)+.5);
const sec=(a,b)=>max(0,(a-b)/60);

export class SeaClock {
  constructor(tick,now){
    this.frame=tick;this.last=now;this.bias=0;this.step=0;this.period=1/60;
  }
  advance(now,reference){
    // The receipt time only disciplines the rate. A packet, a repeated RAF
    // or a burst of delayed messages cannot move the displayed clock.
    if(now<=this.last)return this.frame;
    const elapsed=(now-this.last)*.001;
    this.last=now;
    const budget=max(.054,min(.12,this.period*2.1));
    this.period+=(min(.10,elapsed)-this.period)*.09;
    const dt=this.step=min(budget,elapsed);
    if(elapsed>4){ // returning from a background tab, no visible frames
      this.frame=max(this.frame,reference);this.bias=0;
      return this.frame;
    }
    const delta=reference-(this.frame+dt*60);
    this.bias+=(cap(delta/64,.075)-this.bias)*(1-exp(-dt*4.7));
    this.frame+=dt*60*(1+this.bias);
    return this.frame;
  }
}

// Cubic Hermite in time. Guard a short interval straddling a collision
// against endpoint slopes that would whip a stationary boat back and forth.
function cubic(a,b,va,vb,h,f,span){
  const ma=cap(va*h,span),mb=cap(vb*h,span);
  return a+(b-a)*f*f*(3-2*f)+f*(1-f)*(ma*(1-f)-mb*f);
}
function pose(a,b,f){
  const out={...b};
  for(const key of ['y','pitch','roll','speed','vx','vz','yawRate','throttle','stance','balance','lean']){
    if(Number.isFinite(a[key])&&Number.isFinite(b[key]))out[key]=a[key]+(b[key]-a[key])*f;
  }
  if(a.stroke>=0&&b.stroke>=0){
    if(b.ship==='swim'||b.id==='swim'){
      const up=b.stroke-a.stroke;
      out.stroke=(a.stroke+(up<-.46?up+1:up)*f+1)%1;
    }else if(a.strokeSide===b.strokeSide)out.stroke=a.stroke+(b.stroke-a.stroke)*f;
  }
  return out;
}

export function between(a,b,f){
  const out=pose(a,b,f),h=sec(b.tick,a.tick)||1/60;
  const limit=hypot(b.x-a.x,b.z-a.z)*1.55+.07;
  out.tick=a.tick+f*(b.tick-a.tick);
  out.x=cubic(a.x,b.x,a.vx||0,b.vx||0,h,f,limit);
  out.z=cubic(a.z,b.z,a.vz||0,b.vz||0,h,f,limit);
  const yaw=angle(b.heading-a.heading);
  out.heading=angle(cubic(a.heading,a.heading+yaw,a.yawRate||0,b.yawRate||0,h,f,abs(yaw)*1.4+.02));
  if(out.lostAt>out.tick)out.lostAt=-1;
  return out;
}

export function sample(track,tick){
  const b=track.at(-1);
  if(!b)return;
  for(let i=1;i<track.length;i++){
    const a=track[i-1],next=track[i];
    if(next.tick>=tick)return between(a,next,max(0,(tick-a.tick)/max(1,next.tick-a.tick)));
  }
  // Follow the last turning circle, then lose way gently rather than
  // coasting through another player on a prolonged downlink stall.
  const t=sec(tick,b.tick),grace=track.length>1&&b.tick-track.at(-2).tick<=15?.21:.74;
  const speed=exp(-max(0,t-grace)/.275);
  const dt=min(t,grace)+.275*(1-speed);
  const rate=b.yawRate||0,turn=rate*dt,c=cos(turn),s=sin(turn);
  const along=abs(rate)<1e-5?dt:s/rate,across=abs(rate)<1e-5?0:(1-c)/rate;
  const vx=b.vx||0,vz=b.vz||0;
  return {...b,tick:max(b.tick,tick),x:b.x+along*vx-across*vz,z:b.z+along*vz+across*vx,
    vx:speed*(vx*c-vz*s),vz:speed*(vx*s+vz*c),heading:angle(b.heading+turn),yawRate:rate*speed};
}

// A damped velocity follower survives new packet spacing, contact impulses
// and corrected positions. A fresh life or different vessel gets a new path.
export class Wake {
  constructor(b,life,now,delay){
    this.life=life;this.ship=b.ship;this.time=now;this.delay=delay;
    this.x=b.x;this.z=b.z;this.vx=b.vx||0;this.vz=b.vz||0;
    this.heading=b.heading;this.omega=b.yawRate||0;
    this.roll=b.roll||0;this.pitch=b.pitch||0;this.stance=b.stance||0;this.lean=b.lean||0;
    this.extra=min(9,2.65+(SHIPS[b.ship]?.maxSpeed||8)*.38);
  }
  follow(track,now,delay){
    const dt=min(.077,sec(now,this.time));
    this.time=now;
    // A boat crossing the replication radius must not jump by the
    // difference between two snapshot buffer widths.
    this.delay+=cap(delay-this.delay,11*dt);
    const target=sample(track,now-this.delay);
    if(dt>0){
      const dx=target.x-this.x,dz=target.z-this.z,miss=hypot(dx,dz);
      const rate=min(5.8,this.extra/max(.001,miss));
      const slow=min(1,miss/5);
      const response=1-exp(-dt*(13.8-9.3*slow));
      const vx=target.vx+dx*rate,vz=target.vz+dz*rate;
      const ax=(vx-this.vx)*response,az=(vz-this.vz)*response;
      const limit=min(1,dt*(10+4*this.extra)/max(.00001,hypot(ax,az)));
      this.x+=(this.vx+ax*limit*.5)*dt;this.z+=(this.vz+az*limit*.5)*dt;
      this.vx+=ax*limit;this.vz+=az*limit;
      const steering=(target.yawRate||0)+cap(angle(target.heading-this.heading)*5.2,1.56);
      const dv=cap((steering-this.omega)*(1-exp(-dt*10)),6*dt);
      this.heading=angle(this.heading+(this.omega+.5*dv)*dt);
      this.omega+=dv;
      const weight=1-exp(-dt*13);
      this.pitch+=((target.pitch||0)-this.pitch)*weight;
      this.roll+=angle((target.roll||0)-this.roll)*weight;
      this.stance+=((target.stance||0)-this.stance)*weight;
      this.lean+=((target.lean||0)-this.lean)*weight;
    }
    target.x=this.x;target.z=this.z;target.heading=this.heading;
    target.pitch=this.pitch;target.roll=this.roll;
    if(target.stance!==undefined){target.stance=this.stance;target.lean=this.lean}
    return target;
  }
}
