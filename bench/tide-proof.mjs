// A repeatable same-seed comparison with real ship physics. The second
// book receives batched, delayed cuts and JSON-serialized checkpoints.
import {Voyage,packFleet} from '../src/sea-voyage.js';
import {water,breakerAt} from '../src/sim.js';
import {SEA_VERSION} from '../src/tide.js';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const clone=value=>JSON.parse(JSON.stringify(value));
export const voyage=(from=0,plus={})=>({version:SEA_VERSION,id:'Pacific',seed:3,trial:false,
  from,through:from,seq:0,rows:[],entries:[[1,'kayak',1],[2,'kayak',1]],...plus});
const slope=(s,x,z)=>[water(s,x,z),water(s,x+.5,z)-water(s,x-.5,z),water(s,x,z+.5)-water(s,x,z-.5)];

export function compareWater(){
  const proof={pairs:0,probes:0,restores:0,heightM:0,slope:0,floatM:0,angleRad:0,
    crestM:0,crestTicks:0,giants:[],stages:[],outcomes:true};
  const delta=(k,a,b)=>{proof[k]=Math.max(proof[k],Math.abs(a-b))};
  for(const [from,end,restore] of [[0,2710,[2180,2264,2280]],[5399,5680,[5402,5531,5534,5585,5588]]]){
    const spec=voyage(from);
    const left=new Voyage(spec);let right=new Voyage(clone(spec));
    const attacks=[[],[]],crests=[[],[]];
    const emit=which=>e=>{
      if(e.type.startsWith('Attack')||e.type==='SplashBorn'||e.type==='HullLost')
        attacks[which].push(clone(e));
    };
    for(let t=from+1;t<=end;t++){
      left.q.through=t;
      left.advance(t,emit(0));
      if(t>right.q.through){
        const q=right.q,n=q.seq+1,through=Math.min(t+(n%5===4?23:n%3===2?11:4),end);
        if(!q.accept({id:spec.id,version:SEA_VERSION,seq:n,through,rows:[]}))throw Error('invalid batch');
      }
      right.advance(t,emit(1));
      if(restore.includes(t)){
        right=new Voyage({...spec,snapshot:clone(packFleet(right.model)),from:t,through:t,seq:right.q.seq});
        proof.restores++;
      }
      for(const [id,a] of left.model.seats){
        const b=right.model.seats.get(id);
        if(!b){if(!a.out)throw Error('unverified termination');continue}
        const s=a.sim,d=b.sim;
        if(s.event?.tick===t&&s.event.giant)crests[0].push({tick:t,seat:id,row:s.event.number,height:s.event.height});
        if(d.event?.tick===t&&d.event.giant)crests[1].push({tick:t,seat:id,row:d.event.number,height:d.event.height});
        proof.pairs++;
        const x=s.x;
        const crest=breakerAt(s,x);
        delta('crestM',crest.z,breakerAt(d,x).z);
        for(const [px,pz] of [[x,s.z],[x,crest.z],[-128,128],[128,-128]]){
          const v=slope(s,px,pz),u=slope(d,px,pz);
          delta('heightM',v[0],u[0]);delta('slope',v[1],u[1]);delta('slope',v[2],u[2]);proof.probes++;
        }
        delta('floatM',s.y,d.y);
        for(const k of ['pitch','roll','heading'])delta('angleRad',s[k],d[k]);
        for(const k of ['health','flood','dead','reason','x','z'])if(s[k]!==d[k])proof.outcomes=false;
      }
    }
    for(const c of crests[0]){
      const other=crests[1].find(q=>q.seat===c.seat&&q.row===c.row);
      if(!other)throw Error('missed crest');
      delta('crestTicks',c.tick,other.tick);proof.giants.push(c);
    }
    if(JSON.stringify(attacks[0])!==JSON.stringify(attacks[1]))proof.outcomes=false;
    for(const e of attacks[0])proof.stages.push([e.tick,e.type,e.hits?.map(h=>h.seatId)||e.seatId||e.attackId]);
  }
  return proof;
}

if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url))console.log(JSON.stringify(compareWater()));
