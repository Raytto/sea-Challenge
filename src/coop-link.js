import {rebuild} from './sea-voyage.js';
import {VERSION,inputBytes,unpackCut,readState,packSea,unpackSea} from './coop-wire.js';

const key='sea-voyage-v1',base='/coop/v1/';
const fail=(code,message)=>Object.assign(Error(message),{code});
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
function save(record){
  try{
    // One tab can restore its own voyage after reload. Never put a bearer
    // secret or result capability into URLs, analytics, or room broadcasts.
    if(record)sessionStorage.setItem(key,JSON.stringify(record));
    else sessionStorage.removeItem(key);
  }catch{}
}
export function remembered(){
  try{
    const r=JSON.parse(sessionStorage.getItem(key)||'null');
    if(r?.auth&&Date.now()-r.at<7200000)return r;
  }catch{}
  return null;
}
export async function coopRequest(path,data,ticket,timeout=5300){
  const c=new AbortController(),limit=setTimeout(()=>c.abort(),timeout);
  const headers={};
  if(ticket?.auth)headers.authorization='Bearer '+ticket.auth;
  if(ticket?.receipt)headers['X-Voyage']=ticket.receipt;
  if(data)headers['Content-Type']='application/json';
  try{
    const r=await fetch(base+path,{signal:c.signal,cache:'no-store',headers,
      method:data?'POST':'GET',body:data?JSON.stringify(data):undefined});
    const m=await r.json();
    if(!r.ok)throw fail(m.code||'NETWORK',m.message||'合作服务暂时不可用');
    return m;
  }catch(e){
    if(e.code&&typeof e.code==='string')throw e;
    throw fail('NETWORK','暂时连不上合作海域');
  }finally{clearTimeout(limit)}
}
export function linkSea(hooks){
  let saved,ws,retryTimer,heartbeat,watchdog,lostAt=0,lastHeard=0,nextPing=0,lastSaved=0;
  let stopping=true,restoreId='',serial=0,attempt=0,joined=false,ready=false,connecting=false;
  let seaId,status=null,rtt=80,epoch=1,seq=0,serverTick=0,event=0,held=0;
  const clock=()=>performance.now();
  const rules=document.querySelector('meta[name="sc-cooperation"]').content;
  function persist(){
    if(!saved)return;
    saved.at=Date.now();saved.epoch=epoch;
    if(status?.matchId)saved.matchId=status.matchId;
    save(saved);lastSaved=clock();
  }
  function send(m){
    if(ws?.readyState!==1||ws.bufferedAmount>64000)return false;
    if(seaId&&m.type==='Sea'&&m.id===seaId)m=packSea(m,status?.phaseEpoch)??m;
    ws.send(typeof m==='object'&&!(m instanceof Uint8Array)?JSON.stringify(m):m);return true;
  }
  function stop(forget=true){
    stopping=true;connecting=false;ready=false;serial++;
    clearTimeout(retryTimer);clearInterval(heartbeat);clearTimeout(watchdog);
    if(ws){ws.onclose=ws.onmessage=ws.onopen=null;ws.close();ws=null}
    if(forget)save(null);
  }
  function terminal(e){
    if(stopping)return;
    const previous=saved;
    const recover=previous?.receipt&&previous?.matchId;
    stop();
    hooks.failed(e,recover?previous:null);
  }
  function schedule(){
    if(stopping||connecting)return;
    ready=false;held=0;
    if(!lostAt)lostAt=lastHeard||clock();
    const remaining=30000-(clock()-lostAt);
    if(remaining< -1600)return terminal(fail(status?.state==='QUEUED'?'QUEUE_EXPIRED':'RESUME_EXPIRED',
      status?.state==='QUEUED'?'排队连接超时，请重新加入':'离线时间过长，已退出本次挑战'));
    hooks.link(Math.max(0,remaining));
    const delay=[0,500,1000,2000][attempt++]??4000;
    clearTimeout(retryTimer);
    retryTimer=setTimeout(reconnect,Math.min(delay+Math.random()*75,Math.max(250,remaining-420)));
  }
  function accept(m){
    if(m.type==='Welcome'){
      if(m.rules!==rules||m.epoch!==epoch){terminal(fail('RULES_MISMATCH','规则已更新，请刷新游戏'));return}
      saved.receipt=m.resultToken;return;
    }
    if(m.type==='Error'){
      if(['CLAIM_REJECTED','RESULT_PENDING','INPUT_INVALID','NOT_DRIVING','TOO_FAST'].includes(m.code)&&joined){
        hooks.message(m);return;
      }
      if(m.code==='TICKET_EXPIRED')ws.close();
      else terminal(fail(m.code,m.message));
      return;
    }
    if(m.type==='Pong'){
      const ms=(clock()>>>0)-m.id;
      if(ms>=0&&ms<3000)rtt=.74*rtt+.26*ms;
      return;
    }
    if('world' in m&&m.status?.state){
      const recovery=!!lostAt;
      // A queued observer has no seat and its queue status deliberately
      // omits the watched room's epoch. Bind the stream to the public
      // baseline, including when the second player has advanced the epoch.
      if(m.status.state==='QUEUED')m.status.phaseEpoch=m.phaseEpoch;
      status=m.status;seaId=m.sea?.id;
      ready=true;joined=true;connecting=false;lostAt=0;attempt=0;restoreId='';
      seq=m.ack||0;serverTick=m.world?.tick||0;event=m.roomEventSeq||0;held=m.sea?-1:0;
      clearTimeout(watchdog);persist();
      if(status.localSolo&&m.self){
        // A one-seat launch is a capability, not a live session. No heartbeats,
        // input deltas or reconnect timers survive this handoff.
        saved.handoff=m;saved.rules=rules;persist();stop(false);
      }
      hooks.baseline(m,recovery);
      if(recovery)hooks.link(null);
      return;
    }
    if(m.type==='QueueStatus'&&status?.state==='QUEUED'&&m.watchRoom===status.watchRoom)
      m.phaseEpoch=status.phaseEpoch;
    if(m.type==='QueueStatus'||m.type==='Admitted')status=m;
    if(m.type==='PersonalResult'){
      status={...status,state:'FINISHED',result:m.result};
      saved.finished=true;persist();
    }
    if(m.type==='Offshore'){stop(false);hooks.message(m);return}
    if(m.type==='Cut'){
      if(status?.phaseEpoch&&m.phaseEpoch!==status.phaseEpoch)return;
      serverTick=Math.max(serverTick,m.t);
    }
    if(m.type==='InputReset'){held=-1;return}
    if(m.roomId&&status?.roomId&&m.roomId!==status.roomId)return;
    if(m.phaseEpoch&&status?.phaseEpoch&&m.phaseEpoch!==status.phaseEpoch)return;
    if(m.eventId&&m.roomEventSeq<=event)return;
    if(m.roomEventSeq)event=Math.max(event,m.roomEventSeq);
    hooks.message(m);
  }
  function dial(info,index,resume){
    if(stopping||index!==serial)return;
    epoch=info.epoch;
    const sock=ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+base+'live');
    sock.binaryType='arraybuffer';
    sock.onopen=()=>{if(sock===ws)send({type:resume?'ResumeHello':'JoinReady',ticket:info.ticket})};
    const queue=[];
    let loading=false,ended=false;
    // A final handoff may be delivered in the same task as the closing
    // handshake. Use the close event and socket generation as the fence.
    const active=()=>!stopping&&!ended&&sock===ws&&index===serial;
    const pause=()=>globalThis.scheduler?.yield?.()??new Promise(ok=>setTimeout(ok,0));
    async function drain(){
      loading=true;
      try{
        while(queue.length&&active()){
          const {data,at}=queue.shift();
          if(typeof data!=='string'){binary(data);continue}
          const m=JSON.parse(data);
          if(m.sea&&m.sea.through-m.sea.from>90){
            m.prepared=await rebuild(m.sea,active,pause,clock);
            if(!m.prepared||!active())return;
            if(m.status.startInMs)m.status.startInMs=Math.max(0,m.status.startInMs-(clock()-at));
          }
          accept(m);
        }
      }catch{
        if(active())sock.close();
      }finally{loading=false}
    }
    sock.onmessage=e=>{
      if(!active())return;
      lastHeard=clock();
      if(lastHeard-lastSaved>15000&&joined)persist();
      if(queue.length>=512){sock.close();return}
      queue.push({data:e.data,at:lastHeard});
      if(!loading)drain();
    };
    function binary(data){
      if(new Uint8Array(data)[0]===0xa4){
        const msg=unpackSea(data,status?.phaseEpoch,seaId);
        if(msg&&ready)accept(msg);
        return;
      }
      const cut=unpackCut(data);
      if(cut){if(ready&&cut.phaseEpoch===status.phaseEpoch)accept(cut);return}
      if(!hooks.batch)return terminal(fail('RULES_MISMATCH','联机版本已更新，请刷新页面'));
      const m=readState(data);
      if(!ready||m.phaseEpoch!==status?.phaseEpoch||m.tick<serverTick)return;
      if(m.own&&(m.seatId!==status.seatId||m.own.lifeId!==status.lifeId))return;
      serverTick=m.tick;
      hooks.batch(m,rtt);
    };
    sock.onerror=()=>{};
    sock.onclose=e=>{
      ended=true;queue.length=0;
      if(stopping||sock!==ws||serial!==index)return;
      connecting=false;ready=false;clearTimeout(watchdog);
      if(e.code===4002)return terminal(fail('STALE_CONNECTION','已在另一页面接管本船'));
      schedule();
    };
    clearTimeout(watchdog);
    watchdog=setTimeout(()=>{if(ws===sock&&!ready)sock.close()},5300);
  }
  async function reconnect(){
    if(stopping||connecting||ready)return;
    if(!restoreId)restoreId=nonce();
    clearTimeout(retryTimer);connecting=true;
    const index=++serial;
    try{
      const info=await coopRequest('resume',{epoch,requestId:restoreId,rules,version:VERSION},saved,3200);
      dial(info,index,info.resuming!==false);
    }catch(e){
      if(stopping||serial!==index)return;
      connecting=false;
      if(['NETWORK','TOO_FAST','UNAVAILABLE'].includes(e.code))schedule();
      else terminal(e);
    }
  }
  function beat(){
    const t=clock();
    if(ready){
      if(t-lastHeard>3500){ws.close();return}
      if(t-nextPing>=0){
        send({type:'Ping',id:t>>>0});nextPing=t+1400;
      }
    }else if(lostAt)hooks.link(Math.max(0,30000-(t-lostAt)));
  }
  async function start(profile,previous){
    stop(false);
    seaId=null;status=null;ready=false;attempt=lostAt=0;joined=!!previous;stopping=false;
    epoch=previous?.epoch||1;saved=previous||{auth:nonce(),epoch};
    restoreId='';held=0;lastHeard=clock();nextPing=0;
    heartbeat=setInterval(beat,450);
    if(previous){lostAt=clock()-.01;hooks.link(30000);return reconnect()}
    connecting=true;
    const index=++serial;
    try{
      const info=await coopRequest('join',{...profile,requestId:nonce(),rules,version:VERSION},saved);
      dial(info,index,false);
    }catch(e){
      if(stopping||serial!==index)return;
      stop();throw e;
    }
  }
  const wake=()=>{
    if(stopping)return;
    if(!ready)reconnect();
    else if(!document.hidden&&clock()-lastHeard>1800)send({type:'RequestBaseline'});
  };
  addEventListener('online',wake);
  addEventListener('pagehide',()=>{if(!stopping){persist();ws?.close()}});
  document.addEventListener('visibilitychange',wake);
  return {start,stop,pipe:send,get ready(){return ready},get session(){return saved},get state(){return status},
    get serverTick(){return serverTick},get rtt(){return rtt},get lastHeard(){return lastHeard},
    baseline(){if(ready)send({type:'RequestBaseline'})},
    mark(id){if(ready&&status?.state==='RUNNING')send({type:'SupplyPing',phaseEpoch:status.phaseEpoch,lifeId:status.lifeId,id})},
    suspendSolo(progress){
      if(!saved?.handoff||saved.finished)return;
      saved.progress=progress;save(saved);
    },
    async restoreSolo(record){
      stop(false);status=record.handoff.status;saved=record;epoch=record.epoch;joined=true;
      if(record.rules!==rules&&!record.finished&&!record.proof)
        throw fail('RULES_MISMATCH','规则已更新，旧版单人航程已结束');
    },
    finishSolo(proof){
      if(!saved?.handoff||!proof)return;
      delete saved.progress;
      saved.proof=proof;save(saved);
    },
    sealed(){
      if(!saved)return;
      saved.finished=true;delete saved.proof;delete saved.progress;
      save(saved);
    },
    steer(mask,tick){
      if(!ready||status.localTrial||status.localSolo||held===mask||!['WAITING','RUNNING'].includes(status.state))return;
      if(send(inputBytes(status.phaseEpoch,status.lifeId,seq+1,mask,tick,serverTick,event))){
        held=mask;return ++seq;
      }
    },
    async leave(){
      if(!status||!joined)return stop();
      const queued=status.state==='QUEUED';
      const data={epoch,requestId:nonce(),queueId:status.queueId,generation:status.generation};
      await coopRequest(queued?'queue/cancel':'leave',data,saved);
      stop();
    }
  };
}
