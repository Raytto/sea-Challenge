import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Peer, api, nonce } from '../bench/peer.mjs';
import { createCoopServer } from '../coop-server.mjs';
import { openCoopStore } from '../server/coop-store.mjs';
import { SoloVerifier } from '../server/coop-solo.mjs';
import { createWorld, spawn, stepWorld } from '../src/coop-physics.js';
import { LocalPilot } from '../src/coop-local.js';
import { playable } from '../src/catalog.js';

async function until(done) {
  const start = performance.now();
  while (!done()) {
    if (performance.now() - start > 5000) throw new Error('Timed out waiting for ' + done);
    await delay(5);
  }
}

// The browser's side of the contract. No shared mutable state with the worker.
function sail({ world, self }) {
  const w = createWorld(world.seed);
  const ship = spawn(w, self.seatId, self.id);
  const inputs = [];
  const masks = new Map();
  let waves = 0, largest = 0, perfect = 0, held = -1;
  while (!ship.dead && w.tick < 216000) {
    const mask = w.tick < 25 ? 1 : w.tick < 65 ? 9 : w.tick < 100 ? 1 : 0;
    if (held !== mask) {
      inputs.push([w.tick, mask]);
      masks.set(self.seatId, mask);
      held = mask;
    }
    stepWorld(w, [ship], masks);
    if (ship.event?.tick === w.tick) {
      waves++;
      largest = Math.max(largest, ship.event.height);
      if (ship.event.quality === 'perfect') perfect++;
    }
  }
  assert.ok(ship.dead && w.tick > 100);
  return { trajectory: { ticks: w.tick, inputs }, waves, largest, perfect, reason: ship.reason };
}

async function fixture(t, waitMs = 1000, database = ':memory:') {
  let now = 0;
  const app = await createCoopServer({ database, automatic: false, testing: { waitMs }, now: () => now });
  t.after(() => app.close());
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + app.server.address().port;
  const { rules } = await api(base, 'health');
  const open = (id, ship = 'speed') => new Peer(base, rules, id, ship).open();
  function advance(ms) {
    const target = now + ms;
    do {
      now = Math.min(now + 100, target);
      for (const s of app.lobby.sessions) if (s.connected) app.lobby.confirm(s, s.connectionEpoch, now);
      app.pump(now);
    } while (now < target && app.lobby.rooms.size);
    now = target;
    app.pump(now);
  }
  return { app, base, open, advance, sweep: () => app.sweep(now) };
}

test('default single trial has no physical steps, and switching 1 → 2 → 1 rebases in the original minute', async t => {
  const { app, open, advance } = await fixture(t, 60000);
  const a = await open(1, 'surf');
  const room = app.lobby.waiting;
  const first = a.status;
  assert.equal(first.localTrial, true);
  assert.equal(first.startInMs, 60000);
  assert.equal(a.baseMessage.self.id, 'surf');
  assert.equal(room.seats.get(1).sim, null);
  advance(59000);
  assert.equal(room.world.tick, 3540);
  assert.equal(a.stats.batches, 0);
  assert.equal(app.metrics().net.checks, 0);
  assert.equal(app.net.frames.has(room), false);
  a.send(1);
  await until(() => a.problem === 'NOT_DRIVING');
  const b = await open(2, 'yacht');
  await until(() => a.status.localTrial === false);
  assert.equal(a.status.roomCode, first.roomCode);
  assert.equal(a.status.startInMs, 1000);
  assert.equal(a.status.total, 2);
  assert.ok(a.status.lifeId > first.lifeId && a.status.phaseEpoch > first.phaseEpoch);
  assert.equal(a.baseMessage.world.tick, 3540);
  assert.equal(b.baseMessage.world.seed, a.baseMessage.world.seed);
  assert.equal(b.baseMessage.roster.length, 2);
  assert.equal(room.seats.get(1).sim.tick, 3540);
  a.send(1);
  await until(() => room.seats.get(1).lastReceivedSeq);
  advance(100);
  assert.equal(room.seats.get(1).mask, 1);
  assert.equal(app.metrics().net.checks, 6);
  const together = a.status;
  await b.leave();
  await until(() => a.status.localTrial);
  assert.equal(a.status.startInMs, 900);
  assert.equal(a.status.roomCode, together.roomCode);
  assert.ok(a.status.phaseEpoch > together.phaseEpoch);
  assert.equal(room.seats.get(1).sim, null);
  assert.equal(app.net.frames.has(room), false);
  advance(900);
  await until(() => a.status.localSolo && a.ws.readyState === 3);
  assert.equal(a.status.localTrial, false);
  assert.equal(a.status.total, 1);
  assert.equal(a.baseMessage.world.tick, 0);
  assert.equal(a.baseMessage.roster.length, 1);
  assert.equal(a.baseMessage.self.seatId, 1);
  await app.lobby.drain();
  assert.equal(app.lobby.sessions.size, 0);
  assert.equal(app.metrics().rooms, 0);
  assert.equal(app.metrics().sessions, 0);
  assert.equal(app.metrics().soloPending, 1);
  assert.equal(app.metrics().soloReplays, 0);
});

