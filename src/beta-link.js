import {packSea,unpackSea} from './coop-wire.js';
import {PearlRace,reefFrame} from './sea-reef.js';
import {SeaLink} from './sea-link.js';
import {SEA_VERSION} from './tide.js';
import {seaRace} from './beta-rules.js';
const {max,min,sin,cos,atan2,exp,hypot}=Math;
const clock=()=>performance.now();
// The render clock never waits for a packet. Continue a short distance on
// momentum, then let the boat coast until the next authoritative sample.
export function blendFrame(g,frame,dt,age,mask=0){
  const r=g.reef;
  const gap=frame.tick+age*60-g.tick;
  const next=g.tick+dt*60*(1+max(-.12,min(.14,gap*.033)));
  const ease=1-exp(-dt*15);
  for(let i=0;i<r.players.length;i++){
    const p=r.players[i],q=frame.players[i];
    const lead=.195*(1-exp(-max(0,age+.057)/.195));
    // Bias the displayed bow from the first input frame. Never let a
    // local prediction collect a pearl or bank a score.
    const look=i===g.seat&&!q.stun&&!frame.done?Math.min(.09,dt*3):0;
    const dx=q.x+q.vx*lead-p.x+look*(!!(mask&8)-!!(mask&4))*7;
    const dz=q.z+q.vz*lead-p.z+look*(!!(mask&2)-!!(mask&1))*7;
    const factor=min(ease,dt*max(24,hypot(q.vx,q.vz)+9)/max(.01,hypot(dx,dz)));
    const x=p.x+factor*dx,z=p.z+factor*dz;
    const turn=q.heading-p.heading;
    const heading=p.heading+ease*atan2(sin(turn),cos(turn));
    Object.assign(p,q,{x,z,heading});
  }
  r.pearls.forEach((b,i)=>b.ready=frame.ready[i]);
  r.drops=frame.drops;r.splashes=frame.splashes;r.attack=frame.attack;
  r.done=frame.done;r.tick=frame.tick;
  seaRace(g,frame.done?frame.tick:next);
}

export function reefLink(ctx){
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/coop/v1/reef?sea=2');
  ws.binaryType='arraybuffer';
  let race,edge;
  let live=true,started=false,frame,last=clock(),sent=-Infinity,input=-1,sticky=0,expired;
  function stop(){
    live=false;clearTimeout(expired);edge?.stop();
    ws.close();
  }
  function fail(){
    if(!live)return;
    stop();ctx.fail();
  }
  function watch(){
    clearTimeout(expired);expired=setTimeout(fail,8000);
  }
  watch();
  ws.onclose=ws.onerror=fail;
  ws.onmessage=e=>{
    if(!live)return;
    const x=typeof e.data==='string'?JSON.parse(e.data):unpackSea(e.data,1,race?.key);
    if(!x)return;
    watch();
    if(x.type==='queue')ctx.wait(x);
    else if(x.type==='practice'){stop();ctx.practice()}
    else if(x.type==='start'){
      if(x.version!==SEA_VERSION||x.count!==x.roster.length){fail();return}
      started=true;last=clock();race=new PearlRace(x);
      edge=new SeaLink({...x,me:x.index+1,post:m=>{if(live&&ws.readyState===1)ws.send(packSea(m,1)??JSON.stringify(m))}});
      ctx.start(x);
    }else if(x.type==='Sea'){
      edge?.receive(x);
    }else if(x.type==='cut'||x.type==='carry'){
      if(!race?.accept(x.n,x.t,x.d,edge)){fail();return}
      last=clock();frame=reefFrame(race.r);
      if(x.type==='carry'){stop();ctx.local(race.r)}
    }else if(x.type==='local'){
      stop();ctx.local(x.state);
    }else if(x.type==='frame'){
      last=clock();frame=x;
      if(frame.done){
        stop();ctx.final(frame);
      }
    }
  };
  function send(mask){
    const t=clock();
    sticky|=mask&16;
    if(live&&started&&ws.readyState===1&&t-sent>=32&&((mask|sticky)!==input||t-sent>=450)){
      sent=t;input=mask|sticky;sticky=0;
      ws.send(String(input&31));
    }
  }
  return {stop,send,render(g,dt,mask){
    send(mask);
    if(!frame)return;
    blendFrame(g,frame,dt,(clock()-last)/1000,mask);
    edge?.update(g.s,dt,90);
    g.s.hit=min(1,g.shake);
  }};
}
