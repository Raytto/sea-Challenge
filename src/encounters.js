// Fixed-step sea creatures. The client and score verifier both run this
// module. All distances are world metres. No camera or rendering state.
const {abs,sin,cos,min,max,sqrt,round}=Math;
const fix=x=>round(x*1e6)*1e-6;
const sat=(x,lo=0,hi=1)=>max(lo,min(hi,x));
const length=(x,z)=>sqrt(x*x+z*z);
const dt=1/60;
// The body stays offshore. Moving all reach and damage bands together keeps
// the helm's response window independent of the scale of the distant animal.
export const offshore=750;
export const lightReach=p=>fix(offshore+80+20*p);
export const heavyReach=p=>fix(offshore+41+17*p);
const exclusion=(m,hull,front=1)=>offshore+10.76*m.size+0.33*hull.beam+abs(front)*0.24*hull.length;
export const timing={
  scratch:{frames:264,lock:132,contact:186},
  slam:{frames:408,lock:162,contact:300},
};

// The leading compression moves from shoulder to tip. The cross-section
// striking the hull is sampled at the same material coordinate as the mesh.
export const armRadius=(m,u)=>0.055+0.049*m.height*(1-u)**1.16;
export function whipPoint(m,u,out) {
  const heavy=m.phase==='slam', clock=timing[m.phase];
  const q=u/m.contactU;
  const dx=(m.touch?.x??m.targetX)-m.x,dz=(m.touch?.z??m.targetZ)-m.z;
  const reach=max(1,length(dx,dz)),side=m.side;
  const t=(clock.frames*m.progress-clock.contact)/60;
  const delay=reach/332;
  const wave=t+(1-q)*delay;
  const ease=v=>{v=sat(v);return v*v*(3-2*v)};
  // The shoulder lifts first. The distal length uncoils from the sea,
  // travels upward and finally describes a transverse arc. The tail passes
  // across the bow instead of continuing in a straight line into the lens.
  const elapsed=clock.frames*m.progress/60;
  const spread=ease((elapsed-.34*q)/(clock.contact/60-.34*q))**1.66;
  const rise=ease((elapsed-.81*q)/(heavy?2.37:1.36));
  const dive=ease((wave+(heavy?1.19:.91))/(heavy?1.19:.91));
  const recoil=ease((t-.21)/(heavy?1.48:1.01));
  const bury=ease(wave/.46);
  const trailing=1-q,belly=sin(3.14159265*q),near=ease((q-.1)/.9);
  const sweep=rise*(1-dive);
  const curled=(Math.sqrt(1.04)-Math.sqrt(trailing*trailing+.04))/(Math.sqrt(1.04)-.2);
  const reachRatio=curled*(.19+.81*spread-.39*recoil)-.049*sweep*q;
  const lateral=m.height*(.31*trailing+.214*belly)+q*(m.height*.31*(1-spread)+
    (heavy?82:72)*sweep-66*recoil);
  const across=side*lateral;
  out.x=m.x+dx*reachRatio-dz*across/reach;
  out.z=m.z+dz*reachRatio+dx*across/reach;
  out.y=(1-near)*m.height*.127+near*((m.touch?.y??m.targetY)-88*(1-rise)-62*bury)
    +79*belly*belly*rise*(1-recoil)+sweep*((heavy?210:158)*near+32*belly);
  return out;
}

function sample(s,serial,salt) {
  let k=(s.seed^Math.imul(serial,0x51d7348d)^Math.imul(salt,0x2c1b3c6d))>>>0;
  k=Math.imul(k^(k>>>16),0x7feb352d);
  k=Math.imul(k^(k>>>15),0x846ca68b);
  return ((k^(k>>>16))>>>0)/4294967296;
}

