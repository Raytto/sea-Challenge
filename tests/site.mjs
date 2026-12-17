import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,rmdirSync,realpathSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {generate} from '../build.mjs';
import {localSite} from '../dev.mjs';
import {playable} from '../src/catalog.js';
import {Peer,api} from '../bench/peer.mjs';
import {rules} from '../server/rules.mjs';
import {coopRules} from '../server/coop-rules.mjs';

// Keep the two judges on the same development origin; no real user data.
test('A01/A15/A16/A17 · two boards share a code while classic and cooperation stay independent',async t=>{
  const parent=realpathSync(process.env.CWW_JOB_RUNTIME||tmpdir());
  const root=mkdtempSync(join(parent,'sea-local-'));
  let game;
  const users=[];
  t.after(async()=>{
    for(const u of users)u.close();
    await game?.close();
    assert.equal(dirname(realpathSync(root)),parent);
    for(const db of ['coop.sqlite','records.sqlite']){
      for(const suffix of ['','-wal','-shm','-journal'])rmSync(join(root,db+suffix),{force:true});
    }
    rmSync(join(root,'index.html'),{force:true});rmdirSync(root);
  });
  const start=async()=>{
    game=await localSite({staticRoot:root,directory:root});
    await new Promise(r=>game.server.listen(0,'127.0.0.1',r));
    return 'http://127.0.0.1:'+game.server.address().port;
  };
  writeFileSync(join(root,'index.html'),await generate(true));
  let origin=await start();
  const get=async path=>{
    const res=await fetch(origin+path,{signal:AbortSignal.timeout(3500)});
    assert.equal(res.status,200);return res.json();
  };
  const html=await (await fetch(origin+'/')).text();
  assert.match(html,/<title>克苏鲁冲浪模拟器<\/title>/);
  assert.ok(html.includes('id="crewGate"')&&html.includes('id="experience"'));
  assert.ok(html.includes('name="sc-simulation" content="'+rules+'"'));
  assert.ok(html.includes('name="sc-cooperation" content="'+coopRules+'"'));
  const health=await get('/coop/v1/health');
  assert.ok(health.accepting&&health.ok);assert.equal(health.rules,coopRules);
  assert.deepEqual(playable,['galleon','yacht','kayak','speed','panel','surf','swim']);
  for(const id of playable){
    assert.deepEqual((await get('/api/board?ship='+id)).rows,[]);
    assert.deepEqual((await get('/coop/v1/board?ship='+id+'&scope=all')).rows,[]);
  }
  const classic=version=>fetch(origin+'/api/start',{method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({ship:'panel',rules:version}),signal:AbortSignal.timeout(3500)});
  assert.equal((await classic(coopRules)).status,409);
  const a=new Peer(origin,coopRules,10,'panel'),b=new Peer(origin,coopRules,11,'surf');
  users.push(a,b);await a.open();b.profile.roomCode=a.status.roomCode.toLowerCase();await b.open();
  assert.equal(b.status.roomId,a.status.roomId);
  assert.notEqual(a.status.seatId,b.status.seatId);
  assert.equal(b.baseMessage.roster.length,2);
  assert.equal(a.baseMessage.self.id,'panel');assert.equal(b.baseMessage.self.id,'surf');
  const before=a.status;
  a.close();await a.open(true);
  assert.equal(a.status.seatId,before.seatId);assert.equal(a.status.roomId,before.roomId);
  assert.equal(a.status.connectionEpoch,before.connectionEpoch+1);
  game.drain();
  assert.equal((await api(origin,'health')).accepting,false);
  const denied=new Peer(origin,coopRules,12,'surf');
  users.push(denied);
  await assert.rejects(denied.open(),{code:'MAINTENANCE'});
  assert.equal((await classic(rules)).status,200);
  await a.leave();await b.leave();
  assert.equal(game.lobby.rooms.size,0);
  await game.close();
  origin=await start();
  assert.equal((await api(origin,'health')).accepting,true);
  assert.equal((await get('/api/health')).ok,true);
  for(const db of ['coop.sqlite','records.sqlite']){
    const file=new DatabaseSync(join(root,db),{readOnly:true});
    try{
      assert.equal(file.prepare('PRAGMA quick_check').get().quick_check,'ok');
      const result=file.prepare(db==='coop.sqlite'?'SELECT count(*) n FROM matches':'SELECT count(*) n FROM runs').get();
      assert.equal(result.n,db==='coop.sqlite'?0:1);
    }finally{file.close()}
  }
});
