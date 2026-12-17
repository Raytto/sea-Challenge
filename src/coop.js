import {hud,el,set,visible,conditionReport,configureHud,icon,label} from './navigation.js';
import {validateName} from './leader.js';
import {namePad} from './pad-menu.js';
import {avatar,avatarLabel} from './coop-avatar.js';
import {scorePanel,displayUser} from './coop-score.js';
import {linkSea,remembered,coopRequest} from './coop-link.js';
import {LocalPilot} from './coop-local.js';
import {Pilot,Passage} from './coop-pilot.js';
import {SHIPS} from './sim.js';

const seconds=x=>[Math.floor(x/60),Math.floor(x%60)].map(n=>String(n).padStart(2,'0')).join(':');
const clock=()=>performance.now();
const active=r=>['ALIVE','OFFLINE'].includes(r.status);

const action=(id,text,cls='primary action')=>'<button id="'+id+'" class="'+cls+'">'+text+'</button>';

export function createCoop(ctx){
  const {dialog,world,sound,toast,clear,close}=ctx;
  let pick=false,activeSea=false,profile={avatarId:0,displayName:'',roomCode:''},connecting=false;
  let passage=new Passage(),pilot,status,roster=[],scene='',events=[],focus=0;
  let readyAt=0,alive=0,total=0,expected=0,phase='',restartAt=0,lastSupply,film,death=0,stored,room,err;
  let delivery=null,checkpointAt=0;
  let tick0=0,result,settled=false,watching=false,flash=0;
  const wire=linkSea({baseline,batch,message,failed,link});
  const table=scorePanel({canWatch:()=>wire.ready&&!!pilot,canReview:()=>passage.ready,
    again:()=>exit(true),home:()=>exit(false),watch:startWatch,review});
  function hide(){
    for(const id of ['voyageBar','deckWatch','signal','harbor','crewPlayback','lostSea'])visible(id,false);
  }
  function reset(){
    delivery=null;wire.stop();hide();table.stop();world()?.coop(null);
    passage=new Passage();status=pilot=film=stored=result=null;room=phase=scene='';roster=[];events=[];
    settled=watching=connecting=activeSea=pick=false;tick0=focus=flash=death=restartAt=0;
    err=null;sound.silent();clear();close();
  }
  function exit(again){
    reset();profile.roomCode='';
    if(again)select();
    else ctx.home();
  }
  function select(){
    pick=true;ctx.pick(false,true);
    set('chartOver','合作挑战　/　1–30 人');
    set('mission','单人本地航行，第二人加入后同海试航。出航时按人数开局。');
    el('launch').innerHTML='下一步 · 选择头像 '+icon('right');
  }
  function edit(){
    const ship=ctx.ship();
    dialog('crewProfile','加入合作挑战',
      '<p class="stats">'+SHIPS[ship].name+'　·　先选择头像，再填写用户名</p>'+
      '<div id="figurehead" role="group" aria-label="选择头像"></div>'+
      '<div id="crewForm"><label>用户名<input id="crewName" autocomplete="off" maxlength="24" placeholder="1–12 字" disabled></label>'+
      '<label>房间码（选填）<input id="invite" autocomplete="off" maxlength="6" placeholder="留空自动匹配" autocapitalize="characters"></label>'+
      '<div class="vignette"><span id="previewFace"></span><b id="previewUser"></b></div>'+
      '<small>头像和用户名会显示在船上方、观战画面和当局榜。是否发布到全服榜，完赛后由你决定。</small>'+
      '<div id="joinError" role="alert" hidden></div></div>'+action('joinSea','加入挑战')+action('joinAnother','改为快速加入','flat action'));
    visible('joinAnother',false);
    const name=el('crewName'),code=el('invite');
    name.value=profile.displayName;code.value=profile.roomCode;
    function preview(){
      profile.displayName=name.value;profile.roomCode=code.value.trim().toUpperCase();
      set('previewUser',name.value.trim()||'你的船顶名牌');
      el('joinSea').disabled=connecting||!profile.avatarId||!name.value.trim();
    }
    const choose=n=>{
      profile.avatarId=n;name.disabled=!n;
      el('previewFace').replaceChildren(avatar(n,27));
      for(const b of el('figurehead').children)b.setAttribute('aria-pressed',+b.dataset.face===n);
      preview();
    };
    for(const id of [1,2,3]){
      const b=document.createElement('button');
      b.dataset.face=id;b.id='face'+id;b.setAttribute('aria-label',avatarLabel(id));
      b.append(avatar(id,58),avatarLabel(id));b.onclick=()=>choose(id);el('figurehead').append(b);
    }
    choose(profile.avatarId);name.oninput=code.oninput=preview;
    for(const input of [name,code])input.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();el('joinSea').focus()}
    };
    el('joinAnother').onclick=()=>{code.value='';preview();join()};
    el('joinSea').onclick=join;
    if(err)showProblem(err);
  }
  function showProblem(e){
    if(!el('joinError'))return;
    set('joinError',e.message);visible('joinError');
    visible('joinAnother',['ROOM_FULL','ROOM_STARTED'].includes(e.code));
    el('joinError').scrollIntoView({block:'nearest'});
  }
  function padEdit(id){
    const field=el(id);
    namePad(dialog,()=>{
      if(id==='crewName')profile.displayName=field.value;
      else profile.roomCode=field.value.slice(0,6).toUpperCase();
      edit();
    },field,id==='crewName'?'填写用户名':'填写六位房间码');
  }
  async function join(){
    if(connecting)return;
    let data;
    try{
      if(!profile.avatarId)throw Error('请先选择头像');
      const displayName=validateName(profile.displayName);
      if(profile.roomCode&&!/^[0-9A-F]{6}$/.test(profile.roomCode))throw Error('请输入 6 位房间码');
      data={...profile,displayName,ship:ctx.ship(),avatarSetVersion:1};
    }catch(e){showProblem(e);return}
    err=null;connecting=true;hide();visible('joinError',false);visible('joinAnother',false);
    set('joinSea','正在进入夜海…');el('joinSea').disabled=true;
    for(const b of el('panel').querySelectorAll('input,button'))b.disabled=true;
    try{await wire.start(data)}
    catch(e){connecting=false;err=e;if(ctx.where()==='crewProfile')edit()}
  }
  function abortJoin(){
    if(!connecting)return;
    connecting=false;wire.stop();
  }
  function link(left){
    if(status?.localSolo){visible('signal',false);return}
    if(left===null){visible('signal',false);if(!result)toast('重连成功，已同步船况');return}
    visible('signal');set('signal','连接中断，正在重连　·　保留 '+Math.ceil(left/1000)+' 秒');
  }
  async function failed(e,record){
    if(!activeSea&&ctx.where()==='crewProfile'){
      connecting=false;err=e;edit();return;
    }
    if(result&&e.code==='SERVICE_LOST'){showResult();return}
    if(record&&e.code!=='STALE_CONNECTION'){
      try{
        const q=await coopRequest('matches/'+encodeURIComponent(record.matchId)+'/result',null,record,3000);
        if(q.result?.valid&&activeSea){
          stored=record;complete({...q,result:{...q.result,saved:true}},true);return;
        }
      }catch{}
    }
    hide();world()?.coop(null);sound.silent();scene='lost';connecting=false;activeSea=true;
    ctx.show('lost');visible('lostSea');
    const timeout=['QUEUE_EXPIRED','RESUME_EXPIRED'].includes(e.code);
    set('lostTitle',timeout?'重连失败':e.code==='STALE_CONNECTION'?'已在其他页面接管':'航程中断');
    set('lostReason',e.message);set('lostAgain','重新开始');
    el('lostAgain').onclick=()=>{if(e.code==='RULES_MISMATCH')location.reload();else exit(true)};
    el('lostHome').onclick=()=>exit(false);
  }
  function updateStatus(next){
    status=next;alive=next.alive??0;total=next.total??0;
    expected=clock()+(next.waitMs||0);readyAt=clock()+(next.startInMs||0);
    phase=next.state;
    if(next.profile)profile={...profile,...next.profile,roomCode:''};
  }
  function setRoster(list){
    const prior=roster;
    roster=list||[];
    for(const row of roster)if(prior.some(a=>a.seatId===row.seatId&&a.lifeId!==row.lifeId))pilot?.forget?.(row.seatId);
    if(phase==='WAITING'||phase==='QUEUED')total=roster.length;
    if(!roster.some(s=>s.seatId===focus&&active(s)))focus=0;
    const living=roster.filter(active);
    set('rosterCount','海面上　'+living.length+' 艘');
    const roll=el('shipRoll'),y=roll.scrollTop;
    roll.replaceChildren(...living.map(s=>{
      const b=document.createElement('button'),span=document.createElement('span'),n=document.createElement('small');
      b.dataset.seat=s.seatId;b.setAttribute('aria-pressed',focus===s.seatId);
      span.textContent=displayUser(s,roster);b.title=span.textContent+' · '+SHIPS[s.ship].name;
      n.textContent=s.status==='OFFLINE'?'离线':String(s.seatId).padStart(2,'0');
      b.append(avatar(s.avatarId,24,s.avatarSetVersion),span,n);b.onclick=()=>follow(s.seatId);return b;
    }));roll.scrollTop=y;
  }
  function follow(id){
    focus=id||0;
    for(const b of el('shipRoll').children)b.setAttribute('aria-pressed',+b.dataset.seat===focus);
    if(!focus)world().center();
  }
  function watchUI(){
    ctx.show('watch');scene='watch';
    hide();visible('deckWatch');
    set('watchTitle',result?'合作挑战　/　观战':'试航已满　/　排队观战');
    set('watchExit',result?'返回结算':'取消排队');
    el('watchExit').onclick=result?showResult:cancel;
    el('overhead').onclick=()=>follow(0);
  }
  function baseline(m,recovered){
    const oldPhase=phase,oldRoom=room,oldStatus=status;
    const previous=pilot;
    updateStatus(m.status);
    activeSea=true;connecting=pick=false;room=m.roomId;
    const isQueue=phase==='QUEUED',playing=phase==='RUNNING',finished=phase==='FINISHED';
    const transitioning=oldRoom!==room||oldPhase!==phase;
    const local=!!(m.self&&(status.localTrial||status.localSolo));
    // Refresh and short reconnects must not recreate rigs, reset a camera
    // angle or throw away the wave phase in the same life.
    const sameLife=!transitioning&&previous&&oldStatus.lifeId===status.lifeId&&
      oldStatus.phaseEpoch===status.phaseEpoch&&previous.id===(m.self?.seatId||0)&&
      !finished&&!restartAt&&m.type!=='Respawn'&&scene===(isQueue?'watch':'sea');
    if(sameLife&&local&&previous.local){setRoster(m.roster);return}
    if(sameLife&&!previous.local&&!local){
      previous.rebase(m,clock());setRoster(m.roster);return;
    }
    events=[];focus=0;death=restartAt=0;
    pilot=local?new LocalPilot(m,clock()):new Pilot(m,clock());
    if(status.localSolo)checkpointAt=clock()+12000;
    setRoster(m.roster);
    if(!finished)passage=new Passage();
    if(finished&&!watching){
      stored=wire.session;
      complete({result:m.status.result,rows:m.status.rows},true);return;
    }
    hide();clear();sound.reset();
    if(isQueue||finished){
      watchUI();ctx.mount(pilot.s,true);
      return;
    }
    scene='sea';ctx.show('play');ctx.mount(pilot.s,false);
    sound.start();configureHud(pilot.s);
    visible('sandbox',false);visible('challengeId');visible('voyageBar');
    visible('trialClock',!playing);visible('crewCode',!playing);
    visible('helmGuide',playing);visible('journey',playing);
    set('modeName',playing?(status.localSolo?'单人':'合作'):'试航');
    el('trialClock').querySelector('small').textContent=local?'本地试航，队友加入后同步':'试航可互撞，出航时全船修复';
    set('crewCode','房间码　'+status.roomCode+'　复制');
    el('crewCode').onclick=async()=>{
      try{await navigator.clipboard.writeText(status.roomCode);toast('已复制房间码')}
      catch{toast('房间码　'+status.roomCode)}
    };
    if(playing&&transitioning&&!recovered){
      flash=world().reduced?0:.4;
      toast(total>1?'全船修复　·　'+total+' 人出航':'单人出航　·　本地计时，结束后核验');
    }else if(oldPhase==='QUEUED')toast('已入场，现在可以驾驶');
    else if(m.type==='Respawn')toast('试航船已修复');
    else if(oldPhase==='WAITING'&&phase==='WAITING'&&oldStatus.localTrial!==status.localTrial)
      toast(local?'队友离开，回到本地试航':'队友加入，试航船重新编队');
    else if(!recovered)toast('已进入试航，出航后开始计时');
  }
  function batch(b,rtt){
    if(!pilot||pilot.local)return;
    if(phase==='RUNNING'||result)alive=b.alive;
    pilot.batch(b,clock(),rtt);
  }
  function message(e){
    if(e.type==='QueueStatus'){updateStatus(e);return}
    if(e.type==='RosterBaseline'){setRoster(e.entries);return}
    if(e.type==='Error'){toast(e.message);return}
    if(!pilot)return;
    if(!pilot.local)pilot.event(e);
    if(e.type==='SoloLimit'){toast('航程已超出成绩核验上限，仍可继续驾驶');return}
    if(e.type==='World'||e.type==='Motion')return;
    if(e.type==='Refit'){
      if(e.lifeId===status.lifeId){
        pilot.refit=e;
        for(const k of ['rig','cabin','strike','strikes','claims'])if(k in e)pilot.s[k]=e[k];
      }return;
    }
    if(e.type==='ResultSaved'){if(result){result.saved=true;if(settled)table.saved()}return}
    if(e.type==='PersonalResult'){complete(e);return}
    if(e.type==='FinalStandings'){
      alive=0;
      if(result){result.rows=e.rows;if(settled)table.localTable(e.rows);if(watching)showResult()}return;
    }
    if(e.type==='Sunk'||e.type==='Abandoned'){
      if(e.alive!=null)alive=e.alive;
      if(e.seatId===pilot.id&&e.respawnAt){
        restartAt=e.respawnAt;clear();toast('试航沉船　·　2 秒后重新入水');
      }
      if(result&&scene==='result')table.refresh();
    }
    if(e.type==='RepairApplied'&&e.seatId===pilot.id){
      const s=pilot.s;
      if(!pilot.local&&!s.claims.includes(e.id))s.claims.push(e.id);
      if(!pilot.local&&e.part){
        s.parts[e.part]=e.partAfter;
        if(e.patchedUntil)s.patches[e.part]=e.patchedUntil;
      }
      if(!pilot.local)s.health=e.hp;
      toast(s.id==='swim'?'拾获浮木，恢复体力':e.patchedUntil?'已用浮木暂时堵住破口':'拾获浮木，已修补'+(label(s.id,e.part)||'破损处'));
    }
    if(e.type==='SupplyMarked'&&e.seatId!==pilot.id)toast('同伴标出了浮木');
    if(e.type==='CollisionResolved'){
      const hit=e.ships.find(hit=>hit.seatId===pilot.id);
      if(hit){
        pilot.s.collision={...hit,tick:e.tick};
        if(hit.loss>.002||hit.hp<pilot.s.health-.003){
          sound.collision?.(hit.loss||.04);
          ctx.rumble(.32);
          toast(pilot.s.id==='swim'?'相撞，消耗体力':(label(pilot.s.id,hit.part)||'船体')+'相撞受损');
        }
      }
    }
    if(events.length<64)events.push(e);
  }
  function view(now){
    return {watch:pilot.watch,focus,self:pilot.id,waiting:pilot.s.waiting,countdown:Math.max(0,(readyAt-now)/1000),
      roomId:room,tick:pilot.s.tick,roster,boats:pilot.boats(roster,now),supplies:pilot.cargo(),onFocus:follow,
      events:events.splice(0)};
  }
  function complete(e,immediate=false){
    if(!e.result?.valid){
      const timeout=e.result?.status==='TIMEOUT';
      failed({code:timeout?'RESUME_EXPIRED':'SERVICE_INTERRUPTED',message:timeout?'离线时间过长，已退出本次挑战':'对局服务中断，本次航程不计成绩'});return;
    }
    settled=false;result=e.result;stored=stored||wire.session;
    result.rows=e.rows;phase='FINISHED';clear();close();
    if(!immediate&&pilot&&e.self){
      if(e.world)pilot.world(e.world);
      Object.assign(pilot.s,e.self,{dead:true,reason:result.reason});
      passage.take(pilot.s,view(clock()));
      hide();ctx.show('wreck');scene='sinking';death=.001;set('loss',result.reason);
      visible('skip');ctx.rumble(.88);
    }else showResult();
  }
  function showResult(){
    if(!result){
      if(delivery){visible('signal');set('signal','正在核验本地航程…');visible('skip',false)}
      return;
    }
    // The water stays frozen behind the table, but the spectator layer
    // must release nameplates, repair markers and clickable follow targets.
    hide();clear();world()?.coop(null);watching=false;film=null;
    scene='result';ctx.show('crewResult');sound.silent();
    if(settled)table.return();
    else{settled=true;table.show(result,result.rows||[],stored)}
  }
  function startWatch(){
    if(!wire.ready)return;
    watching=true;wire.baseline();
  }
  function review(){
    if(!passage.ready)return;
    hide();ctx.show('crewFilm');scene='film';
    const initial=passage.sample(0);
    film={s:initial.s,t:0,rate:1};
    world().mount(film.s,false,true);sound.reset();sound.unlock();
    visible('crewPlayback');set('crewSlow','原速');
    el('crewFilmExit').onclick=showResult;
    el('crewSlow').onclick=()=>{film.rate=film.rate===1?.5:1;set('crewSlow',film.rate===1?'原速':'慢放 ×0.5')};
  }
  async function cancel(){
    if(!activeSea)return;
    try{await wire.leave();exit(false)}
    catch(e){
      if(e.code==='ALREADY_ADMITTED'){toast('已经入场，现在可驾驶');return}
      toast('尚未确认退出，请重试');
    }
  }
  function pause(){
    if(scene!=='sea')return;
    wire.steer(0,pilot.s.tick);
    dialog('sailing',status.localSolo?'单人航行暂停':'联机航行中',
      (status.localSolo?'<p>本局在本机运行。返回后继续计时，结束时再联网核验。</p>':'<p class="warn">菜单打开时海面仍在变化，船只继续航行。</p>')+
      conditionReport(pilot.s)+action('continue','继续驾驶')+'<div class="twins">'+action('how','驾驶指南','action secondary')+action('lookOptions','镜头设置','action secondary')+'</div>'+
      action('lowFx',world().reduced?'闪电与震动已减弱':'减弱闪电与震动','action secondary')+
      action('abandon','退出本局','flat action'));
    el('lowFx').onclick=()=>set('lowFx',world().calm()?'闪电与震动已减弱':'减弱闪电与震动');
    el('continue').onclick=close;el('how').onclick=ctx.manual;el('lookOptions').onclick=ctx.settings;
    el('abandon').onclick=()=>{
      dialog('leave','退出合作挑战','<p>退出后不能继续本局，也不会记录本次生存时间。</p>'+
        action('stay','返回驾驶')+action('leaveNow','确认退出','flat action'));
      el('stay').onclick=close;el('leaveNow').onclick=cancel;
    };
  }
  function mark(){if(lastSupply&&!pilot?.local)wire.mark(lastSupply.id)}
  function deck(d,s,t){
    const trial=phase==='WAITING';
    visible('crewCount',trial||total>1);
    if(trial){
      set('crewCount',total+' / 30　试航');
      const left=Math.ceil(d.countdown);
      set('readyIn',seconds(left));el('trialClock').classList.toggle('finalCount',left<=10);
      if(left<=10&&tick0!==left){tick0=left;if(left<=3)sound.click()}
    }else set('crewCount',alive+' / '+total+'　在航');
    const dist=p=>Math.hypot(p.x-s.x,p.z-s.z);
    lastSupply=d.supplies.filter(p=>p.marked||!p.claimed&&dist(p)<=180)
      .sort((a,b)=>Number(b.marked)-Number(a.marked)||dist(a)-dist(b))[0];
    visible('timber',!!lastSupply&&!trial);
    if(lastSupply){
      const p=lastSupply,a=Math.atan2(p.x-s.x,s.z-p.z)-s.heading;
      const dir=['↑','↗','→','↘','↓','↙','←','↖'][(Math.round(a*4/Math.PI)%8+8)%8];
      const label=p.claimed?(s.id==='swim'?'已恢复':'已修补'):p.marked?'队友标记':'浮木';
      const hint=pilot.local?'':p.marked?' · '+Math.ceil((p.markedUntil-s.tick)/60)+' 秒':' · '+(ctx.pad()?'X':'F')+' 标记';
      set('timber',dir+' '+label+' '+Math.round(dist(p))+' m'+hint);el('timber').disabled=pilot.local||p.marked;
    }
    if(flash>0)el('hit').style.opacity=Math.max(Number(el('hit').style.opacity)||0,flash);
  }
  function frame(t,dt,mask){
    if(!activeSea||!pilot||scene==='result'||scene==='lost')return;
    if(scene==='film'){
      film.t+=dt*film.rate;
      const data=passage.sample(film.t);
      if(!data)return showResult();
      Object.assign(film.s,data.s);world().coop(data.view);
      const fx=world().frame(dt*film.rate);
      sound.sync(film.s,fx,true);ctx.rain(t,fx,film.s);return;
    }
    if(scene==='sinking'){
      death+=dt;
      const fx=world().frame(dt,death);
      sound.sync(pilot.s,fx,true);ctx.rain(t,fx,pilot.s);
      if(death>=3.7)showResult();
      return;
    }
    const s=pilot.s;
    if(pilot.local){
      if(status.localSolo&&ctx.panel()){pilot.update(t,0);return}
      if(!restartAt)pilot.control(mask);
      pilot.update(t,dt);
      for(const e of pilot.drain())message(e);
      if(s.dead){
        if(!pilot.trial){settleLocal();return}
        if(!restartAt){restartAt=t+2000;clear();toast('试航结束　·　2 秒后重新入水')}
        if(t>=restartAt){
          const fresh=pilot.respawn(t);
          restartAt=death=0;sound.reset();ctx.mount(fresh,false);configureHud(fresh);return;
        }
      }else if(status.localSolo&&t>=checkpointAt)checkpoint();
    }else{
      if(!pilot.watch&&!restartAt)pilot.control(mask,wire.steer(mask,s.tick));
      pilot.update(t,dt);
    }
    if(restartAt){s.dead=true;death=Math.min(1.85,death+dt)}
    const data=view(t);
    if(scene==='watch'){
      if(phase==='QUEUED'){
        const left=seconds(Math.max(0,Math.ceil((expected-t)/1000)));
        set('watchTime','排队第 '+status.position+' 位');
        set('watchNote','预计 '+left+' 后进入下一房　·　'+roster.length+' 人试航');
      }else{
        set('watchTime',alive+' / '+total+'　在航');set('watchNote','跟随同伴继续航行');
      }
    }else if(!data.waiting&&s.tick>0&&(pilot.local||wire.ready))passage.take(s,data);
    const fx=pilot.render(()=>{
      world().coop(data);
      return world().frame(dt,death);
    });
    if(!ctx.panel())sound.sync(s,fx,!pilot.watch);
    ctx.rain(t,fx,s);
    if(!pilot.watch){
      hud(s,world().project);deck(data,s,t);flash=Math.max(0,flash-dt*1.7);
    }
    if(status.localSolo)visible('signal',false);
    else if(wire.ready&&clock()-wire.lastHeard>2100){visible('signal');set('signal','连接不稳，等待海况更新…')}
    else if(wire.ready)visible('signal',false);
  }
  function checkpoint(){
    if(scene!=='sea'||!status?.localSolo||!pilot?.local||pilot.limit||pilot.s.dead)return;
    checkpointAt=clock()+12000;
    wire.suspendSolo({ticks:pilot.tick,inputs:pilot.changes});
  }
  function settleLocal(){
    const proof=pilot.proof();
    if(!proof){failed({code:'LOCAL_LIMIT',message:'本地航程超出核验上限，无法提交本局成绩'});return}
    wire.finishSolo(proof);
    stored=wire.session;clear();close();hide();
    passage.take(pilot.s,view(clock()));
    ctx.show('wreck');scene='sinking';death=.001;
    set('loss',pilot.s.reason);visible('skip');ctx.rumble(.88);
    deliver(stored,false);
  }
  async function deliver(record,checkFirst){
    const token=delivery={},path='matches/'+encodeURIComponent(record.matchId);
    try{
      // Never repeat a write on an unknown outcome without reading the receipt.
      let q=checkFirst?await coopRequest(path+'/result',null,record):null;
      if(delivery!==token)return;
      if(q?.pending)throw Object.assign(Error('服务端正在核验，稍后可查回成绩'),{code:'BUSY'});
      if(!q?.result&&record.proof)q=await coopRequest(path+'/finish',record.proof,record,24000);
      if(delivery!==token)return;
      if(!q?.result?.valid)throw Object.assign(Error('无法核实本次航程'),{code:'INVALID_RESULT'});
      wire.sealed();stored=record;delivery=null;
      settled=false;result={...q.result,saved:true,rows:q.rows};phase='FINISHED';
      if(scene!=='sinking'||death>=3.7)showResult();
    }catch(e){
      if(delivery!==token)return;
      if(!checkFirst&&['NETWORK','STORE_UNAVAILABLE'].includes(e.code)){
        try{
          const q=await coopRequest(path+'/result',null,record);
          if(delivery!==token)return;
          if(q?.result?.valid){
            wire.sealed();delivery=null;stored=record;complete(q,true);return;
          }
        }catch{}
      }
      if(delivery!==token)return;
      delivery=null;
      await failed(e);
      if(['NETWORK','BUSY','SOLO_TOO_EARLY','STORE_UNAVAILABLE','TOO_FAST','SOLO_UNAVAILABLE','UNAVAILABLE'].includes(e.code)){
        set('lostTitle','本地航程已保留');set('lostAgain','重新核验');
        set('lostReason',e.message+'。重新核验会先查询本局回执，返回首页将放弃这次结算。');
        el('lostAgain').onclick=()=>{
          if(delivery)return;
          set('lostAgain','正在核验…');deliver(record,true);
        };
      }
    }
  }
  async function restoreLocal(last){
    await wire.restoreSolo(last);
    if(last.proof||last.finished){scene='restoring';return deliver(last,true)}
    const m=last.handoff,progress=last.progress;
    if(!progress?.ticks){baseline(m,true);return}
    const saved=new LocalPilot(m,clock());
    await saved.restore(progress,()=>new Promise(requestAnimationFrame));
    saved.at=clock();
    baseline(m,true);
    pilot=saved;
    ctx.mount(pilot.s,false);configureHud(pilot.s);toast('已恢复单人航程');
  }
  async function restore(){
    const last=remembered();
    if(!last)return;
    activeSea=connecting=true;stored=last;
    if(last.handoff){
      try{await restoreLocal(last)}
      catch(e){failed(e)}
      return;
    }
    if(last.matchId&&last.finished&&last.receipt){
      try{
        const q=await coopRequest('matches/'+encodeURIComponent(last.matchId)+'/result',null,last);
        if(!activeSea)return;
        if(q.result?.valid){
          connecting=false;
          if(q.phase==='CLOSED'||q.phase==='ABORTED'){complete({...q,result:{...q.result,saved:true}},true);return}
        }
      }catch{}
    }
    await wire.start(null,last);
  }
  function back(){
    if(!activeSea)return false;
    switch(scene){
      case 'watch': result?showResult():cancel();break;
      case 'film':case 'sinking':showResult();break;
      case 'lost':case 'result':exit(false);break;
      case 'sea':pause();break;
      default:exit(false);
    }
    return true;
  }
  function boot(){
    addEventListener('pagehide',checkpoint);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)checkpoint()});
    el('crewGate').onclick=select;el('timber').onclick=mark;
    const restoreRecord=remembered();
    if(restoreRecord){ctx.enter();restore()}
  }
  return {boot,frame,select,edit,back,abortJoin,pause,padEdit,mark,
    clearPick(){pick=false;abortJoin()},
    neutral(){if(activeSea&&pilot)wire.steer(0,pilot.s.tick)},
    refresh(){if(scene==='result')table.refresh();else if(scene==='sea'||scene==='watch')wire.baseline()},
    get live(){return activeSea},get choosing(){return pick},get scene(){return scene},
    info:()=>({scene,phase,seat:pilot?.id,total,alive,watching,room,
      seaFrame:pilot?.sea?.frame,forecast:pilot?.s?.waveHeight,tick:pilot?.s?.tick,st:wire.serverTick,status:status?.state,
      local:!!pilot?.local,trial:!!pilot?.trial,ready:wire.ready,phaseEpoch:status?.phaseEpoch,changes:pilot?.changes?.length,
      count:roster.length,focus,records:passage.frames.length,correction:pilot?.maxCorrection,rtt:wire.rtt})};
}
