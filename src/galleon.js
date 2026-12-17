// Three independently reefed masts and a deck of six gun carriages.
// Local coordinates: bow -Z, starboard +X. Fixed step, SI units.
export const galleonHull={name:'三桅战船',length:26,beam:7,maxSpeed:11.8,thrust:2.75,yaw:.58,yawLag:.68,fragility:.78,pump:.017};
const {abs,sin,cos,min,max,round,atan2,sqrt}=Math;
const sat=(x,lo=0,hi=1)=>max(lo,min(x,hi));
const fix=x=>round(x*1e6)/1e6;
const ease=(v,goal,rate)=>fix(v+sat(goal-v,-rate/60,rate/60));
const bases=[-7.4,0,7.4],rows=[-4.7,-2.35,3.15];
const deck=fn=>Array.from({length:6},(_,i)=>fn(i%2?1:-1,rows[i>>1],i));
export function rigNew(s){
  s.throttle=1;
  return {
    masts:bases.map(z=>({z,hp:1,sail:1,tilt:0,dx:1,dz:0,off:false,set:true,area:1,sheet:0,load:0,age:0})),
    guns:deck((side,z)=>({side,z,x:side*2.25,v:0,rope:1,loose:false,out:false,spin:0,yaw:0})),
    panels:deck((side,z)=>({side,z,hp:1})),
    crew:deck((side,z)=>({side,z,x:side*1.05,fit:true,down:0,work:0})),
    list:0,able:6,wind:0,pressure:0,events:[],breaks:0,open:0,drift:0,keys:0,trim:1
  };
}

// Notices are for the cockpit and the replay. Keep only the last few to bound
// the cost of saving a snapshot, even during a long, calm practice session.
function notify(s,kind,slot,side=0){
  const rig=s.rig;
  rig.breaks++;
  rig.events.push({id:rig.breaks,tick:s.tick,kind,slot,side});
  if(rig.events.length>12)rig.events.shift();
}
function crack(s,n,load,side,foreAft){
  const m=s.rig.masts[n];
  if(!m.hp)return;
  m.hp=sat(fix(m.hp-load/s.hardness));
  if(m.hp)return;
  const x=side||-sin(s.windHeading-s.heading)||.1;
  const z=foreAft+.1*(n-1);
  const inv=1/sqrt(x*x+z*z);
  m.dx=fix(x*inv);m.dz=fix(z*inv);
  m.set=false;
  notify(s,'mast',n,Math.sign(x));
}
function hurtCable(s,n,stress,kick){
  const g=s.rig.guns[n];
  if(g.out)return;
  if(!g.loose){
    g.rope=sat(fix(g.rope-stress/s.hardness));
    if(g.rope>0)return;
    g.loose=true;
    notify(s,'rope',n,g.side);
  }
  // A broken gun tackle turns wave impulse into athwartships travel.
  g.v=fix(sat(g.v+kick,-8,8));
}