function spawn(s,hull,role,reset=false) {
  const id=++s._monsterSequence, skill=s.monsterLevel;
  const distant=role==='shade', active=role==='first'||role==='second';
  const side=sample(s,id,1)<0.5?-1:1;
  const size=fix(0.85+sample(s,id,2)*0.30);
  const height=fix(distant ? 1440+520*(size-1) : 695+310*(size-1));
  const intensity=skill/10;
  const range=lightReach(intensity);
  let radius, bearing;
  if (distant) {
    radius=s.level>0 ? 2200-145*skill : 1790+315*sample(s,id,7);
    bearing=s.heading-(s.rig?.33:.20)+side*(.16+.14*sample(s,id,3));
  } else if (role==='watch') {
    radius=offshore+max(276,22*abs(s.speed)+108);
    bearing=s.heading+side*0.34;
  } else if (role==='second') {
    const first=s.monsters.find(m=>m._role==='first'&&!m.retiring);
    bearing=(first ? Math.atan2(first.x-s.x,s.z-first.z) : s.heading)
      +side*(0.84+0.32*sample(s,id,4));
    radius=range+58+sample(s,id,5)*40;
  } else {
    // New encounters are placed ahead, off the bow. A straight course can
    // reach them, while either side is open for a change of course.
    // Fast planing hulls need room between the glancing tip and the
    // current in order to trigger (or evade) a second, heavier strike.
    radius=s.level>0 ? offshore+[0,0,0,0,247,196,154,123,99,76,57][skill]+max(0,hull.maxSpeed-17)*3.5
      : hull.maxSpeed<5 ? range-5
      // A shortened rig may gain just a few metres between two crests.
      : s.rig ? range+1+1.5*max(0,s.speed)
      : range+7+max(0.50*hull.maxSpeed,s.speed)*(6.6-1.55*intensity);
    const offset=s.level>0 ? 0.085+sample(s,id,4)*0.085 :
      (11+21*sample(s,id,4))/(radius-offshore);
    bearing=s.heading+side*offset;
  }
  const x=fix(s.x+radius*sin(bearing)), z=fix(s.z-radius*cos(bearing));
  const m={
    id,x,z,size,height,contactU:1,radius:0,width:fix(height*1.39),
    distant,aggressive:active,alpha:reset?1:0,retiring:false,
    phase:'idle',progress:0,side,targetX:s.x,targetY:s.y,targetZ:s.z,
    distance:fix(radius),range,slamRange:heavyReach(intensity),
    alerted:false,angered:false,locked:false,hit:false,missed:false,
    chasing:false,contact:false,current:0,started:0,
    _role:role,_born:s.tick,_ready:s.tick+(reset?42:115),_retire:radius,
    _closing:0,_travel:0,_tag:0,_tagDistance:0,
    _aimX:s.x,_aimZ:s.z,
  };
  s.monsters.push(m);
  return m;
}

// A permanent silhouette precedes the first breach. The motionless creature
// surfacing at 60 s is out of reach; the first attack opportunity is at 90 s.
function populate(s,hull,reset=false) {
  const trial=!s.level, t=s.t;
  if (trial) s.monsterLevel=t<60 ? 2 : t<90 ? 3 : fix(4+6*sat((t-90)/210));
  const lvl=s.monsterLevel;
  const shade=trial ? (t<90 || (t>=149&&t<235) || t>=300) : lvl>0 && lvl<=3;
  const watch=trial && ((t>=60&&t<90)||(t>=235&&t<300));
  const first=trial ? t>=90 : lvl>=4;
  const second=trial && t>=300;
  let hasShade=false,hasWatch=false,hasFirst=false,hasSecond=false;
  for (const m of s.monsters) {
    switch (m._role) {
      case 'shade': hasShade=true; if(!shade)m.retiring=true; break;
      case 'watch': hasWatch=true; if(!watch)m.retiring=true; break;
      case 'first': hasFirst=true; if(!first)m.retiring=true; break;
      case 'second': hasSecond=true; if(!second)m.retiring=true; break;
    }
  }
  if (shade&&!hasShade) spawn(s,hull,'shade',reset);
  if (watch&&!hasWatch) spawn(s,hull,'watch',reset);
  if (first&&!hasFirst&&s.tick>=s._nextMonster) spawn(s,hull,'first',reset);
  if (second&&!hasSecond&&s.tick>=s._nextSecond) spawn(s,hull,'second',reset);
}

export function initEncounters(s,hull) {
  s.monsters=[];
  s.monsterLevel=s.level>0 ? 3 : 2;
  s.strike=null;
  s.strikes=[];
  s.splashes=[];
  s._monsterSequence=s._nextMonster=s._nextSecond=0;
  populate(s,hull,true);
}

// A change in the sandbox redeploys the animals, never the boat. In
// particular it cannot cancel damage already recorded by a previous blow.
export function resetEncounters(s,hull,level) {
  if (!s.level||s.dead||!Number.isFinite(level)) return s.monsterLevel;
  const n=sat(round(level),0,10);
  if (n!==s.monsterLevel) {
    s.monsterLevel=n;
    s.monsters.length=0;
    s._nextMonster=s._nextSecond=0;
    populate(s,hull,true);
  }
  return s.monsterLevel;
}

