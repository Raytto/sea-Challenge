import {SeaAuditor} from './server/sea-auditor.mjs';
import {meshStats} from './server/sea-hub.mjs';
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {isIP} from 'node:net';
import {mkdirSync} from 'node:fs';
import {performance,monitorEventLoopDelay} from 'node:perf_hooks';
import {Lobby,sailorProfile} from './server/coop-lobby.mjs';
import {reefHost} from './server/reef.mjs';
import {Replicator} from './server/coop-net.mjs';
import {CoopError,openCoopStore} from './server/coop-store.mjs';
import {SoloVerifier} from './server/coop-solo.mjs';
import {coopRules} from './server/coop-rules.mjs';
import {VERSION,readInput,packSea,unpackSea} from './src/coop-wire.js';

const {WebSocketServer}=createRequire(import.meta.url)('ws');
const hash=k=>createHash('sha256').update(k).digest('hex');
const random=()=>randomBytes(24).toString('base64url');
const need=(condition,code='BAD_REQUEST',status=400,message='请求无效，请稍后重试')=>{
  if(!condition)throw new CoopError(code,status,message);
};
const stale=()=>need(false,'STALE_CONNECTION',409,'已在另一页面接管本船');
function errorBody(e) {
  const known=e instanceof CoopError || Number.isInteger(e.status)&&e.status>=400&&e.status<500;
  return {type:'Error',code:known?e.code||'INVALID':'UNAVAILABLE',message:known?e.message:'合作服务暂时不可用'};
}
function json(res,status,body){
  if(res.destroyed||res.headersSent)return;
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(body));
}

const object=o=>o&&typeof o==='object'&&!Array.isArray(o);
async function body(req,keys,maximum=2048){
  need(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')&&!req.headers['content-encoding']);
  need(Number(req.headers['content-length']||0)<=maximum,'TOO_LARGE',413,'请求过长');
  const list=[];let n=0;
  for await(const part of req){
    n+=part.length;need(n<=maximum,'TOO_LARGE',413,'请求过长');list.push(part);
  }
  let x;try{x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(list)))}catch{need(false)}
  need(object(x)&&Object.keys(x).every(k=>keys.includes(k)));
  return x;
}
const browserOrigin=(req,expected)=>expected||'http://'+req.headers.host;
const ipOf=(req,trust)=>trust&&isIP(req.headers['x-real-ip']||'')?req.headers['x-real-ip']:req.socket.remoteAddress;
function limit(bucket,cost,now,rate,burst){
  bucket.value=Math.min(burst,(bucket.value??burst)+Math.max(0,now-(bucket.at??now))*rate/1000);
  bucket.at=now;
  need(bucket.value>=cost,'TOO_FAST',429,'操作频繁，请稍候');
  bucket.value-=cost;
}
function keyOf(req){
  const k=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  need(k,'SESSION_REQUIRED',401,'需要本次航行凭据');
  return hash(k);
}
function forResult(req){
  const k=req.headers['x-voyage'];
  need(typeof k==='string'&&/^[\w-]{32}$/.test(k),'RESULT_NOT_FOUND',404,'未找到本人航次');
  return k;
}

