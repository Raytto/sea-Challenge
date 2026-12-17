import {timing} from './encounters.js';
import {isBoard} from './catalog.js';
import {boardPose,companionAge} from './fleet/board-pose.js';
import {swimDepth} from './ocean.js';
// All messages below are derived from live simulated events, including during review.
const names=['前桅','主桅','后桅'],sails=['前帆','主帆','后帆'];
const extra={table:'甲板桌',bench:'长沙发',seats:'座椅',arch:'雷达架',glass:'舷窗',roof:'飞桥顶棚'};
const pre={table:'甲板桌挣脱固定座',bench:'长沙发滑出甲板',seats:'座椅被甩出',arch:'雷达架折断',glass:'舷窗破裂',roof:'飞桥顶棚被掀走'};
const byId=id=>document.getElementById(id);
const text=(node,t)=>{if(node.textContent!==t)node.textContent=t};
const pct=x=>Math.round(100*x)+'%';
const sign=d=>d<0?'左':'右';
const panelCrew=s=>companionAge(s)<0?'双人':'单人';
export const depthText=s=>swimDepth(s).toFixed(1)+' m';
let winches;

const paddlePose=boardPose('panel');
const quips=['坚持住！','谁订的海景房？','船票还能退吗？','这门通向哪儿？','救生艇要排号吗？','门把手可别掉！'];
// Use the simulation clock for both banter and the interruption. A pause
// or a resumed session must not reset the lines or replay the accident.
export function roseLine(s){
  if(s.id!=='panel'||s.dead)return '';
  const age=companionAge(s);
  if(age>=0)return age<2.6?'我的老天！':age>=4.2&&age<6.6?'这下不用轮班了。':'';
  const elapsed=s.tick-240;
  return elapsed>=0&&elapsed%960<144?quips[Math.floor(elapsed/960)%quips.length]:'';
}
function roseSpeech(s,project){
  let bubble=byId('roseSpeech');
  const line=project?roseLine(s):'';
  if(!line){
    if(bubble&&!bubble.hidden){bubble.hidden=true;text(bubble,'')}
    return;
  }
  if(!bubble){
    bubble=document.createElement('div');bubble.id='roseSpeech';
    bubble.setAttribute('role','status');byId('hud').append(bubble);
  }
  // Project the animated paddler's head, not the companion or board centre.
  const h=paddlePose(s).head;
  const [x,y]=project(h.x,h.y+.213,h.z-.026);
  bubble.style.left=x.toFixed(2)+'%';bubble.style.top=y.toFixed(2)+'%';
  bubble.classList.toggle('edge-left',x<24);
  bubble.classList.toggle('edge-right',x>76);
  text(bubble,line);bubble.hidden=false;
}

function rigLabel(e,byArm=false){
  const rail=sign(e.side)+'舷';
  return ({mast:names[e.slot]+'折断',adrift:names[e.slot]+'被浪卷走',gun:'火炮落海',rope:rail+'炮绳崩断',
    crew:'水手被撞倒',hole:rail+(byArm?'被触须砸穿':'被火炮砸穿'),plank:rail+'板开裂'})[e.kind];
}
export function incidentText(s){
  const list=[];
  const age=s.id==='panel'?companionAge(s):-1;
  if(age>=0&&age<2.6)list.push('同伴脱手，单人划水');
  if(s.id==='swim'&&s.event?.braced&&s.tick-s.event.tick<90)list.push(s.event.finesse?'精准短潜':'潜过浪头');
  if(s.rig)for(const e of s.rig.events){
    if(s.tick-e.tick>152)continue;
    const msg=rigLabel(e,e.tick===s.strike?.tick);
    if(msg&&!list.includes(msg))list.push(msg);
  }
  if(s.cabin)for(const e of s.cabin.breaks){
    if(s.tick-e.tick<=136)list.push(pre[e.part]);
  }
  const a=s.strike;
  if(a&&s.tick-a.tick<113)list.push(a.kind==='scratch'?'触须轻扫':a.braced?'扛住重击':'触须重击');
  return list.slice(-2).join('\n');
}
// Pin the most recent hit to the boat's local reference frame, even when
// orbiting by hand. One short callout replaces stacked centre-screen alerts.
export function locateDamage(s,hull,project,label){
  roseSpeech(s,project);
  const badge=byId('notices');
  if(!project){text(badge,'');return}
  let x=0,y=0,z=0,tick=-1,msg='';
  const b=hull.beam,l=hull.length,e=s.event;
  if(e&&e.broken.length&&s.id!=='swim'){
    tick=e.tick;
    const k=e.broken.at(-1);
    x=k==='starboard'?b*.46:k==='port'?-b*.46:0;
    z=k==='bow'?-l*.42:x===0?l*.39:0;
    y=.2*b;msg=label(s.id,k)+'断裂';
  }
  const event=s.rig?.events.at(-1);
  if(event&&event.tick>=tick){
    tick=event.tick;msg=rigLabel(event,tick===s.strike?.tick);
    const mast=event.kind==='mast'||event.kind==='adrift';
    x=mast?0:event.side*3.1;y=mast?7:2;
    z=(mast?s.rig.masts:s.rig.guns)[event.slot]?.z||0;
  }
  const c=s.cabin?.last;
  if(c&&c.tick>=tick){
    tick=c.tick;msg=pre[c.part];
    x=c.side*1.64;
    y=({arch:4.55,roof:3.35,glass:2.21})[c.part]||1.41;
    z=({arch:2.72,roof:1.73,glass:0,table:3.8,bench:5.53,seats:2.97})[c.part]||0;
  }
  const a=s.strike;
  if(a&&a.tick>=tick){
    const strike=a.kind==='scratch'?'触须轻扫':a.braced?'扛住重击':'触须重击';
    msg=strike+(a.tick===tick&&msg?' · '+msg:'');
    x=a.localX;y=a.localY;z=a.localZ;tick=a.tick;
  }
  const lip=s.breaker;
  if(lip&&lip.tick>tick){
    tick=lip.tick;msg=s.id==='swim'?'卷浪拍中':'卷浪拍中'+label(s.id,lip.part)+(lip.broken?' · 破裂':'');
    x=lip.localX;y=lip.localY;z=lip.localZ;
  }
  const age=s.tick-tick;
  if(tick<0||age>101||!msg){text(badge,'');return}
  const [left,top]=project(x,y,z);
  const port=left<50;
  text(badge,msg);badge.classList.toggle('toward-left',port);
  badge.style.left=left.toFixed(2)+'%';badge.style.top=top.toFixed(2)+'%';
  badge.style.opacity=Math.min(1,(102-age)/24);
}