test('a shared launch stays authoritative with one remaining pilot and refuses local scores', async t => {
  const { app, open, advance } = await fixture(t);
  const a = await open(3), b = await open(4);
  advance(1000);
  await until(() => a.status.state === 'RUNNING' && b.status.state === 'RUNNING');
  assert.equal(a.status.localSolo, false);
  await a.leave();
  const room = app.lobby.rooms.get(b.status.roomId);
  assert.equal(room.total, 2);
  assert.equal(room.alive, 1);
  advance(100);
  assert.equal(room.world.tick, 6);
  await assert.rejects(b.call('matches/' + b.status.matchId + '/finish', { ticks: 6, inputs: [[0, 0]] }),
    { code: 'RESULT_NOT_FOUND' });
  assert.equal(b.ws.readyState, 1);
  assert.equal(app.metrics().soloPending, 0);
  await b.leave();
});

test('local pilot retains input edges, limits apply only to finish, and the worker accepts the real client proof', async t => {
  const { app, open, advance } = await fixture(t);
  const a = await open(9, 'panel');
  advance(1000);
  await until(() => a.status.localSolo && a.ws.readyState === 3);
  const path = 'matches/' + a.status.matchId;
  const changes = Array.from({ length: 65536 }, (_, i) => [i, i % 2]);
  assert.ok(JSON.stringify(changes).length > 128 * 1024);
  await assert.rejects(a.call(path + '/finish', { ticks: 65536, inputs: changes }), { code: 'SOLO_TOO_EARLY' });
  changes.push([65536, 0]);
  await assert.rejects(a.call(path + '/finish', { ticks: 65537, inputs: changes }), { code: 'SOLO_INVALID' });
  await assert.rejects(a.call(path + '/finish', { ticks: 216001, inputs: [[0, 0]] }), { code: 'SOLO_INVALID' });
  await assert.rejects(a.call(path + '/publish', { requestId: 'a'.repeat(3000) }), { status: 413 });
  assert.equal(app.metrics().soloReplays, 0);
  const pilot = new LocalPilot(a.baseMessage, 0);
  let time = 0;
  while (!pilot.s.dead && pilot.tick < 216000) {
    time += 16;
    if (pilot.tick % 47 === 0) pilot.control(16);
    pilot.control(pilot.tick % 157 > 140 ? 9 : 1);
    pilot.update(time, .016);
    pilot.render(() => {});
    pilot.drain();
  }
  const proof = pilot.proof();
  assert.ok(proof);
  advance(time);
  const saved = await a.call(path + '/finish', proof);
  assert.equal(saved.result.survivalTicks, pilot.tick);
  assert.equal(saved.result.reason, pilot.s.reason);
  assert.equal(saved.result.ship, 'panel');
  assert.equal(app.metrics().soloReplays, 1);
  assert.doesNotMatch(JSON.stringify(saved), /auth_hash|soloAuth|tokenHash|submission/);
});

