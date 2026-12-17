import {SHIPS} from './sim.js';
import {playable,isBoard,isRider} from './catalog.js';
import {equipment,orders,locateDamage,shipDebrief,assist,depthText} from './instruments.js';
export const el=id=>document.getElementById(id),set=(id,t)=>{const e=el(id);if(e.textContent!==t)e.textContent=t};
export const ships=playable,knots=1.943844;
export function visible(id,show=true){el(id).hidden=!show}
export function icon(name){return '<i data-icon="'+name+'"><svg aria-hidden="true"><use href="#'+name+'"></use></svg></i>'}
export function time(ticks){
  const hundredths=Math.floor(ticks*100/60),two=n=>String(n).padStart(2,'0');
  const hours=Math.floor(hundredths/360000);
  return (hours?two(hours)+':':'')+two(Math.floor(hundredths/6000)%60)+':'+two(Math.floor(hundredths/100)%60)+'.'+two(hundredths%100);
}
export const seas=['微澜','轻浪','中浪','涌浪','大浪','狂浪','怒涛','风暴','滔天','深渊巨浪'];
const paths={
  panel:'M6 20H50L56 17 58 21 66 20 60 26 48 28H15ZM15 19 21 14 38 13 46 17 42 20M39 14a4 4 0 1 1 7 0M33 15l-6 4M58 16q8 0 9 6m-2-7a3.5 3.5 0 1 1 6 0M2 29q5-3 10 0t10 0m37-1q4-3 8 0t10 0',
  surf:'M8 26Q33 30 71 22 62 32 20 31ZM29 26 40 18 50 25M40 18 46 10M26 15l20-5 16 4M46 5a3 3 0 1 1 6 0 3 3 0 1 1-6 0M5 18q4-8 12-3M8 21l7-2',
  swim:'M5 19 17 15 28 18 41 13 32 6 22 10 20 7 33 2 49 13 57 19 73 16M51 11a4.8 4.8 0 1 1 9.6 0 4.8 4.8 0 1 1-9.6 0M53 9l8 1M3 23q6 4 12 0t12 0 12 0 12 0 12 0 12 0M10 29q6-4 12 0t12 0 12 0 12 0 12 0',
  galleon:'M5 22Q28 27 72 22L63 30H19ZM19 23V6M37 23V1M54 23V6M12 9H26L28 18H11ZM29 5H44L46 17H30ZM48 10H61L64 18H48ZM62 24L76 15M37 2H45L37 4',
  kayak:'M3 21Q36 28 75 19Q68 31 44 30H26Q10 29 3 21M35 23 37 14l5 2 4 6M29 14 49 26M26 11l4 3M48 25l4 3M41 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  rib:'M7 19h49l11-4 7 2-4 7-14 5H15Z M26 19l1-7h12l5 7M10 21l-1-9H4v11l7 4M31 11V6M18 23h29',
  speed:'M6 17l28 1 42-5-12 11-20 4H15Z M21 17l4-8h14l11 7M30 10l2 7M7 22h43M15 28l-8-3',
  sail:'M8 24h62L54 30H18ZM38 22V2L17 21ZM43 7l1 14h18ZM13 22 38 2',
  yacht:'M6 19l66-3-11 11-36 3-15-3ZM14 18l6-6 31-1 9 5M23 11l3-6h12l7 6M22 22h6m5 0h6m5 0h6M32 5V2'
};
export const descriptions={
  panel:['高','一人趴板划水，一人抓住前沿蹬水。急转或重击会甩掉同伴，只能独自划水。板头迎浪，浪到前按住抓牢。'],
  surf:['极高','趴板划水，正迎浪会自动起身冲浪。站起来后小幅转向，浪太陡就压低重心。平衡耗尽会摔下板。'],
  swim:['极高','迎浪前 0.3–0.8 秒按住空格或手柄 A 短潜，最深 1.6 米。满槽可潜 1.67 秒，耗尽自动上浮，松开恢复。'],
  galleon:['偏低','侧风下满帆会压弯桅杆。风压转橙就收那面帆，迎浪前压舱，避免铁炮挣脱绳索、撞穿船舷。'],
  kayak:['极高','点按前进，划完一桨后靠惯性滑行。单按左或右能原地划转，横着挨浪最容易翻。'],
  rib:['高','轻巧灵敏，适合临近浪头修正方向。留意两侧浮筒，单侧破损会让船体倾斜。'],
  speed:['中高','加速快，高速转向会侧滑。提前松油门，保持在橙色航速区间，别全速冲上浪尖。'],
  sail:['中','按住前进张帆，减速收帆。正顶风时会失速，先斜航借风，再转向浪头。桅杆折断会失去动力。'],
  yacht:['较低','船大惯性强，提早转舵。翻到一侧时，按住压舱并向高舷打舵，趁舱内未灌满水争取回正。']
};
const short=['三桅战船','私人游艇','独木筏','快艇','ROSE 版','冲浪板','自由泳'];
export function boatTabs(target,selected,click){
  const box=el(target);
  box.replaceChildren(...ships.map((id,n)=>{
    const b=document.createElement('button');b.dataset.ship=id;b.title=SHIPS[id].name;b.setAttribute('aria-pressed',selected===id);
    b.innerHTML='<svg aria-hidden="true" viewBox="0 0 80 34"><path d="'+paths[id]+'"/></svg>'+short[n];
    b.onclick=()=>{highlight(target,id);click(id)};return b;
  }));
}
export function highlight(target,id){
  for(const b of el(target).children)b.setAttribute('aria-pressed',b.dataset.ship===id);
}
const labels={bow:'船首',port:'左舷',starboard:'右舷',stern:'船尾',rudder:'舵',drive:'发动机'};
const boardLabels={bow:'板头',port:'左缘',starboard:'右缘',stern:'板尾',rudder:'尾翼',drive:'划水区'};
export function label(id,key){
  if(id==='swim')return '泳者';
  if(isBoard(id))return id==='panel'&&key==='rudder'?'抓手':boardLabels[key];
  return key==='drive'?(id==='kayak'?'船桨':id==='sail'?'桅杆':id==='galleon'?'索具':'发动机'):labels[key];
}
const notes={perfect:'完美穿浪',good:'稳住船首',stern:'船尾吃浪',beam:'横浪冲击',fast:'撞浪过快',slow:'航速过低',glancing:'斜向撞浪'};
const warnings={
  perfect:'这次正面过浪很稳。离开浪顶后，松开压舱，给下一列浪留足余量。',
  good:'过浪后注意下一次来浪方向，早点转舵。船体进水会让转向越来越慢。',
  stern:'浪从船尾追上来，容易打坏动力。下一次提前掉头，尽量用船首迎浪。',
  beam:'侧舷正对浪头时最容易倾覆。让橙色三角移进中间的蓝色区域。',
  fast:'全速冲上浪尖会损伤船首。提前松油门，让速度落回橙色区间。',
  slow:'速度不够，船容易被推回浪谷。更早加速，等浪头逼近再压舱。',
  glancing:'入浪时还有偏角。把上方橙色三角对准中线，倒数最后一秒再压舱。'
};
export function lesson(s){
  const e=s.event;
  if(s.id==='swim')return s.balance<.28?'氧气不足时先留在水面换气。浪过就松开短潜，别等到自动上浮。':
    '保持划水，正对浪头，提前 0.3–0.8 秒短潜。浪过立刻松开，浮出水面换气。';
  if(s.id==='panel'&&s.lostAt>=0)return '同伴脱手后只能单人划水，速度会变慢。提早转向，减小急转和撞浪的冲击。';
  if(isBoard(s.id))return descriptions[s.id][1];
  if(s.strike&&s.tick-s.strike.tick<145)return '触须轻扫后要转向远离。若看到触须在高空折起，立刻改变航向，在它落下前压舱。';
  if(s.rig?.open)return '松脱的火炮撞穿舷板。提前收高压帆、转向迎浪，临近浪峰压舱，能减轻炮绳承受的拉力。';
  if(s.cabin&&s.cabin.water>.2)return '破窗让海水灌进船舱。侧翻时按住压舱，向高舷打舵，赶在剩余浮力耗尽前回正。';
  if(!e)return descriptions[s.id][1];
  if(s.parts.drive<=0&&['good','perfect','slow'].includes(e.quality))return label(s.id,'drive')+'已经损毁。避开横浪和船尾受冲，尽早保护动力部件。';
  return warnings[e.quality]||descriptions[s.id][1];
}
const clamp=(x,l=0,h=1)=>Math.max(l,Math.min(h,x));
const color=p=>p<.02?'#ff654d':p<.36?'#ff9563':p<.72?'#f4cb81':'#9ce4e7';
const pc=n=>Math.round(100*n)+'%';
function scale(id,p){el(id).style.transform='scaleX('+clamp(p)+')'}
let shown=-1;
export function conditionReport(s){
  if(s.id==='swim'){
    const stats=[['体力',pc(s.health),s.health],['氧气',pc(s.balance),s.balance],['水深',depthText(s),1],['短潜余量',pc(s.energy),s.energy]];
    return '<div class="parts">'+stats.map(([k,v,n])=>'<div><span>'+k+'</span><b style="color:'+color(n)+'">'+v+'</b></div>').join('')+
      '</div><p class="warn">'+descriptions.swim[1]+'</p>';
  }
  const entries=Object.entries(s.parts).map(([k,v])=>{
    const name=label(s.id,k),value=v<=0?'断裂':Math.max(1,Math.round(100*v))+'%';
    return '<div><span>'+name+'</span><b style="color:'+color(v)+'">'+value+'</b></div>';
  });
  let effect=s.parts.drive<=0?(s.rig?'索具已断，剩余水手按前进可划行。':'动力中断，只能靠惯性和海流漂移。'):s.parts.rudder<=0?'舵已断裂，转向能力大幅下降。':
    ['bow','stern','port','starboard'].some(k=>s.parts[k]<=0)?'破口持续进水，船体正在下沉。':'';
  if(isBoard(s.id))effect=lesson(s);
  return '<div class="parts">'+entries.join('')+'</div>'+shipDebrief(s,true)+(effect?'<p class="warn">'+effect+'</p>':'');
}
export function controlHints(s){
  const pad=document.body.dataset.source==='pad';
  const id=s?.id||document.querySelector('#boats [aria-pressed="true"]')?.dataset.ship;
  set('dragTip',(pad?'右摇杆':'拖动')+'查看'+(id==='swim'?'泳姿':isBoard(id)?'板身':'船体')+' · 可潜入水下'+(pad?'':' · R 回正'));
  set('enterText',pad?'按 A 开始':'点击屏幕开始');
  document.querySelector('#ballast kbd').textContent=pad?'A':'空格';
  orders(s,pad);
}
export function configureHud(s){
  shown=-1;
  const paddle=s.id==='kayak',canvas=s.id==='sail'||s.id==='galleon',swim=s.id==='swim';
  el('hud').classList.toggle('swimming',swim);
  visible('rideGauge',isRider(s.id));
  set('modeName',s.level?'体验':'经典');
  set('shipName',SHIPS[s.id].name);
  visible('sandbox',!!s.level);visible('challengeId',!s.level);
  set('currentBoat',short[ships.indexOf(s.id)]+' · 换乘');
  set('anchorButton',swim?'短潜':s.id==='panel'?'抓牢':s.id==='surf'?'蹲稳':'压舱');
  set('brake',swim?'后退':canvas?'收帆':paddle||isBoard(s.id)?'倒划':'减速');
  set('engine',isRider(s.id)?'划水':canvas?'张帆':paddle?'划桨':'加速');
  controlHints(s);
  el('event').style.opacity=0;
  hud(s);
}

