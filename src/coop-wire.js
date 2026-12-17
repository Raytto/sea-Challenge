// Shared WebSocket payloads. All integers are little-endian. The wire format
// is quantized only at the boundary. Never feed rounded poses back to a room.
import {isRider,playable} from './catalog.js';

export const VERSION=1, INPUT=1, FULL=2, NEAR=3, WATCH=4;
export const PARTS=['bow','port','starboard','stern','drive','rudder'];
const fittings=['table','bench','seats','arch','glass','roof'];
const turn=65536/(2*Math.PI);
const q=(x,f=1,max=32767)=>Math.max(-max,Math.min(max,Math.round(x*f)))||0;
const hp=x=>x>0?Math.min(255,Math.max(1,Math.round(x*255))):0;
const view=x=>ArrayBuffer.isView(x)?new DataView(x.buffer,x.byteOffset,x.byteLength):new DataView(x);
export function inputBytes(phaseEpoch,lifeId,seq,mask,tick,seen,event) {
  const d=new DataView(new ArrayBuffer(24));
  d.setUint8(0,VERSION);d.setUint8(1,INPUT);d.setUint8(2,mask);d.setUint8(3,lifeId);
  d.setUint32(4,phaseEpoch,true);d.setUint32(8,seq,true);d.setUint32(12,tick,true);
  d.setUint32(16,seen,true);d.setUint32(20,event,true);
  return new Uint8Array(d.buffer);
}
export function readInput(bytes) {
  const d=view(bytes);
  if(d.byteLength!==24||d.getUint8(0)!==VERSION||d.getUint8(1)!==INPUT)return null;
  return {mask:d.getUint8(2),lifeId:d.getUint8(3),phaseEpoch:d.getUint32(4,true),
    seq:d.getUint32(8,true),tick:d.getUint32(12,true),seen:d.getUint32(16,true),event:d.getUint32(20,true)};
}

export function writeBoat(d,p,seat) {
  const s=seat.sim,c=s.cabin;
  d.setUint8(p,seat.seatId);d.setUint8(p+1,playable.indexOf(s.id));
  d.setInt32(p+2,Math.round(s.x*100),true);d.setInt32(p+6,Math.round(s.z*100),true);
  d.setInt16(p+10,q(s.vx,100),true);d.setInt16(p+12,q(s.vz,100),true);
  d.setUint16(p+14,Math.round(s.heading*turn),true);d.setInt16(p+16,q(s.yawRate,1000),true);
  d.setInt8(p+18,q(s.pitch,80,127));d.setInt8(p+19,q(s.roll,40,127));
  d.setUint8(p+20,hp(s.health));d.setUint8(p+21,hp(s.flood));
  let damage=0,rig=0;
  for(let k=0;k<6;k++) {
    const n=s.parts[PARTS[k]];
    if(n<=0)damage|=1<<k;
    d.setUint8(p+22+k,hp(n));
    if(c&&!c[fittings[k]])rig|=1<<k;
  }
  if(s.rig)for(let k=0;k<3;k++){
    const m=s.rig.masts[k];
    if(m.set&&m.hp)rig|=1<<k;
    if(!m.hp||m.off)rig|=8<<k;
  }
  if(c&&c.glassSide&&!c.glass)damage|=c.glassSide<0?64:128;
  const board=isRider(s.id);
  if((board||s.id==='kayak')&&s.stroke>=0)rig=(s.strokeSide>0?128:0)|Math.max(1,q(s.stroke,127,127));
  // Boards have no throttle. Use its byte for stance and grip/balance, and
  // the high flag nibble for lean. Keep every remote record at 32 bytes.
  if(board)d.setUint8(p+28,(q(s.stance,15,15)<<4)|q(s.balance,15,15));
  else d.setInt8(p+28,q(s.throttle,127,127));
  d.setUint8(p+29,rig);
  d.setUint8(p+30,(s.brace>.5?1:0)|(!seat.session.connected?2:0)|(s.dead||seat.result?4:0)|
    (s.capsizing?8:0)|(board?(7+q(s.lean,7,7))<<4:0));
  // The panel has no glass and its stance is always prone. Use the spare
  // stance nibble and redundant damage byte to retain loss phase through
  // reconnects, even if the very first snapshot is mid-flight.
  if(s.id==='panel'&&s.lostAt>=0){
    const elapsed=Math.min(511,Math.max(0,s.tick-s.lostAt));
    d.setUint8(p+28,128|(s.lossSide<0?64:0)|((elapsed>>8)<<4)|q(s.balance,15,15));
    damage=elapsed&255;
  }
  d.setUint8(p+31,damage);
}

