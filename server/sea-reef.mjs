import {randomUUID} from 'node:crypto';
import {packSea} from '../src/coop-wire.js';
import {SeaHub} from './sea-hub.mjs';
import {PearlRace,reefFrame} from '../src/sea-reef.js';
import {REEF} from '../src/beta-reef.js';
import {SEA_VERSION} from '../src/tide.js';

export class ReefClock{
  constructor(crew,seed,start,send,stats){
    this.id=randomUUID();this.crew=crew;this.start=start;this.seed=seed;
    this.send=send;this.seq=this.tick=this.offset=0;this.tape=[];
    this.hub=new SeaHub(this.id,seed,(p,msg,kind,optional)=>
      send(p.ws,kind==='seaRelay'?(packSea(msg,1)??msg):msg,kind,optional),stats);
    for(let i=0;i<crew.length;i++){
      const p=crew[i];p.at=0;p.applied=0;p.out=false;
      this.hub.add(i+1,start,p);
    }
  }
  get info(){return {id:this.id,version:SEA_VERSION,count:this.crew.length}}
  edge(p,mask,t){
    if(this.done||p.out||mask===p.applied)return;
    const at=Math.max(this.tick+1,p.at+1,1+Math.floor(.06*(t-this.start)));
    if(at>REEF.duration)return;
    p.at=at;p.applied=mask;this.tape.push([at,p.index,mask]);
  }
  remove(p,now){
    if(this.done||p.out)return false;
    const q=this.crew.filter(s=>s!==p&&!s.out);
    const through=Math.min(REEF.duration,Math.max(this.tick+1,Math.floor(.06*(now-this.start))+1));
    p.out=true;this.hub.remove(p.index+1,now);
    this.tape.push([through,p.index,-1]);
    if(q.length===1&&through<REEF.duration){
      this.cut(through,'carry');this.done=true;q[0].ws.close(1000);
    }else if(q.length===0)this.done=true;
    return !!this.done;
  }
  cut(through,type='cut'){
    const batch=this.tape.slice(this.offset).sort((a,b)=>a[0]-b[0]);
    const k=batch.findIndex(x=>x[0]>through);
    const rows=k<0?batch:batch.slice(0,k);
    for(let i=0;i<batch.length;i++)this.tape[this.offset+i]=batch[i];
    this.offset+=rows.length;this.tick=this.hub.tick=through;
    const msg=JSON.stringify({type,t:through,n:++this.seq,d:rows});
    for(const p of this.crew)if(!p.out)this.send(p.ws,msg,'reefTicks');
  }
  advance(now){
    if(this.done)return;
    for(const p of this.crew)if(!p.out){
      if(now-p.last>7000)p.ws.terminate();
      else if(now-p.last>900&&p.applied)this.edge(p,0,now);
    }
    this.hub.refresh(now);
    const t=Math.min(REEF.duration,Math.floor(.06*(now-this.start)));
    if(t-this.tick<6&&t!==REEF.duration)return;
    if(t<REEF.duration){this.cut(t);return}
    // One bounded replay at settlement. No score, position or simulated
    // object received from the network is an input to the result.
    this.tape.sort((a,b)=>a[0]-b[0]);
    const audit=new PearlRace({...this.info,seed:this.seed});
    audit.accept(1,t,this.tape);
    this.done=true;
    const msg=JSON.stringify(reefFrame(audit.r));
    for(const p of this.crew)if(!p.out){
      this.send(p.ws,msg,'reefFinish');p.ws.close(1000);
    }
  }
}
