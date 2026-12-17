import test from 'node:test';
import assert from 'node:assert/strict';
import {compareWater,voyage} from '../bench/tide-proof.mjs';
import {GRID,SEA_VERSION,sector,fieldKey,source,acceptSource,harmonics,swell,Stream,Once,demoClock} from '../src/tide.js';
import {SeaHub} from '../server/sea-hub.mjs';
import {SeaLink,primePeer,privacy} from '../src/sea-link.js';
import {packCut,unpackCut,packSea,unpackSea} from '../src/coop-wire.js';
import {SeaBridge} from '../src/frame-time.js';
import {LocalPilot} from '../src/coop-local.js';
import {SeaPilot} from '../src/sea-pilot.js';
import {Voyage,packFleet,command,MARK,rebuild} from '../src/sea-voyage.js';
import {syncSea} from '../src/sim.js';
import {trial,trialStep} from '../src/beta-rules.js';
import {PearlRace} from '../src/sea-reef.js';
import {REEF} from '../src/beta-reef.js';

test('Sea / an opted-in tab starts the RTC engine once before sailing without negotiating',()=>{
  const previous=[globalThis.RTCPeerConnection,globalThis.sessionStorage];
  const prefs=new Map(),calls=[];
  globalThis.sessionStorage={setItem:(k,v)=>prefs.set(k,v),getItem:k=>prefs.get(k)};
  globalThis.RTCPeerConnection=class{
    constructor(opts){calls.push(opts.iceServers)}
    close(){calls.push('closed')}
    createDataChannel(){calls.push('unexpected connection')}
  };
  try{
    primePeer();privacy(false);primePeer();
    assert.deepEqual(calls,[]);
    privacy(true);primePeer();privacy(false);privacy(true);
    assert.deepEqual(calls,[[],'closed']);
  }finally{
    for(const [i,k] of ['RTCPeerConnection','sessionStorage'].entries()){
      if(previous[i]===undefined)delete globalThis[k];else globalThis[k]=previous[i];
    }
  }
});

const clone=x=>JSON.parse(JSON.stringify(x));
const near=(v,x,eps=1e-6)=>assert.ok(Math.abs(v-x)<=eps,v+' vs '+x);
const cmd=(id,k,v)=>({type:'Sea',id,k,v});
const logStats=(hub,id,now,x=0,z=0,links=[],opt=0,vx=0,load=.05,up=650)=>{
  assert.ok(hub.receive(id,cmd(hub.id,'stats',[x,z,vx,0,37,0,up,load,opt,links]),now));
};
const grants=(hub,i=0,j=0)=>hub.owners.get([i,j].join(','));
const motion=(hub,a,b)=>hub.table.find(([i,j])=>i===a&&j===b)?.[2];

test('Sea / four sources, negative indices, corner derivative and ahead-of-boundary grants',()=>{
  for(const seed of [0,1,180,191030,-123]){
    const k=fieldKey(seed);
    assert.deepEqual(sector(-GRID/2,GRID/2),[0,1]);
    const v=source(k,-1,3),d=harmonics(v);
    assert.ok(acceptSource(k,v)&&!acceptSource(k,[v[0],v[1],v[2]+1]));
    assert.ok(d.h>0&&d.omega>0&&d.kz>0&&Number.isFinite(d.phase));
    for(const t of [0,9.3,60,300]){
      for(const x of [-GRID*1.5,-GRID/2,GRID/2,GRID*1.5]){
        for(const z of [-GRID/2,GRID/2,98.21]){
          const h=.0001,a=swell(k,x-h,z,t),b=swell(k,x,z,t),c=swell(k,x+h,z,t);
          near(a,c,4e-5);near((b-a)/h,(c-b)/h,4e-6);
        }
      }
    }
  }
  const pub=[],hub=new SeaHub('open',43,(p,x)=>pub.push([p,x]));
  for(const id of [1,2,3])hub.add(id,0,id);
  logStats(hub,1,10,-4);logStats(hub,2,10,15);logStats(hub,3,10,50);hub.refresh(10);
  const first=hub.epoch;
  assert.equal(hub.owners.size,1);assert.equal(grants(hub)[2],1);
  logStats(hub,2,1100,111,0,[],0,12);hub.refresh(1110);
  assert.deepEqual(grants(hub,1).slice(0,3),[1,0,2]);
  assert.ok(hub.epoch>first);assert.equal(grants(hub)[2],1);
  logStats(hub,2,2100,142);hub.refresh(2110);
  assert.equal(grants(hub,1)[2],2);
  const values=[0,1,2,3].map(n=>source(hub.key,1+(n&1),n>>1)[2]);
  const bank=cmd(hub.id,'banks',[hub.epoch,1,0,values]);
  assert.equal(hub.receive(1,bank,2111),false);
  assert.equal(hub.receive(2,cmd(hub.id,'banks',[hub.epoch,1,0,[1,2,3,4]]),2111),false);
  assert.ok(hub.receive(2,bank,2111));
  assert.equal(hub.receive(2,bank,2111),false);
  assert.equal(pub.filter(([,x])=>x.k==='banks').length,2);
  logStats(hub,2,3100,115,0,[],0,-16);hub.refresh(3100);
  assert.equal(hub.owners.size,1);assert.equal(hub.receive(2,bank,3100),false);
});

