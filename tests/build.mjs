import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {generate} from '../build.mjs';
import {time} from '../src/navigation.js';
import {validateName} from '../src/leader.js';

test('Standalone HTML is bounded, offline and contains no QA bridge',async()=>{
  const html=await generate();
  assert.ok(Buffer.byteLength(html)<5*1024*1024);
  assert.doesNotMatch(html,/id="crewGate"|id="sailorMenu"|\/coop\/v1\/|profile\/forget/);
  assert.ok(html.indexOf('id="experience"')<html.indexOf('id="challenge"'));
  assert.equal((html.match(/data:image\/webp;base64,/g)||[]).length,2);
  assert.doesNotMatch(html,/window\.testSea|localStorage|sessionStorage|indexedDB|\/api\/|\bfetch\(|<script\s+src|<iframe\b|<a\s+href/);
  assert.doesNotMatch(html,/<(?:img|audio|video)[^>]+src="(?!data:)/);
  assert.equal(html.match(/<script>/g)?.length,1);
  assert.equal(html.match(/<\/script>/g)?.length,1);
});
test('Hosted bundle uses the same simulation as the verifier',async()=>{
  const html=await generate(true);
  const fingerprint=['sim','galleon','encounters','catalog'].map(name=>{
    const src=readFileSync(new URL('../src/'+name+'.js',import.meta.url));
    return createHash('sha256').update(src).digest('hex').slice(0,16);
  }).join('-');
  assert.ok(html.includes('<meta name="sc-simulation" content="'+fingerprint+'">'));
  assert.match(html,/\/api\//);
  const modes=html.slice(html.indexOf('<div class="choices" id="modes"')).split('</div>')[0];
  assert.deepEqual([...modes.matchAll(/<strong>([^<]+)<\/strong>/g)].map(m=>m[1]),['体验模式','经典模式','多人挑战']);
  for(const id of ['sailorMenu','selfPlate','crewGate'])assert.equal(html.split('id="'+id+'"').length,2);
  assert.doesNotMatch(html,/房间码|复制房间|roomCode|crewCode|下一步 · 选择头像|加入合作挑战/);
  assert.doesNotMatch(html,/window\.testSea|localStorage|serviceWorker\.register/);
});
test('The splash is available before any large image or script on slow links',async()=>{
  const html=await generate(true);
  const first=html.indexOf('<img id="cover"');
  const sky=html.indexOf('<img id="anvil"');
  const bundle=html.indexOf('<script>');
  assert.ok(first>0&&first<sky&&sky<bundle);
  const early=html.slice(0,first);
  assert.match(early,/<h1>克苏鲁冲浪模拟器<\/h1>/);
  assert.equal((html.match(/<h1>克苏鲁冲浪模拟器<\/h1>/g)||[]).length,2);
  assert.match(early,/<title>克苏鲁冲浪模拟器<\/title>/);
  assert.doesNotMatch(html,/深海挑战|SEA CHALLENGE/i);
  assert.match(early,/id="loadBar"/);
  assert.match(early,/id="percent"/);
  assert.match(early,/V1\.4/);
  assert.match(early,/cover by GPT<br>design by PP/);
  assert.match(early,/载入风暴画面/);
  assert.match(early,/载入航行系统/);
  assert.ok(gzipSync(early).length<14*1024);
  const core=await generate(true,false,false);
  const coreSize=gzipSync(core).length;
  // Give the three separate trial modes a shared 22 KiB in addition to
  // the existing core budget. Never expand the critical first response.
  assert.ok(coreSize<460*1024);
  assert.ok(gzipSync(html).length-coreSize<22*1024);
  assert.equal(html.match(/data-demo="/g)?.length,3);
  assert.ok(!core.includes('id="betaModes"'));
  assert.equal((html.match(/data:image\/avif;base64,/g)||[]).length,2);
  assert.equal((html.match(/<script>/g)||[]).length,1);
});
test('Every button, SVG, label and overlay has an unambiguous ID',()=>{
  const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8');
  const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(ids,[...new Set(ids)]);
  for(const item of html.matchAll(/\s(?:data-icon|for|aria-labelledby)="([^"]+)"/g))assert.ok(ids.includes(item[1]),item[1]);
  assert.match(html,/<button [^>]*id="retry"/);
});
test('Elapsed time is truncated to centiseconds and rolls across minutes',()=>{
  assert.equal(time(0),'00:00.00');assert.equal(time(59),'00:00.98');
  assert.equal(time(3599),'00:59.98');assert.equal(time(3600),'01:00.00');
  assert.equal(time(9156),'02:32.60');
  assert.equal(time(216000),'01:00:00.00');
});
test('Nickname validation keeps Chinese names and rejects invalid forms',()=>{
  assert.equal(validateName('  破浪   者·０１ '),'破浪 者·01');
  for(const value of ['','<x>','🌊','-开头','a'.repeat(13),'潜\u200b艇'])assert.throws(()=>validateName(value));
});
