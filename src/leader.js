import {boatTabs,highlight,time,el,set,icon,visible} from './navigation.js';
import {avatar} from './coop-avatar.js';
import {SHIPS} from './sim.js';

// Offline pages keep a separate, page-lifetime table. An online server error
// never masquerades as a successful submission to the public leaderboard.
const cache={};
let scope='all',room,seq=0,pending=false,shown,previous,clockId;
async function api(path,body){
  const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),body?12000:4800);
  try{
    const res=await fetch('/api/'+path,{cache:'no-store',signal:ctrl.signal,...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'生存榜暂时不可用');
    return data;
  }catch(err){
    if(err.name==='TypeError'||err.name==='AbortError'||err.name==='SyntaxError')throw Error('无法连接生存榜，请稍后重试');
    throw err;
  }finally{clearTimeout(timeout)}
}
export function randomSeed(){return crypto.getRandomValues(new Uint32Array(1))[0]}
export function begin(id){
  return __ONLINE__?api('start',{ship:id,rules:document.querySelector('meta[name="sc-simulation"]').content}):Promise.resolve({ticket:'offline',seed:randomSeed()});
}
export function initBoard(ship){
  room=ship;
  set('boardKind',__ONLINE__?'TOP 10':'本页 · TOP 10');
  boatTabs('tabs',ship,refreshBoard);
  el('boardReload').onclick=()=>refreshBoard();
  if(__ONLINE__){
    el('rankScope').onclick=()=>{
      scope=scope==='all'?'classic':scope==='classic'?'rules':'all';
      set('rankScope',({all:'全历史',classic:'经典',rules:'合作'})[scope]+' ▾');
      pending=false;shown='';refreshBoard();
    };
    document.addEventListener('visibilitychange',()=>{
      clearTimeout(clockId);
      if(!document.hidden&&!el('home').hidden)refreshBoard();
    });
    addEventListener('pageshow',ev=>{
      if(ev.persisted&&!el('home').hidden)refreshBoard();
    });
  }
}
function schedule(){
  if(!__ONLINE__)return;
  clearTimeout(clockId);
  if(document.hidden||el('home').hidden)return;
  clockId=setTimeout(()=>{
    if(!document.hidden&&!el('home').hidden)refreshBoard();
  },5000);
}
function note(message){
  const box=document.createElement('div');box.className='empty';box.innerHTML=icon('anchor');
  box.append(document.createTextNode(message));el('ranks').replaceChildren(box);
}
export async function refreshBoard(ship=room){
  schedule();
  if(pending&&room===ship)return;
  pending=true;room=ship;highlight('tabs',ship);const id=++seq;
  const reload=el('boardReload');
  reload.setAttribute('aria-busy','true');
  if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
    reload.querySelector('i').animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],{duration:460});
  set('boardTitle',SHIPS[ship].name+' · 船长');
  if(shown!==ship){shown=ship;previous=null;visible('syncError',false);if(__ONLINE__)note('正在读取航海记录…')}
  try{
    let rows;
    if(!__ONLINE__)rows=cache[ship]||[];
    else if(scope==='classic')rows=(await api('board?ship='+ship)).rows;
    else{
      const res=await fetch('/coop/v1/board?ship='+ship+'&scope='+scope,{cache:'no-store',signal:AbortSignal.timeout(4800)});
      if(!res.ok)throw Error('联机榜暂不可用，可切换至经典榜');
      rows=(await res.json()).rows;
    }
    if(id!==seq)return;
    visible('syncError',false);
    reload.title='刷新排行榜 · 上次更新 '+new Date().toLocaleTimeString('zh-CN',{hour12:false});
    const snapshot=JSON.stringify(rows);
    if(previous===snapshot)return;
    previous=snapshot;
    if(!rows.length){note('还没有记录，等你率先上榜');return}
    el('ranks').replaceChildren(...rows.slice(0,10).map((r,i)=>{
      const {name=r.displayName,ticks=r.survivalTicks}=r;
      const row=document.createElement('div');row.className='row';
      for(const t of [String(i+1).padStart(2,'0'),name,time(ticks)]){
        const cell=document.createElement(row.childElementCount===2?'b':'span');cell.textContent=t;row.append(cell);
      }
      if(__ONLINE__){
        const mid=row.children[1],text=document.createElement('em'),tag=document.createElement('small');
        text.textContent=name;tag.textContent=r.source==='coop'?'合作':'经典';mid.className='homeName';
        mid.replaceChildren(avatar(r.avatarId||0,23,r.avatarSetVersion||0),text,tag);
      }
      return row;
    }));
  }catch(err){
    if(id===seq){if(previous)visible('syncError');else note(err.message)}
  }finally{
    if(id===seq){pending=false;reload.setAttribute('aria-busy','false')}
  }
}
export function validateName(input){
  const name=input.normalize('NFKC').trim().replace(/ +/g,' ');
  if(!/^[\p{L}\p{Nd}][\p{L}\p{Nd} .·_-]{0,11}$/u.test(name)||/[\p{C}\p{Default_Ignorable_Code_Point}]/u.test(input))
    throw Error('昵称限 1–12 字，以文字或数字开头，可加空格、点、横线或下划线。');
  return name;
}
export async function submit(run,name){
  const {id:ship,tick:ticks}=run.state;
  if(__ONLINE__){
    const {rank}=await api('finish',{ticket:run.ticket,name,ticks,inputs:run.inputs});
    return rank;
  }
  const rows=cache[ship]??=[],row={name,ticks};
  rows.push(row);rows.sort((a,b)=>b.ticks-a.ticks);
  return rows.indexOf(row)+1;
}