test('Sea / two boats cross one rogue front, eight restores including impact and warning frames',()=>{
  const proof=compareWater();
  assert.equal(proof.restores,8);assert.ok(proof.probes>23000);assert.ok(proof.outcomes);
  assert.equal(proof.giants.length,2);assert.equal(proof.giants[0].row,proof.giants[1].row);
  assert.ok(proof.giants.every(v=>v.height>80));assert.notEqual(proof.giants[0].tick,proof.giants[1].tick);
  for(const k of ['crestTicks','heightM','slope','floatM','angleRad','crestM'])assert.equal(proof[k],0);
  assert.deepEqual(proof.stages.slice(-5).map(p=>p[1]),['AttackStart','AttackLocked','AttackResolved','SplashBorn','AttackEnd']);
});

test('Sea / one attack ID survives hot takeover after warning, stale writes and replay cannot hit twice',()=>{
  const clients=new Map(),orders=[];
  const hub=new SeaHub('stages',3,(id,x)=>{orders.push([id,x]);clients.get(id)?.receive(x)});
  for(const id of [1,2,3]){
    const c=new SeaLink({id:hub.id,seed:3,me:id,enabled:()=>false,post:x=>hub.receive(id,x,0)});
    clients.set(id,c);hub.add(id,0,id);
  }
  try{
    hub.refresh(0);const old=hub.epoch;
    hub.tick=5400;
    for(const c of clients.values())c.danger(1,0,5400,5586,60,-88,12);
    assert.equal(hub.stats.events,1);assert.equal(hub.captain,1);
    const backup=grants(hub)[3];
    hub.remove(1,420);assert.equal(hub.captain,backup);assert.ok(hub.epoch>old);
    assert.equal(hub.receive(backup,cmd('stages','attack',[old,1,1,5532,5586,61,-93,12,0]),480),false);
    assert.equal(hub.receive(1,cmd('stages','attack',[hub.epoch,1,1,5532,5586,61,-93,12,0]),480),false);
    for(const [stage,tick] of [[1,5532],[2,5586]]){
      hub.tick=tick;
      for(const id of [3,2])clients.get(id).danger(1,stage,tick,5586,61,-93,12,stage===2?3:0);
    }
    assert.equal(hub.stats.events,3);assert.equal(hub.stats.stale,1);
    for(const id of [2,3]){
      const c=clients.get(id);
      assert.equal(c.stats.attacks,3);assert.equal(c.stats.rejected,0);assert.equal(c.pending.size,0);
      const receipt=orders.find(([to,x])=>to===id&&x.k==='attack'&&x.v[2]===2)[1];
      assert.equal(c.receive(receipt),false);assert.equal(c.stats.attacks,3);
    }
  } finally {for(const c of clients.values())c.stop()}
  // Position both kayaks in the *actual* locked area one step before impact.
  const spec=voyage(5399,{through:5585});
  const a=new Voyage(spec);const w=a.advance().w;
  const target=w.monsters.find(m=>m.locked);
  for(const t of a.model.seats.values()){
    const s=t.sim;s.x=target.targetX+(t.seatId===1?-1.25:1.25);s.z=target.targetZ;
    s.vx=s.vz=s.speed=0;syncSea(s,w.tick,true);
  }
  const b=new Voyage({...spec,from:5585,snapshot:clone(packFleet(a.model))});
  const play=v=>{
    const out=[];
    const batch={id:spec.id,version:SEA_VERSION,through:5610,seq:1,rows:[]};
    assert.ok(v.q.accept(batch));v.advance(5610,e=>out.push(e));
    assert.equal(v.q.accept(batch),false);v.advance(5610,e=>out.push(e));
    assert.equal(v.model.w.splashes.length,1);
    for(const obj of v.model.seats.values())assert.equal(obj.sim.strikes.length,1);
    assert.deepEqual(out.find(e=>e.type==='AttackResolved').hits.map(x=>x.seatId),[1,2]);
    return out;
  };
  assert.deepEqual(play(a),play(b));
});