export function shipDebrief(s,detail=false){
  const c=s.cabin,r=s.rig;
  if(s.id==='swim'||isBoard(s.id)){
    const stats=s.id==='swim'?'体力 '+pct(s.health)+'　氧气 '+pct(s.balance)+'　水深 '+depthText(s):
      (s.id==='surf'?'平衡 ':panelCrew(s)+'　抓握 ')+pct(s.balance)+'　板身 '+pct(s.health);
    return detail?'<p class="debrief">'+stats+'</p>':stats;
  }
  if(!c&&!r)return '';
  let result;
  if(c){
    result='船体进水 '+pct(s.flood)+'　客舱积水 '+pct(c.water)+'　浮力 '+pct(c.reserve)+(c.recovered?'　回正 '+c.recovered+' 次':'');
    if(c.breaks.length)result+='\n'+c.breaks.map(e=>extra[e.part]).join('、')+'损毁';
  }else{
    const fallen=r.masts.filter(m=>!m.hp).length,out=r.guns.filter(g=>g.out).length;
    result='断桅 '+fallen+'/3　失炮 '+out+'/6　破口 '+r.open+' 处　水手 '+r.able+'/6';
    if(detail){
      result+='\n'+r.masts.map((m,n)=>names[n]+' '+(m.hp?pct(m.hp):'折断')).join('　');
      result+='\n松脱火炮 '+r.guns.filter(g=>g.loose&&!g.out).length+' 门　　炮绳完好 '+r.guns.filter(g=>g.rope>0).length+' 根';
    }
  }
  return detail?'<p class="debrief">'+result+'</p>':result;
}

