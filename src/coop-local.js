import {singleAt} from './sea-voyage.js';
import {renderFraction,SeaBridge} from './frame-time.js';
import {createWorld,spawn,stepWorld,animateMonsters,markSupply} from './coop-physics.js';

// Same bounds as the solo verifier. A maximal change list still fits its
// 1 MiB text body. Never truncate a run and claim that it was verified.
const HZ=60,MAX_STEPS=18;
const MAX_TICKS=HZ*60*60,MAX_INPUTS=65536;
const SAILS=32|64|128;
const perMs=HZ/1000;

// A one-seat launch carries only the seed and life. A later handoff also
// carries the verified shared prefix. This class owns no I/O or timers.
export class LocalPilot {
  constructor(m,clock) {
    if(!m.self||!m.world||(!m.status?.localTrial&&!m.status?.localSolo))
      throw new TypeError('Missing local handoff');
    this.local=true;
    this.trial=!!m.status.localTrial;
    this.watch=false;
    this.id=m.self.seatId;
    this.maxCorrection=0;
    this.tracks=new Map();
    const prior=m.carry?singleAt(m.carry,this.id):null;
    this.w=prior?.w||createWorld(m.world.seed,this.trial,this.trial?m.world.tick:0);
    this.offset=this.w.tick;
    this.s=prior?.s||spawn(this.w,this.id,m.self.id);
    if(prior&&(this.s.id!==m.self.id||this.w.seed!==m.world.seed||this.trial))throw Error('独航接续点与座位不匹配');
    this.s.lifeId=m.self.lifeId??1;
    this.ships=[this.s];
    this.masks=new Map();
    this.at=clock;
    this.fraction=0;
    this.inputs=0;
    this.pressed=0;
    this.events=[];
    this.changes=[];
    this.limit=false;
  }

  // Keep the camera and rig attached through a two-to-one transfer. Only
  // the visible residual is eased; the private proof starts at the exact cut.
  adopt(live,lastError,frame=live.tick) {
    this.sea=new SeaBridge(frame,this.tick);
    const error=this.error={};
    for(const k of ['x','y','z','heading','roll','pitch']){
      const d=live[k]+(lastError?.[k]||0)-this.s[k];
      error[k]=k==='heading'?Math.atan2(Math.sin(d),Math.cos(d)):d;
    }
    this.maxCorrection=Math.hypot(error.x,error.z);
    Object.assign(live,this.s);
    this.s=this.ships[0]=live;
  }

  get tick(){return this.s.tick;}
  boats(){return [];}

  control(mask) {
    if(this.s.dead) return;
    const next=Number.isInteger(mask)&&mask>=0?mask&(this.s.rig?255:31):0;
    // A tap can begin and end between two physics steps on a fast display.
    // Consume the rising edge once, then use the current held mask.
    this.pressed|=next&~this.inputs;
    this.inputs=next;
  }

