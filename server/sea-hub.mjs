// A control plane, not a second world. Per room and per phase. Relay
// decisions have their own revisions and never confer simulation rights.
import {sector,SEA_VERSION,fieldKey,source,Once} from '../src/tide.js';
const ok=(n,min=0,max=1e9)=>Number.isFinite(n)&&n>=min&&n<=max;
const int=(n,min=0,max=1e9)=>Number.isInteger(n)&&ok(n,min,max);
const sq=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2;
const estimate=p=>p.rtt+180*p.load+600*p.loss+10000/Math.max(64,p.up);
const sep=(a,b)=>Math.min(a,b)+'/'+Math.max(a,b);
const tile=(i,j)=>i+','+j;
export function chooseOwner(candidates,previous){
  if(!candidates.length)return 0;
  // A path change by itself is never a reason to evict a healthy
  // simulation owner. Give up a lease only on exit, staleness, actual
  // overload or loss of interest in this district.
  const incumbent=candidates.find(p=>p.id===previous);
  if(incumbent&&incumbent.rtt<480&&incumbent.loss<.30&&incumbent.load<.9)return previous;
  const cost=p=>estimate(p)+(p.id===previous?-52:0);
  return candidates.reduce((a,b)=>cost(a)<cost(b)||cost(a)===cost(b)&&a.id<b.id?a:b).id;
}
function edge(a,b,now){
  const p=a.links.get(b.id),q=b.links.get(a.id);
  if(!p||!q||p.at+2600<now||q.at+2600<now||Math.min(p.streak,q.streak)<2)return Infinity;
  const rtt=Math.max(p.rtt,q.rtt),loss=Math.max(p.loss,q.loss);
  return loss>.18||rtt>520?Infinity:rtt+700*loss+5200/Math.min(a.up,b.up);
}
// -1 denotes a proven bidirectional direct link. Zero is private WS.
// Each relay is a consenting player in this exact session, at most one hop.
export function choosePath(a,b,peers,now,old=0){
  if(!a.opt||!b.opt||a.up<48||b.up<48)return 0;
  const direct=edge(a,b,now);
  let via=0,cost=Infinity;
  for(const h of peers){
    if(!h.opt||h===a||h===b||h.load>.81||h.up<128||h.loss>.18||h.forwarded>=8)continue;
    const d=edge(a,h,now)+edge(h,b,now)+.35*estimate(h)+h.forwarded*11-(old===h.id?33:0);
    if(d<cost){via=h.id;cost=d}
  }
  if(Number.isFinite(direct)&&direct<Math.min(530,cost+65))return -1;
  return cost<520?via:0;
}
export const meshStats=()=>({plans:0,elections:0,relayed:0,signals:0,events:0,stale:0,stops:0,reroutes:0,checks:0});
export class SeaHub{
  constructor(id,seed,deliver,stats=meshStats()){
    this.id=id;this.key=fieldKey(seed);this.deliver=deliver;this.stats=stats;
    this.peers=new Map();this.captain=0;this.epoch=0;this.path=0;
    this.owners=new Map();this.table=[];this.pairs=new Set();this.seen=new Once(1024);
    this.next=0;this.tick=0;this.bridges=new Map();
    this.sources=new Map();this.recent=[];
  }
  add(id,at,endpoint,x=0,z=0){
    this.peers.set(id,{id,endpoint,x,z,vx:0,vz:0,up:128,rtt:160,loss:0,load:.5,
      opt:false,at,links:new Map(),forwarded:0,signals:new Map(),last:-1e5});
    this.next=0;
  }
  remove(id,at){
    if(!this.peers.delete(id))return;
    for(const [a,b,h] of this.table)if(h===id)this.bridges.set(a*64+b,at+970);
    for(const p of this.peers.values()){p.links.delete(id);p.signals.delete(id)}
    this.next=0;this.refresh(at,true);
  }
  send(p,kind,data,optional=false){
    this.deliver(p.endpoint,{type:'Sea',id:this.id,k:kind,v:data},kind==='relay'?'seaRelay':'seaControl',optional);
  }
  plan(p){
    return {version:SEA_VERSION,epoch:this.epoch,route:this.path,captain:this.captain,
      crew:[...this.peers.keys()],owners:[...this.owners.values()],
      paths:this.table.filter(([a,b,h])=>p.id===a||p.id===b||p.id===h),
      links:[...this.peers.keys()].filter(b=>this.pairs.has(sep(p.id,b)))};
  }
  refresh(now,force=false){
    if(!force&&now<this.next)return;
    this.next=now+970;
    const peers=[...this.peers.values()].sort((a,b)=>a.id-b.id);
    const fresh=peers.filter(p=>p.at+3100>=now);
    const pool=fresh.length?fresh:peers;
    const captain=chooseOwner(pool,this.captain);
    const districts=new Map();
    for(const p of pool){
      for(const horizon of [0,3]){
        const [i,j]=sector(p.x+horizon*p.vx,p.z+horizon*p.vz),k=tile(i,j);
        if(!districts.has(k))districts.set(k,{i,j,inside:[],coming:[]});
        const cell=districts.get(k);
        if(!horizon)cell.inside.push(p);else cell.coming.push(p);
      }
    }
    const owners=new Map();
    for(const [k,{i,j,inside,coming}] of districts){
      const candidates=inside.length?inside:coming;
      const primary=chooseOwner(candidates,this.owners.get(k)?.[2]);
      const center={x:i*256,z:j*256};
      const rest=pool.filter(p=>p.id!==primary).sort((a,b)=>sq(a,center)-sq(b,center));
      const backup=chooseOwner(rest.slice(0,3),this.owners.get(k)?.[3]);
      owners.set(k,[i,j,primary,backup]);
    }
    const changed=captain!==this.captain||owners.size!==this.owners.size||
      [...owners].some(([k,v])=>v[2]!==this.owners.get(k)?.[2]||v[3]!==this.owners.get(k)?.[3]);
    if(changed){this.epoch++;this.stats.elections++;this.sources.clear()}
    this.captain=captain;this.owners=owners;
    const pairs=new Set(),count=new Map();
    const direct=peers.filter(p=>p.opt),edges=[];
    for(const a of direct)for(const b of direct)if(a.id<b.id){
      const k=sep(a.id,b.id);
      edges.push({a,b,k,d:sq(a,b)*(this.pairs.has(k)?.76:1)});
    }
    for(const {a,b,k} of edges.sort((x,y)=>x.d-y.d)){
      if((count.get(a.id)||0)>=5||(count.get(b.id)||0)>=5)continue;
      count.set(a.id,(count.get(a.id)||0)+1);count.set(b.id,(count.get(b.id)||0)+1);
      pairs.add(k);
    }
    for(const a of peers){
      a.forwarded=0;
      for(const b of a.links.keys())if(!pairs.has(sep(a.id,b)))a.links.delete(b);
    }
    const previous=new Map(this.table.map(([a,b,h])=>[a*64+b,h]));
    const table=[];
    for(const a of peers){
      const candidates=peers.filter(b=>b!==a).sort((x,y)=>sq(a,x)-sq(a,y));
      // Sparse hot state. The command stream reaches all seats regardless
      // of visibility; a contact always uses the same pair on both sides.
      for(const b of candidates.slice(0,4)){
        const key=a.id*64+b.id,old=previous.get(key);
        const candidate=choosePath(a,b,peers,now,old);
        // Fall back immediately. Give bilateral samples a full interval
        // to confirm the replacement hop before dropping the private relay.
        if(old&&old!==candidate){
          const via=this.peers.get(old);
          if(old===-1?!Number.isFinite(edge(a,b,now)):
            (!via||!Number.isFinite(edge(a,via,now)+edge(via,b,now))))
            this.bridges.set(key,now+970);
        }
        const h=this.bridges.get(key)>now?0:candidate;
        if(old===0&&h!==0)this.stats.stops++;
        if(h)this.bridges.delete(key);
        if(h>0)this.peers.get(h).forwarded++;
        if(old!==undefined&&old!==h)this.stats.reroutes++;
        table.push([a.id,b.id,h]);
      }
    }
    const reroute=table.length!==this.table.length||table.some(([a,b,h])=>previous.get(a*64+b)!==h)||
      pairs.size!==this.pairs.size||[...pairs].some(k=>!this.pairs.has(k));
    this.table=table;this.pairs=pairs;
    if(reroute)this.path++;
    if(changed||reroute||force){
      this.stats.plans++;
      for(const p of peers){
        this.send(p,'plan',this.plan(p));
        // A newcomer, resuming socket, or newly eligible backup receives
        // the same accepted source bank and live warnings. No redraw.
        if(!p.primed){
          p.primed=true;
          for(const [key,v] of this.sources)if(this.owners.has(key)&&v[4]!==p.id&&
            Math.abs(p.x/256-v[1])<2.4&&Math.abs(p.z/256-v[2])<2.4)this.send(p,'banks',v);
          for(const a of this.recent)if(a[4]+240>=this.tick)this.send(p,'attack',[this.epoch,...a.slice(1)]);
        }
      }
    }
  }
  receive(id,x,now){
    const p=this.peers.get(id);
    if(!p||x.id!==this.id||x.type!=='Sea'||!Array.isArray(x.v))return false;
    const v=x.v;
    if(x.k==='stats'){
      const [px,pz,vx,vz,rtt,loss,up,load,opt,links]=v;
      if(now-p.last<380||!ok(px,-1e5,1e5)||!ok(pz,-1e5,1e5)||!ok(vx,-125,125)||!ok(vz,-125,125)||
        !ok(rtt,0,5000)||!ok(loss,0,1)||!ok(up,1,1e6)||!ok(load,0,1)||!int(opt,0,1)||!Array.isArray(links)||links.length>5)return false;
      if(!opt&&p.opt)this.next=0;
      Object.assign(p,{at:now,last:now,x:px,z:pz,vx,vz,rtt,loss,up,load,opt:!!opt});
      const next=new Map();
      for(const link of links){
        if(!Array.isArray(link))continue;
        const [to,ms,lost]=link;
        if(!int(to,1,30)||!ok(ms,0,5000)||!ok(lost,0,1)||!this.pairs.has(sep(id,to)))continue;
        next.set(to,{rtt:ms,loss:lost,at:now,streak:lost>.18||ms>520?0:1+(p.links.get(to)?.streak||0)});
      }
      if(p.links.size>next.size)this.next=0;
      p.links=next;
      return true;
    }
    if(x.k==='signal'){
      const [to,kind,body]=v,q=this.peers.get(to);
      if(!int(to,1,30)||!p.opt||!q?.opt||!this.pairs.has(sep(id,to))||
        (kind!=='offer'&&kind!=='answer')||typeof body!=='string'||body.length>10000||
        !/^v=0\r?\n/.test(body)||!/^m=application [0-9]+ UDP\/DTLS\/SCTP webrtc-datachannel\r?$/m.test(body)||
        (body.match(/^m=/gm)||[]).length!==1||!/^a=fingerprint:sha-256 /im.test(body)||
        (p.signals.get(to)??-Infinity)+2000>now)return false;
      p.signals.set(to,now);this.stats.signals++;
      this.send(q,'signal',[id,kind,body]);return true;
    }
    if(v[0]!==this.epoch){this.stats.stale++;return false}
    if(x.k==='relay'){
      // The only WS data-plane fallback is a numeric, bounded pose and
      // local ocean probe. Never forward SDP, chat or arbitrary buffers here.
      const [,route,to,no,payload]=v;
      if(route!==this.path||!int(no)||!int(to,0,30)||!validPose(payload,this.tick)||
        (p.relayAt??-1e6)+320>now)return false;
      let sent=false;
      for(const [a,b,h] of this.table)if(a===id&&(!to||b===to)&&!h){
        this.send(this.peers.get(b),'relay',[this.epoch,route,id,no,payload],true);
        sent=true;this.stats.relayed++;
      }
      if(sent)p.relayAt=now;
      return sent;
    }
    if(x.k==='banks'){
      const [,i,j,values]=v;
      if(!int(i,-512,512)||!int(j,-512,512)||this.owners.get(tile(i,j))?.[2]!==id||
        !Array.isArray(values)||values.length!==4||!values.every((v,n)=>v===source(this.key,i+(n&1),j+(n>>1))[2]))return false;
      if(!this.seen.take('b'+this.epoch+'/'+i+'/'+j))return false;
      this.sources.set(tile(i,j),[this.epoch,i,j,values,id]);
      for(const q of this.peers.values())if(q!==p&&Math.abs(q.x/256-i)<2.4&&Math.abs(q.z/256-j)<2.4)
        this.send(q,'banks',[this.epoch,i,j,values,id]);
      return true;
    }
    if(x.k==='attack'){
      // Forecast, lock and impact share one stable ID. Only the currently
      // fenced room captain can publish a stage, once, even after failover.
      const [,n,stage,tick,due,x0,z0,r,hits]=v;
      if(id!==this.captain||!int(n,1,1e6)||!int(stage,0,2)||!int(tick,Math.max(0,this.tick-300),this.tick+1)||
        !int(due,tick,tick+480)||!ok(x0,-1e5,1e5)||!ok(z0,-1e5,1e5)||!ok(r,0,512)||!int(hits,0,0x7fffffff)||
        !this.seen.take('a'+n+'/'+stage))return false;
      this.stats.events++;
      this.recent.push(v.slice(0,9));if(this.recent.length>6)this.recent.shift();
      for(const q of this.peers.values())this.send(q,'attack',v.slice(0,9));
      return true;
    }
    return false;
  }
}
function validPose(a,tick){
  return Array.isArray(a)&&a.length===10&&int(a[0],Math.max(0,tick-240),tick+8)&&
    a.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<1e8);
}
