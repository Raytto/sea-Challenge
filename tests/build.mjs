import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {generate} from '../build.mjs';
import {time} from '../src/navigation.js';
import {validateName} from '../src/leader.js';

test('Standalone HTML is bounded, offline and contains no QA bridge',async()=>{
  const html=await generate();
  assert.ok(Buffer.byteLength(html)<5*1024*1024);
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
  assert.doesNotMatch(html,/window\.testSea|localStorage|serviceWorker\.register/);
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
});
test('Nickname validation keeps Chinese names and rejects invalid forms',()=>{
  assert.equal(validateName('  破浪   者·０１ '),'破浪 者·01');
  for(const value of ['','<x>','🌊','-开头','a'.repeat(13),'潜\u200b艇'])assert.throws(()=>validateName(value));
});
