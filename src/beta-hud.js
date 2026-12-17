import {Vector3} from 'three';
import {avatar} from './coop-avatar.js';
import {el,set,visible,icon} from './navigation.js';
import {REEF,appraisal} from './beta-reef.js';
import {onboard,suitcases,course,schedule,fare,rescue,halfGate} from './beta-rules.js';
const {max,min,abs,cos,sin,ceil,round,hypot,PI}=Math;
const clamp=(x,a,b)=>max(a,min(b,x));
const two=v=>('0'+v).slice(-2),fmt=t=>two(Math.floor(t/60))+':'+two(t%60);

export function makeHUD(){
  const root=document.createElement('section');
  root.id='betaHUD';root.hidden=true;
  root.innerHTML='<canvas id="betaPlot"></canvas><div id="betaNames"></div>'+
    '<div id="betaTitle"><b id="missionName"></b> <span>BETA</span></div>'+
    '<div id="betaClock"><strong id="betaTime"></strong><span id="missionGoal"></span></div>'+
    '<div id="helmCall"></div><div id="betaNote" aria-live="polite"></div>'+
    '<div id="betaLeft"><span id="trialStat"></span><strong id="trialValue"></strong><i><b id="trialBar"></b></i><small id="trialFoot"></small></div>'+
    '<div id="betaRight"><strong id="trialNumber"></strong><span id="trialUnit"></span><small id="trialHelp"></small></div>'+
    '<div id="betaKeys"></div><div id="betaScores"></div>'+
    '<button id="betaPause" aria-label="菜单" class="circle">'+icon('pause')+'</button>';
  document.body.append(root);return root;
}
export function scores(g,container){
  const rows=g.reef.players.map((p,i)=>({p,i})).sort((a,b)=>b.p.active-a.p.active||b.p.score-a.p.score);
  container.replaceChildren();
  for(const {p,i} of rows){
    const who=g.names[i],line=document.createElement('div'),name=document.createElement('bdi'),points=document.createElement('b');
    if(__ONLINE__)line.append(avatar(who.avatarId,20,who.avatarSetVersion));
    line.className='reefPlayer'+(i===g.seat?' marked':'');
    name.textContent=who.displayName;
    points.textContent=p.active?p.score+' 分':'已离开';
    line.append(name,points);container.append(line);
  }
}
export function cockpit(g,title){
  const root=el('betaHUD'),canvas=el('betaPlot'),ctx=canvas.getContext('2d');
  const courier=g.mode==='courier',raft=g.mode==='raft',race=g.mode==='pearls',pos=new Vector3();
  const multi=race&&g.names?.length>1;
  const names=el('betaNames'),list=el('betaScores'),peers=[];
  names.replaceChildren();list.replaceChildren();
  if(__ONLINE__&&multi)for(const [id,who] of g.names.entries()){
    if(id===g.seat)continue;
    const tag=document.createElement('div'),name=document.createElement('bdi');
    name.textContent=who.displayName;tag.className='reefPlayer';
    tag.append(avatar(who.avatarId,22,who.avatarSetVersion),name,document.createElement('b'));
    names.append(tag);peers[id]=tag;
  }
  set('missionName',title);root.dataset.mission=g.mode;
  set('trialStat',courier?'药箱完好度':raft?'已救乘客':'已入账');
  let tip,board;
  function controls(pad){
    const row=el('betaKeys');
    const guides=courier?[[pad?'左摇杆':'A D','转向'],[pad?'RT':'W','加速'],[pad?'松 RT':'松 W','收油'],[pad?'LT':'S','减速']]:
      raft?[[pad?'左摇杆':'A D','移重'],[pad?'A':'空格','稳板'],[pad?'X':'F','扔箱子']]:
      [[pad?'左摇杆':'W A S D','移动'],[pad?'A':'空格','冲刺 / 撞船'],[pad?'RS':'R','回正']];
    row.replaceChildren();
    for(const [key,val] of guides){
      const k=document.createElement('kbd');k.textContent=key;row.append(k,val);
    }
    tip=pad;
  }
  const bar=(v,warn=false)=>{
    const b=el('trialBar');b.style.width=clamp(v*100,0,100)+'%';b.style.background=warn?'#ff7c58':'';
  };
  function dot(x,y,r,c,stroke=false){
    ctx.beginPath();ctx.arc(x,y,r,0,PI*2);
    if(stroke){ctx.strokeStyle=c;ctx.stroke()}
    else{ctx.fillStyle=c;ctx.fill()}
  }
  function radar(w,h){
    const r=clamp(min(h*.123,w*.096),43,127),k=r/REEF.radius;
    const data=g.reef,me=data.players[g.seat];
    const x=w-max(r+14,w*.033+r),y=h*.94-r;
    ctx.save();ctx.translate(x,y);
    dot(0,0,r+4,'#00121fc9');
    ctx.lineWidth=1;dot(0,0,r,'#95dfe879',true);dot(0,0,r*.51,'#a4e6ef28',true);
    dot(0,0,REEF.bank*k,'#ffbc5491');dot(0,0,REEF.bank*k,'#ffe1ac',true);
    for(const b of data.pearls)if(b.ready<=g.tick)dot(b.x*k,b.z*k,2.45,'#64ffe8');
    for(const b of data.drops)dot(b.x*k,b.z*k,2.85,'#ff8dd7');
    if(me.carried){
      ctx.setLineDash([4,3]);ctx.strokeStyle='#ffe6a6b5';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(me.x*k,me.z*k);ctx.stroke();ctx.setLineDash([]);
    }
    const a=data.attack;
    if(a&&g.tick-a.start<=300){
      dot(a.x*k,a.z*k,a.r*k,'#f549417a');dot(a.x*k,a.z*k,a.r*k,'#ff736d',true);
    }
    for(const p of data.players)if(p.active){
      const c=p===me?'#78ffc2':'#6fbaff';
      dot(p.x*k,p.z*k,5.5,'#001523');dot(p.x*k,p.z*k,p===me?4.3:3.6,c);
      dot(p.x*k,p.z*k,6,c,true);
    }
    ctx.restore();
  }
  function rail(w,h){
    const width=clamp(w*.23,180,350),x=(w-width)/2,y=clamp(h*.225,97,220);
    ctx.fillStyle='#00131eee';ctx.fillRect(x-5,y-4,width+10,14);
    ctx.fillStyle='#ed7154';ctx.fillRect(x,y,width,6);
    ctx.fillStyle='#f4c270';ctx.fillRect(x+.155*width,y,.69*width,6);
    ctx.fillStyle='#60ebd0';ctx.fillRect(x+.325*width,y,.35*width,6);
    const center=clamp(g.tilt*.56+.5,0,1);
    dot(x+width*center,y+3,8,'#0a2538');dot(x+width*center,y+3,5.7,'white');
  }
  function labels(camera,marks,w,h){
    for(const tag of peers)if(tag)tag.hidden=true;
    ctx.font='700 14px "Microsoft YaHei", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    for(const m of marks){
      pos.set(m.x,m.y,m.z).project(camera);
      const x=w*(pos.x+1)/2,y=h*(1-pos.y)/2;
      if(pos.z>1||pos.z<0||x<0||y<0||x>w||y>h)continue;
      if(m.tag==='light'){
        const radius=clamp(670/max(1,hypot(m.x-g.s.x,m.z-g.s.z)),9,36);
        const halo=ctx.createRadialGradient(x,y,1,x,y,radius);
        halo.addColorStop(0,m.c+'dc');halo.addColorStop(.24,m.c+'55');halo.addColorStop(1,m.c+'00');
        dot(x,y,radius,halo);dot(x,y,1.7,'white');
      }else if(m.tag==='other'&&peers[m.id]){
        const tag=peers[m.id];
        tag.style.left=clamp(x,88,w-88)+'px';tag.style.top=clamp(y,70,h-75)+'px';
        tag.lastChild.textContent='◆ '+g.reef.players[m.id].carried;tag.hidden=false;
      }else{
        if(m.tag==='bank'&&hypot(g.s.x,g.s.z)<13)continue;
        const u=clamp(x,60,w-60),v=max(y-17,h*.24);
        const len=ctx.measureText(m.text).width/2+10;
        ctx.fillStyle='#001621d9';ctx.fillRect(u-len,v-13,len*2,26);
        ctx.fillStyle=m.c;ctx.fillText(m.text,u,v);
        ctx.beginPath();ctx.moveTo(u-5,v+16);ctx.lineTo(u+5,v+16);ctx.lineTo(u,v+22);ctx.fill();
      }
    }
  }

  return (camera,marks)=>{
    const w=innerWidth,h=innerHeight,dpi=min(1.38,devicePixelRatio||1);
    if(canvas.width!==round(w*dpi)||canvas.height!==round(h*dpi)){
      canvas.width=round(w*dpi);canvas.height=round(h*dpi);
    }
    ctx.setTransform(dpi,0,0,dpi,0,0);ctx.clearRect(0,0,w,h);
    labels(camera,marks,w,h);
    const pad=document.body.dataset.source==='pad',s=g.s;
    if(tip!==pad)controls(pad);
    const left=ceil(max(0,g.limit-g.tick)/60);
    set('betaTime',fmt(left));el('betaTime').style.color=left<=8?'#ff885d':'';
    const call=el('helmCall');
    let hint,urgent=false;
    if(courier){
      const diff=(course[g.stage]??0)-s.x-s.vx*.28;
      const near=abs(diff)<halfGate-.7;
      const power=pad?'RT':'W';
      let guide=!near?(diff<0?'← 左移 ':'右移 → ')+round(abs(diff))+' m':'已对准';
      urgent=s.eta<1.12&&s.speed>15.8;
      if(s.eta<1.08)guide+=(s.speed>15.8?'  ·  松 '+power+' 收油':'  ·  稳住');
      else if(g.repower>0)guide='落水补油  ·  按 '+power;
      else if(s.speed<15)guide+='  ·  按 '+power+' 加速';
      hint=guide+'　'+s.eta.toFixed(1)+' s';
      set('missionGoal','已过 '+g.passed+' 门'+(g.passed>=5?' ✓':'，需 5 门')+'　·　航程 '+g.stage+' / 7');
      set('trialValue',g.cargo+'%');bar(g.cargo/100,g.cargo<=38);
      set('trialFoot','平稳过门  × '+g.perfect);
      set('trialNumber',(s.speed*1.944).toFixed(1));
      set('trialUnit','节');set('trialHelp',g.boost?'加速中':'过浪建议 16 – 30 节');
    }else if(raft){
      rail(w,h);
      const next=schedule[g.arrived];
      const pull=g.tilt+g.omega*.12;
      urgent=abs(pull)>.415;
      hint=abs(pull)>.2?(pull>0?'← 向左压':'向右压 →'):'重心平稳';
      if(next)hint+='　'+(next[1]===1?'右':'左')+'侧 · '+fare[next[2]]+' '+ceil(next[0]-s.t)+' s';
      set('missionGoal','带 '+rescue+' 只乘客靠岸');set('trialValue',onboard(g)+' / 10');
      bar(1-g.soak,g.soak>.35);
      set('trialFoot','浮力 '+round((1-g.soak)*100)+'%　行李 '+suitcases(g)+' 件');
      set('trialNumber',g.lock?'抓稳':g.cooldown?(g.cooldown/60).toFixed(1):'就绪');
      set('trialUnit',g.cooldown&&!g.lock?'秒':'');
      set('trialHelp','稳板 · '+(pad?'A':'空格')+'　落水 '+g.slipped+' 只');
    }else{
      radar(w,h);
      const r=g.reef,p=r.players[g.seat],a=r.attack,age=g.tick-a?.start;
      const key=pad?'A':'空格';
      hint=p.carried? '回金圈 +'+appraisal(p.carried)+' 分  ·  距灯塔 '+round(hypot(p.x,p.z))+' m':'靠近青色光环收珠';
      if(p.loss&&g.tick-p.said<83&&p.note.includes('落珠'))hint='追上粉色光环，捡回落珠';
      if(age>=0&&age<300){
        const threat=hypot(p.x-a.x,p.z-a.z)<a.r+1;
        if(threat){
          hint=age>=210?'快出红圈！ '+(p.cool?'':'按'+key+'冲刺 '):'触须跟踪中 · 留住冲刺 ';
          hint+=((300-age)/60).toFixed(1)+' s';urgent=true;
        }
      }
      if(multi){
        const sig=r.players.map(o=>o.active?o.score:-1).join(',');
        if(sig!==board){scores(g,list);board=sig}
      }
      set('missionGoal',multi&&r.players.filter(p=>p.active).length>1?'灯塔交珠 · 分高者胜':'灯塔交珠 · 目标 '+REEF.target+' 分');
      set('trialValue',p.score+' 分');bar(1-p.cool/REEF.charge);
      set('trialFoot',p.cool?'冲刺冷却 '+(p.cool/60).toFixed(1)+' s':'冲刺就绪 · '+key);
      set('trialNumber','◆ '+p.carried+' / 5');set('trialUnit','');
      set('trialHelp',p.carried>=2?'触须会盯上你':'携带 2 颗招来触须');
    }
    set('helmCall',hint);call.classList.toggle('urgent',urgent);
    const message=g.tick-g.said<(raft?142:103)?g.note:'';
    set('betaNote',message);visible('betaNote',!!message);
  };
}
