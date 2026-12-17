import test from 'node:test';
import assert from 'node:assert/strict';
import {linkSea} from '../src/coop-link.js';
import {createSim} from '../src/sim.js';
import {WATCH,stateBytes} from '../src/coop-wire.js';

test('spectator / watch frames use the current baseline epoch through queue changes',async t=>{
  let socket;
  const stub=(k,value)=>{
    const desc=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{value,configurable:true,writable:true});
    t.after(()=>{if(desc)Object.defineProperty(globalThis,k,desc);else delete globalThis[k]});
  };
  stub('fetch',async()=>({ok:true,json:async()=>({epoch:1,ticket:'test'})}));
  stub('document',{querySelector:()=>({content:'rules'}),addEventListener(){}});
  stub('location',{protocol:'http:',host:'localhost'});
  stub('addEventListener',()=>{});
  stub('sessionStorage',{setItem(){},removeItem(){}});
  stub('WebSocket',class{constructor(){socket=this}close(){}});
  const received=[],wire=linkSea({baseline(){},message(){},batch:b=>received.push([b.tick,b.boats.length])});
  t.after(()=>wire.stop());
  await wire.start({ship:'speed'});
  const seats=Array.from({length:30},(_,i)=>({seatId:i+1,session:{connected:true},lifeId:1,mask:0,sim:createSim('speed',2)}));
  const send=o=>socket.onmessage({data:JSON.stringify(o)});
  const status=(watchRoom,position)=>({state:'QUEUED',watchRoom,position});
  const open=(roomId,phaseEpoch)=>send({type:'WatchBegin',world:{tick:0},roomId,phaseEpoch,status:status(roomId,2)});
  const frame=(phaseEpoch,tick)=>socket.onmessage({data:stateBytes({phaseEpoch,world:{tick},alive:30,rosterRevision:1,roomEventSeq:0},null,seats,WATCH).buffer});
  open('first',2);frame(2,120);
  send({type:'QueueStatus',...status('first',1)});
  frame(2,180);frame(1,190);frame(2,110);
  assert.deepEqual(received,[[120,30],[180,30]]);
  send({type:'QueueStatus',...status('second',1)});
  frame(2,210);frame(1,280);
  assert.equal(received.length,2);
  open('second',4);frame(2,4);frame(4,12);
  assert.deepEqual(received.at(-1),[12,30]);
  assert.equal(received.length,3);
  assert.equal(wire.serverTick,12);
});