export function readBoat(d,p) {
  const seatId=d.getUint8(p),ship=playable[d.getUint8(p+1)],flags=d.getUint8(p+30);
  if(!ship||seatId<1||seatId>30)throw Error('invalid vessel record');
  const parts={};
  for(let k=0;k<6;k++)parts[PARTS[k]]=d.getUint8(p+22+k)/255;
  const pose=d.getUint8(p+28),stroke=d.getUint8(p+29);
  const board=isRider(ship)?{stance:(pose>>4)/15,balance:(pose&15)/15,lean:((flags>>4)-7)/7,
    stroke:stroke?(stroke&127)/127:-1,strokeSide:stroke&128?1:-1,throttle:stroke?1:0}:null;
  let damageFlags=d.getUint8(p+31);
  if(ship==='panel'){
    const gone=(pose&128)!==0;
    board.lostAt=gone?Math.max(0,d.getUint32(8,true)-((pose&16)*16+damageFlags)):-1;
    board.lossSide=gone&&(pose&64)?-1:1;
    if(gone){board.stance=0;damageFlags=PARTS.reduce((v,k,i)=>v|(!parts[k]?1<<i:0),0)}
  }
  return {seatId,ship,x:d.getInt32(p+2,true)/100,z:d.getInt32(p+6,true)/100,
    vx:d.getInt16(p+10,true)/100,vz:d.getInt16(p+12,true)/100,heading:d.getInt16(p+14,true)/turn,
    yawRate:d.getInt16(p+16,true)/1000,pitch:d.getInt8(p+18)/80,roll:d.getInt8(p+19)/40,
    health:d.getUint8(p+20)/255,flood:d.getUint8(p+21)/255,parts,throttle:d.getInt8(p+28)/127,
    ...board,rigOrPaddle:stroke,flags:flags&15,damageFlags,
    braced:!!(flags&1),offline:!!(flags&2),dead:!!(flags&4)};
}

// A fixed 96 byte own-state extension is sent only to the driver. It carries
// velocity and control lag, not just the pose. Major component transitions
// additionally send a complete checkpoint over the same ordered stream.
const motion=['y','vx','vz','_surface'];
const trim=['yawRate','_side','pitch','roll','_pitchV','_rollV','_heave','_heaveV','steer','throttle','_rise','_broach'];
const units=[1000,100,10000,10000,1000,1000,1000,1000,10000,10000,25,1000];
const gauges=['health','flood','energy','brace',...PARTS];
function writeOwn(d,p,seat){
  const s=seat.sim;
  d.setUint8(p,seat.lifeId);d.setUint8(p+1,seat.mask);
  d.setInt16(p+2,s._next,true);
  for(let k=0;k<4;k++)d.setFloat32(p+4+k*4,s[motion[k]],true);
  for(let k=0;k<12;k++)d.setInt16(p+20+2*k,q(s[trim[k]],units[k]),true);
  for(let k=0;k<10;k++)d.setUint16(p+44+2*k,q(k<4?s[gauges[k]]:s.parts[gauges[k]],60000,60000),true);
  d.setUint16(p+64,s._braceTicks,true);d.setUint8(p+66,s._released);
  d.setUint8(p+67,(s._spent?1:0)|(s._primed?2:0));
  d.setInt8(p+68,s.capsizing);d.setUint8(p+69,hp(s.hit));d.setInt16(p+70,q(s.windHeading,1e4),true);
  // A plank has no capsize timer. Store an exact signed tick instead.
  if(s.id==='panel')d.setInt32(p+72,s.lostAt>=0?(s.lostAt+1)*s.lossSide:0,true);
  else d.setFloat32(p+72,s._tipped,true);
  d.setUint32(p+76,seat.appliedAt||s.tick,true);
  if(s.rig){
    for(let k=0;k<3;k++){
      const m=s.rig.masts[k];
      d.setUint8(p+80+3*k,hp(m.hp));d.setUint8(p+81+3*k,hp(m.sail));d.setUint8(p+82+3*k,m.set?1:0);
      d.setUint8(p+89+k,hp(m.area));
    }
    d.setUint8(p+92,s.rig.keys);d.setUint8(p+93,hp(s.rig.trim));
  }else if(s.cabin){
    for(let k=0;k<6;k++)d.setUint8(p+80+k,hp(s.cabin[fittings[k]]));
    d.setUint8(p+86,s.cabin.knocked?1:0);d.setUint8(p+87,s.cabin.righting?1:0);
    d.setFloat32(p+88,s.cabin.water,true);d.setFloat32(p+92,s.cabin.rescue,true);
  }else{
    d.setFloat32(p+80,s.stroke,true);d.setInt8(p+84,s.strokeSide);d.setInt8(p+85,s.paddleDir);
    d.setInt8(p+86,s._strokeTurn);d.setFloat32(p+88,s._sweep,true);
    if(isRider(s.id)){
      d.setInt8(p+87,q(s.lean,127,127));d.setUint16(p+92,q(s.balance,65535,65535),true);
      d.setUint16(p+94,q(s.stance,65535,65535),true);
    }
  }
}
function readOwn(d,p){
  const flags=d.getUint8(p+67);
  const v={lifeId:d.getUint8(p),mask:d.getUint8(p+1),_next:d.getInt16(p+2,true),
    x:d.getInt32(16,true)/100,z:d.getInt32(20,true)/100,heading:d.getInt16(24,true)/turn,
    speed:d.getInt16(26,true)/100,parts:{},_braceTicks:d.getUint16(p+64,true),_released:d.getUint8(p+66),
    _spent:!!(flags&1),_primed:!!(flags&2),capsizing:d.getInt8(p+68),hit:d.getUint8(p+69)/255,
    windHeading:d.getInt16(p+70,true)/1e4,_tipped:d.getFloat32(p+72,true),departure:d.getInt32(p+72,true),appliedAt:d.getUint32(p+76,true)};
  for(let k=0;k<4;k++)v[motion[k]]=d.getFloat32(p+4+k*4,true);
  for(let k=0;k<12;k++)v[trim[k]]=d.getInt16(p+20+2*k,true)/units[k];
  for(let k=0;k<10;k++)(k<4?v:v.parts)[gauges[k]]=d.getUint16(p+44+2*k,true)/60000;
  v.extra=new Uint8Array(d.buffer,d.byteOffset+p+80,16);
  return v;
}
export function correctShip(s,own){
  const {extra,lifeId,mask,appliedAt,departure,...motion}=own;
  if(s.id==='panel'){
    delete motion._tipped;
    s.lostAt=Math.abs(departure||0)-1;
    s.lossSide=departure<0?-1:1;
  }
  Object.assign(s,motion);
  const d=view(extra);
  if(s.rig){
    for(let k=0;k<3;k++){
      const m=s.rig.masts[k];
      m.hp=extra[3*k]/255;m.sail=extra[3*k+1]/255;m.set=!!extra[3*k+2];m.area=extra[9+k]/255;
    }
    s.rig.keys=extra[12];s.rig.trim=extra[13]/255;
  }else if(s.cabin){
    for(let k=0;k<6;k++)s.cabin[fittings[k]]=extra[k]/255;
    s.cabin.knocked=!!extra[6];s.cabin.righting=!!extra[7];
    s.cabin.water=d.getFloat32(8,true);s.cabin.rescue=d.getFloat32(12,true);
  }else{
    s.stroke=d.getFloat32(0,true);s.strokeSide=d.getInt8(4);s.paddleDir=d.getInt8(5);
    s._strokeTurn=d.getInt8(6);s._sweep=d.getFloat32(8,true);
    if(isRider(s.id)){
      s.lean=d.getInt8(7)/127;s.balance=d.getUint16(12,true)/65535;s.stance=d.getUint16(14,true)/65535;
    }
  }
}

