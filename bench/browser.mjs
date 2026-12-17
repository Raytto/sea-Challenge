// Run the signed WebView2 acceptance host(s) against an isolated, combined
// HTTP + WebSocket site. Never open a public port or touch a deployed store.
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {generate} from '../build.mjs';
import {localSite} from '../dev.mjs';
import {Peer,api} from './peer.mjs';
import {playable} from '../src/catalog.js';
const [name,bots='0',duration='60000',w='1280',h='720',...files]=process.argv.slice(2);
if(!name||!/^[\w-]+$/.test(name)||!files.length||!process.env.CWW_JOB_RUNTIME)throw Error('usage: name bots duration width height scripts...');
const rt=process.env.CWW_JOB_RUNTIME,root=resolve(rt,name+'-site');
mkdirSync(root,{recursive:true});
writeFileSync(resolve(root,'index.html'),await generate(true,!process.argv.includes('production.txt')));
const app=await localSite({staticRoot:root,directory:root,testing:{waitMs:Number(duration)}});
await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+app.server.address().port;
const {rules}=await api(base,'health');
const clients=[];
let interval;
try{
  for(let i=0;i<Number(bots);i++)clients.push(await new Peer(base,rules,100+i,playable[i%playable.length]).open());
  let b=0;
  interval=setInterval(()=>{
    ++b;
    for(const peer of clients)if((peer.id+b)%2)peer.send((b%21<15?1:0)|(peer.id%3===1?b%20<6?4:8:0));
  },160);
  const streams=files.filter(f=>f!=='production.txt').map((script,index)=>new Promise((done,reject)=>{
    const proc=spawn(resolve(rt,'viewer','stage.exe'),[base+'/',script,w,h,'profile-'+name+'-'+index],{cwd:rt,windowsHide:true,stdio:['ignore','pipe','pipe']});
    for(const f of [proc.stdout,proc.stderr])f.on('data',bytes=>process.stdout.write('VIEW '+index+' '+bytes.toString()));
    proc.on('error',reject);proc.on('exit',code=>done(code));
  }));
  const results=await Promise.all(streams);
  await app.lobby.drain();
  console.log('Exit',results,'frames',app.metrics().outFrames,'rooms',app.lobby.rooms.size,'dbErrors',app.lobby.storageErrors);
  process.exitCode=results.some(n=>n!==0)?1:0;
}finally{
  clearInterval(interval);
  for(const bot of clients)bot.close();
  await app.close();

}
