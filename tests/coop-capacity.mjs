import test from 'node:test';
import assert from 'node:assert/strict';
import {run} from '../bench/capacity.mjs';

test('capacity / a released solo room generates no steps for a vessel and no state traffic',()=>{
  const one=run(1,1,120);
  assert.equal(one.handedOff,1);
  assert.equal(one.serverShips,0);
  assert.equal(one.messagesPerSecond,0);
  assert.equal(one.netMbps,0);
  const two=run(1,2,120);
  assert.equal(two.handedOff,0);
  assert.equal(two.serverShips,2);
  assert.equal(two.survivors,2);
  assert.ok(two.messagesPerSecond>0&&two.netMbps>0);
});
