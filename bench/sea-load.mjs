// Local, loopback-only comparison. The measured HTTP+WS server runs in
// its own process. Endpoints share one physics book in the driving process
// to keep the traffic generator from simulating the same 30 ships 30 times.
// No installed service, real game credentials or persistent score table.
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createCoopServer} from '../coop-server.mjs';
import {Peer,api} from './peer.mjs';
import {Voyage} from '../src/sea-voyage.js';
import {SEA_VERSION} from '../src/tide.js';
import {packSea} from '../src/coop-wire.js';
import {SeaLink} from '../src/sea-link.js';

const here=fileURLToPath(import.meta.url);
if(process.argv[2]==='--server'){
  const distributed=process.argv[3]==='edge';
  const app=await createCoopServer({distributed,testing:{waitMs:3200,sampleSeed:76197}});
  await new Promise(ok=>app.server.listen(0,'127.0.0.1',ok));
  let stopping=false;
  const stop=async()=>{
    if(stopping)return;
    stopping=true;await app.close();
    if(process.connected)process.disconnect();
  };
  process.once('disconnect',stop);
  const snap=()=>{
    const m=app.metrics(),room=[...app.lobby.rooms.values()][0];
    return {at:performance.now(),pump:m.pumpMs,elu:performance.eventLoopUtilization().active,cpu:process.cpuUsage(),in:m.inBytes,out:m.outBytes,
      tick:room?.world.tick,total:room?.total,alive:room?.alive,
      calls:m.outFrames,errors:m.storageErrors,p99:m.loop99,drops:m.dropped,
      byType:m.byType,mesh:m.mesh,audit:m.audit,seed:room?.world.seed};
  };
  process.on('message',async op=>{
    if(op==='stop')return stop();
    if(op==='audit'){
      const lane=[...app.lobby.rooms.values()][0]?.lane;
      if(!lane)throw Error('no active ledger');
      lane.check=true;app.pump();await app.lobby.drain();
    }
    process.send(snap());
  });
  process.send('http://127.0.0.1:'+app.server.address().port);
}else{
  const get=(child,op)=>new Promise((ok,no)=>{
    const timer=setTimeout(()=>no(Error('no sample: '+op)),20000);
    const die=()=>{clearTimeout(timer);no(Error('benchmark child failure'))};
    child.once('exit',die);
    child.once('message',msg=>{child.off('exit',die);clearTimeout(timer);ok(msg)});
    if(op)child.send(op);
  });
  const cpu=(a,b)=>(b.cpu.user-a.cpu.user+b.cpu.system-a.cpu.system)/1000;
  const run=async(n,mode,seconds)=>{
    const child=fork(here,['--server',mode],{windowsHide:true,env:{SystemRoot:process.env.SystemRoot},
      execArgv:['--disable-warning=ExperimentalWarning'],stdio:['ignore','inherit','inherit','ipc']});
    const all=[];
    let interval;
    try{
      const base=await get(child);
      if(!base.startsWith('http://127.0.0.1:'))throw Error('not loopback');
      const {rules}=await api(base,'health');
      let book;
      for(let i=0;i<n;i++){
        const p=new Peer(base,rules,200+i,['galleon','yacht','speed','kayak'][i%4]);
        const post=x=>{if(p.ws?.readyState===1)p.ws.send(packSea(x,p.baseMessage?.phaseEpoch)??JSON.stringify(x))};
        p.onMessage=m=>{
          if(m.type==='Share')post({...m,moves:Buffer.alloc(m.to-m.from).toString('base64')});
          if(m.sea&&!m.sea.trial){
            book??=new Voyage(m.sea);
            p.link=new SeaLink({id:m.sea.id,seed:m.sea.seed,me:m.self.seatId,
              enabled:()=>false,post});
            if(m.plan)p.link.receive({id:m.sea.id,k:'plan',v:m.plan});
          }else if(m.type==='Sea')p.link?.receive(m);
          else if(m.type==='Cut'&&book&&i===0){
            if(!book.q.accept({id:book.spec.id,version:SEA_VERSION,seq:m.n,through:m.t,rows:m.d}))
              throw Error('missing control');
            book.advance();
          }
        };
        await p.open();all.push(p);
      }
      const until=performance.now()+10000;
      while(!all.every(p=>p.status.state==='RUNNING')){
        if(performance.now()>until)throw Error('launch timeout');
        await delay(15);
      }
      const origin=performance.now();
      interval=setInterval(()=>{
        const elapsed=performance.now()-origin;
        for(const [i,p] of all.entries()){
          const k=Math.floor((elapsed+i*387/n)/387);
          const mask=[1,9,1,5,0,1,17,0][k%8];
          if(mask!==p.input){p.input=mask;p.send(mask)}
          if(p.link)p.link.update(book.model.seats.get(p.status.seatId)?.sim,1/60,40);
        }
      },16);
      await delay(1700);
      const a=await get(child,'read');
      await delay(seconds*1000);
      const b=await get(child,'read');
      clearInterval(interval);
      if(b.errors||b.alive!==n||b.total!==n||all.some(p=>p.problem))throw Error('invalid measurement '+[b.alive,n,b.errors,all.find(p=>p.problem)?.problem]);
      const v=mode==='edge'?await get(child,'audit'):b;
      const ms=b.at-a.at;
      const perSeat=bytes=>Math.round(bytes*1000/n/ms);
      // Replay is separate, measured once including worker cold start.
      const result={n,mode,seed:b.seed,seconds:+(ms/1000).toFixed(2),steps:b.tick-a.tick,alive:b.alive,
        pumpMs:+(b.pump-a.pump).toFixed(2),eventLoopMs:+(b.elu-a.elu).toFixed(2),
        cpuMs:+cpu(a,b).toFixed(1),oneCorePct:+(cpu(a,b)*100/ms).toFixed(2),
        inPerSeat:perSeat(b.in-a.in),outPerSeat:perSeat(b.out-a.out),
        wirePerSeat:perSeat(b.in-a.in+b.out-a.out),loopP99:+b.p99.toFixed(2),drops:b.drops-a.drops,
        measuredReplayCPU:+cpu(b,v).toFixed(1),worker:v.audit,
        byType:Object.fromEntries(Object.entries(b.byType).map(([k,x])=>[k,perSeat(x-(a.byType[k]||0))]).filter(([,x])=>x>0))};
      console.log(JSON.stringify(result));
    }finally{
      clearInterval(interval);
      for(const p of all){p.link?.stop();p.close()}
      if(child.exitCode===null){
        const exited=once(child,'exit');
        if(child.connected)child.send('stop');
        const timer=setTimeout(()=>child.kill(),12000);
        try{const [code]=await exited;if(code)throw Error('benchmark child '+code)}
        finally{clearTimeout(timer)}
      }
    }
  };
  const seconds=Number(process.argv[2]||12);
  const counts=(process.argv[3]||'2,6,30').split(',').map(Number);
  if(!Number.isInteger(seconds)||seconds<2||seconds>16||counts.some(x=>![2,6,30].includes(x)))throw Error('duration 2-16 seconds, counts 2,6,30');
  for(const n of counts)for(const mode of ['legacy','edge'])await run(n,mode,seconds);
}
