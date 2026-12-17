import { rules } from '../server/rules.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGameServer } from '../server.mjs';

// Exercise the real HTTP listener, SQLite and the replay worker. Only the
// server's wall clock is virtual so a full voyage need not take minutes.
async function serve(t, options = {}) {
  let now = Date.now();
  const server = createGameServer({ database: ':memory:', clock: () => now, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  async function close() {
    if (server.listening) server.close();
    await server.closedDatabase;
  }
  t.after(close);
  async function request(path, status = 200, data, headers = {}) {
    const options = { headers };
    if (data !== undefined) {
      options.method = 'POST';
      options.headers = { 'Content-Type': 'application/json', ...headers };
      options.body = typeof data === 'string' ? data : JSON.stringify(data);
    }
    const response = await fetch(base + path, options);
    const result = await response.json();
    assert.equal(response.status, status, path + ' ' + (result.error ?? ''));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (status >= 400) assert.deepEqual(Object.keys(result), ['error']);
    return result;
  }
  const start = async (ship = 'speed') => request('/api/start', 200, { ship, rules });
  const board = async (ship = 'speed') => request('/api/board?ship=' + ship);
  const finish = async (score, status = 200) => request('/api/finish', status, score);
  return { base, request, start, board, finish, advance: ms => { now += ms; }, close };
}

function tempDatabase() {
  const dir = mkdtempSync(join(process.env.CWW_JOB_RUNTIME || tmpdir(), 'sea-records-'));
  const filename = join(dir, 'test.sqlite');
  return {
    filename,
    cleanup() {
      // The directory was exclusively created above. Refuse to remove it
      // if it contains any file other than this test database and its WAL.
      for (const suffix of ['', '-wal', '-shm']) rmSync(filename + suffix, { force: true });
      rmdirSync(dir);
    }
  };
}

async function runVoyage(ship, seed, commands = [[0, 0]]) {
  const { createSim, step } = await import('../src/sim.js');
  const state = createSim(ship, seed, 0);
  let next = 0;
  let mask = 0;
  while (!state.dead && state.tick < 108000) {
    if (next < commands.length && commands[next][0] === state.tick) {
      mask = commands[next++][1];
    }
    step(state, mask);
  }
  assert.ok(state.dead, 'challenge must terminate within replay budget');
  return { ticks: state.tick, inputs: commands.slice(0, next) };
}

test('routes protect records and issue independent secrets for all six classes', async t => {
  const { request, board, start } = await serve(t);
  assert.deepEqual(await request('/api/health'), { ok: true });
  const tickets = new Set();
  for (const ship of ['galleon', 'yacht', 'kayak', 'speed', 'panel', 'surf']) {
    assert.deepEqual(await board(ship), { ship, rows: [] });
    const { ticket, seed } = await start(ship);
    assert.ok(/^[\w-]{32}$/.test(ticket));
    assert.ok(Number.isSafeInteger(seed) && seed > 0 && seed < 2147483647);
    tickets.add(ticket);
  }
  assert.equal(tickets.size, 6);
  for (const ship of ['all', 'rib', 'sail', '__proto__', null, ' ', ['speed'], 'yacht;--']) {
    await request('/api/start', 400, { ship });
  }
  await request('/api/board?ship=all', 400);
  await request('/api/start', 405);
  await request('/api/board?ship=rib', 400);
  await request('/api/board?ship=sail', 400);
  await request('/api/board?ship=yacht', 405, {});
  await request('/api/erase', 404, {});
  await request('/../server.mjs', 404);
  await request('/data/records.sqlite', 404);
});

test('local web listener serves built assets only and never falls through to source files', async t => {
  const root = mkdtempSync(join(process.env.CWW_JOB_RUNTIME || tmpdir(), 'sea-static-'));
  const page = join(root, 'index.html');
  const privateFile = join(root, 'secret.sqlite');
  const probe = '<!doctype html><title>Sea Challenge</title>';
  try {
    writeFileSync(page, probe);
    writeFileSync(privateFile, 'must not be served');
    const { base, request } = await serve(t, { staticRoot: root });
    const index = await fetch(base + '/');
    assert.ok(index.headers.get('content-type').includes('text/html'));
    assert.equal(await index.text(), probe);
    const head = await fetch(base + '/index.html?rev=1', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    await request('/secret.sqlite', 404);
    await request('/server.mjs', 404);
    await request('/%2f..%2fserver.mjs', 404);
    await request('/%00.js', 404);
    await request('/%.html', 400);
  } finally {
    rmSync(page, { force: true });
    rmSync(privateFile, { force: true });
    rmdirSync(root);
  }
});

test('malformed payloads, cross-origin writes, ignored spoofed IP and retry cooldown', async t => {
  const { request, advance, base } = await serve(t);
  const path = '/api/start';
  const data = { rules, ship: 'speed' };
  await request(path, 403, data, { Origin: 'https://other.invalid' });
  await request(path, 415, data, { 'Content-Type': 'text/plain' });
  await request(path, 415, data, { 'Content-Encoding': 'gzip' });
  await request(path, 400, '{');
  await request(path, 400, []);
  await request(path, 413, 'x'.repeat(1025));
  await request('/api/finish', 413, 'x'.repeat(524289));
  for (let i = 0; i < 19; i++) {
    await request(path, 200, data, { Origin: base, 'X-Real-IP': '192.0.2.' + i });
  }
  await request(path, 429, data, { 'X-Real-IP': '192.0.2.250' });
  advance(3100);
  await request(path, 200, data);
});

test('reverse proxy mode validates canonical origin and separates clients', async t => {
  const origin = 'https://test.invalid';
  const { request } = await serve(t, { trustProxy: true, origin });
  const path = '/api/start';
  const data = { rules, ship: 'galleon' };
  await request(path, 403, data, { Origin: 'https://sub.test.invalid' });
  const proxy = { Origin: origin, 'X-Real-IP': '192.0.2.1' };
  for (let i = 0; i < 24; i++) await request(path, 200, data, proxy);
  await request(path, 429, data, proxy);
  await request(path, 200, data, { Origin: origin, 'X-Real-IP': '192.0.2.2' });
});

test('input order, clock, nickname, text size, replay bounds and expiry are enforced', async t => {
  const { start, finish, board, advance } = await serve(t);
  const { ticket } = await start();
  const score = { ticket, name: '船长', ticks: 5000, inputs: [[0, 0]] };
  await finish({ ...score, ticket: 'x' }, 400);
  await finish({ ...score, ticket: 'x'.repeat(32) }, 410);
  await finish(score, 422);
  for (const name of [' ', 'x'.repeat(13), '<script>', '\u202Eltr', '_***', '船\n长', 'a\u200Db', 12]) {
    await finish({ ...score, name }, 400);
  }
  for (const ticks of [0, 4.5, '5000', 108001]) await finish({ ...score, ticks }, 400);
  for (const inputs of [[], [[1, 0]], [[0, 0], [0, 1]], [[0, 40]], [[0.1, 0]], [[0, 0], [5000, 0]], [[0, 0, 1]], [[]], '']) {
    await finish({ ...score, inputs }, 400);
  }
  advance(7200001);
  await finish(score, 410);
  await start();
  await finish(score, 410);
  assert.deepEqual((await board()).rows, []);
});

test('replay validates exact death tick and concurrent duplicate submits only record once', async t => {
  const { start, finish, board, advance } = await serve(t);
  const { ticket, seed } = await start('speed');
  const commands = [[0, 1], [15, 9], [40, 5], [71, 16], [200, 0], [600, 2], [643, 1]];
  const voyage = await runVoyage('speed', seed, commands);
  const score = { ticket, name: '  船长·Ａ  ', ...voyage };
  await finish(score, 422);
  advance(1000 + Math.ceil(voyage.ticks * 1000 / 60));
  await finish({ ...score, ticks: voyage.ticks - 1 }, 422);
  await finish({ ...score, ticks: voyage.ticks + 1 }, 422);
  assert.deepEqual((await board()).rows, []);
  const [first, second] = await Promise.all([finish(score), finish(score)]);
  const row = { name: '船长·A', ticks: voyage.ticks };
  assert.deepEqual(first, { ship: 'speed', rank: 1, ...row, rows: [row] });
  assert.deepEqual(second, first);
  await finish({ ...score, name: '另一人' }, 409);
  assert.deepEqual((await board()).rows, [row]);
  assert.deepEqual((await board('yacht')).rows, []);
});

test('real replay in each class, top ten only, deterministic ordering and no overall table', async t => {
  const { start, finish, board, advance } = await serve(t);
  for (const ship of ['galleon', 'yacht', 'kayak', 'speed', 'panel', 'surf']) {
    const rows = [];
    const count = ship === 'kayak' ? 12 : 1;
    for (let i = 0; i < count; i++) {
      const { ticket, seed } = await start(ship);
      const score = { ticket, name: '船员' + i, ...await runVoyage(ship, seed) };
      advance(Math.ceil(score.ticks * 1000 / 60));
      const result = await finish(score);
      rows.push({ ticks: score.ticks, name: score.name });
      rows.sort((a, b) => b.ticks - a.ticks);
      assert.equal(result.rank, 1 + rows.findIndex(r => r.name === score.name));
      assert.deepEqual(result.rows, rows.slice(0, 10));
    }
    assert.deepEqual(await board(ship), { ship, rows: rows.slice(0, 10) });
  }
});

test('concurrent different voyages remain bounded and busy responses can be safely retried', async t => {
  const { start, finish, base, board, advance } = await serve(t);
  const crews = await Promise.all(Array.from({ length: 10 }, () => start('speed')));
  const scores = await Promise.all(crews.map(async ({ ticket, seed }, i) => ({
    ticket, name: '海员' + i, ...await runVoyage('speed', seed)
  })));
  advance(Math.ceil(Math.max(...scores.map(s => s.ticks)) * 1000 / 60));
  const wave = scores.map(async score => {
    const response = await fetch(base + '/api/finish', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(score)
    });
    const result = await response.json();
    if (response.status === 503) {
      assert.equal(response.headers.get('retry-after'), '3');
      return score;
    }
    assert.equal(response.status, 200);
    assert.equal(result.name, score.name);
  });
  assert.equal((await board('speed')).ship, 'speed');
  const busy = (await Promise.all(wave)).filter(Boolean);
  for (const score of busy) await finish(score);
  const rows = (await board('speed')).rows;
  assert.equal(new Set(rows.map(r => r.name)).size, 10);
  assert.deepEqual(rows.map(r => r.ticks), scores.map(s => s.ticks).sort((a, b) => b - a));
});

test('on-disk ticket and saved score survive separate restarts without duplication', async t => {
  const temp = tempDatabase();
  let now = Date.now();
  const open = () => serve(t, { database: temp.filename, clock: () => now });
  let service;
  try {
    service = await open();
    const { ticket, seed } = await service.start('galleon');
    await service.close();
    const score = { ticket, name: '海风', ...await runVoyage('galleon', seed) };
    now += Math.ceil(score.ticks * 1000 / 60);
    service = await open();
    const result = await service.finish(score);
    await service.close();
    now += 7200001;
    service = await open();
    await service.start('galleon');
    assert.deepEqual(await service.finish(score), result);
    assert.deepEqual((await service.board('galleon')).rows, [{ name: '海风', ticks: score.ticks }]);
  } finally {
    await service?.close();
    temp.cleanup();
  }
});

test('a three-masted voyage accepts all three sail binds and replays a unique finish', async t => {
  const { start, finish, board, advance } = await serve(t);
  const { ticket, seed } = await start('galleon');
  const voyage = await runVoyage('galleon', seed, [
    [0, 1], [87, 64], [88, 0], [126, 128], [127, 8], [188, 32], [189, 1], [250, 224], [251, 0]
  ]);
  const score = { ticket, name: '三桅测试', ...voyage };
  advance(1000 + Math.ceil(1000 * score.ticks / 60));
  await finish({ ...score, inputs: [[0, 256]] }, 400);
  await finish({ ...score, ticks: score.ticks + 1 }, 422);
  assert.deepEqual((await board('galleon')).rows, []);
  assert.equal((await finish(score)).ship, 'galleon');
  assert.equal((await finish(score)).rank, 1);
  assert.deepEqual((await board('galleon')).rows, [{ name: score.name, ticks: score.ticks }]);
  const other = await start('yacht');
  advance(120000);
  await finish({ ...score, ticket: other.ticket, inputs: [[0, 32]] }, 400);
  assert.deepEqual((await board('yacht')).rows, []);
});

test('old or missing physics versions fail before a ranked run is issued', async t => {
  const { request, start } = await serve(t);
  for (const value of [undefined, 'prior-release']) {
    const result=await request('/api/start', 409, { ship:'galleon', rules:value });
    assert.match(result.error, /刷新/);
  }
  assert.ok((await start('galleon')).ticket);
});