test('Sea / private fallback, reciprocal probes, consenting relay, loss, overload, exit, direct and stale paths',()=>{
  const log=[],hub=new SeaHub('t',123,(id,msg)=>log.push([id,msg]));
  const all=[1,2,3,4];
  for(const i of all)hub.add(i,0,i);
  let now=0;
  function measurements(edges,load=0,up=650){
    now+=1000;
    for(const id of hub.peers.keys()){
      const links=edges.filter(x=>x[0]===id).map(([,b,ms=13,r=0])=>[b,ms,r]);
      logStats(hub,id,now,id*3,0,links,1,0,id===3?load:0,id===3?up:900);
    }
    hub.refresh(now,true);
  }
  const hop=[[1,3],[3,1],[2,3],[3,2]],direct=[[1,2],[2,1]];
  measurements([]);const old=hub.epoch;
  measurements([[1,2]]);measurements([[1,2]]);assert.equal(motion(hub,1,2),0);
  measurements(direct);measurements(direct);assert.equal(motion(hub,1,2),-1);
  measurements([...hop,[1,2,55,.5],[2,1]]);assert.equal(motion(hub,1,2),0);
  measurements(hop);measurements(hop);assert.equal(motion(hub,1,2),3);
  measurements(hop,.95);assert.equal(motion(hub,1,2),0);
  measurements(hop,0,50);assert.equal(motion(hub,1,2),0);
  measurements(hop);assert.equal(motion(hub,1,2),3);
  const hops4=hop.map(([a,b])=>[a===3?4:a,b===3?4:b,33]);
  measurements(hop.concat(hops4));measurements(hop.concat(hops4));
  hub.remove(3,now+1);assert.equal(motion(hub,1,2),0);
  const back=cmd('t','relay',[hub.epoch,hub.path,2,45,[0,0,0,0,0,1,2,3,4,0]]);
  assert.ok(hub.receive(1,back,now+20));
  measurements(hops4);assert.equal(motion(hub,1,2),4);
  assert.equal(hub.receive(1,back,now),false);
  measurements(direct.concat(hops4));measurements(direct.concat(hops4));
  assert.equal(motion(hub,1,2),-1);
  assert.equal(hub.captain,1);assert.equal(hub.epoch,old);assert.ok(hub.stats.stops>0);
  assert.equal(log.filter(([,x])=>x.k==='relay').length,1);
});

test('Sea / late cuts do not jump display time; rebase preserves rig, helm and water',()=>{
  const sea=voyage(0,{trial:true});
  const m={sea,self:{seatId:1},world:{seed:sea.seed}};
  let requested=0;
  const p=new SeaPilot(m,0,{rtt:35,pipe(){return true},baseline(){requested++}},()=>{});
  const identity=p.s;
  const roster=[1,2].map(seatId=>({seatId,ship:'kayak',lifeId:1,status:'ALIVE'}));
  try{
    let max=0,seq=0,prior=0,prev;
    for(let i=1;i<=720;i++){
      const t=1000*i/60;
      if(i%6===0&&(i<120||i>=200)){
        const message={type:'Cut',n:++seq,t:i,d:i===6?[[1,1,1,1],[2,2,9,1]]:[]};
        p.accept(message,t);p.accept(message,t);
      }
      p.update(t,1/60);
      const step=p.sea.frame-prior;
      assert.ok(step>0&&step<1.08);
      prior=p.sea.frame;
      const pose=p.boats(roster,t)[0];
      if(prev)max=Math.max(max,Math.hypot(pose.x-prev.x,pose.z-prev.z));
      prev=pose;
      if(i===480){
        const before=p.poseAt();
        p.rebase({...m,sea:{...sea,from:i,through:i,seq,snapshot:clone(packFleet(p.v.model))}},t);
        assert.equal(p.s,identity);assert.deepEqual(p.poseAt(),before);
      }
    }
    assert.ok(max<.22,'per-frame displacement '+max);assert.equal(requested,0);
    p.accept({type:'Cut',n:seq+2,t:740,d:[]},12001);assert.equal(requested,1);
  }finally{p.shutdown()}
});