export async function createCoopServer({
  database=':memory:',classic,origin,trustProxy=false,gateFile,root=null,
  now=()=>performance.now(),automatic=true,testing={},onCycle,distributed=false
}={}){
  const wallOrigin=Date.now()-now();
  const store=await openCoopStore({filename:database,classicFilename:classic,rules:coopRules,
    clock:()=>Math.floor(wallOrigin+now())});
  const solo=new SoloVerifier(store);
  let nextExpiry=0;
  const sessions=new Map(),members=new WeakMap(),tickets=new Map(),buckets=new Map();
  const stats={pumpMs:0,inBytes:0,inFrames:0,outBytes:0,outFrames:0,peakBacklog:0,dropped:0,late:0,
    sendPeak:0,pauses:0,reopened:0,byType:Object.create(null),frames:Object.create(null)};
  const gateway=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false,clientTracking:true});
  let draining=false,stopping=false,halted=false,closed,clock,stalled=0,healthyFrom=null;
  const blocked=()=>draining||halted||lobby.storageErrors>0||!!(gateFile&&existsSync(gateFile));
  const trace=monitorEventLoopDelay({resolution:12});
  trace.enable();
  function sendSocket(ws,msg,type='private',optional=false){
    if(!ws||ws.readyState!==1)return false;
    const pending=ws.bufferedAmount;
    stats.sendPeak=Math.max(stats.sendPeak,pending);
    if(pending>192*1024){ws.terminate();return false}
    if(optional&&pending>12*1024){stats.dropped++;return false}
    const bytes=typeof msg==='string'||msg instanceof Uint8Array?msg:JSON.stringify(msg);
    const size=Buffer.byteLength(bytes);
    stats.outBytes+=size;stats.outFrames++;
    stats.byType[type]=(stats.byType[type]||0)+size;stats.frames[type]=(stats.frames[type]||0)+1;
    ws.send(bytes);return true;
  }
  const mesh=meshStats();
  const reefOptions={send:sendSocket,now,blocked,resolve:key=>store.sailor(key),rate:limit};
  const trials=reefHost(reefOptions),pearlNet=reefHost({...reefOptions,distributed:true,stats:mesh});
  function browserProfile(req){
    const tls=browserOrigin(req,origin).startsWith('https://');
    const prefix=(tls?'__Host-':'')+'sea-sailor=';
    const token=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(prefix))?.slice(prefix.length);
    return {tls,prefix,key:token&&/^[\w-]{32}$/.test(token)?token:null};
  }
  const push=(s,msg,type,optional)=>{
    const ws=members.get(s)?.ws;
    if(type==='seaRelay')msg=packSea(msg,s.room?.phaseEpoch)??msg;
    const sent=sendSocket(ws,msg,type,optional);
    // Deliver a single launch descriptor, then stop control and heartbeats.
    if(sent&&type==='baseline'&&msg.status?.localSolo)ws.close(1000);
    return sent;
  };
  const net=new Replicator(push);
  const auditor=new SeaAuditor();
  const share=distributed?{push,stats:mesh,broadcast:(r,m)=>net.broadcast(r,m),
    rebase:r=>net.rebase(r),handoff:s=>net.baseline(s,'ResumeSnapshot'),
    verify:spec=>auditor.verify(spec)}:null;
  const lobby=net.lobby=new Lobby({silentMs:distributed?1850:1000,...testing,share,store,rules:coopRules,now:now(),
    emit:net.emit.bind(net),onStep:net.step.bind(net)});
  function pump(t=now()){
    const started=performance.now();
    const v=lobby.advance(t);
    trials.step(t);pearlNet.step(t);
    stats.pumpMs+=performance.now()-started;
    if(v?.steps)onCycle?.(performance.now()-started,v);
    if(v?.backlog>2){
      stats.late++;
      stats.peakBacklog=Math.max(stats.peakBacklog,v.backlog);
      healthyFrom=null;
      stalled=v.backlog>30?stalled+1:0;
      if(stalled>=12&&!halted){
        halted=true;stats.pauses++;lobby.pause(true);
        console.warn('Sea room overload, joining paused');
      }
    }else{
      stalled=0;
      if(halted){
        // A scheduler stall must not permanently lock a healthy service.
        // Reopen only after five clear seconds, never override an operator
        // drain or a failed commit. Do not skip physics to shed load.
        healthyFrom??=t;
        if(t-healthyFrom>=5000){
          healthyFrom=null;halted=false;stats.reopened++;lobby.pause(blocked());
          console.info('Sea room backlog cleared, overload hold released');
        }
      }
    }
    return v;
  }
  const sweep=t=>{
    lobby.pause(blocked());
    net.observe();
    if(store.soloPending&&t>=nextExpiry){
      nextExpiry=t+60000;
      store.expireSolo().catch(()=>{lobby.storageErrors++});
    }
    for(const [id,x] of tickets)if(t>x.expires)tickets.delete(id);
    for(const [ip,bucket] of buckets)if(t-bucket.at>120000)buckets.delete(ip);
    for(const [id,p] of sessions){
      const s=p.session;
      if(s.state==='PENDING'&&t-p.created>30000||s.room?.localSolo&&t-s.soloAt>7200000||!p.ws&&
        (s.state==='LEFT'||s.state==='EXPIRED'||s.state==='FINISHED')&&t-p.touched>180000){
        if(p.ticket)tickets.delete(p.ticket);
        sessions.delete(id);members.delete(s);
        continue;
      }
      if(!p.ws)continue;
      if(t-p.confirmed>4800){p.ws.terminate();continue}
      // The transport ping is answered by a browser even if its render thread
      // is briefly stalled. An echo of our nonce proves the return path.
      if(p.ws.readyState===1&&!p.ping&&t-p.lastPing>=425){
        p.lastPing=t;
        p.ping=String(++p.pingId);
        p.ws.ping(p.ping);
      }
    }
  };
  let last=now();
  if(automatic){
    const drive=()=>{
      if(stopping)return;
      const t=now();
      pump(t);
      if(t-last>=225){sweep(t);last=t}
      const simulating=trials.count||pearlNet.count||lobby.rooms.size>(lobby.waiting?.localTrial?1:0);
      clock=setTimeout(drive,simulating?(distributed&&!trials.count?12:5):35);
    };
    clock=setTimeout(drive,5);
  }
  function checkRate(req,cost){
    const t=now(),ip=ipOf(req,trustProxy);
    if(!buckets.has(ip)){
      need(buckets.size<4096,'BUSY',503,'合作大厅繁忙');
      buckets.set(ip,{});
    }
    limit(buckets.get(ip),cost,t,60,360);
  }
  function lookup(req){
    const p=sessions.get(keyOf(req));
    need(p,'SERVICE_LOST',410,'对局服务中断，未完成的航程不计成绩');
    return p;
  }
  function ticket(p,resume,t){
    if(p.ticket)tickets.delete(p.ticket);
    const s=p.session,code=random();
    p.ticket=code;
    const expires=resume?p.fixedUntil:Math.min(p.created+30000,t+12000);
    need(t<=expires,'RESUME_EXPIRED',410,'离线时间过长，已退出本次挑战');
    tickets.set(code,{p,resume,epoch:s.connectionEpoch,expires});
    return {ticket:code,resuming:resume,epoch:s.connectionEpoch,expiresInMs:Math.floor(expires-t),rules:coopRules,version:VERSION};
  }
  function requestJoin(req,data,t){
    need(data.version===VERSION&&data.rules===coopRules,'RULES_MISMATCH',409,'规则已更新，请刷新后再加入');
    const id=keyOf(req);
    let p=sessions.get(id);
    const canonical=JSON.stringify([data.requestId,data.ship,data.displayName,data.avatarId,data.avatarSetVersion]);
    if(p){
      need(p.payload===canonical,'CONFLICT',409,'请确认原航次后再试');
      need(p.session.state==='PENDING','ALREADY_ADMITTED',409,'请重新连接原航次');
    }else{
      need(sessions.size<2500&&gateway.clients.size<1200,'BUSY',503,'当前合作海域繁忙，请稍候');
      need(!blocked(),'MAINTENANCE',503,'多人挑战维护中，经典模式可以正常游玩');
      // Request ids are not credentials. Same nonce from another tab may
      // never authorize a seat belonging to somebody else.
      need(typeof data.requestId==='string'&&/^[\w-]{8,64}$/.test(data.requestId));
      const s=lobby.create({...data,requestId:hash(id+':'+data.requestId)},id);
      p={session:s,created:t,touched:t,ws:null,payload:canonical,pingId:0};
      sessions.set(id,p);members.set(s,p);
    }
    return ticket(p,false,t);
  }
  function reconnect(req,data,t){
    const p=lookup(req),s=p.session;
    need(data.rules===coopRules&&data.version===VERSION,'RULES_MISMATCH',409,'规则已更新，请重新载入');
    need(typeof data.requestId==='string'&&/^[\w-]{8,64}$/.test(data.requestId));
    if(p.resumeKey===data.requestId&&p.resuming&&t<=p.fixedUntil)return ticket(p,true,t);
    if(data.epoch!==s.connectionEpoch)stale();
    if(s.state==='PENDING')return ticket(p,false,t);
    if(!p.resuming||t>p.fixedUntil){
      const old=p.ws;
      lobby.resume(s,t);
      p.ws=null;
      if(old){sendSocket(old,{type:'Error',code:'STALE_CONNECTION',message:'已在另一页面接管本船'});old.close(4002)}
      p.resuming=true;p.fixedUntil=t+5000;
    }
    p.resumeKey=data.requestId;
    return ticket(p,true,t);
  }
  function liveResult(p,matchId){
    const s=p?.session;
    if(!s?.room||s.room.localSolo||s.room.matchId!==matchId||!s.seat)return null;
    return {matchId,phase:s.room.phase,result:s.seat.result,rows:lobby.standings(s.room),seatId:s.seat.seatId};
  }
  async function http(req,res){
    try{
      const url=new URL(req.url,'http://local.invalid');
      const path=url.pathname;
      if(root&&req.method==='GET'&&(path==='/'||path==='/index.html')){
        // Enabled only by tests/dev; production serves the page from Nginx.
        const html=readFileSync(resolve(root,'index.html'));
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(html);return;
      }
      need(path.startsWith('/coop/v1/'),'NOT_FOUND',404);
      const source=req.headers.origin;
      need((!source||source===browserOrigin(req,origin))&&(!req.headers['sec-fetch-site']||
        ['same-origin','none'].includes(req.headers['sec-fetch-site'])),'ORIGIN',403,'请从游戏页面加入');
      const pathId=path.slice(9),post=req.method==='POST',query=url.searchParams;
      const route=pathId.match(/^matches\/([\w-]{1,96})\/(result|publish|finish)$/);
      if(!post&&req.method==='GET'&&pathId==='health'){
        const ok=await store.health();
        json(res,200,{ok:!!ok,rules:coopRules,version:VERSION,accepting:!blocked()});
        return;
      }
      checkRate(req,post?2:1);
      need(post||req.method==='GET','METHOD',405);
      if(pathId==='profile'||pathId==='profile/forget'){
        const clear=pathId==='profile/forget',ttl=180*86400;
        need(!query.size&&(!clear||post));
        // Only local HTTP development uses an unprefixed cookie. The live
        // site uses an HTTPS host-only cookie inaccessible to JavaScript.
        const {tls,prefix,key}=browserProfile(req);
        if(!post){
          json(res,200,{profile:key?await store.sailor(key):null});return;
        }
        need(source===browserOrigin(req,origin),'ORIGIN',403,'请从游戏页面更改资料');
        checkRate(req,24);
        const fields=await body(req,clear?[]:['displayName','avatarId','avatarSetVersion']);
        const data=clear?null:sailorProfile(fields);
        const id=key||random();
        const profile=await store.saveSailor(id,data,ttl*1000);
        if(res.destroyed)return;
        res.setHeader('Set-Cookie',prefix+(clear?'':id)+'; Path=/; Max-Age='+(clear?0:ttl)+
          '; HttpOnly; SameSite=Strict'+(tls?'; Secure':''));
        json(res,200,{profile});return;
      }
      if(pathId==='join'&&post){
        const data=await body(req,['requestId','rules','version','displayName','avatarId','avatarSetVersion','ship']);
        const t=now();pump(t);
        json(res,200,requestJoin(req,data,t));return;
      }
      if(pathId==='resume'&&post){
        const data=await body(req,['epoch','requestId','version','rules']);
        const t=now();pump(t);
        json(res,200,reconnect(req,data,t));return;
      }
      if(pathId==='queue/me'&&!post){
        const p=lookup(req);json(res,200,lobby.status(p.session));return;
      }
      if((pathId==='queue/cancel'||pathId==='leave')&&post){
        const data=await body(req,['epoch','queueId','generation','requestId']);
        const p=lookup(req),s=p.session,t=now();pump(t);
        if(data.epoch!==s.connectionEpoch)stale();
        if(s.state!=='LEFT'&&s.state!=='EXPIRED'){
          if(pathId==='queue/cancel')lobby.cancel(s,data,t);
          else{
            need(s.state!=='QUEUED','QUEUE_ONLY',409,'请使用取消排队');
            if(s.room?.localSolo&&!s.seat?.result){
              await store.leaveSolo({matchId:s.room.matchId,resultToken:s.resultToken,authHash:s.soloAuth});
            }
            lobby.leave(s,t);
          }
        }
        json(res,200,{left:true});return;
      }
      if(pathId==='board'&&!post){
        const matchId=query.get('matchId');
        const resultToken=matchId?forResult(req):undefined;
        json(res,200,await store.board({ship:query.get('ship'),scope:query.get('scope')||'all',matchId:matchId||undefined,resultToken}));
        return;
      }
      if(route&&post&&route[2]==='finish'){
        const matchId=route[1],resultToken=forResult(req),authHash=keyOf(req);
        checkRate(req,24);
        const trajectory=await body(req,['ticks','inputs'],1024*1024);
        const outcome=await solo.finish({matchId,resultToken,authHash},trajectory);
        const p=sessions.get(authHash);
        if(p?.session.room?.matchId===matchId){
          p.session.state='FINISHED';
          p.session.seat.result=outcome.result;
          p.session.room.phase='CLOSED';
          p.session.room.alive=0;
          p.session.room.world.tick=outcome.tick;
          p.touched=now();
        }
        json(res,200,{...outcome,pending:false});return;
      }
      if(route&&route[2]!=='finish'&&post===(route[2]==='publish')){
        const matchId=route[1],resultToken=forResult(req);
        if(post){
          const x=await body(req,['requestId','scope']);
          json(res,200,await store.publish({matchId,resultToken,requestId:x.requestId,scope:x.scope??'all'}));
          return;
        }
        const entry=req.headers.authorization?sessions.get(keyOf(req)):null;
        const live=entry?.session.resultToken===resultToken?liveResult(entry,matchId):null;
        let saved;
        try{saved=await store.result({matchId,resultToken})}
        catch(e){if(!live)throw e}
        json(res,200,{...saved,...live,pending:!saved?.result&&(!!live?.result||solo.jobs.has(matchId))});return;
      }
      need(false,'NOT_FOUND',404);
    }catch(e){
      json(res,e instanceof CoopError?e.status:Number.isInteger(e.status)&&e.status>=400&&e.status<500?e.status:503,errorBody(e));
    }
  }
  const server=createServer({requestTimeout:9000,headersTimeout:8000,maxHeaderSize:8192},http);
  server.on('upgrade',(req,socket,head)=>{
    try{
      const pearl=req.url==='/coop/v1/reef'?trials:req.url==='/coop/v1/reef?sea=2'?pearlNet:null;
      need(!stopping&&(pearl||req.url==='/coop/v1/live')&&req.method==='GET'&&gateway.clients.size<1200);
      need(req.headers.origin===browserOrigin(req,origin));
      checkRate(req,2);
      gateway.handleUpgrade(req,socket,head,ws=>pearl?pearl.accept(ws,browserProfile(req).key):gateway.emit('connection',ws,req));
    }catch{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')}
  });
  gateway.on('connection',ws=>{
    let p,epoch,strikes=0;
    const speed={},slow={},control={},edgeRate={};
    const limitHello=setTimeout(()=>{if(!p)ws.terminate()},5000);
    function bind(x,t){
      need(x.type==='JoinReady'||x.type==='ResumeHello','HELLO_REQUIRED',401);
      const pending=tickets.get(x.ticket);
      need(pending&&pending.expires>=t&&pending.resume===(x.type==='ResumeHello'),'TICKET_EXPIRED',401,'连接凭证已过期，请重试');
      tickets.delete(x.ticket);
      p=pending.p;epoch=pending.epoch;
      const s=p.session;
      if(s.connectionEpoch!==epoch||p.ws)stale();
      p.ws=ws;p.touched=p.lastPing=p.confirmed=t;p.ticket=p.ping=null;
      clearTimeout(limitHello);
      // Sent only over this new private connection. Result tickets never
      // enter a room, its public events, or a query string.
      sendSocket(ws,{type:'Welcome',version:VERSION,rules:coopRules,epoch,resultToken:s.resultToken});
      if(pending.resume){
        lobby.ready(s,epoch,t);
        net.baseline(s,'ResumeSnapshot');
      }else{
        lobby.join(s,t);
        if(!net.observers.has(s))net.baseline(s);
      }
      p.resuming=false;p.resumeKey=null;
    }
    ws.on('pong',data=>{
      if(!p||p.ws!==ws||!p.ping||data.toString()!==p.ping)return;
      const t=now();
      if(lobby.confirm(p.session,epoch,t))p.touched=p.confirmed=t;
      p.ping=null;
    });
    ws.on('message',(bytes,binary)=>{
      const t=now();
      try{
        stats.inBytes+=bytes.length;stats.inFrames++;
        limit(speed,1,t,60,100);
        if(!p){
          need(!binary,'HELLO_REQUIRED',401);
          const m=JSON.parse(bytes.toString());
          need(object(m));pump(t);bind(m,t);return;
        }
        const s=p.session;
        if(ws!==p.ws||epoch!==s.connectionEpoch)stale();
        if(binary){
          if(distributed&&bytes[0]>=0xa3){
            limit(edgeRate,1,t,30,52);
            const lane=s.room?.lane,msg=unpackSea(bytes,s.room?.phaseEpoch,lane?.id);
            if(msg)lane.ingest(s,msg,t);
            return;
          }
          const a=readInput(bytes);
          need(a,'INPUT_INVALID');
          need((s.state==='WAITING'||s.state==='RUNNING')&&s.seat&&!s.room.localTrial&&!s.room.localSolo,
            'NOT_DRIVING',403,'当前无需上传操舵');
          need(a.mask<=31||s.profile.ship==='galleon','INPUT_INVALID');
          const accepted=lobby.input(s,{...a,connectionEpoch:epoch});
          if(!accepted&&(a.seq>s.seat.lastInputSeq&&a.phaseEpoch===s.room.phaseEpoch&&a.lifeId===s.seat.lifeId))
            sendSocket(ws,{type:'InputReset',seq:s.seat.lastInputSeq});
          return;
        }
        const a=JSON.parse(bytes.toString());
        need(object(a));
        if(distributed&&(a.type==='Share'||a.type==='Sea'||a.type==='Loss')){
          limit(edgeRate,1,t,30,52);
          s.room?.lane?.ingest(s,a,t);return;
        }
        limit(control,1,t,8,18);
        if(a.type==='Ping'){
          sendSocket(ws,{type:'Pong',id:a.id>>>0,tick:s.room?.world?.tick??0,epoch},'ping',true);
        }else if(a.type==='RequestBaseline'){
          limit(slow,1,t,.4,2);net.baseline(s,'ResumeSnapshot');
        }else if(a.type==='SupplyPing'){
          limit(slow,1,t,.6,3);
          need(Number.isSafeInteger(a.id)&&lobby.mark(s,{id:a.id,lifeId:a.lifeId,phaseEpoch:a.phaseEpoch,connectionEpoch:epoch}),
            'CLAIM_REJECTED',409,'浮木已漂远或标记仍在生效');
        }else need(false,'UNKNOWN_MESSAGE');
      }catch(e){
        const err=e instanceof SyntaxError?{type:'Error',code:'BAD_REQUEST',message:'请求格式无效'}:errorBody(e);
        sendSocket(ws,err);
        if(!p||!p.session.connected||err.code==='STALE_CONNECTION'||++strikes>=8)ws.close(4001);
      }
    });
    ws.on('error',()=>ws.terminate());
    ws.on('close',()=>{
      clearTimeout(limitHello);
      if(!p||p.ws!==ws)return;
      const t=now();p.touched=t;p.ws=null;
      if(!stopping)lobby.disconnect(p.session,epoch,t);
    });
  });
  function metrics(){
    const mem=process.memoryUsage();
    let live=0;
    for(const {session:s} of sessions.values())if(s.state==='PENDING'||lobby.sessions.has(s))live++;
    return {...stats,net:{...net.traffic,peers:[...net.traffic.peers]},rooms:lobby.rooms.size,
      audit:{jobs:auditor.jobs,pending:auditor.pending,frames:auditor.frames,ms:Math.round(auditor.ms)},
      mesh,reefMatches:trials.count+pearlNet.count,reefWaiting:trials.waiting+pearlNet.waiting,
      sockets:gateway.clients.size,sessions:live,retained:sessions.size-live,queue:lobby.queue.length,
      soloPending:store.soloPending,soloVerifying:solo.jobs.size,soloReplays:solo.replays,
      rss:mem.rss,heap:mem.heapUsed,loop99:trace.percentile(99)/1e6,gate:blocked(),storageErrors:lobby.storageErrors,reviewErrors:lobby.reviewErrors};
  }
  function drain(flag=true){draining=flag;sweep(now())}
  async function stop(){
    stopping=true;clearTimeout(clock);
    trace.disable();
    const closing=server.listening?new Promise(done=>server.close(()=>done())):null;
    for(const ws of gateway.clients)ws.terminate();
    gateway.close();
    server.closeAllConnections();
    await closing;
    lobby.abort();await lobby.drain();await auditor.close();await solo.close();await store.close();
  }
  return {server,lobby,store,net,metrics,drain,pump,sweep,close:()=>closed??=stop()};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const database=process.env.COOP_DB||resolve('var/coop.sqlite');
  if(database!==':memory:')mkdirSync(dirname(database),{recursive:true});
  const app=await createCoopServer({database,distributed:true,classic:process.env.CLASSIC_DB||resolve('var/records.sqlite'),
    origin:process.env.PUBLIC_ORIGIN,trustProxy:process.env.TRUST_PROXY==='1',gateFile:process.env.COOP_DRAIN,
    root:process.env.DEV_SITE==='1'?resolve('dist'):null});
  app.server.listen(Number(process.env.PORT||18744),'127.0.0.1',()=>console.log('Sea Challenge cooperation ready'));
  // No public metrics or control endpoint. Signals are restricted to the host.
  const report=()=>console.log('rooms',JSON.stringify(app.metrics()));
  const timer=setInterval(report,60000).unref();
  process.on('SIGUSR2',report);
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,async()=>{
    app.drain();clearInterval(timer);report();await app.close();
  });
}
