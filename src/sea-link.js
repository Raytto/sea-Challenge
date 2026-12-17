// Consent is per tab. No camera, microphone, third-party STUN or TURN.
// Disabling a route never disables the ordered server input log.
import {SEA_VERSION,fieldKey,source,acceptSource,Once} from './tide.js';
import {water,syncSea} from './sim.js';

const clock=()=>performance.now();
const active=new Set();
const pref='sea-peer-v2';
export function directAllowed(){
  try{return typeof RTCPeerConnection==='function'&&sessionStorage.getItem(pref)==='yes'}catch{return false}
}
// Chromium may spend hundreds of ms loading WebRTC on the first
// constructor. Do that only after consent, while still in setup. No
// offer, data channel or candidate gathering with this transient object.
let primed=false;
const channelConfig=()=>({iceServers:[],bundlePolicy:'max-bundle'});
export function primePeer(){
  if(primed||!directAllowed())return;
  try{
    const pc=new RTCPeerConnection(channelConfig());
    pc.close();
    primed=true;
  }catch{} // WS stays usable even if the browser blocks WebRTC.
}
export function privacy(enabled){
  try{sessionStorage.setItem(pref,enabled?'yes':'no')}catch{}
  if(!enabled)for(const edge of active)edge.disconnect();
  else primePeer();
}
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
const cm=v=>Math.round(v*100);
export const probe=(s,tick)=>{
  const x=cm(s.x),z=cm(s.z);
  const a={...s,x:x/100,z:z/100};tick=Math.floor(tick);
  syncSea(a,tick);
  const y=water(a,a.x,a.z);
  return [tick,x,z,cm(s.vx),cm(s.vz),cm(y),cm(water(a,a.x+1,a.z)-y),
    cm(water(a,a.x,a.z+1)-y),cm(s.health??1),cm(s.heading)];
};
function send(link,data){
  if(link?.ch?.readyState!=='open'||link.ch.bufferedAmount>12000)return false;
  try{link.ch.send(JSON.stringify(data));return true}catch{return false}
}
function gathering(pc){
  if(pc.iceGatheringState==='complete')return;
  return new Promise(resolve=>{
    const finish=()=>{pc.onicegatheringstatechange=null;clearTimeout(timer);resolve()};
    const timer=setTimeout(finish,1450);
    pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'||pc.signalingState==='closed')finish()};
  });
}
export class SeaLink{
  constructor({id,seed,me,post,correction,enabled=directAllowed,now=clock}){
    Object.assign(this,{id,me,post,correction,enabled,now});
    this.field=fieldKey(seed);this.seq=0;this.links=new Map();this.load=.25;
    this.received=new Map();this.pending=new Map();this.events=new Once();this.announced=new Once();
    this.stats={direct:0,relay:0,via:0,forwarded:0,rejected:0,received:0,banks:0,attacks:0,corrections:0,compared:0,waveCm:0,slopeCm:0};
    this.fallback=this.due=this.sample=this.heard=this.ping=0;this.rtt=115;this.up=128;this.closed=false;
    this.recent=[];this.starts=new Map();this.scheduled=[];
    active.add(this);
  }
  send(k,v){if(!this.closed)this.post({type:'Sea',id:this.id,k,v})}
  drop(id){
    const p=this.links.get(id);
    if(!p)return;
    this.links.delete(id);
    try{p.ch?.close();p.pc.close()}catch{}
  }
  disconnect(){
    for(const id of this.links.keys())this.drop(id);
    this.due=0;
  }
  stop(){this.closed=true;this.disconnect();active.delete(this)}
  open(id){
    if(this.isolated?.has(id)||!this.enabled()||this.closed||this.links.has(id)||!this.plan?.links.includes(id))return;
    let pc;
    try{pc=new RTCPeerConnection(channelConfig())}catch{return}
    const peer={pc,id,at:this.now(),sent:0,pongs:0,rtt:999,loss:0,last:0,acks:new Map()};
    this.links.set(id,peer);
    const ch=peer.ch=pc.createDataChannel('sea-v2',{negotiated:true,id:0,ordered:false,maxRetransmits:0});
    ch.onmessage=e=>{
      if(this.closed||this.links.get(id)!==peer||typeof e.data!=='string'||e.data.length>340)return;
      let data;
      try{data=JSON.parse(e.data)}catch{return}
      if(!Array.isArray(data)||data.length>7)return;
      if(data[0]==='?'){
        if(Number.isSafeInteger(data[1]))send(peer,['!',data[1]]);
      }else if(data[0]==='!'){
        const at=peer.acks.get(data[1]);
        if(at===undefined)return;
        const ms=Math.max(1,this.now()-at);
        peer.acks.delete(data[1]);
        peer.rtt=peer.pongs?.7*peer.rtt+.3*ms:ms;
        peer.pongs++;peer.last=this.now();peer.loss*=.79;
      }else if(!this.packet(id,data))this.stats.rejected++;
    };
    ch.onclose=()=>{if(this.links.get(id)===peer){this.drop(id);this.due=0}};
    if(this.me<id)this.negotiate(peer);
    return peer;
  }
  async negotiate(peer,description){
    const {pc,id}=peer;
    try{
      if(description){
        await pc.setRemoteDescription(description);
        if(description.type==='answer')return;
      }
      await pc.setLocalDescription();await gathering(pc);
      if(this.links.get(id)===peer&&!this.closed&&pc.localDescription){
        const {type,sdp}=pc.localDescription;
        this.send('signal',[id,type,sdp]);
      }
    }catch{if(this.links.get(id)===peer)this.drop(id)}
  }
  // Even a malicious relay cannot change state, inputs, awards, or results.
  // A sample only reconciles a prediction with our own deterministic past.
  packet(via,data){
    const p=this.plan;if(!p||!Array.isArray(data))return false;
    const [version,path,from,to,no,payload]=data;
    if(version!==p.epoch||path!==p.route||!Number.isSafeInteger(no)||no<0||
      !Array.isArray(payload)||payload.length!==10||!payload.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<1e8))return false;
    const row=p.paths.find(([a,b])=>from===a&&to===b);
    if(!row)return false;
    const h=row[2];
    if(h===this.me&&via===from&&from!==to){
      if(send(this.links.get(to),data))this.stats.forwarded++;
      return true;
    }
    if(to!==this.me||via!==(h<0?from:h)||no<=(this.received.get(from)||0))return false;
    this.received.set(from,no);this.stats.received++;this.heard=this.now();
    const ref=this.ref;
    if(ref&&Math.abs(ref.tick-payload[0])<180){
      const copy=probe({...ref,x:payload[1]/100,z:payload[2]/100},payload[0]);
      // Only compare past splash windows we can reconstruct locally.
      if(!ref.splashes?.length||Math.abs(ref.tick-payload[0])<=12){
        this.stats.compared++;
        this.stats.waveCm=Math.max(this.stats.waveCm,Math.abs(copy[5]-payload[5]));
        this.stats.slopeCm=Math.max(this.stats.slopeCm,Math.abs(copy[6]-payload[6]),Math.abs(copy[7]-payload[7]));
      }
      this.correction?.(from,payload);
    }
    return true;
  }
  receive(m){
    if(m?.id!==this.id||this.closed)return false;
    const v=m.v;
    if(m.k==='plan'){
      if(v.version!==SEA_VERSION||!v.crew.includes(this.me)||
         this.plan&&(v.epoch<this.plan.epoch||v.route<this.plan.route))return false;
      const renew=this.plan?.epoch!==v.epoch||this.plan?.crew.join()!==v.crew.join();
      this.plan=v;
      if(renew)this.received.clear();
      for(const peer of this.links.keys())if(!v.links.includes(peer))this.drop(peer);
      if(this.enabled())for(const peer of v.links)this.open(peer);
      if(renew){
        this.scheduled=[];
        for(const [i,j,owner] of v.owners)if(owner===this.me){
          const values=[0,1,2,3].map(n=>source(this.field,i+(n&1),j+(n>>1))[2]);
          this.scheduled.push([v.epoch,i,j,values]);
        }
        if(this.me===v.captain)for(const a of this.recent)this.report(a);
      }
      return true;
    }
    const plan=this.plan;
    if(!plan)return false;
    if(m.k==='signal'){
      const [id,type,sdp]=v;
      if(this.isolated?.has(id))return false;
      if(!this.enabled()||!plan.links.includes(id)||((type==='offer')!==(id<this.me)))return false;
      if(type==='offer'&&this.links.get(id)?.pc.remoteDescription)this.drop(id);
      const link=this.links.get(id)||this.open(id);
      if(link)this.negotiate(link,{type,sdp});
      return !!link;
    }
    if(v[0]!==plan.epoch)return false;
    if(m.k==='relay'){
      const [epoch,path,from,no,payload]=v;
      return this.packet(0,[epoch,path,from,this.me,no,payload]);
    }
    if(m.k==='banks'){
      const [,i,j,a,owner]=v;
      if(!plan.owners.some(o=>o[0]===i&&o[1]===j&&o[2]===owner))return false;
      if(a.length===4&&a.every((u,n)=>acceptSource(this.field,[i+(n&1),j+(n>>1),u])))this.stats.banks++;
      return true;
    }
    if(m.k==='attack'){
      const key=v[1]+'/'+v[2];
      if(!this.events.take(key))return false;
      this.stats.attacks++;
      this.pending.set(key,v.slice(1));
      if(this.pending.size>32)this.pending.delete(this.pending.keys().next().value);
      this.verify(key);
      return true;
    }
    return false;
  }
  // Warning, lock and damage packets are witnessed against the exact
  // simulation step. Receiving the same stage never applies damage twice.
  verify(key){
    const ack=this.pending.get(key),ours=this.recent.find(a=>a[0]+'/'+a[1]===key);
    if(!ack||!ours)return;
    this.pending.delete(key);
    if(ack.some((v,i)=>Math.abs(v-ours[i])>(i>=4&&i<=6?.02:0)))this.stats.rejected++;
  }
  danger(no,stage,tick,due,x,z,r,hits=0){
    const a=[no,stage,tick,due,cm(x)/100,cm(z)/100,cm(r)/100,hits];
    this.recent.push(a);if(this.recent.length>3)this.recent.shift();
    this.verify(no+'/'+stage);if(this.me===this.plan?.captain)this.report(a);
  }
  report(a){
    if(this.announced.take([this.plan.epoch,a[0],a[1]].join('/')))this.send('attack',[this.plan.epoch,...a]);
  }
  update(s,dt,rtt){
    const now=this.now();
    if(!s||this.closed||!this.plan)return;
    this.ref=s;
    if(Number.isFinite(dt))this.load=.9*this.load+.1*clamp((dt-.010)/.050,0,1);
    if(this.scheduled.length)this.send('banks',this.scheduled.shift());
    if(now>=this.ping){
      this.ping=now+390;
      if(this.enabled())for(const id of this.plan.links){
        let p=this.links.get(id);
        if(p&&p.ch.readyState!=='open'&&now-p.at>9300){this.drop(id);p=null}
        if(!p){this.open(id);continue}
        if(p.ch.readyState!=='open')continue;
        for(const [n,at] of p.acks)if(now-at>1170){p.acks.delete(n);p.loss=.75*p.loss+.25}
        if(send(p,['?',++p.sent]))p.acks.set(p.sent,now);
        if(p.sent%6===3)p.pc.getStats().then(stats=>{
          stats.forEach(row=>{
            if(row.type==='candidate-pair'&&row.state==='succeeded'&&row.availableOutgoingBitrate>0)
              this.up=clamp(Math.floor(row.availableOutgoingBitrate/1000),1,1000000);
          });
        }).catch(()=>{});
      }
    }
    if(now>=this.due){
      this.due=now+890;
      const edges=[];
      for(const p of this.links.values())if(p.pongs&&now-p.last<1230)edges.push([p.id,Math.round(p.rtt),+p.loss.toFixed(2)]);
      const loss=edges.length?edges.reduce((sum,x)=>sum+x[2],0)/edges.length:0;
      this.send('stats',[Math.round(s.x),Math.round(s.z),Math.round(s.vx),Math.round(s.vz),
        clamp(Math.round(rtt||this.rtt),1,5000),+loss.toFixed(2),this.up,+this.load.toFixed(2),+this.enabled(),edges]);
    }
    if(now>=this.sample){
      this.sample=now+490;
      const a=probe(s,s.tick),n=++this.seq;
      for(const [from,to,h] of this.plan.paths){
        if(from!==this.me)continue;
        const {epoch,route}=this.plan;
        if(h===0){
          if(now>=this.fallback){
            // One private upload for all assigned neighbours. The host
            // alone expands the current, fenced fallback destinations.
            this.send('relay',[epoch,route,0,n,a]);this.stats.relay++;
            this.fallback=now+950;
          }
        }
        else if(send(this.links.get(h<0?to:h),[epoch,route,from,to,n,a])){
          this.stats[h<0?'direct':'via']++;
        }else this.due=0;
      }
    }
  }
}
// Wired only in isolated test builds. Closes an actual RTC link without
// changing the coordinator's decision or faking any latency measurements.
export function restrictLink(id,block=true){
  for(const e of active){
    e.isolated??=new Set();
    if(block){e.isolated.add(id);e.drop(id)}else e.isolated.delete(id);
    e.due=0;
  }
}
export function seaTelemetry(){
  return [...active].map(e=>({id:e.me,epoch:e.plan?.epoch,route:e.plan?.route,leader:e.plan?.captain,
    load:e.load,up:e.up,isolated:[...e.isolated||[]],sources:e.plan?.owners.length,owners:e.plan?.owners,paths:e.plan?.paths,links:e.links.size,...e.stats}));
}