test('Sea / input ledger refuses a broken prefix; sealed demos and repeated pearl or repair commands are idempotent',()=>{
  const q=new Stream('a',0),once=new Once();
  const row={id:'a',seq:1,version:SEA_VERSION,through:6,rows:[[2,1,1],[4,1,0]]};
  for(const change of [{seq:2},{id:'b'},{version:0},{rows:[[0]]},{rows:[[4],[2]]}])assert.equal(q.accept({...row,...change}),false);
  assert.ok(q.accept(row));assert.equal(q.accept(row),false);
  for(const mode of ['courier','raft','pearls']){
    const g=trial(mode,456),d=demoClock(g,trialStep);
    let done;
    for(let i=0;i<=g.limit&&!done;i++)done=d.step(i%400<160?1:8);
    assert.ok(done);assert.ok(once.take(done.eventId));assert.equal(once.take(done.eventId),false);
    assert.equal(d.step(31),done);assert.equal(g.tick,done.tick);
  }
  const race=new PearlRace({id:'r',seed:19,count:2});
  const p=race.r.players[0],b=race.r.pearls[0];
  Object.assign(p,{x:b.x,z:b.z});race.accept(1,1,[]);
  assert.equal(p.carried,1);assert.equal(race.accept(1,1,[]),false);
  Object.assign(p,{x:0,z:0});race.accept(2,2,[]);assert.equal(p.score,1);
  assert.equal(race.accept(2,2,[]),false);assert.equal(p.score,1);
  assert.deepEqual(race.receipts.map(x=>x.kind),['pearl','bank']);
  assert.ok(race.accept(3,REEF.duration,[]));assert.ok(race.r.done);
  assert.equal(new Set(race.receipts.map(x=>x.id)).size,race.receipts.length);
  const m=new Voyage(voyage()).model;
  m.w.supplies=[{id:1,x:0,z:0,tick:0,expires:2000,markedUntil:0}];
  const events=[];for(let i=0;i<2;i++)command(m,[0,1,MARK,1],events);
  assert.equal(events.length,1);
});

test('Sea / compact command edge frames preserve order, full sequence, phase and the 255-step boundary',()=>{
  const m={type:'Cut',n:45678,t:67731,d:[[67476,30,255,0xffffffff],[67731,1,0,0]]};
  const data=packCut(m,530);
  assert.equal(data.length,25);
  assert.deepEqual(unpackCut(data.buffer),{...m,phaseEpoch:530});
  assert.deepEqual(unpackCut(Buffer.concat([Buffer.from([2]),data]).subarray(1)),{...m,phaseEpoch:530});
  assert.equal(packCut({...m,d:[]},1).length,11);
  assert.equal(unpackCut(data.subarray(0,24)),null);
  assert.equal(packCut({...m,t:m.t+1},2),null);
  assert.equal(packCut({...m,d:[[67731,3,-2,1,1]]},1),null);
  assert.equal(packCut({...m,d:[[67731,3,MARK,13]]},1),null);
});

test('Sea / persistent divergent witnesses only request a reliable prefix and never inject a pose',()=>{
  const sea=voyage(0,{trial:true});
  const m={sea,self:{seatId:1},world:{seed:sea.seed}};
  let requested=0;
  const wire={pipe(){return true},baseline(){requested++}};
  const p=new SeaPilot(m,0,wire,()=>{});
  try{
    function report(i,delta){
      p.accept({type:'Cut',n:i,t:i*6,d:[]},i*100);
      p.update(i*100,.1);
      const a=p.v.model.seats.get(2).sim;
      const before=packFleet(p.v.model);
      const b=[i*6,Math.round(a.x*100)+delta,Math.round(a.z*100)];
      p.witness(2,b);p.witness(2,b);
      assert.deepEqual(before,packFleet(p.v.model));
    }
    [1020,1100,20,1500,1800].forEach((v,i)=>report(i+1,v));
    assert.equal(requested,0);
    report(6,5300);
    assert.equal(requested,1);
    const retained=p.link;retained.seq=122;
    p.rebase({...m,sea:{...sea,from:36,through:36,seq:6,snapshot:clone(packFleet(p.v.model))}},600);
    assert.equal(p.link,retained);assert.equal(p.link.seq,122);assert.ok(!retained.closed);
    [7,8,9,10].forEach(i=>report(i,5330));
    assert.equal(requested,1);
  }finally{p.shutdown()}
});

