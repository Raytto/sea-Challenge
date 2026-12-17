import {test} from 'node:test';
import assert from 'node:assert/strict';
import {controls,driveValues,makeModulator,menuMove,readPad} from '../src/controller.js';
import {createSim,step} from '../src/sim.js';
import {createRecorder} from '../src/replay.js';

function gamepad(index=0){
  return {index,connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array(16).fill(0)};
}

// Only the Gamepad API and event surface are synthetic. The input arbiter,
// edge detection, modulation and boat handling use the production modules.
function fixture(t){
  const frame=new EventTarget(),doc=new EventTarget(),pad=gamepad(),pads=[pad];
  doc.hidden=false;
  doc.body={dataset:{}};
  const scope={
    document:doc,
    navigator:{getGamepads:()=>pads},
    addEventListener:frame.addEventListener.bind(frame)
  };
  for(const [key,value] of Object.entries(scope)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{
      if(original)Object.defineProperty(globalThis,key,original);
      else Reflect.deleteProperty(globalThis,key);
    });
  }
  const log={sources:[],disconnects:0,actions:[],looks:[],sails:[],scrolls:[],focus:0};
  const driver=controls({
    changed:s=>log.sources.push(s),
    disconnected:()=>log.disconnects++,
    action:a=>log.actions.push(a),
    sail:n=>log.sails.push(n),
    look:(x,y)=>log.looks.push([x,y]),
    scroll:amt=>log.scrolls.push(amt),
    focus:()=>log.focus++
  });
  const dispatch=(key,fields={})=>frame.dispatchEvent(Object.assign(new Event(key),fields));
  let clock=0;
  const poll=(screen='play',sailing=false,dt=1/60)=>driver.poll(clock+=dt*1000,dt,screen,sailing);
  return {doc,pads,pad,driver,log,dispatch,poll};
}

test('controller / centre noise stays inside the dead zones and full travel is retained',()=>{
  const p=gamepad();
  p.axes=[-.136,.154,-.121,.128];
  p.buttons[6]={value:.047,pressed:false};
  p.buttons[7]=.044;
  const quiet=readPad(p),motion=driveValues(quiet);
  assert.equal(menuMove(quiet),'');
  assert.ok(!motion.steer&&!motion.power&&!motion.lookX&&!motion.lookY&&!motion.brace);
  p.axes=[1.2,-1.2,-1,1];
  p.buttons[0]={value:1,pressed:true};
  const full=driveValues(readPad(p));
  assert.deepEqual(full,{steer:1,power:1,lookX:-1,lookY:1,brace:true});
  p.buttons[6]={value:.77,pressed:true};
  const brake=driveValues(readPad(p));
  assert.ok(brake.power<0&&brake.power>-1);
  p.buttons[14]=1;
  assert.equal(driveValues(readPad(p)).steer,-1);
  assert.equal(menuMove(readPad(p)),'left');
});

test('controller / fixed-tick pulses preserve partial power, steering direction and held brace',()=>{
  const mod=makeModulator();
  for(const [power,steer] of [[.23,-.617],[-.472,.284],[1,-1],[0,0]]){
    mod.reset();
    let throttle=0,rudder=0;
    for(let t=0;t<360;t++){
      const mask=mod.sample({power,steer,brace:true});
      assert.ok(mask&16);
      assert.ok((mask&3)!==3&&(mask&12)!==12);
      throttle+=Number(!!(mask&1))-Number(!!(mask&2));
      rudder+=Number(!!(mask&8))-Number(!!(mask&4));
    }
    assert.ok(Math.abs(throttle-power*360)<1.0001);
    assert.ok(Math.abs(rudder-steer*360)<1.0001);
  }
  mod.reset();
  const sample=v=>mod.sample({power:v,steer:v});
  assert.equal(sample(.8),0);
  assert.equal(sample(0),0);
  assert.equal(sample(.8),0);
  assert.equal(sample(-.8),0);
  assert.equal(sample(-.21),2|4);
  mod.reset();
  assert.equal(sample(.21),0);
});

test('controller / paddle strokes keep a continuous command, while trigger travel changes powered speed',()=>{
  const mod=makeModulator();
  for(let k=0;k<60;k++){
    assert.equal(mod.sample({power:.46,steer:-.45,brace:false},true),1|4);
    assert.equal(mod.sample({power:.028,steer:-.036,brace:true},true),16);
  }
  function voyage(value){
    const pad=gamepad(),sim=createSim('speed',1201,3);
    pad.buttons[7]={value,pressed:value>.5};
    const cmd=driveValues(readPad(pad));
    mod.reset();
    for(let k=0;k<100;k++)step(sim,mod.sample(cmd));
    return sim.speed;
  }
  const idle=voyage(0),cruise=voyage(.58),full=voyage(1);
  assert.ok(idle<cruise&&cruise<full);
});

test('controller / D-pad left, up and right issue one independent order per press on the three-master',t=>{
  const {pad,driver,log,poll}=fixture(t);
  const state=createSim('galleon',44,3);
  let cursor=0;
  function tick(){
    poll('play',true);
    const driven=driver.mask(false);
    assert.equal(driven,0,'a sail order cannot turn the helm or move all sheets');
    let orders=0;
    while(cursor<log.sails.length)orders|=32<<log.sails[cursor++];
    step(state,orders|driven);
  }
  tick();
  for(const [slot,button] of [14,12,15].entries()){
    pad.buttons[button]=1;
    for(let n=0;n<12;n++)tick();
    assert.equal(log.sails.length,slot+1);
    assert.equal(log.sails[slot],slot);
    state.rig.masts.forEach((m,i)=>assert.equal(m.set,i>slot));
    pad.buttons[button]=0;tick();
  }
  pad.buttons[13]=1;tick();
  assert.deepEqual(log.sails,[0,1,2]);
  pad.buttons.fill(0);tick();
  pad.buttons[14]=pad.buttons[15]=1;tick();
  assert.deepEqual(state.rig.masts.map(m=>m.set),[true,false,true]);
  assert.deepEqual(log.actions,[]);
});

