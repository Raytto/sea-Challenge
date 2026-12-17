// Reduce a completed private soak log. Durations are measured, not nominal.
import {readFileSync,writeFileSync} from 'node:fs';
const [file,dest]=process.argv.slice(2);
if(!file)throw Error('node bench/metrics.mjs input.jsonl [summary.json]');
const [first,...lines]=readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse);
const end=lines.at(-1),work=lines.at(-2),samples=lines.filter(v=>v.t>0);
if(!work?.full?.count||end?.closed!==true)throw Error('A complete run is required');
const fmt=x=>+x.toFixed(3),peak=(rows,k)=>Math.max(...rows.map(x=>x[k]));
function window(i){
  const start=first.warm*60,length=first.minutes*20;
  const nearest=t=>samples.reduce((a,b)=>Math.abs(a.t-t)<Math.abs(b.t-t)?a:b);
  const a=nearest(start+i*length),b=nearest(start+(i+1)*length);
  const rows=samples.filter(r=>r.t>a.t&&r.t<=b.t);
  const dt=b.t-a.t,mb=v=>fmt(8*v/1e6/dt);
  const extra=side=>mb(b[side+'Bytes']-a[side+'Bytes']+96*(b[side+'Frames']-a[side+'Frames']));
  const kinds=Object.fromEntries(Object.keys(b.byType).map(k=>[k,{
    messages:fmt((b.frames[k]-(a.frames[k]||0))/dt),net:mb(b.byType[k]-(a.byType[k]||0))
  }]));
  const histogram=b.net.peers.map((n,j)=>n-a.net.peers[j]);
  const count=histogram.reduce((s,n)=>s+n,0);
  const near=fmt(histogram.reduce((s,n,j)=>s+n*j,0)/count);
  let previous=a,burst=0,burstAt=0;
  for(const r of rows){
    const next=8*(r.outBytes-previous.outBytes+96*(r.outFrames-previous.outFrames))/1e6/(r.t-previous.t);
    if(r.t-previous.t>8&&next>burst){burst=next;burstAt=fmt(r.t)}
    previous=r;
  }
  const cpu=rows.reduce((s,v)=>s+v.cpu,0)/rows.length;
  return {spectators:i*30,duration:fmt(dt),ticks:work.windows[i+1],near,histogram,checksPerStep:fmt((b.net.checks-a.net.checks)/dt/60),
    rx:mb(b.inBytes-a.inBytes),tx:mb(b.outBytes-a.outBytes),inbound:extra('in'),outbound:extra('out'),burst:fmt(burst),burstAt,
    rss:fmt(peak(rows,'rss')/1048576),heap:fmt(peak(rows,'heap')/1048576),cpuPerCore:fmt(cpu*100),
    eventLoopDelayP99Max:fmt(peak(rows,'loop99')),activeMin:Math.min(...rows.map(r=>r.active)),
    avgSeats:fmt(rows.reduce((s,v)=>s+v.active,0)/rows.length),held:rows.reduce((s,v)=>s+v.skips,0),kinds};
}
const z=samples.at(-1);
const summary={...first,full:work.full,...end,windows:[0,1,2].map(window),backlog:z.peakBacklog,
  repairs:z.repairs,sends:z.sendPeak,dropped:z.dropped,late:z.late,pauses:z.pauses,reopened:z.reopened,gc:z.gc,gcMs:fmt(z.gcMs),gcMax:fmt(z.topGC)};
if(dest)writeFileSync(dest,JSON.stringify(summary,null,2)+'\n');
console.log('Overall',summary.full,'recovered',end.recovered,'closed',end.closed,'dbErrors',end.dbErrors);
console.table(summary.windows.map(({spectators,duration,ticks:{p95,p99,max},near,rx,tx,inbound,outbound,burst,rss,heap})=>
  ({spectators,duration,p95,p99,max,near,rx,tx,inbound,outbound,burst,rss,heap})));