test('real one-packet voyage, lost launch retry, bounded validation, exact receipt and voluntary publication', async t => {
  const { app, base, open, advance } = await fixture(t);
  const a = await open(5);
  advance(1000);
  await until(() => a.status.localSolo && a.ws.readyState === 3);
  const start = a.baseMessage;
  const ref = 'matches/' + a.status.matchId;
  const finish = body => a.call(ref + '/finish', body);
  const { trajectory, waves, largest, perfect, reason } = sail(start);
  const { ticks, inputs } = trajectory;
  const current = await a.call(ref + '/result');
  assert.equal(current.result, null);
  assert.equal(current.pending, false);
  assert.equal(current.localSolo, true);
  await assert.rejects(finish(trajectory), { code: 'SOLO_TOO_EARLY' });
  await assert.rejects(api(base, ref + '/finish', trajectory, nonce(), a.resultToken), { code: 'RESULT_NOT_FOUND' });
  await assert.rejects(api(base, ref + '/finish', trajectory, null, a.resultToken), { code: 'SESSION_REQUIRED' });
  await assert.rejects(finish({ ...trajectory, score: 900 }), { status: 400 });
  await assert.rejects(finish({ ticks: 10, inputs: 'x'.repeat(1024 * 1024) }), { status: 413 });
  for (const broken of [[], [[0, 32]], [[1, 0]], [[0, 0], [1, 0]], [[0, 0], [0, 1]], [[0, 0], [ticks, 1]]]) {
    await assert.rejects(finish({ ticks, inputs: broken }), { code: 'SOLO_INVALID' });
  }
  assert.equal(app.metrics().soloReplays, 0);
  advance(29900);
  await a.open(true);
  await until(() => a.ws.readyState === 3);
  assert.equal(a.status.matchId, start.status.matchId);
  assert.equal(a.baseMessage.world.seed, start.world.seed);
  advance(101);
  await assert.rejects(a.open(true), { code: 'RESUME_EXPIRED' });
  advance(Math.ceil(ticks * 1000 / 60) + 1000);
  await assert.rejects(finish({ ticks: ticks + 1, inputs }), { code: 'SOLO_MISMATCH' });
  const before = app.metrics().soloReplays;
  const [left, right] = await Promise.all([finish(trajectory), finish(trajectory)]);
  assert.deepEqual(left, right);
  assert.equal(left.phase, 'CLOSED');
  assert.equal(left.pending, false);
  assert.equal(left.result.saved, true);
  assert.equal(left.result.survivalTicks, ticks);
  assert.deepEqual([left.result.waves, left.result.largest, left.result.perfect, left.result.reason],
    [waves, largest, perfect, reason]);
  assert.equal(left.rows[0].rank, 1);
  assert.equal(left.rows[0].displayName, a.profile.displayName);
  assert.equal(left.published, false);
  assert.deepEqual(await a.call(ref + '/result'), left);
  assert.deepEqual(await finish(trajectory), left);
  await assert.rejects(finish({ ticks: ticks - 1, inputs }), { code: 'REQUEST_CONFLICT' });
  assert.equal(app.metrics().soloReplays, before + 1);
  assert.equal(app.metrics().soloPending, 0);
  const published = await a.call(ref + '/publish', { scope: 'rules', requestId: nonce() });
  assert.equal(published.board.me.rank, 1);
  assert.equal(published.board.me.estimated, false);
  assert.equal((await a.call(ref + '/result')).published, true);
});

test('abandon or TTL revokes only the solo claim, with no server room left to drain', async t => {
  const { app, open, advance, sweep } = await fixture(t);
  const a = await open(6);
  advance(1000);
  await until(() => a.status.localSolo && a.ws.readyState === 3);
  const ref = 'matches/' + a.status.matchId;
  await a.leave();
  assert.equal((await a.call(ref + '/result')).result.status, 'LEFT');
  await assert.rejects(a.call(ref + '/finish', { ticks: 1, inputs: [[0, 0]] }), { code: 'SOLO_EXPIRED' });
  const b = await open(7);
  advance(1000);
  await until(() => b.status.localSolo && b.ws.readyState === 3);
  const other = 'matches/' + b.status.matchId;
  advance(7200001);
  sweep();
  await app.store.health();
  assert.equal(app.metrics().soloPending, 0);
  assert.equal(app.metrics().rooms, 0);
  assert.equal((await b.call(other + '/result')).result.status, 'TIMEOUT');
  await assert.rejects(b.call(other + '/finish', { ticks: 1, inputs: [[0, 0]] }), { code: 'SOLO_EXPIRED' });
});

