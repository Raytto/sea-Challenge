import {SHIPS,createSim,step} from '../src/sim.js';
import {playable} from '../src/catalog.js';
import fs from 'node:fs';
function helm(s) {
  const headingError=s.waveHeading-s.heading-s.yawRate*(SHIPS[s.id].yawLag+0.075);
  const delta=Math.atan2(Math.sin(headingError),Math.cos(headingError));
  let power=s.speed<s.optimal*(s.eta<1 ? 0.99 : 1.07) ? 1 : 0;
  if (s.id==='sail') {
    power=s.sailTrim>0.68 || (s.speed>s.optimal*1.08 && s.sailTrim>0.26)
      ? 2 : s.speed<s.optimal*0.94 && s.sailTrim<0.59 ? 1 : 0;
  }
  return power | (s.eta<0.72 ? 16 : 0) | (delta<-0.09 ? 4 : delta>0.09 ? 8 : 0);
}
const stats={};
for (const id of playable){
  stats[id]={};
  for(const mode of ['idle','forward','helm']){
    const life=[],reason={};
    let up=0,stood=0,over=0;
    for(let seed=1;seed<=100;seed++){
      const s=createSim(id,seed);
      let mask=0,u=0;
      while(!s.dead&&s.t<480){
        if(s.tick%12===0)mask=mode==='helm'?helm(s):mode==='idle'?0:1;
        step(s,mask);
        if(s.stance>.8)u++;
      }
      if(u>0)up++;
      stood+=u/60;
      if(s.t>180)over++;
      life.push(+s.t.toFixed(2));const why=s.reason||'480s';reason[why]=(reason[why]||0)+1;
    }
    life.sort((a,b)=>a-b);
    stats[id][mode]={p10:life[10],median:life[50],p90:life[90],max:life.at(-1),over,up,stood:+(stood/100).toFixed(2),reason};
  }
  console.log(id,Object.entries(stats[id]).map(([k,o])=>k+' '+o.median+(id==='surf'?' up '+o.up+' avg '+o.stood:'')))
}
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(stats,null,2)+'\n');