function retire(s,m) {
  if (m.retiring) return;
  m.retiring=true;
  m.aggressive=m.alerted=m.chasing=false;
  if (m._role==='first') s._nextMonster=s.tick+round(420-29*s.monsterLevel);
  if (m._role==='second') s._nextSecond=s.tick+360;
}

function locate(s,hull,m) {
  const dx=m.x-s.x,dz=m.z-s.z;
  let d=length(dx,dz);
  const previous=m.distance;
  const inv=1/max(d,0.0001);
  const ux=dx*inv,uz=dz*inv;
  const fore=ux*sin(s.heading)-uz*cos(s.heading);
  const side=ux*cos(s.heading)+uz*sin(s.heading);
  const power=s.monsterLevel*0.1;
  m.chasing=false;
  m.contact=false;
  if (m.aggressive && !m.retiring) {
    m.range=lightReach(power);
    m.slamRange=heavyReach(power);
    const crawl=s.level ? (s.monsterLevel===10?0.28:0) :
      s.t<=180 ? 0 : 0.12+0.19*sat((s.t-180)/120);
    const clear=exclusion(m,hull,fore);
    if (crawl>0 && m.phase==='idle' && d>clear+2) {
      m.x=fix(m.x-ux*dt*crawl);
      m.z=fix(m.z-uz*dt*crawl);
      d-=dt*crawl;
      m.chasing=true;
    }
    // An outward surge builds up well before the body. It opposes radial
    // travel, allowing a skipper to slip sideways out of the current.
    m.current=fix(sat(1-(d-clear)/16)**2);
    if (m.current>0) {
      const drift=dt*m.current*(1.05+max(0,s.speed*fore)*0.83);
      s.x=fix(s.x-ux*drift);
      s.z=fix(s.z-uz*drift);
      d+=drift;
    }
    if (d<clear) {
      const sign=Math.sign(side)||m.side;
      s.x=fix(m.x-(d<0.001?1:ux)*clear);
      s.z=fix(m.z-uz*clear);
      if (s.speed*fore>0) s.speed=fix(s.speed*0.91);
      s._broach=fix(sat(s._broach-sign*0.006,-1.5,1.5));
      m.contact=true;
      d=clear;
    }
    // A pursuit must not count as the skipper sailing closer. The actual
    // closing distance and the signed through-water component must agree.
    const approach=min((previous-d)*60-crawl,fore*s.speed);
    m._closing=fix(0.91*m._closing+0.09*sat(approach,-28,28));
    if (m.angered) {
      m._travel=fix(max(0,m._travel+dt*approach));
      if (d>m.range+14 || d>m._tagDistance+11 || s.tick>m._tag+2450) {
        m.angered=false;
        m._travel=0;
      }
    }
    m.alerted=d<=m.range+13 || m.phase!=='idle';
    if (!s.level && m.phase==='idle' && (d>max(offshore+306,m._retire+95) ||
        (fore< -0.33 && d>m.range+42 && s.tick-m._born>180))) retire(s,m);
  } else if (!s.level && !m.retiring && (d<(m.distant ? 945 : offshore+140) || d>2760 || (fore< -0.18 && d>offshore+250))) {
    retire(s,m);
  }
  m.distance=fix(d);
}

export function moveEncounters(s,hull) {
  populate(s,hull);
  let active=null;
  for (let i=s.monsters.length-1;i>=0;i--) {
    const m=s.monsters[i];
    if (m.retiring) {
      m.distance=fix(length(m.x-s.x,m.z-s.z));
      m.alpha=max(0,fix(m.alpha-1/78));
      if (!m.alpha) s.monsters.splice(i,1);
      continue;
    }
    m.alpha=min(1,fix(m.alpha+(m._role==='watch'?1/490:1/94)));
    locate(s,hull,m);
    if (!m.aggressive) continue;
    if (active) {
      const dot=(active.x-s.x)*(m.x-s.x)+(active.z-s.z)*(m.z-s.z);
      // Both hunters stay within the same broad sector. If the ship goes
      // between them, the farther animal yields, leaving an escape lane.
      if (dot< -0.38*active.distance*m.distance || length(active.x-m.x,active.z-m.z)<62) {
        const other=m.phase!=='idle' ? active : active.phase!=='idle' ? m :
          m.distance>active.distance ? m : active;
        retire(s,other);
      }
    }
    active=m;
  }
}

