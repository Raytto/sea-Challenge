// Development only. Production has two independent units behind Nginx.
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {mkdirSync} from 'node:fs';
import {createGameServer} from './server.mjs';
import {createCoopServer} from './coop-server.mjs';

export async function localSite({staticRoot=resolve('dist'),directory=resolve('data'),testing}={}){
  mkdirSync(directory,{recursive:true,mode:0o700});
  const file=resolve(directory,'records.sqlite');
  const classic=createGameServer({database:file,staticRoot});
  const finish=()=>{classic.close();return classic.closedDatabase};
  let app;
  try{
    app=await createCoopServer({distributed:testing?.distributed!==false,database:resolve(directory,'coop.sqlite'),classic:file,testing});
    const [request]=app.server.listeners('request');
    app.server.removeListener('request',request);
    app.server.on('request',(req,res)=>req.url.startsWith('/coop/v1/')?request(req,res):classic.emit('request',req,res));
    let closing;
    return {...app,close:()=>closing??=app.close().finally(finish)};
  }catch(e){
    await finish();throw e;
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=dirname(fileURLToPath(import.meta.url));
  const app=await localSite({directory:resolve(root,'data'),staticRoot:resolve(root,'dist')});
  app.server.listen(Number(process.env.PORT||18743),'127.0.0.1',()=>
    console.log('克苏鲁冲浪模拟器  http://127.0.0.1:'+app.server.address().port+'/'));
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>app.close());
}
