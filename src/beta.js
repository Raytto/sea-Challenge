import {SeaBridge} from './frame-time.js';
import {demoClock} from './tide.js';
import {el,visible,set} from './navigation.js';
import {randomSeed} from './leader.js';
import {trial,trialStep,seaRace,onboard,suitcases,rescue} from './beta-rules.js';
import {trialObjects} from './beta-art.js';
import {makeHUD,cockpit,scores} from './beta-hud.js';
import {reefLink,blendFrame} from './beta-link.js';

const plans={
  courier:{
    name:'浪尖急送',tag:'01  /  快艇计时赛',goal:'44 秒内送到药品',
    lead:'穿越 7 列浪，至少过 5 道灯门。药箱完好度不能归零。',
    keys:[['W · A D','冲向两盏灯之间，松开方向键回正。'],['松 W','浪尖前约 1 秒收油。太快会重摔，漏门另扣 12%。'],['再按 W','稳稳过门后立刻补油，获得短暂加速。']],
    pad:['RT · 左摇杆','松 RT','再按 RT'],launch:'接下急件'
  },
  pearls:{
    name:'深海夺珠',tag:__ONLINE__?'02  /  1–6 人竞速':'02  /  单人竞速',goal:'72 秒，把黑珍珠送回灯塔',
    lead:'单人拿到 18 分过关。'+(__ONLINE__?'多人比入账分数，可以撞落对方的珠子。':'')+'船上的珠子不算分。',
    keys:[['W A S D','按小地图方向移动，靠近青色光球收珠。C 切换俯视。'],['回金圈','一次交 1–5 颗，得 1、3、6、10、15 分。'],['空格','冲刺。带 2 颗就能招来触须，红圈锁定再冲出去！']],
    pad:['左摇杆','回金圈','A'],launch:'单人夺珠'
  },
  raft:{
    name:'一板难求',tag:'03  /  ROSE 海上摆渡',goal:'46 秒后，至少带 7 只乘客靠岸',
    lead:'10 只小动物和 3 件行李要搭这块板。板子歪了乘客会滑走，翻板就全完了。',
    keys:[['A D','哪边沉，就往另一边压。让白点留在绿区。'],['空格','稳住 1 秒，接住重物或顶住侧浪。'],['F','扔掉行李减重。也可以留着配平，每件加 1 分。']],
    pad:['左摇杆','A','X'],launch:'开张揽客'
  }
};
const button=(id,t,cls='action primary')=>'<button id="'+id+'" class="'+cls+'">'+t+'</button>';
const footer='<div class="twins">'+button('betaHome','返回首页','flat')+'</div>';