function begin(s,m,kind) {
  m.phase=kind;
  m.started=s.tick;
  m.progress=0;
  m.hit=m.missed=m.locked=false;
  m.touch=null;
  m.side=Math.sign((m.x-s.x)*cos(s.heading)+(m.z-s.z)*sin(s.heading))||m.side;
}

// The mesh, both game modes and the splash energy use one cross-section.
export function armSection(m,aimRange) {
  const depth=sat((m.slamRange-aimRange)/(m.slamRange-offshore-15));
  m.contactU=fix(m.phase==='slam' ? .901-.183*depth : .981-.012*depth);
  m.radius=fix(armRadius(m,m.contactU));
}
export const armPower=m=>fix(sat((m.radius-.22)/6.6));

function aim(s,hull,m,frame,action) {
  if (!m.locked) {
    let lead=(action.contact-frame)/60;
    // Predict the sideways drift when a fast boat reaches the outward
    // current. Only the remaining tangential velocity carries it along.
    const x=m.x-s.x,z=m.z-s.z;
    const v2=s.vx*s.vx+s.vz*s.vz, toward=x*s.vx+z*s.vz;
    const body=exclusion(m,hull);
    const discriminant=toward*toward-v2*(x*x+z*z-body*body);
    let slide=0;
    if (toward>0 && v2>0.01 && discriminant>0) {
      const stop=sat((toward-sqrt(discriminant))/v2,0,lead);
      slide=(lead-stop)*0.52;
      lead=stop;
    }
    const radial=toward/max(1,x*x+z*z);
    m._aimX=fix(s.x+s.vx*lead+(s.vx-radial*x)*slide);
    m._aimZ=fix(s.z+s.vz*lead+(s.vz-radial*z)*slide);
    m.targetX=m._aimX;
    m.targetZ=m._aimZ;
    armSection(m,length(m._aimX-m.x,m._aimZ-m.z));
    if (frame>=action.lock) m.locked=true;
  }
  // Waves can move the entire boat vertically while the arm is in the air.
  // The horizontal aim is fixed, and a change of course can beat the blow.
  m.targetY=fix(s.y+0.29*hull.beam);
}

function checkHit(s,hull,m) {
  const dx=m._aimX-s.x, dz=m._aimZ-s.z;
  const across=abs(dx*cos(s.heading)+dz*sin(s.heading));
  const along=abs(dx*sin(s.heading)-dz*cos(s.heading));
  const slam=m.phase==='slam';
  const radius=slam ? .93+.48*m.radius+.18*hull.beam : 2.6+m.radius+.44*hull.beam;
  const clearance=length(max(0,across-hull.beam*0.44),max(0,along-hull.length*0.32));
  return clearance<radius && m.distance<(slam?m.slamRange:m.range)+hull.length*0.42+4;
}

// Transform the impact mark from boat space to world space in the same YXZ
// convention as the display. Keeping both coordinates allows replaying a cut
// on a moving section while the spray remains at the original world point.
function worldMark(s,hit) {
  const lx=hit.localX,ly=hit.localY,lz=hit.localZ;
  const x=lx*cos(s.roll)-ly*sin(s.roll);
  const y=lx*sin(s.roll)+ly*cos(s.roll);
  const z=y*sin(s.pitch)+lz*cos(s.pitch);
  hit.x=fix(s.x+x*cos(s.heading)-z*sin(s.heading));
  hit.y=fix(s.y+y*cos(s.pitch)-lz*sin(s.pitch));
  hit.z=fix(s.z+x*sin(s.heading)+z*cos(s.heading));
}

function chip(s,hit,part,loss) {
  const before=s.parts[part];
  if (before>0) {
    s.parts[part]=max(0,fix(before-loss/s.hardness));
    if (s.parts[part]===0) hit.broken.push(part);
  }
}

function rigNotice(s,kind,slot,side) {
  const r=s.rig;
  r.events.push({id:++r.breaks,tick:s.tick,kind,slot,side});
  if (r.events.length>12) r.events.shift();
}

