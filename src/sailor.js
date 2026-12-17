import {el,set,visible} from './navigation.js';
import {validateName} from './leader.js';
import {namePad} from './pad-menu.js';
import {avatar,avatarLabel} from './coop-avatar.js';
import {coopRequest} from './coop-link.js';

// A browser remembers a public name, never a login or a seat credential.
// Keep the unsaved draft and the current voyage separate from that identity.
export function sailorCard(ctx,onReady){
  const {dialog,close}=ctx;
  let current,draft,toBoats=false,saving=false,reading;
  const home=()=>['gate','home'].includes(ctx.where());
  function badge(id,person){
    const b=el(id);
    visible(id,!!person);
    if(!person){b.replaceChildren();return}
    const name=document.createElement('bdi');
    name.textContent=person.displayName;
    b.replaceChildren(avatar(person.avatarId,id==='sailorMenu'?31:26,person.avatarSetVersion),name);
    b.title=person.displayName+(id==='sailorMenu'?' · 更改头像和名字':' · 我');
  }
  function remember(person){
    const name=el('name');
    if(!name.value||name.value===current?.displayName)name.value=person?.displayName||'';
    current=person;
    badge('sailorMenu',person);
  }
  function read(){
    if(reading)return reading;
    reading=coopRequest('profile',null,null,3400).then(r=>{
      remember(r.profile);return true;
    },()=>false).finally(()=>{reading=null});
    return reading;
  }
  function error(message){
    set('joinError',message);visible('joinError');
    el('joinError').scrollIntoView({block:'nearest'});
  }
  function edit(){
    dialog('crewProfile',toBoats?'选择头像和名字':'更改头像和名字',
      '<div id="figurehead" role="group" aria-label="选择头像"></div>'+
      '<div id="crewForm"><label>名字<input id="crewName" autocomplete="off" maxlength="24" placeholder="输入 1–12 个字"></label>'+
      '<div class="vignette"><span id="previewFace"></span><bdi id="previewUser"></bdi></div>'+
      '<small>本浏览器会记住你的资料。其他船员能看到你的头像和名字，成绩由你选择是否公开。</small>'+
      '<div id="joinError" role="alert" hidden></div></div>'+
      '<button class="action primary" id="saveProfile">'+(typeof toBoats==='function'?'保存并自动匹配':toBoats?'下一步 · 选择载具':'保存更改')+'</button>'+
      (current?'<button id="forgetProfile" class="action flat">在此浏览器退出</button>':''));
    const name=el('crewName'),submit=el('saveProfile');
    name.value=draft.displayName;
    const preview=()=>{
      draft.displayName=name.value;
      set('previewUser',name.value.trim()||'你的名字');
      submit.disabled=saving||!draft.avatarId||!name.value.trim();
      visible('joinError',false);
    };
    function choose(n){
      draft.avatarId=n;
      el('previewFace').replaceChildren(avatar(n,26));
      for(const b of el('figurehead').children)b.setAttribute('aria-pressed',+b.dataset.face===n);
      preview();
    }
    for(const id of [1,2,3]){
      const b=document.createElement('button');
      b.dataset.face=id;b.id='face'+id;b.setAttribute('aria-label',avatarLabel(id));
      b.append(avatar(id,58),avatarLabel(id));b.onclick=()=>choose(id);el('figurehead').append(b);
    }
    choose(draft.avatarId);
    name.oninput=preview;
    name.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit.click()}
    };
    submit.onclick=()=>save(false);
    if(current)el('forgetProfile').onclick=()=>save(true);
  }
  async function save(forget){
    if(saving)return;
    let body={};
    try{
      if(!forget)body={...draft,displayName:validateName(draft.displayName)};
    }catch(e){error(e.message);return}
    saving=true;
    const controls=el('overlay').querySelectorAll('input,button');
    for(const b of controls)b.disabled=true;
    const label=el('saveProfile').textContent;
    set('saveProfile',forget?'正在退出…':'正在保存…');
    try{
      const r=await coopRequest(forget?'profile/forget':'profile',body);
      remember(r.profile);
    }catch(e){
      set('saveProfile',label);error(e.message);
      return;
    }finally{
      saving=false;
      for(const b of controls)b.disabled=false;
    }
    close();
    if(toBoats&&current)(typeof toBoats==='function'?toBoats:onReady)(current);
    else if(forget)ctx.toast('已退出，可以重新选择头像和名字');
  }
  async function open(select=false){
    if(!home()||saving)return;
    if(reading)await reading;
    if(!home()||saving)return;
    if(select&&current){(typeof select==='function'?select:onReady)(current);return}
    toBoats=select;
    draft=current?{...current}:{avatarId:1,avatarSetVersion:1,displayName:''};
    edit();
  }
  function boot(){
    el('sailorMenu').onclick=()=>open();
    // Refresh after returning from a different tab, never during a run.
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden&&home())read();
    });
    if(home())read();
  }
  return {boot,read,open,badge,get saving(){return saving},get current(){return current},
    padEdit(){
      const field=el('crewName');
      if(!field||saving)return;
      namePad(dialog,()=>{draft.displayName=field.value;edit()},field,'填写名字');
    }};
}