export function assist(s,urgent){
  const c=s.cabin,r=s.rig;
  if(s.id==='swim'){
    if(s._spent&&s._braceTicks)return '自动上浮，松开恢复短潜';
    if(s.balance<.35)return s._braceTicks?'氧气不足，松开上浮':'氧气不足，留在水面换气';
  }
  if(c?.knocked){
    if(c.righting)return '正在回正，保持压舱';
    const key=document.body.dataset.source==='pad'?'A':innerWidth<780?'压舱':'空格';
    return '按住'+key+'，向'+sign(s.capsizing)+'打舵 · '+pct(c.rescue);
  }
  const arm=s.monsters?.find(m=>m.phase!=='idle'&&!m.retiring);
  if(arm){
    const until=timing[arm.phase].contact-(s.tick-arm.started);
    if(until>0 && arm.phase==='slam')return until<=51?'重击将至，立即'+(s.id==='surf'?'蹲稳':s.id==='panel'?'抓牢':s.id==='swim'?'短潜':'压舱'):'触须高举，转向避让';
    if(until>0)return '触须逼近，转向远离';
    if(arm.missed&&until>-76)return '躲过直击，留意余浪';
  }
  if(isBoard(s.id)){
    if(s.balance<.35)return s.id==='surf'?'重心不稳，松开转向并蹲低':'快脱手了，抓牢板沿';
    if(!urgent&&s.id==='surf'&&s.stance>.65&&Math.abs(s.lean)>.53)return '小幅转向，保持平衡';
    return '';
  }
  if(urgent)return '';
  if(c&&c.flow>.023)return '客舱进水，避免横浪';
  if(!r)return '';
  if(!s.parts.drive||r.masts.every(m=>!m.hp))return r.able?'帆力丧失，按前进让水手划行':'动力丧失，压舱减轻冲击';
  if(r.pressure>=.95){
    let worst=0;
    for(let n=1;n<3;n++)if(r.masts[n].load>r.masts[worst].load)worst=n;
    return names[worst]+'过载，收'+sails[worst];
  }
  if(Math.abs(r.apparent)<.36&&s.speed<s.optimal*.6)return '逆风失速，转舵借侧风';
  if(s.throttle<.05&&s.speed<s.optimal*.64)return '帆已收起，打开一面帆';
  return '';
}
export function orders(s,pad){
  const key=t=>'<kbd>'+t+'</kbd>';
  const bind=pad?['←','↑','→']:['1','2','3'];
  winches=[...document.querySelectorAll('#winches button')];
  winches.forEach((b,i)=>text(b.querySelector('kbd'),bind[i]));
  byId('deckHelp').innerHTML=key(bind[0])+'前帆　'+key(bind[1])+'主帆　'+key(bind[2])+'后帆　'+key(pad?'RT / LT':'W S')+'整体收放';
  if(!s)return;
  byId('winches').hidden=!s.rig;
  const power=s.id==='swim'?'划水 / 后退':isBoard(s.id)?'划水 / 倒划':s.id==='sail'||s.rig?'张帆 / 收帆':s.id==='kayak'?'划桨 / 倒划':'加速 / 减速';
  byId('steering').innerHTML=(pad?key('左摇杆'):key('A')+key('D'))+' 转向';
  byId('throttle').innerHTML=(pad?key('RT')+key('LT'):key('W')+key('S'))+' '+power;
  const crew=s.seatId?'　'+(pad?'X':'F')+' 标记浮木':'',sandbox=!s.seatId&&s.level;
  text(byId('guide'),pad?'右摇杆 环顾　 按下回正　 Y 视角　 Menu '+(crew?'菜单':'暂停')+(sandbox?'　 LB 换乘　 X 风浪　 RB 克苏鲁':crew):
    '拖动 环顾　 R 回正　 C 视角'+(sandbox?'　 P 暂停　 Esc 选载具　 K 克苏鲁':crew?crew+'　 Esc 菜单':'　 Esc 暂停'));
  for(const b of winches)b.disabled=false;
}
export function equipment(s){
  const r=s.rig,c=s.cabin;
  const e=byId('specific');
  if(r){
    const wind=s.windHeading-s.heading;
    byId('windNeedle').style.transform='rotate('+wind.toFixed(3)+'rad)';
    text(byId('windSide'),Math.cos(wind)>.95?'逆风':Math.cos(wind)<-.95?'顺风':sign(Math.sin(wind))+'舷风');
    text(byId('windSpeed'),r.wind.toFixed(1)+' m/s');
    for(let i=0;i<3;i++){
      const m=r.masts[i],b=winches[i];
      const label=!m.hp?'断桅':m.load>=.95?'过载':m.area<.005?'收起':pct(m.area);
      text(b.querySelector('b'),label);
      b.disabled=!m.hp;
      const pressed=String(m.set&&!!m.hp);
      if(b.getAttribute('aria-pressed')!==pressed)b.setAttribute('aria-pressed',pressed);
      b.classList.toggle('over',m.load>=.86);
      const line=b.querySelector('i');
      line.style.transform='scaleX('+Math.min(1,m.load).toFixed(3)+')';
    }
    text(e,'水手 '+r.able+'/6　炮 '+r.guns.filter(g=>!g.out).length+'/6'+(r.open?'　破口 '+r.open:''));
  }else if(c)text(e,'客舱 '+pct(c.water)+'　浮力 '+pct(c.reserve));
  else if(s.id==='surf')text(e,(s.stance>.68?'站立':s.stance>.15?'起身':'趴板')+'　平衡 '+pct(s.balance));
  else if(s.id==='panel')text(e,panelCrew(s)+'　抓握 '+pct(s.balance));
  else if(s.id==='swim')text(e,'氧气 '+pct(s.balance));
  else if(s.id==='sail')text(e,'帆面 '+pct(s.throttle)+'　'+sign(Math.sin(s.windHeading-s.heading))+'舷风');
  else text(e,'');
}