async function issue(store, id, ship, seatId, seed) {
  const authHash = nonce();
  const resultToken = randomBytes(24).toString('base64url');
  const matchId = 'solo-' + id;
  const player = { seatId, ship, resultToken, displayName: '同名', avatarId: 2, avatarSetVersion: 1 };
  await store.begin({ matchId, roomId: 'room-' + id, seed, entries: [player], soloAuth: authHash });
  return { matchId, resultToken, authHash };
}

function databaseFile(t) {
  const dir = mkdtempSync(join(process.env.CWW_JOB_RUNTIME || tmpdir(), 'sea-solo-'));
  const filename = join(dir, 'coop.sqlite');
  t.after(() => {
    for (const suffix of ['', '-shm', '-wal']) rmSync(filename + suffix, { force: true });
    rmdirSync(dir);
  });
  return filename;
}

test('graceful server drain releases every live room while the offline client keeps its durable permit', async t => {
  const filename = databaseFile(t);
  const first = await fixture(t, 1000, filename);
  const a = await first.open(8, 'kayak');
  first.advance(1000);
  await until(() => a.status.localSolo && a.ws.readyState === 3);
  const path = 'matches/' + a.status.matchId;
  first.app.drain();
  await first.app.close();
  const { trajectory } = sail(a.baseMessage);
  const second = await fixture(t, 1000, filename);
  try {
    assert.equal(second.app.metrics().soloPending, 1);
    assert.equal(second.app.metrics().sessions, 0);
    second.advance(2000 + Math.ceil(trajectory.ticks * 1000 / 60));
    const saved = await api(second.base, path + '/finish', trajectory, a.secret, a.resultToken);
    assert.equal(saved.result.survivalTicks, trajectory.ticks);
    assert.equal(saved.result.saved, true);
    assert.equal(second.app.metrics().soloPending, 0);
  } finally { await second.app.close(); }
});

test('the ninth simultaneous verification is refused, leaving at most eight workloads including the running one', async () => {
  const solo = new SoloVerifier({ soloPermit: async () => ({
    ship: 'speed', seed: 11, seatId: 1, ageMs: 1000, digest: null
  }) });
  try {
    const burst = Array.from({ length: 9 }, (_, id) =>
      solo.finish({ matchId: 'test-' + id }, { ticks: 1, inputs: [[0, 0]] }));
    const results = await Promise.allSettled(burst);
    assert.equal(results.at(-1).reason.code, 'SOLO_UNAVAILABLE');
    assert.ok(results.slice(0, 8).every(r => r.reason.code === 'SOLO_MISMATCH'));
    assert.equal(solo.replays, 8);
    assert.equal(solo.jobs.size, 0);
  } finally { await solo.close(); }
});

test('same rules on restart retain issued voyages for every hull; changing physics aborts only unsealed claims', async t => {
  const filename = databaseFile(t);
  let time = 0;
  const config = { filename, rules: 'one', clock: () => time };
  const claims = [];
  let store = await openCoopStore(config);
  try {
    for (const [i, ship] of playable.entries()) claims.push(await issue(store, i, ship, 27, 3));
    claims.push(await issue(store, 99, 'yacht', 1, 99));
  } finally { await store.close(); }
  time = 3700000;
  store = await openCoopStore(config);
  const solo = new SoloVerifier(store);
  try {
    assert.equal(store.soloPending, claims.length);
    for (const [i, ship] of playable.entries()) {
      const flight = sail({ world: { seed: 3 }, self: { id: ship, seatId: 27 } });
      const outcome = await solo.finish(claims[i], flight.trajectory);
      assert.equal(outcome.result.ship, ship);
      assert.equal(outcome.result.seatId, 27);
      assert.equal(outcome.result.survivalTicks, flight.trajectory.ticks);
      assert.equal(outcome.result.reason, flight.reason);
    }
    assert.equal(store.soloPending, 1);
  } finally { await solo.close(); await store.close(); }
  store = await openCoopStore({ ...config, rules: 'two' });
  try {
    assert.equal(store.soloPending, 0);
    assert.equal((await store.result(claims.at(-1))).result.status, 'ABORTED');
    assert.equal((await store.result(claims[0])).result.status, 'SUNK');
    await assert.rejects(store.soloPermit(claims.at(-1)), { code: 'SOLO_EXPIRED' });
  } finally { await store.close(); }
});
