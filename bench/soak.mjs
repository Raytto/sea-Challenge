// Launches a private in-memory service on an ephemeral loopback port. There
// is deliberately no switch that points load generators at public players.
import {performance,PerformanceObserver} from 'node:perf_hooks';
import {appendFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {createCoopServer} from '../coop-server.mjs';
import {Peer,api} from './peer.mjs';
import {playable} from '../src/catalog.js';
import {spawn} from '../src/coop-physics.js';
const minutes=Number(process.argv[2]||30),output=process.argv[3],warm=4;
if(!Number.isInteger(minutes)||minutes<1||minutes>120||!output)throw Error('minutes and JSONL file required');
const sustain=process.argv.includes('--constant-load');
const protectedRiders=new WeakSet();
const now=()=>performance.now();
const log=value=>appendFileSync(output,JSON.stringify(value)+'\n');
let timings=[],worst=0,work=0,skips=0,repairs=0,sinks=0,seq=0,recovered=0,turn=0;
let gc=0,gcMs=0,topGC=0;
const costs=Array.from({length:4},()=>[]);
const digest=values=>{
  values.sort((a,b)=>a-b);
  const at=p=>+(values[Math.floor(p*values.length)]||0).toFixed(3);
  return {count:values.length,p50:at(.5),p95:at(.95),p99:at(.99),max:at(.999999)};
};
const observer=new PerformanceObserver(batch=>{for(const e of batch.getEntries()){gc++;gcMs+=e.duration;topGC=Math.max(topGC,e.duration)}});
observer.observe({entryTypes:['gc']});
const app=await createCoopServer({onCycle:(ms,v)=>{
  timings.push(ms);worst=Math.max(worst,ms);work+=v.steps;skips+=v.backlog>0?1:0;
  const part=Math.min(3,Math.max(0,Math.floor(((now()-start)/60000-warm)*3/minutes)+1));
  costs[part].push(ms);
}});
await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
const site='http://127.0.0.1:'+app.server.address().port;
const {rules}=await api(site,'health');
const bots=new Set();
const start=now();
let baseCpu=process.cpuUsage(),last=start;
function stats(){
  const cpu=process.cpuUsage(baseCpu);baseCpu=process.cpuUsage();
  const t=now(),m=app.metrics(),rooms=[...app.lobby.rooms.values()];
  timings.sort((a,b)=>a-b);
  const p=n=>Number((timings[Math.floor(n*timings.length)]||0).toFixed(3));
  log({t:(t-start)/1000,ps:performance.timeOrigin,stepP50:p(.5),stepP95:p(.95),stepP99:p(.99),
    stepMax:worst,cycles:timings.length,work,skips,cpu:(cpu.user+cpu.system)/(t-last)/1e3,dbErrors:app.lobby.storageErrors,
    reviewErrors:app.lobby.reviewErrors,ships:rooms.reduce((n,r)=>n+r.seats.size,0),sim:rooms.map(r=>[r.phase,r.world.tick,r.alive]),
    recovered,repairs,sinks,gc,gcMs,topGC,...m,active:rooms.reduce((a,r)=>a+r.alive,0)});
  timings=[];work=0;worst=0;skips=0;last=t;
}
async function admit(count){
  for(let i=0;i<count;i+=10){
    await Promise.all(Array.from({length:Math.min(count-i,10)},async()=>{
      const id=++seq,v=new Peer(site,rules,id,playable[id%playable.length]);
      v.onMessage=m=>{
        if(m.type==='PersonalResult'){sinks++;v.finish=now()}
      };
      // A refused join never held a seat. Keep the same request id and
      // allow a temporary overload gate to recover within a bounded window.
      for(let retry=0;;retry++){
        try{await v.open();bots.add(v);break}
        catch(e){
          if(!['MAINTENANCE','MATCHING_PAUSED'].includes(e.code)||retry===12)throw e;
          await delay(1000);
        }
      }
    }));
    await delay(45);
  }
}
const main=app.lobby.onStep;
app.lobby.onStep=room=>{
  // Maintain a steady four-minute fleet even after ordinary wrecks would
  // have emptied the room. This fixture is never included in the release.
  main(room);
  if(room.phase!=='RUNNING')return;
  const t=room.world.tick;
  if(t>=14399){
    for(const {sim} of room.seats.values())sim.health=0;
  }else for(const seat of room.seats.values()){
    const s=seat.sim;
    if(sustain&&!s.dead){
      // The optional constant-occupancy soak compensates wear and righting
      // exhaustion on a disposable test vessel between simulation steps.
      // Separate from ordinary survival and never used to report difficulty.
      s.health=1;s.flood=0;s._tipped=0;s.capsizing=0;
      if(s.balance!==undefined){
        if(!protectedRiders.has(s)){
          // Keep tiny boards processing throughout the 150-seat fixture.
          let balance=1;
          Object.defineProperty(s,'balance',{get:()=>balance,set:v=>{balance=Math.max(.01,v)}});
          protectedRiders.add(s);
        }
        s.balance=1;
      }
      if(s.cabin){s.cabin.water=0;s.cabin.knocked=s.cabin.righting=false}
      s.hardness=12;
    }
    if(s.dead||s.health>.58&&s.flood<.42&&!s.capsizing&&!s.cabin?.knocked&&(s.cabin?.water||0)<.42)continue;
    const all=[...room.seats.values()].filter(v=>v!==seat&&!v.result).map(v=>v.sim);
    seat.sim=spawn(room.world,seat.seatId,seat.ship,all);seat.sim.lifeId=seat.lifeId;repairs++;
  }
};
let minute=-1;
const feed=setInterval(()=>{
  turn++;
  for(const bot of bots){
    if(bot.finish){
      if(now()-bot.finish>1800){bot.close();bots.delete(bot)}
      continue;
    }
    if((bot.id+turn)%2===0){
      const n=turn+19*bot.id;
      const mask=(n%24<18?1:0)|(n%56<9?4:n%56>48?8:0)|(n%65<4?16:0);
      bot.send(mask);
    }
  }
},100);
const record=setInterval(stats,10000);
try{
  log({start:new Date().toISOString(),minutes,warm,rules,node:process.version,sustain,fixture:'private loopback WS, isolated store, 4-minute fleet replenishment'});
  while(now()-start<(minutes+warm)*60000){
    const elapsed=now()-start,m=Math.floor(elapsed/60000);
    if(m>minute){
      minute=m;
      const q=m<warm?0:Math.min(2,Math.floor((m-warm)*3/minutes))*30;
      const target=Math.min(5,m+1)*30+q;
      const current=[...bots].filter(v=>!v.finish).length;
      if(current<target)await admit(target-current);
      if(m===warm+1||m===warm+11||m===warm+21){
        const group=[...bots].filter(v=>v.status?.state==='RUNNING'&&!v.finish).slice(-30);
        for(const p of group)p.close();
        await delay(1600);
        await Promise.all(group.map(p=>p.open(true)));recovered+=group.length;
      }
      console.log('minute',minute,'clients',app.metrics().sockets,'room count',app.lobby.rooms.size,'queue',app.lobby.queue.length);
    }
    // At the minute boundary the retiring group can finish one scheduling
    // quantum later. Replace its members after the final receipts arrive.
    if(m>=warm&&elapsed%60000>2200&&elapsed%60000<4500){
      const target=150+30*Math.min(2,Math.floor((m-warm)*3/minutes));
      const count=[...bots].filter(v=>!v.finish).length;
      if(count<target)await admit(target-count);
    }
    await delay(190);
  }
  stats();
  log({windows:costs.map(digest),full:digest(costs.slice(1).flat())});
}finally{
  clearInterval(feed);clearInterval(record);
  for(const v of bots)v.close();
  observer.disconnect();await app.close();console.log('closed',app.metrics().sockets,'recovered',recovered,'sunk',sinks);
  log({end:new Date().toISOString(),recovered,sinks,closed:!app.server.listening,reviewErrors:app.lobby.reviewErrors,dbErrors:app.lobby.storageErrors});
}
