// Standard Gamepad API. No simulated keyboard events and no input outside the page.
const clamp=(v,lo=-1,hi=1)=>Math.max(lo,Math.min(hi,v||0));
const has=(bits,n)=>!!(bits&(1<<n));
const trim=(v,d=.18)=>Math.sign(v)*Math.pow(Math.max(0,(Math.abs(v)-d)/(1-d)),1.28);
const names={0:'accept',1:'back',2:'x',3:'y',4:'prev',5:'next',8:'help',9:'pause',11:'center'};
export function readPad(pad){
  const value=i=>{const b=pad.buttons[i];return clamp(typeof b==='number'?b:b?.value||Number(!!b?.pressed),0,1)};
  let bits=0;
  for(let i=0;i<16;i++)if(value(i)>((i===6||i===7) ? .145 : .5))bits|=1<<i;
  const axis=i=>clamp(pad.axes?.[i]);
  const x=axis(0),y=axis(1),u=axis(2),v=axis(3);
  const l=value(6),r=value(7);
  return {index:pad.index,bits,x,y,u,v,l,r,peak:Math.max(Math.abs(x),Math.abs(y),Math.abs(u),Math.abs(v))};
}
function deliberate(p,prev){
  if((p.bits&~(prev?.bits||0))!==0)return true;
  if(p.peak>.255&&(!prev||['x','y','u','v'].some(k=>Math.abs(p[k]-prev[k])>.13)||prev.peak<=.255))return true;
  return Math.max(p.l,p.r)>.195&&(!prev||Math.abs(p.l-prev.l)>.13||Math.abs(p.r-prev.r)>.13);
}
export function menuMove(p){
  if(has(p.bits,12))return 'up';
  if(has(p.bits,13))return 'down';
  if(has(p.bits,14))return 'left';
  if(has(p.bits,15))return 'right';
  if(Math.abs(p.x)>Math.abs(p.y))return Math.abs(p.x)>.52?(p.x>0?'right':'left'):'';
  return Math.abs(p.y)>.52?(p.y>0?'down':'up'):'';
}
export function driveValues(p){
  const left=has(p.bits,14),right=has(p.bits,15);
  const steer=left||right?Number(right)-Number(left):trim(p.x);
  const positive=Math.max(trim(p.r,.09),-trim(p.y,.26),has(p.bits,12)?1:0);
  const negative=Math.max(trim(p.l,.09),trim(p.y,.26),has(p.bits,13)?1:0);
  return {steer,power:negative>.03?-negative:positive,brace:has(p.bits,0),lookX:trim(p.u),lookY:trim(p.v)};
}
// Pulse density at the fixed physics rate preserves analogue response while
// keeping every controller replay compatible with the verifier’s discrete input format.
export function makeModulator(){
  let rudder=0,prop=0;
  function reset(){rudder=prop=0}
  function sample({power,steer,brace},paddle=false){
    let mask=brace?16:0;
    if(paddle){
      if(Math.abs(power)>.095)mask|=power>0?1:2;
      if(Math.abs(steer)>.14)mask|=steer>0?8:4;
      return mask;
    }
    if(!steer||rudder*steer<0)rudder=0;
    if(!power||prop*power<0)prop=0;
    rudder+=steer;prop+=power;
    if(Math.abs(prop)>=1-1e-7){mask|=prop>0?1:2;prop-=Math.sign(prop)}
    if(Math.abs(rudder)>=1-1e-7){mask|=rudder>0?8:4;rudder-=Math.sign(rudder)}
    return mask;
  }
  return {reset,sample};
}

