import {seaRace} from './beta-rules.js';
const {max,min,sin,cos,atan2,exp,hypot}=Math;
const clock=()=>performance.now();
// The render clock never waits for a packet. Continue a short distance on
// momentum, then let the boat coast until the next authoritative sample.
export function blendFrame(g,frame,dt,age){
  const r=g.reef;
  const gap=frame.tick+age*60-g.tick;
  const next=g.tick+dt*60*(1+max(-.12,min(.14,gap*.033)));
  const ease=1-exp(-dt*15);
  for(let i=0;i<r.players.length;i++){
    const p=r.players[i],q=frame.players[i];
    const lead=.195*(1-exp(-max(0,age+.057)/.195));
    const dx=q.x+q.vx*lead-p.x,dz=q.z+q.vz*lead-p.z;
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
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/coop/v1/reef');
  let live=true,started=false,frame,last=clock(),sent=-Infinity,input=-1,sticky=0,expired;
  function stop(){
    live=false;clearTimeout(expired);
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
    const x=JSON.parse(e.data);watch();
    if(x.type==='queue')ctx.wait(x);
    else if(x.type==='practice'){stop();ctx.practice()}
    else if(x.type==='start'){
      started=true;last=clock();ctx.start(x);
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
    if(live&&started&&ws.readyState===1&&t-sent>=32&&((mask|sticky)!==input||t-sent>=205)){
      sent=t;input=mask|sticky;sticky=0;
      ws.send(String(input&31));
    }
  }
  return {stop,send,render(g,dt,mask){
    send(mask);
    if(!frame)return;
    blendFrame(g,frame,dt,(clock()-last)/1000);
    g.s.hit=min(1,g.shake);
  }};
}