function strikeRig(s,hit,front,apply) {
  const r=s.rig,side=hit.side,force=hit.force;
  const heavy=hit.kind==='slam';
  if (heavy) {
    // The overhead blow attacks the nearest standing mast, if any. A
    // severed mast falls through the regular rigging and breakaway model.
    const station=front>0.40?0:front< -0.40?2:1;
    const index=[station,1,0,2].find(j=>r.masts[j].hp>0);
    if (index!==undefined) {
      const mast=r.masts[index];
      hit.rigIndex=index;
      hit.localX=0;
      hit.localZ=mast.z;
      hit.localY=fix(3.6+force*2.5);
      if (!apply) return;
      mast.hp=max(0,fix(mast.hp-force*1.78/s.hardness));
      mast.sail=fix(max(0.12,mast.sail-force*0.53/s.hardness));
      if (!mast.hp) {
        mast.set=false;
        const norm=1/length(1,front);
        mast.dx=fix(-side*norm);mast.dz=fix(front*norm);
        rigNotice(s,'mast',index,-side);
      }
      chip(s,hit,'drive',force*0.34);
      return;
    }
  }
  // A skimming arm gouges an actual gun-deck panel rather than choosing a
  // random mast. A hole subsequently admits water via the normal hull pump.
  const row=front>0.46?0:front< -0.27?2:1;
  const index=row*2+(side>0?1:0);
  const panel=r.panels[index];
  hit.panelIndex=index;
  hit.localX=side*3.28;
  hit.localY=1.71;
  hit.localZ=panel.z;
  if (!apply) return;
  if (panel.hp>0) {
    panel.hp=max(0,fix(panel.hp-force*(heavy?1.49:1.40)/s.hardness));
    if (!panel.hp) r.open++;
    rigNotice(s,panel.hp?'plank':'hole',index,side);
  }
  const gun=r.guns[index];
  if (!gun.loose && !gun.out) {
    gun.rope=max(0,fix(gun.rope-force*0.90/s.hardness));
    if (!gun.rope) {
      gun.loose=true;
      gun.v=fix(-side*force*3.6);
      rigNotice(s,'rope',index,side);
    }
  }
}

function strikeCabin(s,hit,front,apply) {
  const c=s.cabin,force=hit.force;
  const heavy=hit.kind==='slam';
  const part=heavy ? (c.arch?'arch':c.roof?'roof':'seats') :
    (front< -0.42 && c.bench?'bench':'glass');
  hit.cabinPart=part;
  if (part==='glass') {
    hit.localX=fix(hit.side*1.79);hit.localY=2.03;hit.localZ=fix(0.51-front*0.354);
  } else if (part==='bench') {
    hit.localX=hit.side;hit.localY=1.46;hit.localZ=5.53;
  } else {
    hit.localX=fix(hit.side*1.21);
    hit.localY=part==='arch'?4.51:3.04;
    hit.localZ=part==='arch'?2.72:1.73;
  }
  if (!apply) return;
  c.side=hit.side;
  c._shock=fix(c._shock+force*(heavy?1.23:0.58));
  if (c[part]) {
    c[part]=max(0,fix(c[part]-force*(heavy?1.64:1.35)/s.hardness));
    if (!c[part]) {
      c.last={tick:s.tick,part,side:hit.side};
      c.breaks.push(c.last);
      if (part==='glass') c.glassSide=hit.side;
    }
  }
}

function mark(s,hull,m,apply) {
  const dx=m.x-s.x, dz=m.z-s.z;
  const front=sat((dx*sin(s.heading)-dz*cos(s.heading))/max(m.distance,0.1),-1,1);
  const side=Math.sign(dx*cos(s.heading)+dz*sin(s.heading))||m.side;
  const rail=side>0?'starboard':'port';
  const heavy=m.phase==='slam';
  const close=sat((m.radius-2.15)/5.05);
  const force=fix((heavy ? 0.62+0.38*close : 0.089+0.061*m.radius)*(1-s.brace*(heavy?0.81:0.64)));
  const part=front>0.68?'bow':front< -0.69?'stern':rail;
  const loss=fix((heavy ? (0.32+1.04*close*close)*force : 0.245*force)*hull.fragility/s.hardness);
  const hit={tick:s.tick,monsterId:m.id,kind:m.phase,side,force,loss,part,radius:m.radius,contactU:m.contactU,
    braced:s.brace>0.55,broken:[],rigIndex:-1,panelIndex:-1,cabinPart:'',
    localX:fix(side*hull.beam*(part===rail?0.46:0.27)),
    localY:fix(hull.beam*(heavy?0.34:0.18)),localZ:fix(-front*hull.length*0.41)};
  if (s.rig) strikeRig(s,hit,front,apply);
  if (s.cabin) strikeCabin(s,hit,front,apply);
  worldMark(s,hit);
  if (!apply) return hit;
  chip(s,hit,part,force*(heavy?1.68:1.08));
  if (part!==rail) chip(s,hit,rail,force*0.47);
  if (part==='stern') {
    chip(s,hit,'rudder',force*0.81);
    if (!s.rig) chip(s,hit,'drive',force*1.10);
  }
  s.strike=hit;
  s.strikes.push(hit);
  if (s.strikes.length>8) s.strikes.shift();
  m.targetX=hit.x;
  m.targetY=hit.y;
  m.targetZ=hit.z;
  m.hit=true;
  m.angered=!heavy;
  m._tag=s.tick;
  m._tagDistance=m.distance;
  m._travel=0;
  s.health=max(0,fix(s.health-loss));
  s.flood=sat(fix(s.flood+loss*(heavy?0.48:0.25)));
  s.speed=fix(s.speed*(1-0.39*force));
  s._broach=fix(sat(s._broach-side*force*0.72,-1.72,1.72));
  if (!s.cabin?.knocked) s._rollV=fix(s._rollV-side*force*(heavy?7.5:2.8));
  s.hit=max(s.hit,force);
}

