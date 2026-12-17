import {directAllowed,privacy,primePeer,seaTelemetry,restrictLink} from './sea-link.js';
import {FrameBudget,renderFraction} from './frame-time.js';
import {createTrials} from './beta.js';
import {createCoop} from './coop.js';
import {isBoard,isRider} from './catalog.js';
import {SHIPS,createSim,step,setMonsterLevel} from './sim.js';
import {createRecorder} from './replay.js';
import {incidentText,shipDebrief} from './instruments.js';
import {createWorld} from './scene.js';
import {lens} from './lens.js';
import {createSound} from './sound.js';
import {controlHints} from './navigation.js';
import {controls} from './controller.js';
import {padMenu,namePad} from './pad-menu.js';
import {knots,ships,el,set,visible,icon,time,boatTabs,highlight,descriptions,seas,configureHud,hud,lesson,conditionReport} from './navigation.js';
import {initBoard,refreshBoard,begin,submit,validateName,randomSeed} from './leader.js';

const sound=createSound(),keys=new Set(),points=new Map();
const codes={KeyW:1,ArrowUp:1,KeyS:2,ArrowDown:2,KeyA:4,ArrowLeft:4,KeyD:8,ArrowRight:8,Space:16};
const screens={load:'splash',home:'home',pick:'pick',play:'hud',wreck:'founder',result:'result',replay:'replay'};
let world,state,run,preview,film,view='load',ship='galleon',free=false,level=5,monsters=3;
let panel='',starting=false,submitting=false,lastTime=0,remainder=0,death=0,tap=0;
let stage='loading',dragId,dx=0,dy=0,toastTimer,focusBack;
const canvas=el('ocean'),spray=lens(el('spritz'));
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
function rainView(t,fx,s){
  const poster=view==='load'||view==='home',quiet=world?.reduced??still;
  const amount=quiet?0:poster?.94:s&&fx.dive<.02?Math.min(1,.035+s.intensity*.89+s.hit*.45):0;
  spray(t,amount,poster,fx?.flash||0);
}
const clock=()=>performance.now();
let gate=true,afterName=false;
const where=()=>starting||submitting?'busy':panel||(view==='home'&&gate?'gate':view);
function enter(){
  if(where()!=='gate')return;
  gate=false;visible('gate',false);visible('modes');sound.unlock();refreshBoard();
}
function back(){
  if(lab?.dismiss(panel))return;
  if(panel){if((panel==='manual'||panel==='look')&&view==='play')pause();else closePanel()}
  else if(crew?.back())return;
  else if(view==='play')free?switchShip():pause();
  else if(view==='pick'||view==='result')home(ship);
  else if(view==='wreck')end();
  else if(view==='replay')stopFilm();
}
const menu=padMenu({where,enter,back,editCrew:id=>crew?.padEdit(id),nickname:()=>namePad(dialog,()=>{
  closePanel();afterName=controller.pad;
  if(!afterName)el('submit').focus({preventScroll:true});
})});
const controller=controls({
  changed(type){
    clearInput();menu.clear();controlHints(state);afterName=false;
    if(type==='pad'&&document.activeElement instanceof HTMLElement)document.activeElement.blur();
  },
  focus(){
    menu.start();
    if(afterName&&where()==='result'){menu.point('submit');afterName=false}
  },
  disconnected(){
    if(view==='play'&&!panel)pause();
    toast('手柄已断开，可使用键盘和鼠标');
  },
  action(action){
    if(where()==='busy')return;
    if(action==='center'&&(where()==='play'||where()==='pick'))return world.center();
    if(where()!=='play')return menu.menu(action);
    if(action==='pause'||action==='back')pause();
    if(action==='help')lab?.active?pause():manual();
    if(action==='x'&&lab?.active)tap|=32;
    if(action==='y')el('camera').click();
    if(action==='x'&&crew?.live)crew.mark();
    if(action==='x'&&free)adjust();
    if(action==='next'&&free)creatureControl();
    if(action==='prev'&&free){
      switchShip();menu.menu(action);
    }
  },
  sail:orderSail,
  look(x,y){world.drag(x,y)},
  scroll(delta){
    const e=el(panel?'overlay':view==='crewResult'?'logbook':view==='watch'?'shipRoll':view==='result'?'result':view==='home'?'ranks':'chart');
    (e.id==='result'?e.firstElementChild:e).scrollTop+=delta;
  }
});
const crew=__ONLINE__?createCoop({
  dialog,settings,close:closePanel,world:()=>world,sound,toast,clear:clearInput,enter,where,manual,
  home:()=>home(ship),pick,ship:()=>ship,show,panel:()=>panel,pad:()=>controller.pad,rain:rainView,
  mount(s,watch){
    state=s;run=null;free=false;
    if(!watch)ship=s.id;
    world.mount(s,false,false,watch);
  },
  rumble(force){if(!world.reduced)controller.rumble(225,force,.5)}
}):null;
const lab=typeof __TRIALS__!=='undefined'&&__TRIALS__?createTrials({
  world:()=>world,crew,sound,toast,enter,show,dialog,close:closePanel,home:()=>home(ship),
  rain:rainView,pad:()=>controller.pad,panel:()=>panel,
  rumble(power){if(!world.reduced)controller.rumble(170,power,.24)},
  mount(s){state=s;run=null;free=false;death=0;world.mount(s)}
}):null;
function orderSail(index){
  if(where()!=='play'||!state?.rig)return;
  const m=state.rig.masts[index];
  if(!m.hp){toast(['前桅','主桅','后桅'][index]+'已断裂');return}
  tap|=32<<index;
  sound.click();
}
function clearInput(){
  tap=0;keys.clear();points.clear();dragId=undefined;
  document.querySelectorAll('[data-key]').forEach(b=>b.classList.remove('press'));
}
function show(name){
  closePanel();
  clearInput();view=name;document.body.dataset.view=name;
  for(const [key,id] of Object.entries(screens))visible(id,key===name);
  visible('tools',name==='home');
  el('hit').style.opacity=0;
  visible('toast',false);lastTime=clock();remainder=0;
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
}
function toast(text){
  clearTimeout(toastTimer);set('toast',text);visible('toast');toastTimer=setTimeout(()=>visible('toast',false),2600);
}
function home(id){
  if(starting||submitting)return;
  crew?.clearPick();
  show('home');state=null;run=null;death=0;sound.silent();refreshBoard(id);
  visible('gate',gate);visible('modes',!gate);
}
function seaName(n){return n+' 级 · '+seas[n-1]}
function shipCard(id){
  if(starting)return;
  ship=id;highlight('boats',ship);const h=SHIPS[id];
  const [turn,desc]=descriptions[id];
  set('vesselName',h.name);set('vesselIndex','0'+(ships.indexOf(id)+1)+'  /  0'+ships.length);
  visible('featured',id==='galleon');visible('deckHelp',id==='galleon');
  controlHints();
  el('attributes').innerHTML='<span>'+(id==='swim'?'身高':isBoard(id)?'板长':'船身长度')+'<strong>'+h.length+' <em>米</em></strong></span><span>参考极速<strong>'+Math.round(h.maxSpeed*knots)+' <em>节</em></strong></span><span>灵活性<strong>'+turn+'</strong></span>';
  if(!crew?.choosing)el('mission').innerHTML=icon('wave')+(id==='swim'?'迎浪前 0.3–0.8 秒短潜，过浪后松开换气。':id==='surf'?'迎浪起身，蹲稳后再微调方向。':id==='panel'?'两人共用一个席位，按住前进可划水。':'迎浪航行，浪到前最后一秒压舱。');
  set('strategy',desc);
  preview=createSim(id,3018,2);
  if(id==='swim'){preview.stroke=.16;preview.lean=.75}
  world.mount(preview,true);world.frame(0);
  visible('launchError',false);
}
function pick(experience,together=false){
  if(starting||submitting)return;
  if(!together)crew?.clearPick();
  free=experience;show('pick');sound.unlock();
  el('mission').innerHTML=icon('wave')+'迎浪航行，浪到前最后一秒压舱。';
  set('chartOver',free?'体验模式':'经典模式');
  visible('startSea',free);visible('mission',!free);
  set('launch','');el('launch').innerHTML='出航 '+icon('right');
  el('startSlider').value=level;set('seaLabel',seaName(level));
  el('startMonster').value=monsters;set('monsterLabel',creatureName(monsters));
  shipCard(ship);
}
function disabled(flag){
  for(const e of document.querySelectorAll('#pick button,#pick input,#result button,#result input'))e.disabled=flag;
}
function setRun(id,seed,ticket,oldSea){
  ship=id;
  const next=createSim(ship,seed,free?level:0);
  if(free&&oldSea){
    // Switching vessels starts a fresh recreational run at the selected sea state.
    next.heading=oldSea.heading;
  }
  if(free)setMonsterLevel(next,monsters);
  run={state:next,inputs:[],ticket,waves:0,largest:0,perfect:0,submitted:false,recorder:createRecorder()};
  state=next;death=0;
  sound.reset();sound.start();
  world.mount(state);world.frame(0);configureHud(state);visible('journey');visible('helmGuide');
  show('play');
}
async function depart(){
  if(starting||submitting)return;
  if(crew?.choosing){crew.join();return}
  starting=true;disabled(true);visible('launchError',false);
  let launch=el('launch');launch.textContent='正在出航…';
  try{
    const {seed,ticket}=free?{seed:randomSeed()}:await begin(ship);
    setRun(ship,seed,ticket);
  }catch(e){
    if(view==='pick'){set('launchError',e.message);visible('launchError')}
    else toast(e.message);
  }finally{starting=false;disabled(false);launch.innerHTML='出航 '+icon('right')}
}
function closePanel(){
  if(panel==='crewProfile'&&crew?.saving)return;
  visible('layer',false);panel='';clearInput();controller.neutral();lastTime=clock();
  if(focusBack?.isConnected&&focusBack!==document.body&&!focusBack.hidden)focusBack.focus({preventScroll:true});
  focusBack=null;
}
function dialog(name,title,content){
  if(!panel)focusBack=document.activeElement;
  panel=name;clearInput();controller.neutral();sound.silent();crew?.neutral();
  set('dialogHead',title);el('panel').innerHTML=content;visible('layer');
  el('overlay').scrollTop=0;el('closePanel').focus({preventScroll:true});
}
const button=(id,label,cls='action primary')=>'<button class="'+cls+'" id="'+id+'">'+label+'</button>';
function pause(){
  if(view!=='play')return;
  if(lab?.active){lab.pause();return}
  if(crew?.live){crew.pause();return}
  const info=SHIPS[state.id].name+'　'+time(state.tick)+'　已过 '+run.waves+' 列浪';
  dialog('pause','航行暂停','<p class="stats">'+info+'</p>'+conditionReport(state)+button('continue','继续航行')+
    '<div class="twins">'+button('how','驾驶指南','action secondary')+button('lookOptions','镜头设置','action secondary')+'</div>'+
    (free?button('refit','换船','action secondary'):'')+
    '<div class="twins">'+button('newLife',free?'重新出航':'重新挑战','flat')+button('returnHome','返回首页','flat')+'</div>');
  el('continue').onclick=closePanel;el('how').onclick=manual;el('lookOptions').onclick=settings;
  if(free)el('refit').onclick=switchShip;
  el('newLife').onclick=()=>pick(free);
  el('returnHome').onclick=()=>home(ship);
}
// Pointer and controller axes are deliberately independent. The offline
// build keeps the choice in memory and makes no storage calls.
const axes={horizontal:true,vertical:false};
const preferenceKey='sea.pointer.v1';
if(__ONLINE__)try{
  const saved=sessionStorage.getItem(preferenceKey);
  if(/^[01]{2}$/.test(saved)){
    axes.horizontal=saved[0]==='1';axes.vertical=saved[1]==='1';
  }
}catch{}
function settings(){
  const toggle=(id,label)=>'<button id="'+id+'" class="axisToggle" role="switch"><span>'+label+'</span><b></b></button>';
  dialog('look','镜头设置','<p>鼠标或触屏拖动画面。越过水线，可从水下仰望浪峰。按 R 回正，滚轮调整距离。</p>'+
    toggle('horizontal','左右反转')+toggle('vertical','上下反转')+
    (__ONLINE__?toggle('peerChoice','同局直连与转发')+
      '<p class="axisNote">开启后可与同局玩家交换网络地址、转发海况。仅此标签页有效。关闭时经服务器同步，物理仍在本机演算。</p>':'')+
    '<p class="axisNote">手柄右摇杆保持原方向。'+(crew?.live?'联机航程仍在继续。':'')+'</p>'+
    '<div class="twins">'+button('defaultAxes','恢复默认','flat')+button('axesDone',view==='play'?'返回菜单':'完成','action primary')+'</div>');
  const sync=()=>{
    if(__ONLINE__){
      el('peerChoice').setAttribute('aria-checked',String(directAllowed()));
      el('peerChoice').querySelector('b').textContent=directAllowed()?'开':'关';
    }
    for(const id of Object.keys(axes)){
      el(id).setAttribute('aria-checked',String(axes[id]));
      el(id).querySelector('b').textContent=axes[id]?'开':'关';
    }
  };
  const save=()=>{
    sync();
    if(__ONLINE__)try{sessionStorage.setItem(preferenceKey,String(+axes.horizontal)+Number(axes.vertical))}catch{}
  };
  for(const id of Object.keys(axes))el(id).onclick=()=>{axes[id]=!axes[id];save()};
  if(__ONLINE__)el('peerChoice').onclick=()=>{privacy(!directAllowed());sync()};
  el('defaultAxes').onclick=()=>{if(__ONLINE__)privacy(false);axes.horizontal=true;axes.vertical=false;save()};
  el('axesDone').onclick=view==='play'?pause:closePanel;
  sync();
}
function manual(){
  const touch=matchMedia('(pointer:coarse)').matches||innerWidth<=780;
  dialog('manual','驾驶指南','<p><strong>01　对准来浪</strong></p><p>把橙色三角移入上方蓝色区域。横着挨浪容易倾覆，船尾吃浪容易伤到动力。</p>'+
    '<p><strong>02　留出余速</strong></p><p>上方浪高变橙时，巨浪即将到来。提前收油或减帆，让航速落在右下角的橙色区间内。过浪后趁着间歇恢复航速。帆船避开正逆风，独木筏一次划一桨。</p>'+
    '<p><strong>03　最后一秒压舱</strong></p><p>倒数接近 1 秒时按住'+(controller.pad?'手柄 A':touch?'「压舱」':'空格')+'，过浪后松开恢复。压舱时航速和转向能力都会降低。熟悉后试试在浪到前约 0.2 秒压舱，同时对准来浪并保持建议航速，能进一步减伤。</p>'+
    '<div class="hintbox">'+(touch?'左侧转向，右侧控制动力和压舱。拖动画面环顾，点相机切换近景和全景。':'W / S　加减速或划桨、控帆<br>A / D　转向　　空格　压舱<br>拖动环顾或潜入水下，滚轮缩放，C 切换视角，R 对准船首<br>Esc 选船或暂停　P 暂停　M 声音　K 克苏鲁')+'</div>'+
    '<div class="hintbox">三桅战船　1 / 2 / 3 开合前帆、主帆、后帆。三帆默认全开，W / S 统一调节展开度。帆下的风压条转橙时收帆。失去全部桅杆后，按住前进让剩余水手划行。<br><br>私人游艇　侧翻时按住压舱，向高舷打舵，趁船舱没有灌满水尽快回正。</div>'+
    '<p><strong>04　躲避触须</strong></p><p>挑战开始 90 秒后，远海的克苏鲁能用触须轻扫船身。继续靠近会招来重击，粗壮的腕身能抽碎船体。看见触须扬起就转向，临近落点再压舱。即使躲过直击，也要用船首迎向落水后的三道浪。</p>'+
    '<div class="hintbox">手柄　左摇杆转向，RT / LT 控制动力，A 压舱<br>十字键 ← ↑ → 分别开合前、主、后帆<br>右摇杆环顾，按下回正，Y 切换视角<br>Menu 暂停，体验中 LB 换船，X 调浪，RB 调克苏鲁</div>'+
    '<div class="hintbox">ROSE 版　按住前进，两人划水蹬腿。迎浪时用空格或手柄 A 抓牢。急刹或浪击可能冲走同伴，落单后仍能继续划水。<br><br>冲浪板　趴板划水迎浪，速度合适会自动起身。用小幅度转向稳住重心，按空格或手柄 A 蹲低。留意左下角的平衡条。<br><br>自由泳　W 持续划水，A / D 转向，S 后退。迎浪前 0.3–0.8 秒按住空格或手柄 A 短潜，过浪松开换气。注意氧气和体力。</div>'+
    (__ONLINE__?'<p><strong>05　多人挑战</strong></p><p>选好头像和名字后选择载具，每分钟自动出航。绿色是你，蓝色是队友。试航时可以互撞，出航时全部修复。驶过浮木能自动修补，每人可领一次。靠近后按 F 或手柄 X 标记给同伴。菜单不会暂停联机航程。</p>':'')+
    button('lowFx',world.reduced?'闪电与震动已减弱':'减弱闪电与震动','secondary glass')+
    button('soundOn',sound.enabled?'关闭声音':'开启声音','action secondary')+button('gotIt','知道了'));
  el('lowFx').onclick=()=>set('lowFx',world.calm()?'闪电与震动已减弱':'减弱闪电与震动');
  el('soundOn').onclick=()=>{switchSound();set('soundOn',sound.enabled?'关闭声音':'开启声音')};
  el('gotIt').onclick=view==='play'?pause:closePanel;
}
function switchSound(){
  const on=sound.toggle();el('volume').innerHTML=icon(on?'speakers':'mute');
  el('volume').setAttribute('aria-label',on?'关闭声音':'开启声音');toast(on?'声音已开启':'声音已关闭');
}
function switchShip(){
  if(!free||view!=='play')return;
  dialog('switch','切换船只','<p>换船会以当前风浪重新出航。</p><div id="changeTabs" class="tabs"></div><p id="switchText"></p>'+button('switchNow','换船出航')+
    '<div class="twins">'+button('more','暂停菜单','flat')+button('keep','继续航行','flat')+'</div>');
  let next=state.id;
  boatTabs('changeTabs',next,id=>{
    next=id;set('switchText',descriptions[id][1]);set('switchNow',id===state.id?'重新出航':'换乘'+SHIPS[id].name);
  });
  set('switchNow','重新出航');set('switchText',descriptions[next][1]);
  el('switchNow').onclick=()=>setRun(next,randomSeed(),null,state);el('more').onclick=pause;el('keep').onclick=closePanel;
}
function adjust(){
  if(!free||view!=='play')return;
  dialog('storm','调整风浪','<div class="rangeInfo" id="seaInfo">'+seaName(level)+'</div>'+
    '<input aria-label="风浪等级" type="range" min="1" max="10" step="1" id="waveScale" value="'+level+'">'+
    '<div class="rangeEnd"><span>01 微澜</span><span>10 深渊巨浪</span></div>'+
    '<p id="waveText"></p><p>原船继续航行，损伤和进水保留。</p>'+button('applySea','应用并继续'));
  const scale=el('waveScale');
  scale.oninput=()=>{
    const n=Number(scale.value);
    set('seaInfo',seaName(n));
    const f=(n-1)/9,main=Math.round((.72+7.5*f+84*f**2.35)*10)/10;
    set('waveText','主浪约 '+main+' 米。'+(n>=7?'留意涌浪之间的碎浪。':n>3?'建议用船首迎浪。':'适合练习转向和控速。'));
  };
  scale.oninput();
  el('applySea').onclick=()=>{state.level=level=Number(scale.value);closePanel();hud(state,world.project)};
}
function creatureName(n){
  return n===0?'0 级 · 关闭':n+' 级 · '+(n<=3?'远海剪影':n<=6?'远海潜伏':n<=8?'触须警戒':n===9?'近海威胁':'缓慢逼近');
}
function creatureControl(){
  if(!free||view!=='play')return;
  dialog('beast','克苏鲁等级','<div class="rangeInfo" id="beastInfo"></div>'+
    '<input aria-label="克苏鲁等级" type="range" min="0" max="10" step="1" id="creatureScale" value="'+monsters+'">'+
    '<div class="rangeEnd"><span>0 无海怪</span><span>10 缓慢逼近</span></div>'+
    '<p id="beastNote"></p><p>可以单独调整海怪，船况和风浪保持不变。</p>'+button('applyCreature','应用并继续'));
  const scale=el('creatureScale');
  scale.oninput=()=>{
    const n=Number(scale.value);
    set('beastInfo',creatureName(n));
    set('beastNote',!n?'可专心驾驶，海面不会出现克苏鲁。':n<=3?'远海的黑影始终在原处，闪电会照亮它的一侧。':n<=6?'远处有一只克苏鲁。接近它会引来触须轻扫。':
      '触须第一次轻扫后，继续靠近会招来重击。看见触须高高扬起时，立刻转向离开，或在落下前压舱。');
  };
  scale.oninput();
  el('applyCreature').onclick=()=>{monsters=setMonsterLevel(state,Number(scale.value));closePanel();hud(state,world.project)};
}
function wreck(){
  show('wreck');death=.001;set('loss',state.reason||'船体解体');visible('skip',false);
}
function end(){
  if(view!=='wreck')return;
  show('result');sound.silent();
  set('ending',(free?'体验':'挑战')+'模式　/　'+SHIPS[state.id].name);
  set('deathReason',state.reason||'航行结束');
  const [whole,fract]=time(state.tick).split('.');
  el('total').innerHTML=whole+'<small>.'+fract+'</small>';
  set('endFacts',run.waves?'遭遇 '+run.waves+' 列浪　·　最大浪高 '+run.largest.toFixed(1)+' m　·　完美 '+run.perfect+' 次':'未越过首浪　·　来浪高度 '+state.waveHeight.toFixed(1)+' m');
  const summary=shipDebrief(state);
  set('casualties',summary);visible('casualties',!!summary);
  set('learn',lesson(state));visible('receipt',false);visible('signature',!free);
  set('privacy',__ONLINE__?'自愿上榜。昵称与本局生存时间将在分船榜公开。':'离线试玩，榜单仅在本页有效。');
  set('submit','提交成绩');el('name').disabled=false;el('privacy').className='';
}
function review(){
  if(view!=='result'||submitting)return;
  show('replay');
  film={...run.recorder.watch(),carry:0,dive:0,rate:.5,paused:false};
  set('filmRate','慢放 ×0.5');set('filmPause','暂停');set('filmDamage','');
  sound.reset();sound.unlock();
  film.s._replayStart=true;
  world.mount(film.s,false,true);world.frame(0);
  delete film.s._replayStart;
  filmFrame(0);
  lastTime=clock();
}
function stopFilm(){
  if(view!=='replay')return;
  film=null;death=11;sound.silent();show('result');
}
function filmFrame(dt){
  const f=film,s=f.s;
  const delta=f.paused?0:Math.min(.16,dt)*f.rate;
  if(!f.paused){
    f.carry+=delta;
    while(f.carry>=1/60&&s.tick<f.stop&&!s.dead){f.advance();f.carry-=1/60}
    if(s.dead||s.tick===f.stop)f.dive+=delta;
    const fx=world.frame(delta,f.dive);sound.sync(s,fx,true);rainView(clock(),fx,s);
    if(f.dive>=4.9){stopFilm();return}
  }
  if(f.paused)world.frame(0,f.dive);
  set('replayTime',time(s.tick));
  const e=s.event&&s.tick-s.event.tick<110?s.event:null;
  set('filmDamage',s.dead?s.reason:incidentText(s)||(e?(e.height.toFixed(1)+' m　'+(e.broken.length?'部件断裂':'浪峰冲击')):''));
  el('filmBar').style.transform='scaleX('+((s.tick-f.start+60*f.dive)/(f.stop-f.start+294))+')';
}
async function sign(e){
  e.preventDefault();if(!run||free||run.submitted||view!=='result'||submitting)return;
  try{
    const name=validateName(el('name').value);
    submitting=true;disabled(true);set('submit','核对中…');
    const rank=await submit(run,name);
    run.submitted=true;
    visible('signature',false);set('receipt','已记录　'+SHIPS[state.id].name+'榜第 '+rank+' 名');
    visible('receipt');
  }catch(err){
    set('privacy',err.message);el('privacy').className='warn';set('submit','重新提交');
  }finally{disabled(false);submitting=false}
}
function wire(){
  document.querySelectorAll('i[data-icon]').forEach(i=>{i.outerHTML=icon(i.dataset.icon)});
  document.addEventListener('click',ev=>{
    const b=ev.target.closest('button');
    if(b&&!b.hasAttribute('data-key')&&b.id!=='volume'&&b.id!=='soundOn')sound.click();
  },true);
  el('volume').onclick=switchSound;el('manual').onclick=manual;el('settings').onclick=settings;
  el('enterSea').onclick=enter;
  el('home').onclick=e=>{if(gate&&!e.target.closest('button'))el('enterSea').click()};
  el('challenge').onclick=()=>pick(false);el('experience').onclick=()=>pick(true);
  boatTabs('boats',ship,shipCard);
  el('startSlider').oninput=e=>set('seaLabel',seaName(level=Number(e.target.value)));
  el('startMonster').oninput=e=>set('monsterLabel',creatureName(monsters=Number(e.target.value)));
  el('hangarBack').onclick=()=>home(ship);
  el('launch').onclick=el('retry').onclick=depart;
  el('toMenu').onclick=()=>home(ship);el('again').onclick=()=>pick(free);
  el('signature').onsubmit=sign;
  el('review').onclick=review;el('filmExit').onclick=stopFilm;
  el('filmRate').onclick=()=>{film.rate=film.rate===1?.5:1;set('filmRate',film.rate===1?'原速 ×1':'慢放 ×0.5')};
  el('filmPause').onclick=()=>{film.paused=!film.paused;set('filmPause',film.paused?'播放':'暂停');if(film.paused)sound.silent()};
  for(const b of document.querySelectorAll('[data-sail]'))b.onclick=()=>{orderSail(+b.dataset.sail);b.blur()};
  el('skip').onclick=()=>crew?.live?crew.back():end();
  el('pauseGame').onclick=pause;el('storm').onclick=adjust;el('beast').onclick=creatureControl;el('switchShip').onclick=switchShip;
  el('camera').onclick=()=>toast(world.wide()?'全景视角':'追船视角');
  const dismiss=()=>{if(!lab?.dismiss(panel))closePanel()};
  el('closePanel').onclick=dismiss;
  el('layer').onclick=e=>{if(e.target===el('layer'))dismiss()};
  addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||view==='load'||starting||submitting)return;
    if(e.target.tagName==='INPUT'&&e.key!=='Escape')return;
    if(e.code==='Escape'&&!e.repeat){
      e.preventDefault();
      back();return;
    }
    if(where()==='gate'&&!e.repeat&&(e.code==='Enter'||e.code==='Space')&&e.target===document.body){
      e.preventDefault();el('enterSea').click();return;
    }
    if(e.code==='KeyM'&&!e.repeat){switchSound();return}
    if(panel){
      if(e.code==='KeyP'&&!e.repeat)dismiss();
      if(e.key==='Tab'){
        const all=[...el('layer').querySelectorAll('button,input')],first=all[0],last=all.at(-1);
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
      return;
    }
    if(view==='pick'){
      if(e.code==='KeyR')world.center();
      if(crew?.connecting)return;
      if(e.code==='ArrowRight'||e.code==='ArrowLeft'){
        e.preventDefault();shipCard(ships[(ships.indexOf(ship)+(e.code==='ArrowRight'?1:ships.length-1))%ships.length]);
      }
      if(e.code==='Enter'&&e.target===document.body)depart();
      return;
    }
    if(view==='replay'){
      if(e.code==='Space'&&!e.repeat){e.preventDefault();el('filmPause').click()}
      if(e.code==='KeyF'&&!e.repeat)el('filmRate').click();
      return;
    }
    if(view!=='play')return;
    if(state.rig&&/^(Digit|Numpad)[123]$/.test(e.code)){
      e.preventDefault();if(!e.repeat)orderSail(+e.code.at(-1)-1);return;
    }
    if(codes[e.code]){
      e.preventDefault();if(!e.repeat){keys.add(e.code);tap|=codes[e.code];sound.unlock()}
    }else if(!e.repeat){
      if(e.code==='KeyP')pause();
      if(e.code==='KeyC')el('camera').click();
      if(e.code==='KeyR')world.center();
      if(e.code==='KeyK'&&free)creatureControl();
      if(e.code==='KeyF'&&crew?.live)crew.mark();
      if(e.code==='KeyF'&&lab?.active)tap|=32;
    }
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  addEventListener('blur',()=>{clearInput();crew?.neutral();lab?.neutral()});
  document.addEventListener('visibilitychange',()=>{
    clearInput();lastTime=clock();
    if(lab?.online){lab.neutral();if(document.hidden)sound.silent();return}
    if(crew?.live){crew.neutral();if(document.hidden)sound.silent();else crew.refresh();return}
    if(document.hidden){
      sound.silent();if(view==='play'&&!panel)pause();
      if(view==='replay'&&!film.paused)el('filmPause').click();
    }
  });
  for(const b of document.querySelectorAll('[data-key]')){
    b.onpointerdown=e=>{
      if(view!=='play'||panel)return;
      e.preventDefault();sound.unlock();b.setPointerCapture(e.pointerId);points.set(e.pointerId,+b.dataset.key);tap|=+b.dataset.key;
      b.classList.add('press');
    };
    b.onpointerup=b.onlostpointercapture=b.onpointercancel=e=>{points.delete(e.pointerId);b.classList.remove('press')};
    b.oncontextmenu=e=>e.preventDefault();
  }
  canvas.onpointerdown=e=>{
    if(panel||!['pick','play','replay','watch','crewFilm'].includes(view)||dragId!==undefined)return;
    dragId=e.pointerId;dx=e.clientX;dy=e.clientY;canvas.setPointerCapture(dragId);
  };
  canvas.onpointermove=e=>{
    if(e.pointerId!==dragId)return;
    world.drag((e.clientX-dx)*(axes.horizontal?-1:1),(e.clientY-dy)*(axes.vertical?-1:1));dx=e.clientX;dy=e.clientY;
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(dragId===e.pointerId)dragId=undefined;
  };
  canvas.onwheel=e=>{if(!panel&&['pick','play','replay','watch','crewFilm'].includes(view)){e.preventDefault();world.scale(e.deltaY)}};
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();if(view==='play')pause();toast('图形设备中断，请等待恢复')});
  canvas.addEventListener('webglcontextrestored',()=>{world.resize();crew?.refresh();toast('画面已恢复')});
}
function readControls(){
  let mask=tap|controller.mask(lab?.active||ship==='kayak'||isRider(ship));tap=0;
  for(const key of keys)mask|=codes[key];
  for(const v of points.values())mask|=v;
  return mask;
}
function advance(){
  const mask=readControls();
  if(!free&&run.inputs.at(-1)?.[1]!==mask)run.inputs.push([state.tick,mask]);
  run.recorder.before(state,mask);
  step(state,mask);
  if(state.event?.tick===state.tick){
    run.waves++;run.largest=Math.max(run.largest,state.event.height);if(state.event.quality==='perfect')run.perfect++;
    if(!world.reduced)controller.rumble(100+state.hit*185,state.hit*.86,.17+state.hit*.48);
  }
  if(state.strike?.tick===state.tick&&!world.reduced){
    const force=state.strike.force;
    controller.rumble(140+320*force,.18+.82*force,.39+.51*force);
  }
  if(state.dead){
    if(!world.reduced)controller.rumble(430,.88,.56);
    wreck();
  }
}
const budget=new FrameBudget();
function draw(t){
  const elapsed=Math.max(0,(t-lastTime)/1000);lastTime=t;
  const dt=budget.step(elapsed);
  if(document.hidden)return;
  const before=where();
  controller.poll(t,dt,before,!!state?.rig);
  if(lab?.active){lab.frame(t,dt,!panel&&before==='play'?readControls():0);return}
  if(crew?.live){crew.frame(t,dt,!panel&&view==='play'?readControls():0);return}
  if(panel||where()!==before)return;
  if(view==='home'||view==='pick'||view==='result')rainView(t);
  if(view==='pick'){
    const fx=world.frame(dt);sound.sync(preview,fx,false);
  }else if(view==='play'){
    remainder+=dt;
    while(remainder>=1/60&&!state.dead){remainder-=1/60;advance()}
    const fx=renderFraction(state,remainder,()=>world.frame(dt,death));
    sound.sync(state,fx,true);rainView(t,fx,state);
    if(view==='play')hud(state,world.project);
  }else if(view==='wreck'){
    death+=dt;
    const fx=world.frame(dt,death);sound.sync(state,fx,true);rainView(t,fx,state);
    visible('skip',death>1.08);
    if(death>=5.55)end();
  }else if(view==='replay'){
    filmFrame(dt);
  }else if(view==='result'){
    if(death<11){death+=dt;world.frame(dt,death)}
  }
}
function loop(t){
  if(!__TEST_BUILD__||!window.testSea?.frozen)draw(t);else lastTime=t;
  requestAnimationFrame(loop);
}
let shown=25,loadingStep=0;
function progress(n,text){
  set('loading',text);
  const start=clock(),from=shown,token=++loadingStep;
  const fill=now=>{
    if(token!==loadingStep)return;
    const f=still?1:Math.min(1,Math.max(0,now-start)/290);
    shown=Math.round(from+(n-from)*(1-(1-f)**2));
    set('percent',shown+'%');
    const bar=el('loadBar');
    bar.style.width=shown+'%';
    bar.parentNode.setAttribute('aria-valuenow',shown);
    if(f<1)requestAnimationFrame(fill);
  };
  fill(start);
}
async function boot(){
  const started=clock();
  wire();initBoard(ship);
  function onCover(t){if(stage==='loading'){rainView(t);requestAnimationFrame(onCover)}}
  requestAnimationFrame(onCover);
  progress(26,'观测风向');
  await el('cover').decode().catch(()=>{});
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  world=await createWorld(canvas,el('anvil').src,progress);
  progress(92,'校准航向');
  if(__ONLINE__)primePeer();
  await new Promise(done=>setTimeout(done,Math.max(90,1670-(clock()-started))));
  progress(100,'航道就绪');
  await new Promise(done=>setTimeout(done,370));
  stage='ready';home(ship);crew?.boot();lab?.boot();requestAnimationFrame(loop);
}
el('loadRetry').onclick=()=>location.reload();
boot().catch(error=>{
  loadingStep++;stage='error';
  set('loading',/WebGL/i.test(error.message)?'需要支持 WebGL 2 的浏览器，请打开硬件加速':'未能初始化海面，请重试');
  set('percent','');visible('loadRetry');console.error(error);
});
if(__TEST_BUILD__)window.testSea={
  mesh:seaTelemetry,restrictLink,crew:()=>crew?.info(),beta:()=>lab?.data(),betaStep:(n,m)=>lab?.step(n,m),
  pad:()=>controller.poll(clock(),1/60,where(),!!state?.rig),
  preset:(id,seed,force=10,monster=3)=>{free=!!force;level=force||5;monsters=monster;setRun(id,seed,null)},
  freeze:(b=true)=>{window.testSea.frozen=b},
  orbit:(radians,tilt=0)=>world.drag(-radians/.006,tilt/(view==='pick'?.005:.0035)),
  paint:(dt=1/60)=>{world.frame(dt,death);if(view==='play')hud(state,world.project)},
  capture:(seconds,mask=0)=>{
    const count=Math.round(seconds*60);
    if(view==='play'){
      for(let k=0;k<count&&view==='play';k++){tap=mask;advance()}
    }else if(view==='wreck')death+=seconds;
    const fx=world.frame(seconds,death);
    rainView(clock(),fx,state);
    if(view==='play')hud(state,world.project);
    return {bolt:fx.bolt,beast:fx.beast,threat:fx.threat,dive:fx.dive,flash:fx.flash};
  },
  frame:(ticks=1,mask=0)=>{for(let k=0;k<ticks&&view==='play';k++){tap=mask;advance();if(k%3===2||k===ticks-1)world.frame(1/60*(k%3+1),death)}if(view==='play')hud(state,world.project);return [state.tick,view]},
  film:()=>film&&[film.s.tick,film.dive,film.rate,film.paused],
  info:()=>({view,panel,axes:{...axes},stage,ship,state:state&&{...state},free,death,run:run&&{waves:run.waves,ticks:run.state.tick,largest:run.largest,changes:run.inputs.length},render:world?.info()}),
  fastForward:(n,mask=0)=>{for(let i=0;i<n&&view==='play'&&!panel;i++){tap=mask;advance()}return state.tick},
  advancePicture:(seconds)=>{for(let i=0;i<seconds*10;i++)draw(lastTime+100)},
};
