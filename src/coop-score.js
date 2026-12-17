import {el,set,time,visible} from './navigation.js';
import {avatar} from './coop-avatar.js';
import {SHIPS} from './sim.js';
import {coopRequest} from './coop-link.js';

export function displayUser(person,rows){
  return person.displayName+(rows.some(r=>r!==person&&r.seatId!==person.seatId&&r.displayName===person.displayName)?
    ' #'+String(person.seatId).padStart(2,'0'):'');
}
const flag={ALIVE:'在航',OFFLINE:'断线保留',SUNK:'完赛',LEFT:'已退出',TIMEOUT:'离线超时',ABORTED:'对局中断'};
const status=r=>r.status==='ALIVE'||r.status==='OFFLINE';
const duration=t=>t==null?'—':time(t);
function card(r,peers,mine){
  const row=document.createElement('div');
  row.className='crewRow'+(mine?' mine':'');
  const rank=document.createElement('b'),name=document.createElement('div'),who=document.createElement('span');
  const detail=document.createElement('small'),value=document.createElement('time');
  rank.textContent=r.rank??'—';
  const tie=peers&&r.rank&&peers.some(other=>other!==r&&r.rank===other.rank);
  who.textContent=peers?displayUser(r,peers):r.displayName;
  who.title=who.textContent;
  const type=peers?SHIPS[r.ship].name+' · '+(flag[r.status]||'')+(tie?' · 并列':''):r.source==='classic'?'经典':'合作';
  detail.textContent=(mine?'我 · ':'')+type+(r.estimated?' · 预计':'');
  name.append(who,detail);
  value.textContent=duration(r.survivalTicks);
  row.append(rank,avatar(r.avatarId,26,r.avatarSetVersion),name,value);
  return row;
}
function replace(id,rows){
  const box=el(id),scroll=box.scrollTop;
  box.replaceChildren(...rows);box.scrollTop=scroll;
}
export function scorePanel(ctx){
  let voyage,auth,published=false,busy=false,scope='all',version='',persisted=false;
  let loop,round=0,remote=0,personal=0,request='',postError='';
  const path=()=> 'matches/'+encodeURIComponent(voyage.matchId);
  function hint(){
    const button=el('postCoop');
    button.disabled=busy||published||!persisted||!voyage?.valid;
    set('postCoop',published?'已发布':busy?'正在确认…':'发布到全服榜');
    set('publicHint',postError||(published?'此航次已公开，使用本局头像和用户名。':persisted?
      '自愿公开本次成绩。发布前预计名次仅自己可见。':'正在确认服务端保存结果…'));
  }
  function localTable(list){
    const alive=list.filter(status).length,me=list.find(r=>r.seatId===voyage.seatId);
    replace('localList',list.map(r=>card(r,list,r.seatId===voyage.seatId)));
    set('nowRank','当局排名 · '+list.length+' 人');
    set('roomPlace',(alive?alive+' 人在航　·　暂列 ':'最终名次 ')+(me?.rank??'—')+' / '+list.length);
    visible('watchAfter',alive>0&&ctx.canWatch());
  }
  function history(data){
    if(data.scope!==scope)return;
    if(version!==data.version){
      version=data.version;
      const people=data.rows.slice();
      if(data.me&&!people.some(r=>r.me))people.push(data.me);
      replace('globalList',people.map(r=>card(r,null,r.me)));
      if(!people.length)set('globalList','暂无公开航次');
    }
    const me=data.me;
    set('globalPlace',(scope==='all'?'全部规则':'合作同规则')+' · '+(me?(me.estimated?'预计':'当前')+'第 '+me.rank+' 名':'等待本船记录'));
    if(me){persisted=true;if(!me.estimated)published=true}
    hint();
  }
  async function local(){
    const id=++personal;
    try{
      const q=await coopRequest(path()+'/result',null,auth);
      if(id!==personal)return;
      if(q.result&&!q.pending)persisted=true;
      if(q.published){published=true;postError=''}
      if(q.rows?.length)localTable(q.rows);
      hint();
    }catch{
      if(id===personal)set('roomPlace','当局成绩稍后更新，可点击刷新');
    }
  }
  async function global(){
    const id=++remote;
    try{
      const data=await coopRequest('board?ship='+voyage.ship+'&scope='+scope+'&matchId='+encodeURIComponent(voyage.matchId),null,auth);
      if(id===remote)history(data);
    }catch{
      if(id!==remote)return;
      if(!version)set('globalList',persisted?'暂时无法读取，稍后重试':'正在读取本次航程…');
      set('globalPlace',scope==='all'?'全服排名暂不可用':'合作排名暂不可用');
    }
  }
  async function publish(){
    if(busy||published||!persisted||!voyage.valid)return;
    const id=round;
    busy=true;postError='';hint();
    try{
      if(!request)request=crypto.randomUUID();
      else {
        // Unknown outcome: read the receipt before retrying an idempotent request.
        const q=await coopRequest(path()+'/result',null,auth);
        if(id!==round)return;
        if(q.published){published=true;global();return}
      }
      const data=await coopRequest(path()+'/publish',{scope,requestId:request},auth,9000);
      if(id!==round)return;
      published=!!data.published;
      if(data.board?.scope===scope)history(data.board);else global();
    }catch(e){
      if(id!==round)return;
      postError='尚未确认上榜，正在查询回执';
      await local();
      if(id===round&&!published)postError='未确认发布结果，可重新点击查询';
    }finally{if(id===round){busy=false;hint()}}
  }
  function refresh(){
    if(!voyage)return;
    local();global();
  }
  function stop(){
    clearInterval(loop);round++;remote++;personal++;
    visible('harbor',false);
  }
  function show(result,localRows,ticket){
    stop();version='';voyage=result;auth=ticket;
    persisted=!!result.saved;published=false;busy=false;request='';scope='all';postError='';
    visible('harbor');el('logbook').scrollTop=0;visible('crewFilm',ctx.canReview());
    set('crewShip','合作挑战　/　'+SHIPS[result.ship].name);
    set('crewReason',result.reason||'航程结束');
    set('survived',duration(result.survivalTicks));
    const skill=result.ship==='swim'?'短潜':result.ship==='surf'?'稳住重心':result.ship==='panel'?'抓牢板沿':'压舱';
    set('crewStats','越过 '+result.waves+' 列浪　·　最大浪高 '+Number(result.largest).toFixed(1)+' m　·　完美'+skill+' '+result.perfect+' 次');
    set('globalRank',SHIPS[result.ship].name+' · 历史榜');
    set('globalList','正在读取…');set('globalPlace','');set('scope','全历史 ▾');
    el('scope').onclick=()=>{
      scope=scope==='all'?'rules':'all';set('scope',scope==='all'?'全历史 ▾':'同规则 ▾');
      version='';set('globalList','正在读取…');global();
    };
    el('bothReload').onclick=refresh;
    el('postCoop').onclick=publish;
    el('crewAgain').onclick=ctx.again;el('crewHome').onclick=ctx.home;
    el('watchAfter').onclick=ctx.watch;el('crewFilm').onclick=ctx.review;
    localTable(localRows);hint();refresh();
    loop=setInterval(()=>{if(!document.hidden&&!el('harbor').hidden)refresh()},5000);
  }
  return {show,stop,localTable,refresh,
    saved(){persisted=true;hint();global()},
    return(){visible('harbor');refresh()}};
}
