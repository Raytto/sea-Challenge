import {SHIPS,createSim,step} from './sim.js';
import {createWorld} from './scene.js';
import {createSound} from './sound.js';
import {knots,ships,el,set,visible,icon,time,boatTabs,highlight,descriptions,seas,configureHud,hud,lesson,conditionReport} from './navigation.js';
import {initBoard,refreshBoard,begin,submit,validateName,randomSeed} from './leader.js';

const sound=createSound(),keys=new Set(),points=new Map();
const codes={KeyW:1,ArrowUp:1,KeyS:2,ArrowDown:2,KeyA:4,ArrowLeft:4,KeyD:8,ArrowRight:8,Space:16};
const screens={load:'splash',home:'home',pick:'pick',play:'hud',wreck:'founder',result:'result'};
let world,state,run,preview,view='load',ship='speed',free=false,level=5;
let panel='',starting=false,submitting=false,lastTime=0,remainder=0,death=0,tap=0;
let stage='loading',dragId,dx=0,dy=0,toastTimer,focusBack;
const canvas=el('ocean');
const clock=()=>performance.now();
function clearInput(){
  tap=0;keys.clear();points.clear();dragId=undefined;world?.grip(false);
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
  show('home');state=null;run=null;death=0;sound.silent();refreshBoard(id);
}
function seaName(n){return n+' 级 · '+seas[n-1]}
function shipCard(id){
  if(starting)return;
  ship=id;highlight('boats',ship);const h=SHIPS[id];
  const [turn,desc]=descriptions[id];
  set('vesselName',h.name);set('vesselIndex','0'+(ships.indexOf(id)+1)+'  /  05');
  el('attributes').innerHTML='<span>艇长<strong>'+h.length+' <em>米</em></strong></span><span>参考极速<strong>'+Math.round(h.maxSpeed*knots)+' <em>节</em></strong></span><span>灵活性<strong>'+turn+'</strong></span>';
  set('strategy',desc);
  preview=createSim(id,3018,2);world.mount(preview,true);world.frame(0);
  visible('launchError',false);
}
function pick(experience){
  if(starting||submitting)return;
  free=experience;show('pick');sound.unlock();
  set('chartOver',free?'体验模式':'挑战模式');
  visible('startSea',free);visible('mission',!free);
  set('launch','');el('launch').innerHTML='出航 '+icon('right');
  el('startSlider').value=level;set('seaLabel',seaName(level));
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
  run={state:next,inputs:[],ticket,waves:0,largest:0,perfect:0,submitted:false};
  state=next;death=0;
  sound.reset();sound.start();
  world.mount(state);configureHud(state);world.frame(0);
  show('play');
}
async function depart(){
  if(starting||submitting)return;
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
  visible('layer',false);panel='';clearInput();lastTime=clock();
  if(focusBack?.isConnected&&focusBack!==document.body&&!focusBack.hidden)focusBack.focus({preventScroll:true});
  focusBack=null;
}
function dialog(name,title,content){
  if(!panel)focusBack=document.activeElement;
  panel=name;clearInput();sound.silent();
  set('dialogHead',title);el('panel').innerHTML=content;visible('layer');
  el('overlay').scrollTop=0;el('closePanel').focus({preventScroll:true});
}
const button=(id,label,cls='action primary')=>'<button class="'+cls+'" id="'+id+'">'+label+'</button>';
function pause(){
  if(view!=='play')return;
  const info=SHIPS[state.id].name+'　'+time(state.tick)+'　已过 '+run.waves+' 列浪';
  dialog('pause','航行暂停','<p class="stats">'+info+'</p>'+conditionReport(state)+button('continue','继续航行')+
    button('how','驾驶指南','action secondary')+
    (free?button('refit','换船','action secondary'):'')+
    '<div class="twins">'+button('newLife',free?'重新出航':'重新挑战','flat')+button('returnHome','返回首页','flat')+'</div>');
  el('continue').onclick=closePanel;el('how').onclick=manual;
  if(free)el('refit').onclick=switchShip;
  el('newLife').onclick=()=>pick(free);
  el('returnHome').onclick=()=>home(ship);
}
function manual(){
  const touch=matchMedia('(pointer:coarse)').matches||innerWidth<=780;
  dialog('manual','驾驶指南','<p><strong>01　对准来浪</strong></p><p>把橙色三角移入上方蓝色区域。横着挨浪容易倾覆，船尾吃浪容易伤到动力。</p>'+
    '<p><strong>02　留出余速</strong></p><p>让右下角的航速落在橙色区间内。碰到大浪提前松油门，帆船避开正逆风，独木筏一次划一桨。</p>'+
    '<p><strong>03　最后一秒压舱</strong></p><p>倒数接近 1 秒时按住'+(touch?'「压舱」':'空格')+'，过浪后松开恢复。压舱能稳住船身，也会降低航速和转向能力。</p>'+
    '<div class="hintbox">'+(touch?'左侧转向，右侧控制动力和压舱。拖动画面环顾，点相机切换近景和全景。':'W / S　加减速或划桨、控帆<br>A / D　转向　　空格　压舱<br>拖动环顾，滚轮缩放，C 切换视角<br>Esc　选船或暂停　　P 暂停　　M 声音')+'</div>'+
    button('lowFx',world.reduced?'闪电与晃动已减弱':'减弱闪电与晃动','secondary glass')+
    button('soundOn',sound.enabled?'关闭声音':'开启声音','action secondary')+button('gotIt','知道了'));
  el('lowFx').onclick=()=>set('lowFx',world.calm()?'闪电与晃动已减弱':'减弱闪电与晃动');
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
    set('waveText','主浪约 '+main+' 米。'+(n>=7?'留意闪电后的海平线。':n>3?'建议用船首迎浪。':'适合练习转向和控速。'));
  };
  scale.oninput();
  el('applySea').onclick=()=>{state.level=level=Number(scale.value);closePanel();hud(state)};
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
  set('learn',lesson(state));visible('receipt',false);visible('signature',!free);
  set('privacy',__ONLINE__?'自愿上榜。昵称与本局生存时间将在分船榜公开。':'离线试玩，榜单仅在本页有效。');
  set('submit','提交成绩');el('name').disabled=false;el('privacy').className='';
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
  el('volume').onclick=switchSound;el('manual').onclick=manual;
  el('challenge').onclick=()=>pick(false);el('experience').onclick=()=>pick(true);
  boatTabs('boats',ship,shipCard);
  el('startSlider').oninput=e=>set('seaLabel',seaName(level=Number(e.target.value)));
  el('hangarBack').onclick=()=>home(ship);
  el('launch').onclick=el('retry').onclick=depart;
  el('toMenu').onclick=()=>home(ship);el('again').onclick=()=>pick(free);
  el('signature').onsubmit=sign;
  el('skip').onclick=end;
  el('pauseGame').onclick=pause;el('storm').onclick=adjust;el('switchShip').onclick=switchShip;
  el('camera').onclick=()=>toast(world.wide()?'全景视角':'追船视角');
  el('closePanel').onclick=closePanel;
  el('layer').onclick=e=>{if(e.target===el('layer'))closePanel()};
  addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||view==='load'||starting||submitting)return;
    if(e.target.tagName==='INPUT'&&e.key!=='Escape')return;
    if(e.code==='Escape'&&!e.repeat){
      e.preventDefault();
      if(panel)closePanel();
      else if(view==='play')free?switchShip():pause();
      else if(view==='pick'||view==='result')home(ship);
      else if(view==='wreck')end();
      return;
    }
    if(e.code==='KeyM'&&!e.repeat){switchSound();return}
    if(panel){
      if(e.code==='KeyP'&&!e.repeat)closePanel();
      if(e.key==='Tab'){
        const all=[...el('layer').querySelectorAll('button,input')],first=all[0],last=all.at(-1);
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
      return;
    }
    if(view==='pick'){
      if(e.code==='ArrowRight'||e.code==='ArrowLeft'){
        e.preventDefault();shipCard(ships[(ships.indexOf(ship)+(e.code==='ArrowRight'?1:4))%5]);
      }
      if(e.code==='Enter'&&e.target===document.body)depart();
      return;
    }
    if(view!=='play')return;
    if(codes[e.code]){
      e.preventDefault();if(!e.repeat){keys.add(e.code);tap|=codes[e.code];sound.unlock()}
    }else if(!e.repeat){
      if(e.code==='KeyP')pause();
      if(e.code==='KeyC')el('camera').click();
    }
  });
  addEventListener('keyup',e=>keys.delete(e.code));
  addEventListener('blur',clearInput);
  document.addEventListener('visibilitychange',()=>{
    clearInput();lastTime=clock();
    if(document.hidden){sound.silent();if(view==='play'&&!panel)pause()}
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
    if(panel||!['pick','play'].includes(view)||dragId!==undefined)return;
    dragId=e.pointerId;dx=e.clientX;dy=e.clientY;canvas.setPointerCapture(dragId);world.grip(true);
  };
  canvas.onpointermove=e=>{
    if(e.pointerId!==dragId)return;
    world.drag(e.clientX-dx,e.clientY-dy);dx=e.clientX;dy=e.clientY;
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(dragId===e.pointerId){dragId=undefined;world.grip(false)}
  };
  canvas.onwheel=e=>{if(!panel&&['pick','play'].includes(view)){e.preventDefault();world.scale(e.deltaY)}};
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();if(view==='play')pause();toast('图形设备中断，请等待恢复')});
  canvas.addEventListener('webglcontextrestored',()=>{world.resize();toast('画面已恢复')});
}
function advance(){
  let mask=tap;tap=0;
  for(const key of keys)mask|=codes[key];
  for(const v of points.values())mask|=v;
  if(!free&&run.inputs.at(-1)?.[1]!==mask)run.inputs.push([state.tick,mask]);
  step(state,mask);
  if(state.event?.tick===state.tick){
    run.waves++;run.largest=Math.max(run.largest,state.event.height);if(state.event.quality==='perfect')run.perfect++;
  }
  if(state.dead)wreck();
}
function draw(t){
  // Browser compositors may deliver 1 Hz frames to a visible, occluded window.
  // Physics always advances at 60 steps per elapsed second. Limit the visual
  // integration step separately; hidden tabs already go through pause().
  const elapsed=Math.max(0,(t-lastTime)/1000);lastTime=t;
  const dt=Math.min(.12,elapsed);
  if(document.hidden||panel)return;
  if(view==='pick'){
    const fx=world.frame(dt);sound.sync(preview,fx,false);
  }else if(view==='play'){
    remainder+=Math.min(elapsed,1.75);
    while(remainder>=1/60&&!state.dead){remainder-=1/60;advance()}
    if(view==='play')hud(state);
    const fx=world.frame(dt,death);sound.sync(state,fx,true);
  }else if(view==='wreck'){
    death+=Math.min(elapsed,1.75);
    const fx=world.frame(dt,death);sound.sync(state,fx,true);
    visible('skip',death>1.08);
    if(death>=5.55)end();
  }else if(view==='result'){
    if(death<11){death+=Math.min(elapsed,1.75);world.frame(dt,death)}
  }
}
function loop(t){
  draw(t);requestAnimationFrame(loop);
}
function progress(n,text){
  set('loading',text);set('percent',n+'%');el('loadBar').style.width=n+'%';
}
async function boot(){
  const started=clock();
  wire();initBoard(ship);
  progress(10,'观测风向');
  await el('cover').decode().catch(()=>{});
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  world=await createWorld(canvas,el('anvil').src,progress);
  progress(100,'航道就绪');
  await new Promise(done=>setTimeout(done,Math.max(260,1900-(clock()-started))));
  stage='ready';home(ship);requestAnimationFrame(loop);
}
el('loadRetry').onclick=()=>location.reload();
boot().catch(error=>{
  stage='error';
  set('loading',/WebGL/i.test(error.message)?'需要支持 WebGL 2 的浏览器，请打开硬件加速':'未能初始化海面，请重试');
  set('percent','');visible('loadRetry');console.error(error);
});
if(__TEST_BUILD__)window.testSea={
  info:()=>({view,panel,stage,ship,state:state&&{...state},free,death,run:run&&{waves:run.waves,ticks:run.state.tick,largest:run.largest,changes:run.inputs.length},render:world?.info()}),
  fastForward:(n,mask=0)=>{for(let i=0;i<n&&view==='play'&&!panel;i++){tap=mask;advance()}return state.tick},
  advancePicture:(seconds)=>{for(let i=0;i<seconds*10;i++)draw(lastTime+100)},
};