// For a public strike the locked point, not the offshore body, selects the
// local hull station. mark() can adjust the private cut but never the shared
// point, arm phase or pulse on behalf of one victim.
export function publicStrike(s,hull,m) {
  const local={...m,x:m.targetX,z:m.targetZ,distance:hull.length*.5};
  mark(s,hull,local,true);
  s.strike.attackId=m.attackId;
  return s.strike;
}

// Reuse the deck and saloon load paths. Their damage is local to the
// fittings; the contact solver charges the keel exactly once.
export function deckImpact(s,side,front,force) {
  const hit={side,force,kind:'collision'};
  if (s.rig) strikeRig(s,hit,front,true);
  if (s.cabin) strikeCabin(s,hit,front,true);
}

function swing(s,hull,m,water) {
  const action=timing[m.phase],frame=s.tick-m.started;
  if (frame>=action.frames) {
    const slammed=m.phase==='slam';
    m.phase='idle';
    m.progress=0;
    m.locked=false;
    m._ready=s.tick+(slammed?510:m.hit?6:290);
    return;
  }
  m.progress=frame/action.frames;
  if (frame<=action.contact) aim(s,hull,m,frame,action);
  const remaining=action.contact-frame;
  if (remaining>0 && remaining<=16) {
    // Smooth the final approach to a mast/gunport. This is visual only:
    // the locked intercept used for collision and dodging never follows it.
    const k=(1-remaining/16)**2;
    const spot=checkHit(s,hull,m)?mark(s,hull,m,false):
      {x:m._aimX,z:m._aimZ,y:water(s,m._aimX,m._aimZ)};
    m.touch={x:fix(m._aimX+k*(spot.x-m._aimX)),z:fix(m._aimZ+k*(spot.z-m._aimZ)),
      y:fix(m.targetY+k*(spot.y-m.targetY))};
  }
  if (frame===action.contact) {
    m.touch=null;
    if (checkHit(s,hull,m)) mark(s,hull,m,true);
    else {
      m.missed=true;
      m.targetY=fix(water(s,m._aimX,m._aimZ));
    }
    // Even a dodged arm strikes water. Its momentum, not hull damage or
    // the skipper's brace, determines how far the resulting waves travel.
    const load=armPower(m);
    const pulse={tick:s.tick,x:m.hit?m.targetX:m._aimX,z:m.hit?m.targetZ:m._aimZ,
      kind:m.phase,power:load,radius:m.radius,hit:m.hit};
    s.splashes.push(pulse);
    if (s.splashes.length>3) s.splashes.shift();
    if (m.phase==='slam') m.angered=false;
  }
}

export function resolveEncounters(s,hull,water) {
  // There is never more than one live telegraph, even in a two-body sea.
  // A heavy attack is gated by an actual light hit from this same monster,
  // and by additional forward travel toward it after the hit.
  let attacking,eligible;
  for (const m of s.monsters) {
    if (m.retiring||!m.aggressive) continue;
    if (m.phase!=='idle') {attacking=m;break;}
    if (s.tick<m._ready || m.alpha<0.8 || m.distance>m.range) continue;
    if (m.angered && (m.distance>m.slamRange || m._closing<0.24 ||
        m._travel<max(0.85,hull.maxSpeed*0.15) || m._tagDistance-m.distance<0.65)) continue;
    if (!eligible || m.distance<eligible.distance) eligible=m;
  }
  if (attacking) swing(s,hull,attacking,water);
  else if (eligible) {
    begin(s,eligible,eligible.angered?'slam':'scratch');
    swing(s,hull,eligible,water);
  }
}
