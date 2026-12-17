import {Stream,SEA_VERSION,eventKey} from './tide.js';
import {reef,reefStep,leaveReef} from './beta-reef.js';

export function reefFrame(r){
  return {type:'frame',tick:r.tick,players:r.players,attack:r.attack,splashes:r.splashes,
    drops:r.drops,ready:r.pearls.map(b=>b.ready),done:r.done};
}
// The server retains only stamped changes during play. The same stream
// is independently replayed for the official photo finish.
export class PearlRace{
  constructor({id,seed,count}){
    this.q=new Stream(id);this.r=reef(seed,count);this.masks=Array(count).fill(0);
    this.key=id;this.receipts=[];
    this.emit=(kind,n,seat,amount)=>{
      this.receipts.push({id:eventKey(id,this.r.tick,kind,n),kind,seat,amount});
    };
  }
  accept(seq,tick,rows,link){
    if(!this.q.accept({id:this.key,version:SEA_VERSION,seq,through:tick,rows}))return false;
    const r=this.r,apply=([,i,v])=>{
      if(v<0)leaveReef(r,i);else this.masks[i]=v;
    };
    while(r.tick<tick&&!r.done){
      this.q.apply(r.tick+1,apply);
      reefStep(r,this.masks,this.emit);
      const a=r.attack;
      if(link&&a){
        const d=r.tick-a.start;
        if(!d||d===210||d===300){
          const hits=d===300?a.hits:0;
          link.danger(a.start,!d?0:d===210?1:2,r.tick,a.start+300,a.x,a.z,a.r,hits);
        }
      }
    }
    return true;
  }
}