function swimAdvice(s,aim,err,slow,urgent){
  if(s._braceTicks){
    if(s.event&&s.tick-s.event.tick<60)return '浪已过，松开上浮换气';
    if(!urgent)return '浪还远，松开上浮换气';
    return '保持短潜，继续划水';
  }
  if(s.stance>0)return '上浮换气';
  if(s._spent)return '短潜恢复中，保持划水';
  if(!urgent&&s.t>=5)return '';
  const pad=document.body.dataset.source==='pad';
  const touch=innerWidth<=780||innerHeight<=500||matchMedia('(pointer:coarse)').matches;
  if(s.eta<=.8)return '按住'+(pad?' A ':touch?'':'空格')+'短潜';
  if(!aim)return '向'+(err<0?'左':'右')+'转，迎浪划水';
  if(urgent)return '保持划水，准备短潜';
  return slow?'按住'+(pad?' RT ':touch?'':' W ')+'划水，迎浪短潜':'浪前 0.3–0.8 秒短潜';
}
export function hud(s,project){
  const hull=SHIPS[s.id],v=s.speed*knots,opt=s.optimal*knots,e=s.event;
  const err=Math.atan2(Math.sin(s.waveHeading-s.heading),Math.cos(s.waveHeading-s.heading))*180/Math.PI;
  const aim=Math.abs(err)<=14,fast=v>opt*1.24,slow=v<opt*.76;
  const urgent=s.eta<=1.36;
  set('clock',time(s.tick));set('height',s.waveHeight.toFixed(s.waveHeight<10?1:0));
  el('height').parentNode.classList.toggle('rogue',s._wave.giant);
  set('bearing',aim?'正迎浪':(err<0?'左转 ':'右转 ')+Math.abs(Math.round(err))+'°');
  el('bearing').className=aim?'good':'warn';
  set('arrival',s.eta.toFixed(1)+' s');el('arrival').className=urgent?'warn':'';
  el('pin').style.left=pc(clamp(.5+err/160,.015,.985));
  const swim=s.id==='swim',board=isBoard(s.id),surf=s.id==='surf',hold=swim?'短潜':surf?'蹲稳':board?'抓牢':'压舱';
  const spent=s.energy<.14||s._spent;
  let tip;
  if(swim)tip=swimAdvice(s,aim,err,slow,urgent);
  else if(board){
    tip=(!aim?'向'+(err<0?'左':'右')+'转，板头迎浪':slow?'交替划水，提高速度':surf?'对准浪头，准备起身':'板头已对准浪头');
    if(urgent)tip=spent?'松手恢复体力':s.brace>.36?hold+'，保持迎浪':'按住'+(document.body.dataset.source==='pad'?' A ':innerWidth>780?'空格':'')+hold;
  }else{
    const luffing=s.id==='sail'&&Math.cos(s.windHeading-s.heading)>.942;
    tip=!aim?'向'+(err<0?'左':'右')+'转，让船首迎浪':fast?'减速，别冲过浪尖':slow?(s.id==='kayak'?'划桨加速':s.id==='sail'?'张帆提速':'加速迎浪'):'航向稳定，保持航速';
    if(luffing&&!urgent)tip='逆风失速，斜向借风';
    if(s.parts.drive<=0)tip=label(s.id,'drive')+'损毁，失去动力';
    if(urgent)tip=s.brace>.36?'压舱中，保持迎浪':spent?'松开压舱，恢复余量':'现在压舱'+(document.body.dataset.source==='pad'?' · 按住 A':innerWidth>780&&!matchMedia('(pointer:coarse)').matches?' · 按住空格':'');
    if(s.capsizing)tip='船体失稳';
  }
  if(isRider(s.id)){
    scale('balance',s.balance);el('balance').style.background=color(s.balance);
  }
  const extra=assist(s,urgent);
  set('advice',extra||((swim||urgent||s.capsizing||s.t<5&&s.level===0&&(!aim||slow))?tip:''));el('advice').className=extra||urgent?'warn':aim&&!fast&&!slow?'good':'';
  set('hp',(swim?'体力 ':board?'板身 ':'船体 ')+pc(s.health));
  set('leak',swim?'水深 '+depthText(s):(board?'浸水 ':s.cabin?'船体进水 ':'进水 ')+pc(s.flood));
  el('condition').style.background=color(s.health);scale('condition',s.health);
  const gone=[];
  if(!swim)for(const k of Object.keys(labels)){
    el(k).style.fill=color(s.parts[k]);
    if(s.parts[k]<=0)gone.push(label(s.id,k));
  }
  set('damaged',gone.length?(gone.length>2?gone.length+' 处损毁':gone.join('、')+'损毁'):'');
  equipment(s);locateDamage(s,hull,project,label);
  set('speed',v.toFixed(1));set('targetSpeed','建议 '+(opt*.76).toFixed(1)+'–'+(opt*1.24).toFixed(1)+' 节');
  el('speed').className=fast?'warn':slow?'':'good';
  scale('thrust',Math.abs(s.speed)/hull.maxSpeed);
  el('ideal').style.left=pc(s.optimal*.76/hull.maxSpeed);el('ideal').style.width=pc(s.optimal*.48/hull.maxSpeed);
  const active=swim?s.stance>0:s.brace>.2;
  const dive=s._spent&&s._braceTicks?'请松开':s._braceTicks?'短潜中':active?'上浮中':spent?'恢复中':'短潜';
  scale('energy',s.energy);set('energyTitle',swim?dive:active?hold+'中':spent?'恢复中':hold);
  el('ballast').classList.toggle('active',active);
  if(s.level){set('stormLevel','风浪 '+s.level);set('beastLevel','克苏鲁 '+s.monsterLevel)}
  if(e){
    if(shown!==e.tick){
      shown=e.tick;
      const lost=e.broken.map(k=>label(s.id,k));
      const message=swim?(e.finesse>.6?'精准短潜':e.braced?'潜过浪头':'浪峰冲击'):
        (e.finesse>.6?'精准'+hold:notes[e.quality]||'穿浪')+(e.braced&&!(e.finesse>.6)?' · 已'+hold:'');
      set('event',lost.length?lost.join('、')+'断裂':message);
      el('event').className=lost.length?'risk':e.quality==='perfect'?'good':'';
    }
    el('event').style.opacity=s.tick-e.tick<66&&(e.quality==='perfect'||e.finesse>.6)&&!e.broken.length?'1':'0';
  }
  el('hit').style.opacity=clamp(s.hit*.46+Math.max(0,.26-s.health)*.75);
}