test('Sea / transferring a helm carries the displayed wave phase and corrects gradually without changing a proof',()=>{
  for(const skew of [-17.29,3.25,21.4]){
    const v=new Voyage(voyage(0,{through:523,entries:[[1,'kayak',1]]}));
    const carry=packFleet(v.advance());
    const msg={self:{seatId:1,id:'kayak',lifeId:1},world:carry.w,status:{localSolo:true},carry};
    const a=new LocalPilot(msg,0),b=new LocalPilot(msg,0);
    let prev=523+skew;
    a.adopt(structuredClone(b.s),{},prev);
    const bridge=new SeaBridge(prev,b.tick);
    for(let i=1;i<=310;i++){
      const now=i*1000/60;
      a.control(i<3?9:1);b.control(i<3?9:1);
      a.update(now,1/60);b.update(now,1/60);
      const step=bridge.step(b.tick+ b.fraction);
      const frame=a.render(()=>a.s._clock*60);
      near(frame,step,1e-5);
      assert.ok(frame-prev>.91999&&frame-prev<1.08001);
      prev=frame;
    }
    near(prev,a.s.tick);assert.deepEqual(a.changes,b.changes);assert.deepEqual(a.s,b.s);
  }
});

test('Sea / a ship stunned by a collision outside the tentacle is not listed in its hit mask',()=>{
  const game=new PearlRace({id:'proof',seed:7,count:3}),r=game.r;
  r.attack={index:0,start:-299,x:0,z:-15,r:6};
  Object.assign(r.players[1],{x:30,z:15,vx:16,vz:0,dash:6});
  Object.assign(r.players[2],{x:34,z:15,vx:0,vz:0});
  let receipt;
  assert.ok(game.accept(1,1,[],{danger(...v){receipt=v}}));
  assert.equal(r.players[2].stun,22);
  assert.equal(r.players[0].stun,22);
  assert.equal(receipt[1],2);assert.equal(receipt.at(-1),1);
});

test('Sea / a delayed 30th sailor rebuilds in slices; a superseded socket cannot finish a stale baseline',async()=>{
  const entries=Array.from({length:30},(_,i)=>[i+1,'kayak',1]);
  const spec=voyage(0,{trial:true,through:620,entries,seq:41,rows:[[2,17,1,1],[114,17,0,2],[410,16,9,1]]});
  let n=0,time=0;
  const slow=async()=>n++;
  const a=await rebuild(spec,()=>true,slow,()=>time++);
  assert.ok(n>=20&&a.q.seq===41);
  assert.deepEqual(packFleet(a.model),packFleet(new Voyage(spec).advance()));
  n=0;
  assert.equal(await rebuild(spec,()=>n<3,slow,()=>time++),null);
  assert.equal(n,3);
});

test('Sea / private probe and network measurements retain sign, precision, routing fence and phase',()=>{
  const sample=cmd('x','relay',[0x12345678,123456,30,60000,[50000,-236545,7800,-230,90,12425,-531,8,95,-201]]);
  const stats=cmd('x','stats',[-70000,80000,-19,92,333,.09,1900,.58,1,[[1,334,.7],[2,16,.08],[3,43,.13],[4,55,.04],[5,150,.02]]]);
  for(const v of [sample,stats]){
    const bytes=packSea(v,12);
    assert.equal(bytes.length,42);
    assert.deepEqual(unpackSea(bytes.buffer,12,'x'),v);
    assert.deepEqual(unpackSea(Buffer.concat([Buffer.from('a'),bytes]).subarray(1),12,'x'),v);
    assert.equal(unpackSea(bytes,13,'x'),null);
    assert.equal(unpackSea(bytes,12,''),null);
    assert.equal(unpackSea(bytes.subarray(0,41),12,'x'),null);
    assert.equal(unpackSea(bytes.subarray(0,13),12,'x'),null);
    assert.equal(unpackCut(bytes),null);
  }
  sample.v[4][7]=40000;
  assert.equal(packSea(sample,1),null);
  stats.v[9]=[];
  assert.equal(packSea(stats,5).length,22);
  stats.v[1]=5e6;
  assert.equal(packSea(stats,5),null);
  assert.equal(packSea(cmd('x','banks',[]),1),null);
});