function rollGuns(s,accel){
  const rig=s.rig;
  for(let j=0;j<6;j++){
    const g=rig.guns[j],hand=rig.crew[j];
    hand.work=fix(hand.fit?sat(.34+.52*abs(s.steer)+.31*abs(s.throttle-rig.trim)+s.brace*.25):0);
    if(!hand.fit)hand.down=ease(hand.down,1,2.55);
    if(g.out)continue;
    const row=j>>1;
    // The breeching rope stretches to arrest a rolling carriage. It abrades
    // only under appreciable transverse load, especially when stretched out.
    if(!g.loose){
      const strain=abs(accel)*(.89+.11*row)*(accel*g.side<0?1.18:.75);
      const overload=max(0,strain-6.38);
      const easeOff=.99-.81*s.brace;
      if(overload>0)hurtCable(s,j,overload*overload*.00138*easeOff,accel*.17);
      if(!g.loose){
        const swing=sat(accel*.008,-.16,.16)*(1.1-g.rope*.91);
        g.x=ease(g.x,g.side*2.25+swing,.56);
        continue;
      }
    }
    const x0=g.x;
    const dv=accel*(1-.23*s.brace)/60;
    // Rolling resistance and braking by crew who still have their footing.
    const resistance=(.34+.65*s.brace+.15*abs(g.v))/60;
    g.v=fix(sat(g.v+dv,-9,9));
    g.v=fix(Math.sign(g.v)*max(0,abs(g.v)-resistance));
    g.x=fix(g.x+g.v/60);
    g.spin=fix(g.spin+(g.x-x0)/.162);
    g.yaw=fix(sat(g.yaw+.0017*g.v*(row===1?1:-1),-.43,.43));
    // A moving carriage can strike either sailor across the same gun deck.
    for(let k=2*row;k<2*row+2;k++){
      const h=rig.crew[k];
      if(!h.fit||abs(g.v)<1.38||abs(g.x-h.x)>.58||abs(x0-h.x)<abs(g.x-h.x))continue;
      h.fit=false;rig.able--;g.v=fix(g.v*.89);
      notify(s,'crew',k,h.side);
    }
    if(abs(g.x)<2.66)continue;
    const side=Math.sign(g.x),idx=row*2+(side>0?1:0),board=rig.panels[idx];
    const outSpeed=g.v*side;
    if(outSpeed<=0)continue;
    if(board.hp>0){
      // A heavy iron gun will rebound off sound oak at low speed. Lost
      // energy crushes planks. Subsequent hits can finish an existing split.
      const loss=max(0,outSpeed*outSpeed-1.15)*.059/s.hardness;
      const before=board.hp;
      board.hp=sat(fix(before-loss));
      if(loss>.11&&board.hp)notify(s,'plank',idx,side);
      if(!board.hp){
        rig.open++;
        const key=side<0?'port':'starboard';
        s.parts[key]=fix(max(0,s.parts[key]-.19/s.hardness));
        s.health=fix(max(0,s.health-.034/s.hardness));
        s.hit=max(s.hit,.44);
        notify(s,'hole',idx,side);
      }
    }
    if(!board.hp){
      g.out=true;g.v=fix(g.v*.79);
      if(!g.escaped){g.escaped=true;notify(s,'gun',j,side)}
    }else{
      g.x=side*2.659;
      g.v=fix(-g.v*.39);
    }
  }
}

export function rigMotion(s,lever,turn,wind,mask){
  const r=s.rig,edges=(mask&224)&~r.keys;r.keys=mask&224;
  const i=s.intensity,able=r.able/6;
  const crewSpeed=.24+.76*able;
  // Apparent wind at the vessel, including its own forward and lateral speed.
  const gust=1+.11*sin(s.t*.87+s._phase)+.08*sin(s.t*1.57)+.14*sat(1-s.eta/2);
  const trueWind=(4.4+23.8*i**1.48)*gust;
  const transverse=trueWind*sin(wind)+s._side,forward=trueWind*cos(wind)+s.speed;
  const angle=atan2(transverse,forward);
  const reach=abs(sin(angle));
  r.wind=fix(trueWind);r.apparent=fix(angle);
  const windSpeed=sqrt(transverse**2+forward**2);
  const sheet=-sin(angle)*(.46+.12*cos(angle));
  // Every sail has a separate order. The halyards take time to travel and
  // take longer to work as hands are lost. W/S reef the overall spread.
  r.trim=fix(sat(r.trim+lever*.49*crewSpeed/60));
  let thrust=0,heel=0,weatherHelm=0,drag=0,risk=0,area=0;
  const beam=abs(sin(angle));
  for(let n=0;n<3;n++){
    const m=r.masts[n];
    if(m.hp>0){
      if(edges&(32<<n)){
        m.set=!m.set;
        if(m.set&&r.trim<.1)r.trim=.55;
      }
      m.area=ease(m.area,m.set?r.trim:0,crewSpeed*(n===1?.74:1.03));
      m.sheet=ease(m.sheet,sheet*(1.07-.091*n),crewSpeed*.84);
      // Tall canvas has the longest lever arm. A pooped deck makes a
      // broadside gust particularly dangerous even if the keel is sound.
      const coeff=[.322,.445,.233][n],strength=[.91,1.09,.82][n];
      const exposed=m.area*m.sail;
      const q=windSpeed**2*(.24+.76*beam)*exposed;
      m.load=fix(q*strength/(307*(.75+.25*m.hp))*(1-.21*s.brace));
      risk=max(risk,m.load);
      const stress=max(0,m.load-.86);
      const tear=max(0,m.load-1.11)**1.45;
      m.sail=fix(max(.12,m.sail-tear*.109/60/s.hardness));
      // An overstressed rig can carry away without waiting for a crest.
      if(stress)crack(s,n,stress*stress*.36/60,-sin(angle),-.48*cos(angle));
      area+=coeff*m.area;
      thrust+=coeff*exposed*sat((abs(angle)-.21)/.67)*(.54+.46*reach)*sat((windSpeed-1.9)/9.5,0,1.73);
      heel+=coeff*q;
      weatherHelm+=(n-1)*coeff*q;
      m.tilt=fix(min(.083,.032*m.load+.041*(1-m.hp)));
      m.dx=Math.sign(-sin(angle))||1;m.dz=0;
    }else{
      m.load=0;
      if(!m.off){
        m.age=fix(m.age+1/60);
        // Initially the stays take the weight. Gravity accelerates the mast
        // around the splintered foot until the last stay parts at waterline.
        m.tilt=fix(min(1.87,.08+.23*m.age+1.03*m.age*m.age));
        if(m.tilt>=1.83){
          m.off=true;
          notify(s,'adrift',n,Math.sign(m.dx));
        }
        drag+=.12;
      }
    }
  }
  s.sailAngle=fix(sheet);
  s.throttle=fix(area);
  r.pressure=fix(risk);
  const lull=1-sat((abs(angle)-.18)/.73);
  // Remaining hands can row and trim in the lee of the wind. Losing a
  // sailor also removes one sixth of the sweeps' maximum force.
  const oars=(lever>0?.17+.175*lull:lever<0?-.085:0)*able*(.6+.4*lull);
  const tackle=s.parts.drive>0?.71+.29*s.parts.drive:0;
  const power=fix(sat(thrust*tackle*(.68+.32*able)+oars,-.12,1.03));
  const list=fix(sat(Math.sign(sin(angle))*heel*.00135*(1-.65*s.brace),-.66,.66));
  s._broach=fix(sat(s._broach+weatherHelm*sin(angle)*.000034,-1.9,1.9));
  const rollAccel=sat((s._rollV-(r.oldRoll||0))*60,-30,30);
  r.oldRoll=s._rollV;
  const deckForce=-9.81*sin(s.roll)-s.speed*s.yawRate+rollAccel*.19;
  rollGuns(s,deckForce);
  r.list=list;
  return {power,rudder:.68+.32*able,drag:drag+.03*r.open,list};
}