  #step() {
    const previous=this.masks.get(this.id);
    // Two short sail taps separated by less than a step still need a
    // neutral frame between them to rearm rigMotion's edge detector.
    const rearm=this.pressed&previous&SAILS;
    const mask=(this.inputs|this.pressed)&~rearm;
    this.pressed=rearm;
    if(!this.trial&&!this.limit) {
      if(this.tick>=MAX_TICKS||(mask!==previous&&this.changes.length>=MAX_INPUTS)) {
        this.limit=true;
        this.events.push({type:'SoloLimit',tick:this.tick});
      } else if(mask!==previous) this.changes.push([this.tick-this.offset,mask]);
    }
    this.masks.set(this.id,mask);
    const events=stepWorld(this.w,this.ships,this.masks);
    if(events.length) this.events.push(...events);
  }

  // Replay the applied (post edge-detector) masks from a tab checkpoint.
  // Work in small batches so a long run doesn't block loading or need I/O.
  async restore({ticks,inputs},nextFrame) {
    if(this.trial||this.tick!==this.offset||!Number.isSafeInteger(ticks)||ticks<=this.offset||ticks>MAX_TICKS||
       !Array.isArray(inputs)||inputs.length>MAX_INPUTS||inputs[0]?.[0]!==0)
      throw Error('存档已损坏');
    let i=0,mask=0;
    while(this.tick<ticks&&!this.s.dead){
      if(inputs[i]?.[0]===this.tick-this.offset){
        mask=inputs[i++][1];
        if(!Number.isInteger(mask)||mask<0||mask>(this.s.rig?255:31))throw Error('存档已损坏');
      }
      this.control(mask);
      this.#step();
      if(this.tick%240===0){this.drain();await nextFrame()}
    }
    if(this.s.dead||i!==inputs.length||this.changes.length!==i)throw Error('无法恢复本地航程');
    this.drain();this.control(0);
  }

  update(t,dt) {
    if(this.s.dead||!Number.isFinite(t)||t<=this.at) return;
    const elapsed=t-this.at;
    this.at=t;
    if(dt<=0) {
      // Discard queued movement, keeping the last applied sail edges so a
      // key held through a pause cannot toggle the mast a second time.
      this.inputs=this.masks.get(this.id)&SAILS;
      this.pressed=0;
      return;
    }
    // t and at are monotonic milliseconds. dt is the foreground budget in
    // seconds. A stale RAF, a tab wake or a repeated draw buys no extra time.
    if(this.error)for(const k in this.error)this.error[k]*=Math.exp(-Math.min(.065,dt)*8);
    const ms=Number.isFinite(dt)?Math.min(elapsed,dt*1000):elapsed;
    const due=this.fraction+Math.min(MAX_STEPS,ms*perMs);
    const steps=Math.floor(due+1e-9);
    this.fraction=Math.max(0,due-steps);
    for(let i=0;i<steps&&!this.s.dead;i++) this.#step();
    if(this.s.dead) this.fraction=0;
    this.sea?.step(this.tick+this.fraction);
  }

  cargo() {
    const s=this.s;
    return this.w.supplies.filter(p=>p.tick<=s.tick&&p.expires>s.tick).map(p=>({
      ...p,positionAt:s.tick,marked:p.markedUntil>s.tick,claimed:s.claims.includes(p.id)
    }));
  }

  mark(id) {
    const event=markSupply(this.w,this.s,id);
    if(event) this.events.push(event);
    return event;
  }

  drain() {
    const out=this.events;
    this.events=[];
    return out;
  }

  proof() {
    if(this.trial||!this.s.dead||this.limit||!this.changes.length) return null;
    return {ticks:this.tick,inputs:this.changes.map(pair=>pair.slice())};
  }

  respawn(now) {
    if(!this.trial||!this.s.dead||!Number.isFinite(now)) return null;
    // The owner delays two seconds. Advance the empty, calm sea through
    // the actual gap, without advancing the dead hull or replaying input.
    const at=Math.max(this.at,now);
    const delta=(at-this.at)*perMs;
    const steps=Math.floor(delta+1e-9);
    const ship=this.s.id,life=this.s.lifeId+1;
    this.w=createWorld(this.w.seed,true,this.tick+steps);
    this.s=spawn(this.w,this.id,ship);
    this.s.lifeId=life;
    this.ships[0]=this.s;
    this.masks.clear();
    this.at=at;
    this.fraction=Math.max(0,delta-steps);
    this.inputs=this.pressed=0;
    this.events=[];
    return this.s;
  }

  // Advance the camera target and water by the unsimulated fraction of a
  // step for this draw only. Nothing the renderer samples enters the proof.
  render(frame) {
    if(!this.error||this.s.dead)return renderFraction(this.s,this.fraction/HZ,frame,animateMonsters);
    const saved={};
    for(const k in this.error){saved[k]=this.s[k];this.s[k]+=this.error[k]}
    try{return this.sea.draw(this.s,()=>renderFraction(this.s,this.fraction/HZ,frame,animateMonsters))}
    finally{Object.assign(this.s,saved)}
  }
}