export function createTrials(ctx){
  const {crew,world,sound,show,dialog,close}=ctx;
  let g,link,local,bridge,mode,plan,wasOnline=false,held=0,remain=0,lastSignal,ended=false;
  const hud=makeHUD(),bests=new Map();
  function record(){
    if(!g.win)return '';
    const p=g.reef?.players[g.seat],key=mode+(wasOnline?'-multi':'');
    const points=p?p.score:mode==='raft'?onboard(g)*3+suitcases(g):g.cargo*1e4-g.tick;
    const label=mode==='courier'?g.cargo+'%　'+(g.tick/60).toFixed(2)+' 秒':points+' 分';
    const old=bests.get(key);
    if(!old||points>old.points)bests.set(key,{points,label});
    const best=bests.get(key);
    return '<p class="betaBest">'+(old&&best!==old?'刷新本页纪录':'本页最佳')+'　'+best.label+'</p>';
  }
  function reset(){
    link?.stop();link=null;
    if(g){world().extra(null);g=null}
    if(__ONLINE__)crew.badge('selfPlate',null);
    hud.hidden=true;hud.classList.remove('finished');ended=false;held=remain=0;
  }
  function home(){
    reset();ctx.home();
  }
  function briefing(){
    const pad=ctx.pad();
    return '<div class="brief"><b>'+plan.tag+'　·　BETA</b><h3>'+plan.goal+'</h3><p>'+plan.lead+'</p>'+
      plan.keys.map(([key,action],i)=>'<div><kbd>'+(pad?plan.pad[i]:key)+'</kbd><span>'+(pad?action.replace('C 切换','Y 切换'):action)+'</span></div>').join('')+'</div>';
  }
  function open(id){
    if(!Object.hasOwn(plans,id)||crew?.live)return;
    plan=plans[id];mode=id;
    const group=__ONLINE__&&id==='pearls';
    dialog('betaIntro',plan.name,briefing()+
      (group?button('betaMatch','多人夺珠 · 自动匹配'):'')+
      button('betaGo',plan.launch,group?'action secondary':'action primary')+
      '<small class="betaFine">'+(group?'等待 15 秒无人加入，自动转入单人练习。':'')+'试验玩法不计入生存榜。</small>');
    if(group)el('betaMatch').onclick=match;
    el('betaGo').onclick=()=>start();
  }
  function start(x){
    if(!x)reset();
    const names=x?.roster;
    g=trial(mode,x?.seed??randomSeed(),names?.length||1,x?.index??0);
    local=demoClock(g,trialStep);
    bridge=null;wasOnline=!!x;ended=false;held=remain=0;lastSignal=g.said;
    g.names=names;g.drawOverlay=cockpit(g,plan.name);
    sound.unlock();sound.reset();sound.start();
    ctx.mount(g.s);
    show('play');visible('hud',false);hud.hidden=false;
    if(__ONLINE__&&x)crew.badge('selfPlate',names[g.seat]);
    world().extra(scene=>trialObjects(scene,g));
    world().frame(0);
  }
  function match(){
    if(!__ONLINE__)return;
    reset();close();ctx.enter();
    crew.identity(()=>{
      dialog('betaWait','深海夺珠','<div class="brief"><b>多人竞速　·　BETA</b><h3 id="betaWaiting">连接灯塔…</h3>'+
        '<p>2–6 人同海抢珠。两人到齐后倒数 5 秒。无人加入时，自动切换到本地练习。</p></div>'+
        button('practiceNow','直接单人练习','action secondary')+footer);
      el('practiceNow').onclick=()=>start();el('betaHome').onclick=home;
      try{
        link=__ONLINE__?reefLink({
          wait:x=>set('betaWaiting',x.count+' / 6 人　·　'+x.left+' 秒后'+(x.count===1?'单人出发':'开赛')),
          practice:()=>{start();ctx.toast('无人加入，已切换到本地练习')},
          start,fail:lost,
          local:r=>{
            link=null;
            bridge=new SeaBridge(g.tick,r.tick);
            g.reef=r;seaRace(g,r.tick);local=demoClock(g,trialStep);
            ctx.toast('只剩你一人，保留本局进度，改为单人 18 分目标');
          },
          final:f=>{link=null;blendFrame(g,f,0,0);end()}
        }):null;
      }catch{lost()}
    });
  }
  function lost(){
    link=null;ended=true;
    dialog('betaLost','暂时连不上灯塔','<p>多人连接已中断。可以重新匹配，或马上单人出航。</p>'+
      button('rematch','重新匹配')+button('singleBeta','单人出航','action secondary')+footer);
    el('betaHome').onclick=home;el('singleBeta').onclick=()=>start();
    el('rematch').onclick=()=>{home();match()};
  }
  function end(){
    if(ended)return;
    ended=true;
    hud.classList.add('finished');
    let score,details,tip;
    if(mode==='courier'){
      score=g.cargo+'% 药品　'+(g.tick/60).toFixed(2)+' 秒';
      details='通过 '+g.passed+' 道浪门　平稳过门 '+g.perfect+' 次';
      tip=g.win?g.cargo===100?'药箱完好！试试守住 100%，再快一秒。':'先保药品，再拼时间。看看能否满箱送达。':
        !g.cargo?'到浪尖前提前松开油门，过门后立即补油。':g.stage<7?'别一直慢行。在浪与浪之间加足油门。':'两盏灯之间才算过门，先转向，再收油。';
    }else if(mode==='raft'){
      const count=onboard(g),bags=suitcases(g);
      score=count+' 只乘客　'+(g.win?3*count+bags:0)+' 分';
      details='乘客 × 3 分　行李 × 1 分　留箱 '+bags+' 件';
      tip=g.win?bags?'连行李也到岸了，看来能涨票价。':'下趟留一只箱子配重，还能多得 1 分。':count<rescue?'沉哪边就往另一边压，顶不住再扔箱子。':'别让白点滑出红区，空格可以短暂稳板。';
    }else{
      const p=g.reef.players[g.seat];
      score=p.score+' 分入账　最高单笔 '+p.best+' 分';
      details='送回 '+p.banked+' 颗　遗失 '+p.loss+' 颗　撞落 '+p.steals+' 颗';
      tip=g.win?'留一点冲刺，红圈锁定时还能再捞一颗。':'带够两三颗就回金圈，最后一趟别贪心。';
    }
    dialog('betaDone',g.headline,'<div class="brief"><b>'+plan.name+'　·　BETA</b><h3>'+score+'</h3>'+
      '<p>'+details+'</p><div id="reefStandings"></div><p>'+tip+'</p>'+record()+'</div>'+
      button('betaAgain',wasOnline?'再匹配一局':'再试一次')+footer);
    if(wasOnline)scores(g,el('reefStandings'));
    el('betaAgain').onclick=()=>{if(wasOnline){home();match()}else start()};
    el('betaHome').onclick=home;
  }

  function pause(){
    if(!g||ended)return;
    dialog('betaPause',link?'多人比赛继续计时':'暂时停航',briefing()+button('betaContinue','继续航行')+
      (link?'':button('betaRestart','重新出发','action secondary'))+footer);
    el('betaHome').onclick=home;el('betaContinue').onclick=close;
    if(!link)el('betaRestart').onclick=()=>start();
    link?.send(0);
  }
  function dismiss(panel){
    if(panel==='betaWait'||panel==='betaDone'||panel==='betaLost'){home();return true}
    return false;
  }
  function render(t,dt){
    const fx=world().frame(dt);
    if(!ctx.panel())sound.sync(g.s,fx,true);
    ctx.rain(t,fx,g.s);
    if(lastSignal!==g.said&&g.said>=0){
      lastSignal=g.said;
      if(!ctx.panel()){
        sound.click();if(g.shake>.24)ctx.rumble(Math.min(.85,g.shake));
      }
    }
    if(g.done)end();
  }
  function frame(t,dt,mask){
    if(!g||ended)return;
    if(link)link.render(g,dt,mask);
    else{
      if(ctx.panel()){held=0;return}
      remain+=dt;held|=mask;
      while(remain>=1/60&&!g.done){
        local.step(mask|held);held=0;remain-=1/60;
      }
    }
    if(__ONLINE__&&bridge&&!g.done){
      bridge.step(g.tick);
      bridge.draw(g.s,()=>render(t,dt));
    }else render(t,dt);
  }
  function boot(){
    for(const b of document.querySelectorAll('[data-demo]'))b.onclick=()=>open(b.dataset.demo);
    el('betaPause').onclick=pause;
    if(__ONLINE__){
      addEventListener('pagehide',()=>{if(link)link.stop()});
      const deep=location.hash.slice(1);
      if(Object.hasOwn(plans,deep)&&!crew.live){ctx.enter();open(deep)}
    }
  }
  return {boot,pause,dismiss,frame,get active(){return !!g},get online(){return !!link},
    neutral(){held=0;link?.send(0)},
    ...(__TEST_BUILD__?{data:()=>g,step:(n,input)=>{
      if(!g||link||ended||ctx.panel())return;
      for(let i=0;i<n&&!g.done;i++)local.step(input);
      render(performance.now(),Math.min(.1,n/60));
    }}:{})};
}
