import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, rmdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openCoopStore } from '../server/coop-store.mjs';

function player(seatId, ship = 'yacht') {
  return { seatId, ship, displayName: '同名', avatarId: 1 + seatId % 3, avatarSetVersion: 1,
    resultToken: randomBytes(24).toString('base64url') };
}
const member = (matchId, entry) => ({ matchId, resultToken: entry.resultToken });
const death = (seatId, tick) => ({ seatId, status: 'SUNK', reason: '触腕', survivalTicks: tick,
  waves: 5, largest: 16.1, perfect: 1, wasAssisted: true });
const voyage = (matchId, entries) => ({ matchId, roomId: 'room-' + matchId, seed: 124, entries });

function files(t) {
  const dir = mkdtempSync(join(process.env.CWW_JOB_RUNTIME || tmpdir(), 'sea-coop-'));
  const paths = { filename: join(dir, 'coop.sqlite'), classicFilename: join(dir, 'classic.sqlite') };
  t.after(() => {
    for (const file of Object.values(paths)) {
      for (const suffix of ['', '-shm', '-wal']) rmSync(file + suffix, { force: true });
    }
    rmdirSync(dir);
  });
  return paths;
}

function createClassic(filename) {
  const db = new DatabaseSync(filename);
  try {
    db.exec('CREATE TABLE runs(id INTEGER PRIMARY KEY, ship TEXT, name TEXT, ticks INTEGER, finished INTEGER)');
    const insert = db.prepare('INSERT INTO runs(ship,name,ticks,finished) VALUES(?,?,?,?)');
    for (let i = 0; i < 12; i++) insert.run('yacht', '浪' + i, 280 - i, 500);
    insert.run('yacht', '甲', 123, 999);
    insert.run('yacht', '乙', 123, 1000);
    insert.run('yacht', '丙', 123, 1001);
    insert.run('yacht', '未完成', null, null);
    insert.run('speed', '同名', 600, 1000);
    insert.run('speed', '同名', 600, 1000);
    insert.run('speed', '后来', 600, 1001);
  } finally { db.close(); }
}

test('A10/A11 combined history counts below top ten, orders timestamp ties, requires opt-in and isolates hulls', async t => {
  const paths = files(t);
  createClassic(paths.classicFilename);
  const untouched = readFileSync(paths.classicFilename);
  const store = await openCoopStore({ ...paths, rules: 'R1', clock: () => 1000 });
  try {
    const a = player(1), b = player(2), c = player(4, 'speed'), d = player(5);
    const data = voyage('m1', [a, b, c, d]);
    await store.begin(data);
    await store.begin(data);
    await assert.rejects(store.begin({ ...data, seed: 1 }), { code: 'REQUEST_CONFLICT' });
    const auth = member('m1', a);
    const board = scope => store.board({ ...auth, ship: 'yacht', scope });
    await assert.rejects(store.publish({ ...auth, requestId: 'before' }), { code: 'RESULT_PENDING' });
    const batch = { matchId: 'm1', tick: 123, results: [death(1, 123), death(2, 123)] };
    await store.seal(batch);
    await store.seal(batch);
    await assert.rejects(store.seal({ ...batch, tick: 124, results: [death(1, 124)] }), { code: 'REQUEST_CONFLICT' });
    const early = await store.result(auth);
    assert.equal(early.phase, 'RUNNING');
    assert.deepEqual(early.rows.map(row => row.rank), [1, 1, 3, 3]);
    assert.equal(early.result.largest, 16.1);
    assert.equal(early.result.wasAssisted, true);
    assert.equal(early.published, false);
    assert.equal((await board('rules')).rows.length, 0);
    const preview = await board('all');
    assert.equal(preview.me.rank, 15);
    assert.equal(preview.me.estimated, true);
    assert.equal(preview.rows.length, 10);
    assert.ok(preview.rows.every(row => row.source === 'classic' && row.avatarId === 0 && !row.me));
    assert.ok(!JSON.stringify(preview).includes(a.resultToken));
    const first = await store.publish({ ...member('m1', b), requestId: 'b' });
    assert.equal(first.board.me.rank, 15);
    const second = await store.publish({ ...auth, requestId: 'a' });
    assert.equal(second.board.me.rank, 16);
    assert.equal(second.board.me.estimated, false);
    assert.equal((await board('rules')).me.rank, 2);
    const repeated = await Promise.all(['a', 'new'].map(requestId => store.publish({ ...auth, requestId })));
    assert.ok(repeated.every(r => r.receipt === second.receipt));
    assert.equal((await board('rules')).rows.length, 2);
    await assert.rejects(store.publish({ ...auth, requestId: 'b' }), { code: 'REQUEST_CONFLICT' });
    await assert.rejects(store.board({ ...auth, ship: 'speed' }), { code: 'INVALID_REQUEST' });
    await assert.rejects(store.result(member('m1', player(1))), { code: 'RESULT_NOT_FOUND' });
    await assert.rejects(store.board({ ship: '__proto__' }), { code: 'INVALID_REQUEST' });
    await store.seal({ matchId: 'm1', tick: 600, results: [
      death(4, 600), { seatId: 5, status: 'LEFT', survivalTicks: null, reason: '主动退出' }
    ] });
    const finished = await store.result(auth);
    assert.equal(finished.phase, 'CLOSED');
    assert.deepEqual(finished.rows.map(row => row.rank), [1, 2, 2, null]);
    assert.equal(finished.rows[3].survivalTicks, null);
    await assert.rejects(store.publish({ ...member('m1', d), requestId: 'd' }), { code: 'RESULT_INVALID' });
    const speed = await store.publish({ ...member('m1', c), requestId: 'c' });
    assert.deepEqual(speed.board.rows.map(row => row.source), ['classic', 'classic', 'coop', 'classic']);
    assert.deepEqual(speed.board.rows.map(row => row.me), [false, false, true, false]);
    assert.deepEqual(speed.board.rows.map(row => row.avatarId), [0, 0, c.avatarId, 0]);
    assert.deepEqual(readFileSync(paths.classicFilename), untouched);
  } finally { await store.close(); }
});

