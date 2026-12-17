import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSim,step} from '../src/sim.js';
import {boardPose} from '../src/fleet/board-pose.js';
import {boatTabs,configureHud,controlHints,conditionReport,hud,lesson} from '../src/navigation.js';
import {incidentText,roseLine,shipDebrief} from '../src/instruments.js';

// Only the HUD's text, classes, percentage anchors and meter transforms
// are needed here. The real simulation supplies the input and dive state.
function mount(){
  const nodes=new Map();
  function element(){
    const classes=new Set();
    return {style:{},dataset:{},textContent:'',hidden:false,
      classList:{toggle:(key,on)=>on?classes.add(key):classes.delete(key),contains:key=>classes.has(key)},
      replaceChildren(...items){this.children=items},
      setAttribute(key,value){this[key]=String(value)}};
  }
  function el(id){
    if(!nodes.has(id))nodes.set(id,element());
    return nodes.get(id);
  }
  el('height').parentNode=element();
  el('roseSpeech').hidden=true;
  globalThis.document={body:element(),getElementById:el,createElement:element,querySelectorAll:()=>[],
    querySelector:key=>key.startsWith('#boats ')?el('boats').children?.find(b=>b['aria-pressed']==='true'):el(key)};
  globalThis.innerWidth=1280;globalThis.innerHeight=720;globalThis.matchMedia=()=>({matches:false});
  return el;
}

test('HUD / seven distinct silhouettes and the selected preview follow the picker',()=>{
  const el=mount();
  boatTabs('boats','swim',()=>{});
  const tabs=el('boats').children;
  assert.deepEqual(tabs.map(b=>b.innerHTML.split('</svg>')[1]),['三桅战船','私人游艇','独木筏','快艇','ROSE 版','冲浪板','自由泳']);
  assert.equal(new Set(tabs.map(b=>b.innerHTML.match(/<path d="(M[^"]+)"/)[1])).size,7);
  controlHints();assert.match(el('dragTip').textContent,/泳姿/);
  tabs[4].onclick();controlHints();assert.match(el('dragTip').textContent,/板身/);
});

test('HUD / an immediate ROSE interruption stays on the moving paddler, then clears on switch',()=>{
  const el=mount(),s=createSim('panel',11,1),bubble=el('roseSpeech');
  configureHud(s);assert.match(el('specific').textContent,/双人/);
  assert.equal(roseLine(s),'');
  s.tick=240;s.t=4;
  const project=(x,y,z)=>{
    const h=boardPose('panel')(s).head;
    assert.ok(Math.abs(x-h.x)<.01&&y>h.y+.16&&y<h.y+.3&&Math.abs(z-h.z)<.07);
    return [42,51];
  };
  hud(s,project);
  assert.equal(bubble.textContent,'坚持住！');assert.equal(bubble.hidden,false);
  assert.equal(bubble.style.left,'42.00%');assert.equal(bubble.style.top,'51.00%');
  s.lostAt=240;s.lean=-.8;hud(s,project);
  assert.equal(bubble.textContent,'我的老天！');assert.match(el('specific').textContent,/单人/);
  assert.match(incidentText(s),/同伴脱手/);assert.match(shipDebrief(s),/单人/);
  s.tick+=155;assert.equal(roseLine(s),'我的老天！');
  s.tick++;hud(s,project);assert.equal(bubble.hidden,true);
  s.tick=s.lostAt+258;hud(s,project);assert.ok(bubble.textContent);
  assert.equal(roseLine({...s,dead:true}),'');
  configureHud(createSim('surf',11,1));assert.equal(bubble.hidden,true);
  assert.equal(bubble.textContent,'');assert.match(el('specific').textContent,/平衡/);
});

test('HUD / swim uses real stamina, oxygen, dive depth and keyboard, controller and touch bindings',()=>{
  const el=mount(),s=createSim('swim',11,1);
  configureHud(s);
  assert.equal(el('rideGauge').hidden,false);assert.ok(el('hud').classList.contains('swimming'));
  assert.match(el('steering').innerHTML,/A.*D.*转向/);assert.match(el('throttle').innerHTML,/W.*S.*划水 \/ 后退/);
  assert.deepEqual(['engine','brake','anchorButton'].map(id=>el(id).textContent),['划水','后退','短潜']);
  s.eta=.62;hud(s);assert.equal(el('advice').textContent,'按住空格短潜');
  document.body.dataset.source='pad';controlHints(s);hud(s);
  assert.equal(el('#ballast kbd').textContent,'A');assert.equal(el('advice').textContent,'按住 A 短潜');
  document.body.dataset.source='touch';globalThis.innerWidth=360;controlHints(s);hud(s);
  assert.equal(el('advice').textContent,'按住短潜');
  for(let i=0;i<20;i++)step(s,17);
  hud(s);assert.equal(el('leak').textContent,'水深 1.6 m');
  assert.match(el('hp').textContent,/体力/);assert.match(el('specific').textContent,/氧气/);
  assert.equal(el('balance').style.transform,'scaleX('+s.balance+')');
  assert.equal(el('condition').style.transform,'scaleX('+s.health+')');
  assert.doesNotMatch(conditionReport(s)+shipDebrief(s)+lesson(s),/船|破损|断裂|进水|压舱/);
  for(let i=20;i<130;i++)step(s,17);
  hud(s);assert.equal(el('leak').textContent,'水深 0.0 m');assert.match(el('advice').textContent,/松开/);
  for(let i=0;i<60;i++)step(s,1);
  hud(s);assert.equal(el('energyTitle').textContent,'短潜');
  s.balance=.23;hud(s);assert.match(el('advice').textContent,/氧气不足/);
  configureHud(createSim('kayak',11,1));assert.equal(el('rideGauge').hidden,true);
  assert.equal(el('hud').classList.contains('swimming'),false);
  assert.match(el('hp').textContent,/船体/);assert.equal(el('anchorButton').textContent,'压舱');
});

test('HUD / the crest cue leads into a timed dive and prompts the swimmer to release',()=>{
  const el=mount(),s=createSim('swim',11,1);
  configureHud(s);
  while(!s.event&&s.tick<360){
    const h=s.waveHeading-s.heading-s.yawRate*.18,turn=Math.atan2(Math.sin(h),Math.cos(h));
    step(s,1|(s.eta<.65?16:0)|(turn>.08?8:turn<-.08?4:0));
    hud(s);
  }
  assert.equal(s.event?.finesse,1);
  assert.equal(el('event').textContent,'精准短潜');
  assert.equal(incidentText(s),'精准短潜');
  assert.match(el('advice').textContent,/松开上浮换气/);
  step(s,1);hud(s);assert.equal(el('energyTitle').textContent,'上浮中');
});
