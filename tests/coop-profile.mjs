import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,rmdirSync,realpathSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createCoopServer} from '../coop-server.mjs';

const origin='https://sea.test';
const sailor={displayName:'潮声',avatarId:3,avatarSetVersion:1};
async function host(t,database=':memory:'){
  let clock=0;
  const app=await createCoopServer({database,origin,automatic:false,now:()=>clock});
  t.after(()=>app.close());
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+app.server.address().port+'/coop/v1/profile';
  async function request(cookie='',body,path='',source=origin,status=200){
    const r=await fetch(url+path,{method:body?'POST':'GET',body:JSON.stringify(body),
      headers:{'content-type':'application/json',cookie,...(source?{origin:source}:{})}});
    assert.equal(r.status,status);
    assert.equal(r.headers.get('cache-control'),'no-store');
    const data=await r.json(),header=r.headers.get('set-cookie');
    if(status===200)assert.deepEqual(Object.keys(data),['profile']);
    if(!body||status!==200)assert.equal(header,null);
    return {value:data.profile,header,cookie:header?.split(';')[0]};
  }
  return {request,app,age:ms=>{clock+=ms}};
}

test('The same browser resumes after a service restart, edits in place and can forget without sharing identities',async t=>{
  const root=realpathSync(process.env.CWW_JOB_RUNTIME||tmpdir());
  const dir=mkdtempSync(join(root,'sc-sailor-'));
  const file=join(dir,'local.sqlite');
  const a=await host(t,file);
  assert.equal((await a.request()).value,null);
  const first=await a.request('',{...sailor,displayName:'　潮声  '});
  assert.deepEqual(first.value,sailor);
  assert.match(first.header,/^__Host-sea-sailor=[\w-]{32}; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Strict; Secure$/);
  const other=await a.request('',sailor);
  assert.notEqual(first.cookie,other.cookie);
  assert.equal((await a.request('sea-sailor='+first.cookie.split('=')[1])).value,null);
  assert.equal(a.app.lobby.window,null);
  await a.app.close();
  const b=await host(t,file);
  t.after(()=>{
    assert.equal(dirname(realpathSync(dir)),root);
    for(const suffix of ['','-wal','-shm','-journal'])rmSync(file+suffix,{force:true});
    rmdirSync(dir);
  });
  assert.deepEqual((await b.request(first.cookie)).value,sailor);
  const edited={...sailor,displayName:'小海豚',avatarId:2};
  assert.deepEqual((await b.request(first.cookie,edited)).value,edited);
  assert.deepEqual((await b.request(first.cookie,edited)).value,edited);
  assert.deepEqual((await b.request(first.cookie)).value,edited);
  assert.deepEqual((await b.request(other.cookie)).value,sailor);
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const data=db.prepare('SELECT browser_hash FROM sailors').all();
    assert.equal(data.length,2);
    for(const r of data)assert.match(r.browser_hash,/^[a-f0-9]{64}$/);
  }finally{db.close()}
  const forgotten=await b.request(first.cookie,{},'/forget');
  assert.match(forgotten.header,/Max-Age=0;/);
  assert.equal((await b.request(first.cookie)).value,null);
  assert.deepEqual((await b.request(other.cookie)).value,sailor);
  b.age(180*86400000+100);
  assert.equal((await b.request(other.cookie)).value,null);
});

test('Only valid local browser changes can save a name, never a score or a seat',async t=>{
  const {request,app}=await host(t);
  const {cookie}=await request('',sailor);
  for(const fields of [{avatarId:4},{avatarSetVersion:2},{displayName:'<button>'},{displayName:' '},
    {displayName:'十'.repeat(13)},{ship:'swim'},{browser_hash:'123'},{ticks:42}]){
    await request(cookie,{...sailor,...fields},'',origin,400);
  }
  await request(cookie,{},'/forget','https://another.test',403);
  await request(cookie,sailor,'','',403);
  await request(cookie,undefined,'?id=12',origin,400);
  assert.deepEqual((await request(cookie)).value,sailor);
  assert.equal(app.lobby.sessions.size,0);
  assert.equal(app.lobby.rooms.size,0);
});
