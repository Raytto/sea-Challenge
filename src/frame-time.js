// Presentation is sampled between 60 Hz steps, never written to a replay.
// Treat a compositor stall as a gap rather than paying it back in one frame.
// Adapt to a sustained low frame rate; high-refresh displays normally draw
// every interval unchanged. Room authority has a separate monotonic clock.
export class FrameBudget {
  period=1/60;
  step(elapsed){
    const limit=Math.max(.05,Math.min(.12,this.period*2.1));
    this.period+=.09*(Math.min(elapsed,.1)-this.period);
    return Math.min(elapsed,limit);
  }
}

export function renderFraction(s,dt,draw,actors){
  if(s.dead||dt<=0)return draw();
  const {x,y,z,pitch,roll,heading,t,_clock,_scroll,monsters}=s;
  try{
    s._clock=_clock+dt;s._scroll=_scroll-dt*s._celerity;
    s.t=t+dt;
    s.x=x+dt*s.vx;s.z=z+dt*s.vz;s.y=y+dt*(s._rise+s._heaveV);
    s.heading=heading+dt*s.yawRate;
    s.pitch=pitch+dt*s._pitchV;s.roll=roll+dt*s._rollV;
    if(actors&&monsters.length)actors(s,s.tick+dt*60);
    return draw();
  }finally{
    s.x=x;s.y=y;s.z=z;s.pitch=pitch;s.roll=roll;s.heading=heading;
    s.t=t;s._clock=_clock;s._scroll=_scroll;if(actors)s.monsters=monsters;
  }
}
