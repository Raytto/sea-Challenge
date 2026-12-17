import test from 'node:test';
import assert from 'node:assert/strict';
import {playable} from '../src/catalog.js';
import {createSim,step} from '../src/sim.js';
import {inputBytes,readInput,stateBytes,readState,correctShip,WATCH,FULL} from '../src/coop-wire.js';
import {proximity} from '../server/coop-net.mjs';

test('fixed input byte order, unsigned watermark, length and epoch',()=>{
  const bytes=inputBytes(2,3,8,255,610,111,0xfaffee05);
  assert.equal(Buffer.from(bytes).toString('hex'),'0101ff030200000008000000620200006f00000005eefffa');
  assert.equal(readInput(bytes.slice(1)),null);
  assert.deepEqual(readInput(bytes),{mask:255,lifeId:3,phaseEpoch:2,seq:8,tick:610,seen:111,event:0xfaffee05});
  bytes[0]=33;assert.equal(readInput(bytes),null);
});

test('30 vessels occupy 992 public bytes and driver corrections stay private',()=>{
  const seats=Array.from({length:30},(_,i)=>{
    const sim=createSim(playable[i%playable.length],8);
    for(let k=0;k<114;k++)step(sim,9);
    sim.x-=i*53;sim.parts.port=i<15?0:.0001;
    return {sim,seatId:i+1,session:{connected:i!==3},mask:9,lastInputSeq:i+77,lifeId:2};
  });
  const room={phaseEpoch:2,alive:30,world:{tick:114},roomEventSeq:21,rosterRevision:6};
  const bytes=stateBytes(room,null,seats,WATCH);
  assert.equal(bytes.length,992);
  const r=readState(new Uint8Array(Buffer.concat([Buffer.from([8]),bytes]).subarray(1)));
  assert.equal(r.own,null);
  assert.equal(r.boats[3].offline,true);
  assert.equal(r.boats[15].damageFlags&2,0);
  assert.equal(r.boats[14].damageFlags&2,2);
  for(let i=0;i<30;i++){
    const b=r.boats[i],a=seats[i],s=a.sim;
    assert.equal(b.ship,s.id);assert.ok(Math.abs(b.x-s.x)<=.00501);
    assert.ok(Math.abs(b.heading-s.heading)<.00005);
    const msg=stateBytes(room,a,seats.filter(x=>x!==a),FULL);
    assert.equal(msg.length,32+32*29+96);
    const update=readState(msg);
    const v=createSim(s.id,8);
    correctShip(v,update.own);
    assert.equal(update.seq,i+77);assert.equal(update.own.lifeId,2);
    assert.ok(Math.abs(v.y-s.y)<.0001);
    assert.ok(Math.abs(v._side-s._side)<.00501);
    assert.ok(Math.abs(v.windHeading-s.windHeading)<.00006);
    if(s.id==='panel'||s.id==='surf'||s.id==='swim'){
      for(const key of ['stance','lean','balance']){
        assert.ok(Math.abs(b[key]-s[key])<.072);
        assert.ok(Math.abs(v[key]-s[key])<.0041);
      }
      if(s.stroke>=0)assert.equal(b.strokeSide,s.strokeSide);
      assert.ok(Math.abs(b.stroke-s.stroke)<.008);
    }
    if(s.rig)assert.equal(v.rig.masts[0].set,s.rig.masts[0].set);
    if(s.cabin)assert.equal(v.cabin.water,s.cabin.water);
  }
  assert.throws(()=>readState(bytes.slice(1)));assert.throws(()=>readState(bytes.slice(0,-1)));
});

test('imminent contact elevates ahead of the next 1Hz update, falls back with hysteresis',()=>{
  const a={x:0,z:0,vx:23,vz:0,id:'speed'},b={x:400,z:0,vx:-23,vz:0,id:'speed'};
  const near=new Int32Array(2),hot=new Int32Array(2);
  const tier=t=>proximity(a,b,t,near,hot,0);
  assert.equal(tier(12),1);
  b.x=97;assert.equal(tier(13),5);
  b.x=27;assert.equal(tier(14),10);
  b.x=205;b.vx=23;assert.equal(tier(48),10);
  assert.equal(tier(105),5);assert.equal(tier(140),1);
});

test('a rescue partner is not restored when an observer arrives during the splash or after a long gap',()=>{
  for(const lostAt of [-1,0,101,449,510,599,600])for(const lossSide of [-1,1]){
    const s=Object.assign(createSim('panel',7),{lostAt,lossSide,tick:600});
    s.parts.port=0;s.balance=.785;
    const a={sim:s,seatId:1,session:{connected:true},lifeId:1,mask:0};
    const room={phaseEpoch:2,alive:1,world:{tick:s.tick}};
    const publicFrame=stateBytes(room,null,[a],WATCH),privateFrame=stateBytes(room,a,[]);
    assert.equal(publicFrame.length,64);assert.equal(privateFrame.length,128);
    const b=readState(publicFrame).boats[0],self=createSim('panel',7);
    correctShip(self,readState(privateFrame).own);
    assert.equal(self.lostAt,lostAt);
    assert.equal(b.lostAt,lostAt<0?-1:Math.max(89,lostAt));
    assert.equal(b.lossSide,lostAt>=0?lossSide:1);
    assert.equal(self.lossSide,b.lossSide);
    assert.equal(b.stance,0);assert.ok(b.damageFlags&2);assert.ok(Number.isFinite(self._tipped));
  }
});
