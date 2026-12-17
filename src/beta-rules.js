import {fieldKey} from './tide.js';
import {createSim,syncSea,floatHull,SHIPS,water} from './sim.js';
import {reef,reefStep,standings,REEF,note} from './beta-reef.js';

const {sin,cos,abs,min,max,hypot,sign}=Math;
const clamp=(x,lo,hi)=>min(hi,max(lo,x));
export const course=[7,-12,15,-17,9,21,-8];
export const halfGate=8;
export const rescue=7;
export const schedule=[
  [2,1,'bird'],[5,-1,'duck'],[8,-1,'case'],[11,-1,'cat'],
  [15,1,'bird'],[18,1,'cat'],[22,1,'case'],[25,-1,'duck'],
  [29,-1,'cat'],[32,1,'case'],[35,1,'bird'],[39,-1,'duck'],[42,1,'cat']
];
export const fare={bird:'企鹅',duck:'小黄鸭',case:'行李箱',cat:'橘猫'};
export const mass={bird:1,duck:.7,case:1.9,cat:1.25};
export const onboard=g=>g.seats.filter(b=>!b.off&&b.kind!=='case').length;
export const suitcases=g=>g.seats.filter(b=>!b.off&&b.kind==='case').length;

export function trial(mode,seed,count=1,seat=0){
  const s=createSim(mode==='raft'?'panel':'speed',seed,mode==='courier'?5:mode==='raft'?3.4:3.1);
  s.tide=fieldKey(seed);
  const g={s,mode,tick:0,limit:mode==='pearls'?REEF.duration:(mode==='courier'?44:46)*60,
    said:-120,note:'',mask:0,done:false,win:false,headline:'',shake:0};
  if(mode==='courier'){
    Object.assign(g,{cargo:100,passed:0,perfect:0,stage:0,boost:0,land:0,launch:0,repower:0});
    s.speed=8;s.vz=-8;
  }else if(mode==='raft'){
    Object.assign(g,{lean:0,tilt:0,omega:0,soak:0,seats:[],arrived:0,braced:0,
      cooldown:0,lock:0,thrown:0,slipped:0,toss:0,load:0,gust:0});
    note(g,0,'我订的明明是双人间。');
  }else if(mode==='pearls'){
    g.seat=seat;g.reef=reef(seed,count);
    seaRace(g,0);
  }else throw Error('Unknown trial');
  syncSea(s,0,true);
  return g;
}

function finish(g,ok,title){g.done=true;g.win=ok;g.headline=title}
function courier(g,input){
  const s=g.s,turn=!!(input&8)-!!(input&4);
  const gas=!!(input&1)&&!(input&2);
  if(g.boost)g.boost--;
  if(g.repower)g.repower--;
  if(g.land)g.land--;
  if(g.repower&&gas&&!(g.mask&1)){
    g.boost=113;g.repower=0;
    note(g,g.tick,'落水补油  ·  加速！');
  }
  const target=gas?g.boost?28:22.8:input&2?3:10;
  s.speed+=(target-s.speed)*(gas?.027:input&2?.056:.036);
  s.throttle=gas?1:input&2?-.42:0;
  const yaw=turn*.92;
  s.yawRate=(yaw-s.heading)*3.9;
  s.heading+=s.yawRate/60;
  s.vx+=.108*(sin(s.heading)*s.speed-s.vx);
  s.vz+=.15*(-cos(s.heading)*s.speed-s.vz);
  s.x+=s.vx/60;s.z+=s.vz/60;
  if(abs(s.x)>53){s.x=sign(s.x)*53;s.vx=0}
  const k=s._next,angle=s.waveHeading;
  syncSea(s,g.tick);
  if(k!==s._next){
    // Cross the physical crest, not an arbitrary timer. Lateral slip and
    // a fast, oblique entry add energy even inside the illuminated gate.
    const hit=abs(s.x-course[g.stage])<=halfGate;
    const across=abs(sin(s.heading-angle));
    const shock=max(0,s.speed-15.8)*3.05+max(0,8-s.speed)*1.7+
      13*max(0,across-.68)+max(0,abs(s.vx)-6)*.9;
    const loss=Math.round(shock*clamp(s._height/16,.85,1.31))+(hit?0:12);
    g.cargo=max(0,g.cargo-loss);g.shake=loss/32;
    g.stage++;if(hit)g.passed++;
    g.repower=hit&&loss<=3&&!gas?62:0;
    if(g.repower)g.perfect++;
    g.land=40;g.launch=.32+min(1.7,shock/12);
    note(g,g.tick,(!hit?'漏门':loss>3?'重摔':g.repower?'稳稳入门 · 补油加速':'通过')+(loss?'   药箱 −'+loss+'%':''));
  }
  floatHull(s,SHIPS.speed);
  if(g.land)s.y+=g.launch*sin(Math.PI*g.land/40);
  if(!g.cargo)finish(g,false,'药箱震碎了');
  else if(g.stage===course.length){
    const ok=g.passed>=5;
    finish(g,ok,ok?'药品送达':'错过太多浪门');
  }else if(g.tick>=g.limit)finish(g,false,'错过救援窗口');
}