export function controls(hooks){
  let active=-1,source='keyboard',blocked=0,sticksLocked=false,lastMove='',repeatAt=0;
  let seen=new Map(),current=null,device=null,mode='',moveDistance=0;
  const encoder=makeModulator();
  function neutral(requireRelease=true){
    current=null;lastMove='';repeatAt=0;encoder.reset();
    if(active<0)return;
    const p=seen.get(active);
    if(p&&requireRelease){blocked|=p.bits;sticksLocked=p.peak>.2}
  }
  function rumble(ms,lo,hi){
    if(active<0||source!=='pad'||document.hidden)return;
    const effect=device?.vibrationActuator;
    if(!effect?.playEffect)return;
    try{effect.playEffect('dual-rumble',{duration:ms,startDelay:0,strongMagnitude:clamp(lo,0,1),weakMagnitude:clamp(hi,0,1)})?.catch?.(()=>{})}catch{}
  }
  function stopRumble(){
    try{device?.vibrationActuator?.reset?.()?.catch?.(()=>{})}catch{}
  }
  function take(type,index=-1){
    if(source===type&&active===index)return;
    if(source==='pad')stopRumble();
    source=type;active=index;blocked=0;sticksLocked=false;moveDistance=0;neutral(false);mode='';
    document.body.dataset.source=type;
    hooks.changed(type);
  }
  function lost(){
    if(source!=='pad')return;
    take('keyboard');hooks.disconnected();
  }
  addEventListener('keydown',e=>{if(!e.repeat&&!e.altKey&&!e.metaKey&&!e.ctrlKey)take('keyboard')},true);
  addEventListener('wheel',()=>take('keyboard'),{capture:true,passive:true});
  addEventListener('pointerdown',e=>take(e.pointerType==='touch'?'touch':'keyboard'),true);
  addEventListener('pointermove',e=>{
    if(source!=='pad'||e.pointerType!=='mouse')return;
    moveDistance+=Math.abs(e.movementX||0)+Math.abs(e.movementY||0);
    if(moveDistance>=4)take('keyboard');
  },true);
  addEventListener('gamepaddisconnected',e=>{if(e.gamepad?.index===active)lost()});
  addEventListener('blur',()=>{neutral();stopRumble()});
  document.addEventListener('visibilitychange',()=>{neutral();stopRumble()});
  function poll(t,dt,screen,sailing=false){
    if(!navigator.getGamepads||document.hidden)return;
    let raw;
    try{raw=navigator.getGamepads()}catch{return}
    if(!raw)return;
    let latest=new Map(),choice=null;
    for(const p of raw){
      if(!p||!p.connected||!p.buttons||p.buttons.length<10||p.mapping==='xr-standard')continue;
      const s=readPad(p),prev=seen.get(s.index);latest.set(s.index,s);
      if(deliberate(s,prev)&&(!choice||s.index===active))choice=s;
    }
    if(choice&&choice.index!==active)take('pad',choice.index);
    const p=latest.get(active),prev=seen.get(active);seen=latest;
    if(source!=='pad')return;
    if(!p){lost();return}
    device=raw[active];
    let edges=p.bits&~(prev?.bits||0);
    blocked&=p.bits;
    if(p.peak<.19)sticksLocked=false;
    if(mode!==screen){
      if(mode!==''){blocked|=p.bits&~edges;sticksLocked=!!(prev&&prev.peak>.25&&p.peak>.2)}
      current=null;lastMove='';encoder.reset();mode=screen;
      hooks.focus();
    }
    if(screen==='busy'){neutral();return}
    const ok={...p,bits:p.bits&~blocked};
    if(sticksLocked)ok.x=ok.y=ok.u=ok.v=0;
    if(has(blocked,6))ok.l=0;
    if(has(blocked,7))ok.r=0;
    edges&=~blocked;
    if(screen==='play'&&sailing){
      // The helm and the triggers remain analogue. Three positions on the
      // directional pad provide tactile, independent sail orders.
      for(const [n,slot] of [[14,0],[12,1],[15,2]])if(has(edges,n))hooks.sail(slot);
      ok.bits&=~0xf000;
    }
    current=screen==='play'?driveValues(ok):null;
    if(screen==='play'||screen==='pick'||screen==='replay'||screen==='watch'){
      const x=trim(ok.u),y=trim(ok.v);
      if(x||y)hooks.look(x*320*dt,y*210*dt);
    }
    if(screen!=='play'&&screen!=='replay'){
      const dir=menuMove(ok);
      if(dir&&(dir!==lastMove||t>=repeatAt)){
        hooks.action(dir);
        repeatAt=t+(dir===lastMove?146:352);
      }
      lastMove=dir;
      if(screen!=='pick'&&Math.abs(ok.v)>.32)hooks.scroll(trim(ok.v)*560*dt);
    }
    for(const [n,action] of Object.entries(names)){
      if(!has(edges,+n))continue;
      if(screen==='play'&&+n===0)continue;
      hooks.action(action);break;
    }
  }
  return {poll,neutral,rumble,get pad(){return source==='pad'},mask:paddle=>current?encoder.sample(current,paddle):0};
}