export function stateBytes(room,own,others,type=FULL,encoded=null) {
  const ships=others.length;
  if(ships>30)throw RangeError('seat count');
  const d=new DataView(new ArrayBuffer(32+ships*32+(own?96:0)));
  d.setUint8(0,VERSION);d.setUint8(1,type);d.setUint8(2,ships);d.setUint8(3,own?.seatId||0);
  d.setUint32(4,room.phaseEpoch,true);d.setUint32(8,room.world.tick,true);d.setUint32(12,own?.lastInputSeq||0,true);
  d.setUint8(31,room.alive);
  if(own){
    const s=own.sim;
    d.setInt32(16,Math.round(s.x*100),true);d.setInt32(20,Math.round(s.z*100),true);
    d.setUint16(24,Math.round(s.heading*turn),true);d.setInt16(26,q(s.speed,100),true);
    d.setUint8(28,hp(s.health));d.setUint8(29,hp(s.flood));d.setUint8(30,s.dead?1:0);
    writeOwn(d,32+ships*32,own);
  }else{
    d.setUint32(16,room.rosterRevision,true);d.setUint32(20,room.roomEventSeq,true);
  }
  const bytes=new Uint8Array(d.buffer);
  for(let i=0;i<ships;i++){
    const ship=others[i];
    if(encoded)bytes.set(encoded[ship.seatId],32+i*32);
    else writeBoat(d,32+i*32,ship);
  }
  return bytes;
}
export function readState(bytes) {
  const d=view(bytes);
  if(d.byteLength<32||d.getUint8(0)!==VERSION)throw Error('wrong protocol version');
  const type=d.getUint8(1),count=d.getUint8(2),seatId=d.getUint8(3);
  if(type<FULL||type>WATCH||count>30||seatId>30||d.byteLength!==32+count*32+(seatId?96:0))
    throw Error('bad state frame');
  const boats=[];
  for(let i=0;i<count;i++)boats.push(readBoat(d,32+i*32));
  return {type,seatId,tick:d.getUint32(8,true),phaseEpoch:d.getUint32(4,true),
    seq:d.getUint32(12,true),alive:d.getUint8(31),dead:d.getUint8(30)===1,
    own:seatId?readOwn(d,32+count*32):null,boats};
}