test('A15 interrupted room preserves sealed receipts, invalidates unfinished seats and survives rules upgrades', async t => {
  const paths = files(t);
  const options = { ...paths, rules: 'old' };
  const a = player(1), b = player(2);
  const who = member('m2', a);
  const send = { ...who, requestId: 'lost' };
  const first = await openCoopStore(options);
  try {
    await first.begin(voyage('m2', [a, b]));
    await first.seal({ matchId: 'm2', tick: 400, results: [death(1, 400)] });
    await first.review({ matchId: 'm2', tick: 400, events: [[1, 1, -1], [4, 1, 0]] });
    await first.publish(send); // Deliberately ignore the reply before restart.
  } finally { await first.close(); }
  const second = await openCoopStore({ ...options, rules: 'new' });
  try {
    const check = await second.result(who);
    assert.equal(check.published, true);
    assert.equal(check.phase, 'ABORTED');
    assert.equal(check.result.survivalTicks, 400);
    assert.equal(check.result.saved, true);
    assert.equal(check.rows[0].rank, 1);
    assert.equal(check.rows[1].rank, null);
    assert.equal(check.rows[1].status, 'ABORTED');
    const other = member('m2', b);
    await assert.rejects(second.publish({ ...other, requestId: 'invalid' }), { code: 'RESULT_INVALID' });
    const retry = await second.publish(send);
    assert.ok(retry.receipt === check.receipt);
    assert.equal(retry.board, null);
    await assert.rejects(second.board({ ship: 'yacht' }), { code: 'BOARD_UNAVAILABLE' });
    assert.equal((await second.board({ ship: 'yacht', scope: 'rules' })).rows.length, 0);
    assert.equal((await second.board({ ...who, ship: 'yacht', scope: 'rules' })).rows.length, 1);
    createClassic(paths.classicFilename);
    const recovered = await second.publish(send);
    assert.equal(recovered.board.me.rank, 1);
    assert.equal(recovered.board.rows.filter(row => row.source === 'coop').length, 1);
  } finally { await second.close(); }
  const file = readFileSync(paths.filename);
  assert.ok(!file.includes(a.resultToken) && !file.includes(b.resultToken));
});

test('A15 one transaction seals all 30, rejecting inconsistent batches without partial writes', async () => {
  const store = await openCoopStore({ filename: ':memory:', rules: 'R1' });
  try {
    const fleet = Array.from({ length: 30 }, (_, i) => player(i + 1));
    await store.begin(voyage('m3', fleet));
    const data = { matchId: 'm3', tick: 333, results: fleet.map(item => death(item.seatId, 333)) };
    const broken = structuredClone(data);
    broken.results[29].survivalTicks = 334;
    await assert.rejects(store.seal(broken), { code: 'INVALID_REQUEST' });
    assert.equal((await store.result(member('m3', fleet[0]))).result, null);
    await store.seal(data);
    const all = await Promise.all(fleet.map(item => store.result(member('m3', item))));
    assert.ok(all.every(item => item.phase === 'CLOSED' && item.rows.length === 30 && item.rows.every(r => r.rank === 1)));
    assert.equal((await store.board({ ship: 'yacht', scope: 'rules' })).rows.length, 0);
  } finally { await store.close(); }
});

test('A11 refuses to use a classic leaderboard file as the writable coop store', async t => {
  const { classicFilename } = files(t);
  createClassic(classicFilename);
  const original = readFileSync(classicFilename);
  await assert.rejects(openCoopStore({ filename: classicFilename, rules: 'R1' }), { code: 'STORE_UNAVAILABLE' });
  assert.deepEqual(readFileSync(classicFilename), original);
});