export function rigImpact(s,loss,angle,height,ratio){
  const side=sin(angle),face=cos(angle),beam=abs(side),r=s.rig;
  const slam=sat(height/24,0,2.9);
  const windage=beam*(.22+.30*s.throttle)*(1-s.brace);
  const force=sat((.47*slam+loss*1.43+.12*max(0,ratio))*(1+windage),0,2.6);
  const lateral=side||sin(s.roll)*.6;
  for(let n=0;n<3;n++){
    const m=r.masts[n];
    if(!m.hp)continue;
    const gathering=1+face*(1-n)*.31;
    const exposure=(.137+.54*beam+.285*max(0,-face))*(.34+.66*m.area);
    const jolt=(.79+.21*cos(s._phase+2.64*n+s._next))*force*gathering;
    const fatigue=(jolt*exposure*(1-.70*s.brace)+.73*loss*m.area)*[1.96,.78,1.08][n];
    m.sail=fix(max(.12,m.sail-fatigue*.24/s.hardness));
    crack(s,n,fatigue,-lateral-.14*sin(s.windHeading-s.heading),face*.66);
  }
  for(let j=0;j<6;j++){
    const g=r.guns[j];
    const strain=force*(.073+.73*beam+.18*abs(sin(s.roll)))*(1-.83*s.brace);
    const tension=.51+.22*cos(j*1.982+s._phase)+.086*(j>>1)+.25*max(0,-g.side*lateral);
    const impulse=sat((lateral*.9-.41*sin(s.roll))*force*4.62,-7.9,7.9);
    hurtCable(s,j,strain*tension,impulse);
  }
  // The cutwater spreads the force fore and aft. Parallel hits across the
  // flatter topsides expose a much larger area. The keel is still vulnerable
  // to over-speed, missed braces and sudden losses of headway.
  return fix(loss*(.84+.39*beam**2+.14*max(0,-face)+.043*r.open+.94*windage+.24*(1-s.brace)*s.throttle));
}
export function rigFlood(s){
  const r=s.rig;
  if(!r.open)return;
  let rate=0;
  for(const p of r.panels)if(!p.hp){
    // The hole admits a surge only when the water rises to the damaged rail.
    const low=sat(-p.side*sin(s.roll)*1.3+s.flood*.64+abs(s.pitch)*.45+s.hit);
    // Splintering a reinforced port leaves a smaller effective aperture.
    // A working pump can keep up with one intermittent breach, not a row.
    rate+=(.005+.048*low)*(1.37-.37*r.able/6)/s.hardness;
  }
  r.flow=fix(rate);
  s.flood=fix(sat(s.flood+rate/60));
}