function toss(g,b,direction){
  b.off=g.tick;b.sideOut=direction;
  b.zOut=b.z;b.xOut=b.x;
}
function cargo(g,input){
  const s=g.s,turn=!!(input&8)-!!(input&4),tap=input&~g.mask;
  syncSea(s,g.tick);
  if(g.cooldown)g.cooldown--;
  if(g.lock)g.lock--;
  if(g.toss)g.toss--;
  if(tap&16&&!g.cooldown){g.lock=63;g.cooldown=198;g.braced++}
  if(tap&32&&!g.toss){
    const item=g.seats.filter(b=>!b.off&&b.kind==='case').sort((a,b)=>g.tilt*(b.x-a.x))[0];
    if(item){
      toss(g,item,item.side);g.thrown++;g.toss=44;g.omega-=item.side*.45;
      note(g,g.tick,'超重行李，改走海运。');
    }else note(g,g.tick,'贵重物品只剩我了。');
  }
  const upcoming=schedule[g.arrived];
  if(upcoming&&g.tick>=upcoming[0]*60){
    const [,side,kind]=upcoming;
    const occupied=g.seats.filter(b=>!b.off&&b.side===side);
    let slot=0;while(occupied.some(b=>b.slot===slot))slot++;
    const b={side,kind,slot,x:.50*side,z:1.03-slot%5*.43,y:.32+Math.floor(slot/5)*.45,
      born:g.tick,off:0,vx:0};
    g.seats.push(b);g.arrived++;g.omega+=side*.47*mass[kind]*(g.lock?.13:1);
    note(g,g.tick,kind==='case'?'谁带了整箱哑铃？':kind==='cat'?'猫有九条命，我只有一块板。':
      kind==='duck'?'鸭子也不会游泳？':'先生，请收好您的燕尾服。');
  }
  g.lean+=(turn-g.lean)*.074;
  // Positive torque lowers the right rail. Every object has a mass and
  // moves a little downhill, making delayed corrections harder.
  let moment=0;
  for(const b of g.seats){
    if(b.off)continue;
    b.vx+=.05*(g.tilt*(g.lock?.012:.21)-b.vx);
    b.x=clamp(b.x+b.vx/60+.01*(.5*b.side-b.x),.5*b.side-.17,.5*b.side+.17);
    moment+=mass[b.kind]*b.x;
  }
  floatHull(s,SHIPS.panel,true);
  g.load=moment;
  const hit=sin(s.t*1.52)*.078+sin(s.t*.67)*.101;
  g.gust=-s.roll*.84+hit;
  const equilibrium=(g.gust+.51*moment+.72*g.lean)*(g.lock?.19:1);
  g.omega+=(equilibrium-g.tilt)*.32-g.omega*.088;
  g.tilt+=g.omega/60;
  const load=abs(g.tilt);
  g.soak=clamp(g.soak+(load>.54?(load-.54)*.055:-.005),0,1);
  if(g.soak>=1||load>1.09){
    finish(g,false,'小板翻了');g.shake=1;
  }else if(!g.lock&&load>.67){
    const low=sign(g.tilt);
    const b=g.seats.find(b=>!b.off&&b.kind!=='case'&&b.side===low);
    if(b){
      toss(g,b,low);g.slipped++;g.lock=32;g.omega-=.65*low;g.shake=.7;
      note(g,g.tick,fare[b.kind]+'改签了下一班。');
    }
  }
  s.roll=-g.tilt;s.lean=g.lean;s.brace=g.lock?1:0;
  s.y-=g.soak*.11;
  s.stroke=(s.t*1.04)%1;s.strokeSide=Math.floor(s.t*1.04)%2?1:-1;
  if(!g.done&&g.tick>=g.limit){
    const ok=onboard(g)>=rescue;
    finish(g,ok,ok?'平安靠岸，按只收费':'还有乘客在海里');
  }
}

// The reef wire sends only game objects. Every renderer recreates the
// same waves, swell and giant arm from the common seed and attack time.
export function seaRace(g,tick){
  const s=g.s,r=g.reef,p=r.players[g.seat];
  s.x=p.x;s.z=p.z;s.vx=p.vx;s.vz=p.vz;s.heading=p.heading;
  s.speed=hypot(p.vx,p.vz);s.throttle=min(1,s.speed/15);
  s.splashes=r.splashes;
  syncSea(s,tick,true);
  const m=s.monsters[0],a=r.attack;
  m.x=-642;m.z=-1830;
  if(a){
    m.phase='slam';m.contactU=.904;
    m.progress=clamp((tick-a.start)/408,0,1);
    m.targetX=a.x;m.targetZ=a.z;m.targetY=water(s,a.x,a.z);
  }else m.phase='idle';
  g.said=p.said;g.note=p.note;
  g.tick=tick;g.shake=p.stun/22;
  if(r.done)Object.assign(g,standings(r,g.seat),{done:true});
}

export function trialStep(g,mask){
  if(g.done)return;
  g.tick++;g.shake*=.93;
  if(g.mode==='courier')courier(g,mask);
  else if(g.mode==='raft')cargo(g,mask);
  else {reefStep(g.reef,{[g.seat]:mask});seaRace(g,g.tick)}
  g.mask=mask;
  g.s.hit=min(1,g.shake);
}
