import {unpackSea} from '../src/coop-wire.js';
import {ReefClock} from './sea-reef.mjs';
import {randomInt} from 'node:crypto';
import {reef,reefStep,leaveReef} from '../src/beta-reef.js';

// Independent, transient matches. Nothing in this module can award a
// survival record. One pending crew, then the next arrivals queue anew.
export function reefHost({send,now,blocked,resolve,rate,distributed=false,stats}){
  const queue=[],taken=new Set(),matches=new Set();
  let deadline=0,notify=0;
  function tell(p,msg,optional=false){send(p.ws,msg,'reef',optional)}
  function finish(p,msg){
    if(p.ws.readyState!==1)return;
    tell(p,msg);p.ws.close(1000);
  }
  function reject(ws){if(ws.readyState===1)ws.close(1008)}
  function release(p){
    if(!taken.delete(p.key))return;
    const i=queue.indexOf(p);
    if(i>=0){
      queue.splice(i,1);notify=0;
      if(queue.length===1)deadline=now()+15000;
    }
    if(p.match){
      const m=p.match;
      if(m.clock){
        if(m.clock.remove(p,now()))matches.delete(m);
        return;
      }
      leaveReef(m.r,p.index);
      if(m.r.players.filter(q=>q.active).length<=1&&matches.delete(m)){
        // One human left. Hand over an exact state for local continuation.
        for(const q of m.crew)if(m.r.players[q.index].active)finish(q,{type:'local',state:m.r});
      }
    }
  }
  function accept(ws,key){
    const bucket={};
    const p={ws,key,mask:0,last:now(),joined:false};
    ws.on('error',()=>ws.terminate());
    ws.on('close',()=>{if(p.joined)release(p)});
    ws.on('message',(bytes,binary)=>{
      try{
        const t=now();rate(bucket,1,t,45,64);
        if(p.joined&&p.match?.clock&&binary){
          const x=unpackSea(bytes,1,p.match.clock.id);
          if(!x)return reject(ws);
          p.match.clock.hub.receive(p.index+1,x,t);return;
        }
        if(p.joined&&p.match?.clock&&!binary&&bytes.length>2&&bytes.length<=16384){
          const x=JSON.parse(bytes.toString());
          if(!x||x.type!=='Sea')return reject(ws);
          p.match.clock.hub.receive(p.index+1,x,t);return;
        }
        if(!p.joined||!p.match||binary||bytes.length>2||!/^(?:[0-9]|[12][0-9]|3[01])$/.test(bytes.toString()))return reject(ws);
        const input=Number(bytes.toString());
        if(p.match.clock)p.match.clock.edge(p,input,t);
        p.tap=(p.tap||0)|(input&~p.mask&16);p.mask=input;p.last=t;
      }catch{reject(ws)}
    });
    if(!key||blocked()||taken.size>=120)return reject(ws);
    resolve(key).then(profile=>{
      if(ws.readyState!==1)return;
      if(!profile||blocked()||taken.has(key)||taken.size>=120)return reject(ws);
      taken.add(key);p.joined=true;
      const {displayName,avatarId,avatarSetVersion}=profile;
      p.profile={displayName,avatarId,avatarSetVersion};
      queue.push(p);
      const t=now();
      if(queue.length===1)deadline=t+15000;
      else if(queue.length===2)deadline=t+5000;
      notify=0;
      if(queue.length===6)start(t);
      else waiting(t);
    }).catch(()=>reject(ws));
  }
  function waiting(t){
    notify=t+480;
    const msg={type:'queue',count:queue.length,left:Math.max(0,Math.ceil((deadline-t)/1000))};
    for(const p of queue)tell(p,msg);
  }
  function start(t){
    const crew=queue.splice(0);
    if(crew.length===1)return finish(crew[0],{type:'practice'});
    const seed=randomInt(1,0x7fffffff),roster=crew.map(p=>p.profile);
    const m=distributed?{crew,clock:new ReefClock(crew,seed,t+270,send,stats)}
      :{crew,r:reef(seed,crew.length),start:t+850,inputs:[],sent:0};
    matches.add(m);
    crew.forEach((p,index)=>{
      p.match=m;p.index=index;p.last=t;
      tell(p,{type:'start',index,seed,roster,...m.clock?.info});
    });
    m.clock?.hub.refresh(t,true);
  }
  function step(t){
    if(queue.length){
      if(t>=deadline)start(t);
      else if(t>=notify)waiting(t);
    }
    for(const m of matches){
      if(m.clock){m.clock.advance(t);if(m.clock.done)matches.delete(m);continue}
      const {r,crew,inputs}=m;
      const to=Math.min(r.tick+12,Math.floor((t-m.start)*.06));
      for(let i=0;i<crew.length;i++){
        const p=crew[i];
        if(r.players[i].active&&t-p.last>7000)p.ws.terminate();
        inputs[i]=t-p.last>600?0:p.mask|(p.tap||0);
      }
      while(r.tick<to&&!r.done){
        reefStep(r,inputs);
        for(let i=0;i<crew.length;i++)if(crew[i].tap){crew[i].tap=0;inputs[i]=crew[i].mask}
      }
      if(!r.done&&r.tick-m.sent<5)continue;
      m.sent=r.tick;
      const msg=JSON.stringify({type:'frame',tick:r.tick,players:r.players,attack:r.attack,
        splashes:r.splashes,drops:r.drops,ready:r.pearls.map(b=>b.ready),done:r.done});
      if(r.done)matches.delete(m);
      for(const p of crew)if(r.players[p.index].active){
        if(r.done)finish(p,msg);else tell(p,msg,true);
      }
    }
  }
  return {accept,step,get count(){return matches.size},get waiting(){return queue.length}};
}