test('controller / D-pad remains a steering control on motorboats and a selection control in menus',t=>{
  const {pad,poll,driver,log}=fixture(t);
  pad.buttons[15]=1;poll('home');
  assert.deepEqual(log.actions,['right']);
  assert.equal(driver.mask(),0);
  poll('play');
  assert.equal(driver.mask(),0,'a held menu button should not take the rudder on entry');
  pad.buttons[15]=0;poll();
  pad.buttons[14]=pad.buttons[12]=1;poll();
  assert.equal(driver.mask(),1|4);
  pad.buttons[0]=1;poll();
  assert.equal(driver.mask(),1|4|16);
  assert.deepEqual(log.sails,[]);
  assert.deepEqual(log.actions,['right']);
  pad.axes[2]=.73;poll('replay');
  assert.equal(driver.mask(),0);
  assert.ok(log.looks.at(-1)[0]>0);
});

test('controller / a short replay preserves simultaneous aft-sail orders, analogue helm, throttle and brace',t=>{
  const {pad,driver,poll,log}=fixture(t);
  const s=createSim('galleon',8421,3),recorder=createRecorder();
  let cursor=0,pulses=0;
  pad.axes[0]=-.65;
  pad.buttons[7]={value:.73,pressed:true};
  for(let frame=0;frame<97;frame++){
    pad.buttons[15]=Number(frame>=2&&frame<7);
    pad.buttons[0]=Number(frame<12);
    poll('play',true);
    let mask=driver.mask(false);
    while(cursor<log.sails.length)mask|=32<<log.sails[cursor++];
    if(mask&1)pulses++;
    recorder.before(s,mask);
    step(s,mask);
  }
  assert.ok(pulses>0&&pulses<s.tick);
  assert.deepEqual(log.sails,[2]);
  assert.equal(s.rig.masts[2].set,false);
  const film=recorder.watch();
  assert.equal(film.start,0);
  for(let frame=0;frame<s.tick;frame++)assert.ok(film.advance());
  assert.deepEqual(film.s,s);
});

test('controller / deliberate input transfers ownership without stale sticks stealing it back',t=>{
  const {pad,poll,driver,log,dispatch,doc}=fixture(t);
  pad.axes[0]=.09;poll();
  assert.equal(driver.pad,false);
  pad.axes[0]=1;poll();
  assert.ok(driver.pad);
  assert.equal(driver.mask(),8);
  dispatch('keydown',{repeat:true});
  dispatch('keydown',{ctrlKey:true});
  assert.ok(driver.pad);
  dispatch('keydown');
  assert.equal(driver.mask(),0);
  poll();
  assert.equal(driver.pad,false);
  pad.axes[0]=0;poll();
  pad.axes[0]=-.87;poll();
  assert.ok(driver.pad);
  dispatch('pointermove',{pointerType:'mouse',movementX:1});
  assert.ok(driver.pad);
  dispatch('pointermove',{pointerType:'mouse',movementY:-6});
  assert.equal(driver.pad,false);
  dispatch('pointerdown',{pointerType:'touch'});
  assert.equal(doc.body.dataset.source,'touch');
  poll();
  assert.equal(doc.body.dataset.source,'touch');
  pad.buttons[0]=1;poll();
  assert.equal(doc.body.dataset.source,'pad');
  dispatch('wheel');
  assert.deepEqual(log.sources,['pad','keyboard','pad','keyboard','touch','pad','keyboard']);
  assert.equal(log.disconnects,0);
});

test('controller / blur, hidden tab and returning from pause all require neutral controls',t=>{
  const {driver,pad,poll,dispatch,doc}=fixture(t);
  const press=()=>{pad.buttons[7]=pad.buttons[0]=1;pad.axes[0]=1;poll()};
  const release=()=>{pad.buttons.fill(0);pad.axes.fill(0);poll()};
  for(const interrupt of [
    ()=>dispatch('blur'),
    ()=>{doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));poll();doc.hidden=false},
    ()=>poll('pause')
  ]){
    press();
    assert.equal(driver.mask(),1|8|16);
    interrupt();
    assert.equal(driver.mask(),0);
    poll();
    assert.equal(driver.mask(),0);
    release();
    assert.equal(driver.mask(),0);
  }
  press();
  assert.equal(driver.mask(),1|8|16);
});

test('controller / disconnecting a secondary device is harmless, losing the active device clears input once',t=>{
  const {driver,pad,pads,poll,dispatch,log}=fixture(t);
  const second=gamepad(1);
  pads.push(second);
  pad.buttons[7]=1;poll();
  assert.equal(driver.mask(),1);
  dispatch('gamepaddisconnected',{gamepad:second});
  assert.ok(driver.pad);
  assert.equal(log.disconnects,0);
  pads[0]=null;poll();
  assert.equal(driver.pad,false);
  assert.equal(driver.mask(),0);
  assert.equal(log.disconnects,1);
  dispatch('gamepaddisconnected',{gamepad:pad});
  assert.equal(log.disconnects,1);
  second.buttons[6]=1;poll();
  assert.equal(driver.mask(),2);
  dispatch('gamepaddisconnected',{gamepad:second});
  assert.equal(log.disconnects,2);
  assert.equal(driver.mask(),0);
});
