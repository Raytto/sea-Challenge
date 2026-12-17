import {el,set,visible} from './navigation.js';

const alive=n=>n&&!n.hidden&&!n.disabled&&n.getClientRects().length;
const focusable=root=>[...root.querySelectorAll('button,input')].filter(alive);
const row=sel=>[...document.querySelectorAll(sel)].filter(alive);
const one=id=>[el(id)].filter(alive);
export function padMenu(ctx){
  let focus=null;
  const ring=(n,size)=>(n+size)%size;
  function pick(node){
    focus?.classList.remove('pad-focused');
    focus=alive(node)?node:null;
    if(!focus)return;
    focus.classList.add('pad-focused');
    if(focus.id!=='name')focus.focus({preventScroll:true});
    if(focus.closest('#overlay,#chart,#home,#result'))focus.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function clear(){
    if(focus&&focus===document.activeElement)focus.blur();
    pick(null);visible('padHint',false);
  }
  function rows(){
    const mode=ctx.where();
    let groups;
    switch(mode){
      case 'gate':groups=[one('enterSea'),row('#tabs button'),one('boardReload'),row('#tools button')];break;
      case 'home':groups=[one('crewGate'),one('challenge'),one('experience'),row('#tabs button'),one('rankScope'),one('boardReload'),row('#tools button')];break;
      case 'crewProfile':groups=[row('#figurehead button'),one('crewName'),one('invite'),one('joinSea'),one('joinAnother')];break;
      case 'crewResult':groups=[row('#crewButtons button'),one('postCoop'),row('#bothRanks button')];break;
      case 'lost':groups=[one('lostAgain'),one('lostHome')];break;
      case 'watch':groups=[one('watchExit'),one('overhead'),...row('#shipRoll button').map(n=>[n])];break;
      case 'crewFilm':groups=[row('#crewPlayback button')];break;
      case 'pick':groups=[row('#boats button'),one('startSlider'),one('startMonster'),one('launch'),one('hangarBack')];break;
      case 'result':groups=[row('#signature input,#signature button'),one('retry'),row('#result .twins button')];break;
      case 'switch':groups=[row('#changeTabs button'),one('switchNow'),row('#panel .twins button')];break;
      case 'beast':groups=[one('creatureScale'),one('applyCreature')];break;
      case 'storm':groups=[one('waveScale'),one('applySea')];break;
      case 'naming':groups=[...document.querySelectorAll('.letters')].map(b=>focusable(b));break;
      case 'wreck':groups=[one('skip')];break;
      case 'play':case 'replay':case 'busy':groups=[];break;
      default:groups=focusable(el('panel')).map(n=>[n]);
    }
    return groups.filter(g=>g.length);
  }
  function start(){
    const mode=ctx.where();
    const tips={
      gate:'A 进入　　LB / RB 切换船榜　　X 刷新',
      home:'方向键选择　　A 确认　　LB / RB 切换船榜　　X 刷新　　右摇杆滚动',
      pick:'← → 选船　　A 确认　　右摇杆环顾　　B 返回',
      play:'',wreck:'A 跳过',busy:'',replay:'A 暂停 / 播放　　X 速度　　右摇杆环顾　　B 返回结算',
      result:'方向键选择　　A 确认　　X 填写昵称　　B 回首页',
      switch:'← → 选船　　A 确认　　B 继续',
      beast:'← → 调整克苏鲁等级　　A 应用　　B 取消',
      storm:'← → 调整风浪　　A 应用　　B 取消',
      naming:'方向键选择　　A 输入　　LB 删除　　Y 完成　　B 取消'
    };
    const msg=tips[mode]??'方向键选择　　A 确认　　B 返回　　右摇杆滚动';
    visible('padHint',!!msg);set('padHint',msg);
    const map={gate:'enterSea',home:'challenge',pick:'launch',result:'retry',pause:'continue',storm:'waveScale',beast:'creatureScale',switch:'switchNow',manual:'gotIt'};
    pick(mode==='home'&&el('crewGate')||el(map[mode])||rows()[0]?.[0]);
  }
  function point(id){pick(el(id))}
  function multiple(container,step){
    const group=row('#'+container+' button');
    if(!group.length)return;
    const n=group.findIndex(b=>b.getAttribute('aria-pressed')==='true');
    const b=group[ring(n+step,group.length)];b.click();
    if(group.includes(focus))pick(b);
  }
  function cursor(dir){
    const mode=ctx.where(),groups=rows();if(!groups.length)return;
    const horizontal=dir==='left'||dir==='right';
    const step=dir==='left'||dir==='up'?-1:1;
    const current=groups.findIndex(g=>g.includes(focus));
    if(current<0){start();return}
    const group=groups[current],col=group.indexOf(focus);
    if(horizontal){
      if(focus.type==='range'){
        const a=+focus.value;
        step>0?focus.stepUp():focus.stepDown();
        if(+focus.value!==a)focus.dispatchEvent(new Event('input',{bubbles:true}));
      }else if(mode==='pick'&&focus.id==='launch')multiple('boats',step);
      else if(mode==='switch'&&focus.id==='switchNow')multiple('changeTabs',step);
      else if((mode==='home'||mode==='gate')&&group.length===1)multiple('tabs',step);
      else{
        const next=group[ring(col+step,group.length)];
        pick(next);
        if(next.closest('.tabs'))next.click();
      }
    }else{
      const next=groups[ring(current+step,groups.length)];
      const selected=next.find(n=>n.getAttribute('aria-pressed')==='true');
      pick(selected||next[Math.min(col,next.length-1)]);
    }
  }
  function menu(act){
    const mode=ctx.where();
    if(mode==='replay'){
      if(act==='back')ctx.back();
      if(act==='accept'||act==='pause')el('filmPause').click();
      if(act==='x')el('filmRate').click();
      return;
    }
    if(['up','down','left','right'].includes(act)){cursor(act);return}
    if(mode==='naming'){
      if(act==='prev')return el('eraseOne').click();
      if(act==='y')return el('chooseName').click();
    }
    if(act==='prev'||act==='next'){
      multiple(({pick:'boats',switch:'changeTabs',home:'tabs',gate:'tabs'})[mode],act==='prev'?-1:1);return;
    }
    if(act==='accept'){
      if(!alive(focus))start();
      if(!focus)return;
      if(focus.id==='crewName'||focus.id==='invite')return ctx.editCrew(focus.id);
      if(focus.id==='name')return ctx.nickname();
      if(focus.id==='waveScale')return el('applySea').click();
      if(focus.id==='creatureScale')return el('applyCreature').click();
      if(focus.id==='startSlider'||focus.id==='startMonster')return pick(el('launch'));
      focus.click();
      if(mode===ctx.where()&&alive(focus))pick(focus);
      return;
    }
    if(act==='back')ctx.back();
    if(act==='pause'&&mode==='gate')ctx.enter();
    if(act==='pause'&&mode==='pause')el('continue').click();
    if(act==='pause'&&mode==='pick')el('launch').click();
    if(act==='x'&&mode==='result'&&alive(el('name')))ctx.nickname();
    if(act==='x'&&(mode==='home'||mode==='gate'))el('boardReload').click();
    if(act==='help'&&(mode==='home'||mode==='gate'))el('manual').click();
  }
  return {menu,start,point,clear};
}
export function namePad(open,finish,field=el('name'),title='填写昵称'){
  let name=field.value;
  open('naming',title,'<p>可用下方按键输入，也能返回后用键盘输入中文。</p><output id="typed"></output><div id="alphabet"></div>');
  function refresh(){set('typed',name||'请选择字符')}
  refresh();
  for(const letters of ['ABCDEFGHI','JKLMNOPQR','STUVWXYZ0','123456789',['删除','清空','完成']]){
    const line=document.createElement('div');line.className='letters';
    for(const c of letters){
      const b=document.createElement('button');b.textContent=c;
      if(c==='删除')b.id='eraseOne';
      if(c==='完成')b.id='chooseName';
      b.onclick=()=>{
        if(c==='完成'){if(!name.trim()&&field.id!=='invite')return;field.value=name;finish();return}
        if(c==='删除')name=[...name].slice(0,-1).join('');
        else if(c==='清空')name='';
        else if([...name].length<12)name+=c;
        refresh();
      };
      line.append(b);
    }
    el('alphabet').append(line);
  }
}
