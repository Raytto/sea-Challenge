import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lobby } from '../server/coop-lobby.mjs';
import { openCoopStore } from '../server/coop-store.mjs';

function fixture(options = {}) {
  let nonce = 0;
  const events = [];
  // Exercise the authoritative room path independently of local handoff.
  const lobby = new Lobby({ rules: 'test-v1', maxSteps: 120, localSingle: false, ...options,
    emit: (topic, target, event) => events.push({ topic, who: target.requestId ?? target.roomId, event }) });
  const create = (custom = {}) => lobby.create({ rules: 'test-v1', requestId: 'r' + ++nonce,
    ship: 'speed', avatarId: 1, avatarSetVersion: 1, displayName: '海' + nonce, ...custom });
  const join = (custom = {}) => {
    const s = create(custom);
    lobby.join(s);
    return s;
  };
  function travel(until) {
    while (lobby.now < until) {
      const t = Math.min(until, lobby.now + 500);
      for (const s of lobby.sessions) if (s.connected) lobby.confirm(s, s.connectionEpoch, t);
      const { backlog } = lobby.advance(t);
      assert.equal(backlog, 0);
    }
  }
  return { lobby, create, join, travel, events };
}
const many = (count, fn) => Array.from({ length: count }, () => fn());
const control = (s, data = {}) => ({
  connectionEpoch: s.connectionEpoch, phaseEpoch: s.room.phaseEpoch, lifeId: s.seat.lifeId,
  roomId: s.room.roomId, matchId: s.room.matchId, seatId: s.seat.seatId, seq: 1, mask: 1, ...data
});

test('A01 first admission starts the minute, leaving preserves the window and lone survivor sails', () => {
  const { lobby, create, join, travel } = fixture();
  const first = create();
  assert.equal(lobby.window, null);
  lobby.join(first);
  const code = first.room.roomCode;
  travel(500);
  lobby.leave(first);
  assert.equal(lobby.rooms.size, 0);
  assert.equal(lobby.window.startAt, 60000);
  const second = join({ roomCode: code.toLowerCase() });
  assert.equal(second.seat.seatId, 2);
  travel(59000);
  const third = join({ roomCode: code });
  assert.equal(second.room, third.room);
  assert.equal(lobby.status(third).startInMs, 1000);
  lobby.leave(second);
  travel(60000);
  assert.equal(third.state, 'RUNNING');
  assert.equal(third.room.total, 1);
  assert.equal(third.room.world.tick, 0);
  assert.throws(() => join({ roomCode: code }), { code: 'ROOM_STARTED' });
  assert.equal(lobby.waiting, null);
  third.seat.sim.health = 0;
  travel(60100);
  assert.equal(third.state, 'FINISHED');
  assert.equal(lobby.standings(third.room)[0].rank, 1);
  assert.equal(lobby.rooms.size, 0);
});

test('A01 all seats gone, all offline, and disconnected but reserved across the boundary', () => {
  const { lobby, join, travel } = fixture({ waitMs: 1000 });
  const first = join();
  lobby.leave(first);
  travel(1000);
  assert.equal(lobby.rooms.size, 0);
  assert.equal(lobby.window, null);
  const second = join();
  lobby.disconnect(second, 1);
  travel(2000);
  assert.equal(lobby.rooms.size, 0);
  assert.throws(() => lobby.resume(second), { code: 'WAITING_ENDED' });
  const third = join(), other = join();
  lobby.disconnect(third, 1);
  travel(3050);
  assert.equal(third.room.total, 2);
  assert.equal(third.room.alive, 2);
  assert.equal(third.seat.sim._offline, true);
  assert.equal(lobby.status(third).remainingMs, 28950);
  lobby.leave(other);
  assert.equal(third.room.alive, 1);
  assert.equal(third.state, 'RUNNING');
});

test('A02/A18/A23 65 requests form 30+30+5 with immutable issued seats and one-minute estimates', () => {
  const { lobby, join, travel, events } = fixture();
  const players = many(65, join);
  const first = players[0], watching = players[30], tail = players[60];
  assert.equal(lobby.waiting.seats.size, 30);
  assert.equal(new Set(players.slice(0, 30).map(s => s.seat.seatId)).size, 30);
  assert.equal(new Set(players.slice(0, 30).map(s => [s.seat.sim.x, s.seat.sim.z].join(','))).size, 30);
  assert.equal(lobby.queue.length, 35);
  assert.equal(lobby.status(watching).position, 1);
  assert.equal(lobby.status(tail).position, 31);
  assert.equal(lobby.status(tail).waitMs, 120000);
  assert.equal(watching.seat, null);
  assert.equal(lobby.input(watching, control(first)), false);
  assert.equal(lobby.mark(watching, control(first, { id: 1 })), false);
  assert.throws(() => join({ roomCode: first.room.roomCode }), { code: 'ROOM_FULL' });
  lobby.pause();
  assert.throws(() => join(), { code: 'MATCHING_PAUSED' });
  travel(45000);
  assert.equal(lobby.status(tail).waitMs, 75000);
  travel(60000);
  assert.equal(first.room.total, 30);
  assert.equal(first.state, 'RUNNING');
  assert.equal(watching.state, 'WAITING');
  assert.equal(watching.seat.seatId, 1);
  assert.equal(lobby.status(tail).watchRoom, watching.room.roomId);
  assert.equal(lobby.status(tail).position, 1);
  assert.equal(lobby.status(tail).waitMs, 60000);
  assert.equal(lobby.rooms.size, 2);
  assert.equal(lobby.queue.length, 5);
  for (const s of players.slice(0, 30)) lobby.leave(s);
  travel(120000);
  assert.equal(watching.room.total, 30);
  assert.equal(watching.state, 'RUNNING');
  assert.equal(tail.state, 'WAITING');
  assert.equal(tail.room.total, 5);
  assert.equal(tail.room.startAt, 180000);
  assert.equal(lobby.queue.length, 0);
  assert.equal(events.filter(e => e.event.type === 'Admitted').length, 65);
  const wire = JSON.stringify(events);
  assert.ok(players.every(s => !wire.includes(s.resultToken)));
  assert.ok(events.filter(e => e.topic === 'room').every(e => !('queueId' in e.event)));
  const publicIds = events.filter(e => e.topic === 'room').map(e => e.event.eventId);
  assert.equal(publicIds.length, new Set(publicIds).size);
});

test('A02/A18 serialized last seat, request retries and a vacated full batch never refill', async () => {
  const { lobby, create, join, travel } = fixture({ waitMs: 1000 });
  const first = many(29, join);
  const a = create(), b = create();
  const [state1, state2] = await Promise.all([a, b].map(s => Promise.resolve().then(() => lobby.join(s))));
  assert.equal(state1.seatId, 30);
  assert.equal(state2.state, 'QUEUED');
  assert.equal(lobby.join(a).seatId, 30);
  assert.equal(lobby.join(b).queueId, state2.queueId);
  assert.equal(lobby.queue.length, 1);
  lobby.leave(a);
  assert.equal(b.state, 'QUEUED');
  for (const s of first) lobby.leave(s);
  assert.equal(lobby.waiting, null);
  assert.equal(lobby.status(b).watchRoom, null);
  assert.equal(lobby.window.issued, 30);
  const c = join();
  assert.equal(lobby.status(c).position, 2);
  travel(999);
  assert.equal(lobby.rooms.size, 0);
  travel(1000);
  assert.equal(b.seat.seatId, 1);
  assert.equal(c.seat.seatId, 2);
  assert.equal(b.room.startAt, 2000);
});

test('A03/A16 safe respawn, ordered taps, ship masks and a final countdown death do not leak into play', () => {
  const { lobby, join, travel, events } = fixture({ waitMs: 4000 });
  const s = join({ ship: 'galleon' }), other = join();
  const original = s.seat.sim;
  const tap = control(s, { mask: 32 });
  for (const bad of [{ seq: 0 }, { seq: -1 }, { seq: 1.2 }, { mask: 256 }, { mask: NaN }, { mask: -1 },
    { lifeId: 5 }, { connectionEpoch: 2 }, { phaseEpoch: 2 }, { seatId: 2 }, { roomId: 'other' }, { ship: 'kayak' }]) {
    assert.equal(lobby.input(s, { ...tap, ...bad }), false);
  }
  assert.equal(lobby.input(other, control(other, { mask: 32 })), false);
  assert.equal(lobby.input(s, tap), true);
  assert.equal(lobby.input(s, tap), false);
  assert.equal(lobby.input(s, control(s, { seq: 2, mask: 0 })), true);
  travel(17);
  assert.equal(s.seat.mask, 32);
  travel(34);
  assert.equal(s.seat.mask, 0);
  original.health = 0;
  travel(50);
  assert.equal(s.seat.respawnAt, 123);
  assert.equal(lobby.input(s, control(s, { seq: 3 })), false);
  other.seat.sim.health = 0;
  travel(2049);
  assert.equal(s.seat.lifeId, 1);
  travel(2050);
  assert.equal(s.seat.lifeId, 2);
  assert.notEqual(s.seat.sim, original);
  assert.equal(s.seat.sim.health, 1);
  assert.equal(lobby.input(s, tap), false);
  travel(3900);
  const delayed = control(s, { mask: 255 });
  assert.equal(lobby.input(s, delayed), true);
  const previousSeed = s.room.world.seed;
  s.seat.sim.health = 0;
  travel(3999);
  assert.ok(s.seat.respawnAt);
  travel(4000);
  assert.notEqual(previousSeed, s.room.world.seed);
  assert.equal(lobby.input(s, delayed), false);
  assert.equal(s.room.phaseEpoch, 2);
  assert.equal(s.seat.respawnAt, 0);
  assert.equal(s.seat.sim.health, 1);
  assert.equal(s.seat.sim.flood, 0);
  assert.equal(s.seat.mask, 0);
  assert.equal(s.seat.lastInputSeq, 0);
  travel(6500);
  assert.equal(s.seat.lifeId, 3);
  assert.equal(events.filter(e => e.event.type === 'Respawn' && e.event.seatId === 1).length, 1);
});

test('A08 marking and repair are per eligible boat, never under viewer, stale or offline control', () => {
  const { lobby, join, travel, events } = fixture({ waitMs: 1000 });
  const a = join(), b = join();
  travel(1000);
  const wood = { id: 77, x: a.seat.sim.x, z: a.seat.sim.z, vx: 0, vz: 0, tick: 0, expires: 100, markedUntil: 0 };
  a.room.world.supplies.push(wood);
  assert.equal(lobby.mark(a, control(a, { id: 77, lifeId: 1 })), false);
  assert.equal(lobby.mark(a, control(a, { id: 77 })), true);
  assert.equal(lobby.mark(a, control(a, { id: 77 })), false);
  travel(1017);
  assert.equal(a.seat.sim.claims.length, 0);
  a.seat.sim.health = 0.5;
  b.seat.sim.health = 0.5;
  travel(1050);
  assert.deepEqual(a.seat.sim.claims, [77]);
  assert.equal(a.seat.sim.health, 0.53);
  wood.x = b.seat.sim.x;
  wood.z = b.seat.sim.z;
  lobby.disconnect(b, 1);
  travel(1080);
  assert.equal(lobby.mark(b, control(b, { id: 77 })), false);
  assert.equal(b.seat.sim.claims.length, 0);
  lobby.ready(b, lobby.resume(b));
  travel(1200);
  assert.deepEqual(b.seat.sim.claims, [77]);
  assert.equal(b.seat.sim.health, 0.53);
  assert.equal(events.filter(e => e.event.type === 'RepairApplied').length, 2);
  assert.equal(events.filter(e => e.event.type === 'SupplyMarked').length, 1);
  const c = b.seat.sim;
  a.room.world.supplies.push({ ...wood, id: 78, x: c.x, z: c.z });
  c.health = 0;
  travel(1250);
  assert.equal(b.state, 'FINISHED');
  assert.deepEqual(c.claims, [77]);
  assert.equal(lobby.mark(b, control(b, { id: 78 })), false);
});

test('A09/A10/A15 every crew freezes once, simultaneous sinkers tie, observers retain the original denominator', async () => {
  const store = await openCoopStore({ filename: ':memory:', rules: 'test-v1' });
  try {
    const { lobby, join, travel, events } = fixture({ waitMs: 1000, store });
    const [a, b, c, d, e, f, g, h] = many(8, join);
    travel(1000);
    const { room } = a;
    const auth = { matchId: room.matchId, resultToken: a.resultToken };
    lobby.disconnect(a, 1);
    assert.equal(lobby.standings(room)[0].status, 'OFFLINE');
    assert.equal(room.alive, 8);
    a.seat.sim.health = b.seat.sim.health = 0;
    travel(1100);
    assert.equal(room.alive, 6);
    const early = events.find(item => item.who === a.requestId && item.event.type === 'PersonalResult').event;
    assert.equal(early.result.saved, false);
    assert.equal(early.result.wasAssisted, true);
    assert.deepEqual(early.rows.map(row => row.rank), [1, 1, 1, 1, 1, 1, 7, 7]);
    await lobby.drain();
    assert.equal(a.seat.result.saved, true);
    assert.equal((await store.result(auth)).phase, 'RUNNING');
    const resume = lobby.ready(a, lobby.resume(a));
    assert.equal(resume.state, 'FINISHED');
    assert.equal(resume.result.survivalTicks, 1);
    assert.equal(lobby.input(a, control(a)), false);
    assert.equal(room.alive, 6);
    lobby.leave(b);
    for (const s of [c, d, e, f, g]) { lobby.leave(s); lobby.leave(s); }
    assert.equal(room.total, 8);
    assert.equal(room.alive, 1);
    travel(1500);
    assert.equal(h.state, 'RUNNING');
    assert.equal(h.seat.sim.tick, 30);
    assert.deepEqual(lobby.standings(room).map(row => row.rank), [1, 2, 2, null, null, null, null, null]);
    h.seat.sim.health = 0;
    travel(1520);
    assert.equal(room.phase, 'FINALIZING');
    await lobby.drain();
    assert.equal(room.phase, 'CLOSED');
    assert.equal(room.alive, 0);
    assert.equal(lobby.rooms.size, 0);
    const finished = await store.result(auth);
    assert.equal(finished.phase, 'CLOSED');
    assert.deepEqual(finished.rows.map(row => row.rank), [1, 2, 2, null, null, null, null, null]);
    assert.equal(finished.rows[0].survivalTicks, 31);
    assert.equal(finished.rows[3].survivalTicks, null);
    assert.equal(finished.published, false);
    assert.equal((await store.board({ ship: 'speed', scope: 'rules' })).rows.length, 0);
    lobby.disconnect(a, a.connectionEpoch);
    assert.equal(lobby.ready(a, lobby.resume(a)).rows[0].seatId, 8);
    assert.equal(events.filter(e => e.event.type === 'FinalStandings').length, 1);
    assert.equal(events.filter(e => e.event.type === 'ResultSaved').length, 8);
    assert.equal(lobby.storageErrors + lobby.reviewErrors, 0);
  } finally { await store.close(); }
});

test('A12/A13/A14 monotonic grace includes exactly 30s, never grants a second handshake or old control', () => {
  for (const delay of [5000, 18000, 29900, 30000, 30100]) {
    const { lobby, join, travel } = fixture();
    const s = join({ ship: 'yacht' });
    const original = control(s, { mask: 16 });
    lobby.input(s, original);
    lobby.disconnect(s, 1, 400); // Detection does not add 400ms to the deadline.
    travel(delay);
    if (delay > 30000) {
      assert.throws(() => lobby.resume(s), { code: 'RESUME_EXPIRED' });
      assert.equal(lobby.waiting, null);
      continue;
    }
    assert.equal(s.seat.sim._offline, true);
    const epoch = lobby.resume(s);
    const end = s.handshakeUntil;
    travel(delay + 1100);
    assert.equal(lobby.resume(s), epoch);
    assert.equal(s.handshakeUntil, end);
    assert.equal(lobby.input(s, control(s)), false);
    assert.throws(() => lobby.ready(s, 1), { code: 'STALE_CONNECTION' });
    const restored = lobby.ready(s, epoch);
    assert.equal(restored.state, 'WAITING');
    assert.equal(restored.remainingMs, 30000);
    assert.equal(lobby.input(s, original), false);
    assert.equal(lobby.confirm(s, 1), false);
    assert.equal(lobby.disconnect(s, 1), false);
    assert.equal(lobby.input(s, control(s, { seq: 2 })), true);
    travel(delay + 1120);
    assert.equal(s.seat.mask, 1);
    assert.equal(s.seat.sim._offline, false);
  }
});

test('A12 a stalled handshake is bounded and late recovery cannot revive a timed out voyage', () => {
  const { lobby, join, travel } = fixture();
  const a = join();
  lobby.disconnect(a, 1);
  travel(29900);
  const epoch = lobby.resume(a);
  travel(34901);
  assert.throws(() => lobby.ready(a, epoch), { code: 'RESUME_EXPIRED' });
  const b = join();
  travel(60000);
  const old = control(b);
  lobby.disconnect(b, 1);
  lobby.advance(90001);
  assert.equal(b.seat.result.status, 'TIMEOUT');
  assert.equal(b.seat.result.survivalTicks, null);
  assert.equal(b.room.alive, 0);
  assert.throws(() => lobby.resume(b), { code: 'RESUME_EXPIRED' });
  const c = join();
  assert.notEqual(b.room.roomId, c.room.roomId);
  assert.equal(lobby.input(c, old), false);
  assert.equal(c.seat.sim.health, 1);
  assert.equal(c.room.total, 1);
});

test('A15 a failed seal never claims success, retries a write or blocks the other surviving boats', async () => {
  let attempts = 0;
  const store = {
    begin: async () => ({ phase: 'RUNNING' }),
    seal: async () => { attempts++; throw new Error('write unavailable'); }
  };
  const { lobby, join, travel, events } = fixture({ waitMs: 1000, store });
  const a = join(), b = join();
  travel(1000);
  a.seat.sim.health = 0;
  travel(1100);
  await lobby.drain();
  assert.equal(a.seat.result.saved, false);
  assert.equal(attempts, 1);
  assert.equal(lobby.paused, true);
  assert.equal(lobby.storageErrors, 1);
  assert.ok(events.some(({ event }) => event.code === 'RESULT_PENDING'));
  assert.ok(!events.some(({ event }) => event.type === 'ResultSaved'));
  travel(2000);
  assert.equal(b.seat.sim.tick, 60);
  lobby.abort();
  await lobby.drain();
  assert.equal(b.seat.result.status, 'ABORTED');
  assert.equal(b.seat.result.valid, false);
  assert.equal(a.seat.result.status, 'SUNK');
  assert.equal(lobby.rooms.size, 0);
});

test('A19 cancel and takeover across a boundary preserve FIFO and original disconnect deadlines', () => {
  for (const reconnect of [true, false]) {
    const { lobby, join, travel } = fixture();
    const full = many(30, join);
    for (const s of full) lobby.leave(s);
    const group = many(32, join);
    const [first, second] = group;
    const cancel = lobby.status(first);
    assert.throws(() => lobby.cancel(first, { ...cancel, generation: 1 }), { code: 'QUEUE_INVALID' });
    lobby.cancel(first, cancel);
    lobby.cancel(first, cancel);
    const ticket = lobby.status(second);
    assert.equal(ticket.position, 1);
    travel(59000);
    lobby.disconnect(second, 1);
    travel(60000);
    assert.equal(second.seat, null);
    assert.equal(second.reserved, true);
    assert.equal(lobby.window.reserved, 1);
    assert.equal(lobby.waiting.total, 29);
    assert.equal(lobby.status(group[31]).position, 1);
    assert.equal(lobby.status(second).remainingMs, 29000);
    if (reconnect) {
      const epoch = lobby.resume(second);
      const status = lobby.ready(second, epoch);
      assert.equal(status.seatId, 30);
      assert.equal(second.state, 'WAITING');
      assert.equal(group[31].state, 'QUEUED');
      assert.throws(() => lobby.cancel(second, ticket), { code: 'ALREADY_ADMITTED' });
      assert.equal(second.seat.seatId, 30);
    } else {
      travel(89000);
      assert.equal(lobby.waiting.total, 29);
      travel(89001);
      assert.throws(() => lobby.resume(second), { code: 'QUEUE_EXPIRED' });
      assert.equal(group[31].state, 'WAITING');
      assert.equal(group[31].seat.seatId, 30);
    }
    assert.equal(lobby.waiting.total, 30);
    assert.equal(lobby.window.reserved, 0);
    assert.equal(lobby.window.issued, 30);
  }
});

test('A16/A21 invalid profiles and old clients consume nothing, normalized duplicate names remain distinct', () => {
  const { lobby, join, create } = fixture();
  for (const displayName of ['', ' ', '_abc', '<b>', 'xx\n', '\u202e', 'x\u200b', '浪'.repeat(13), 1, null]) {
    assert.throws(() => join({ displayName }), { code: 'PROFILE_INVALID' });
  }
  for (const avatarId of [0, 4, '1', null, 'http://example.invalid']) {
    assert.throws(() => join({ avatarId }), { code: 'PROFILE_INVALID' });
  }
  assert.throws(() => join({ avatarSetVersion: 2 }), { code: 'PROFILE_INVALID' });
  assert.throws(() => join({ ship: 'sail' }), { code: 'PROFILE_INVALID' });
  assert.throws(() => join({ rules: 'old' }), { code: 'RULES_MISMATCH' });
  assert.throws(() => join({ requestId: null }), { code: 'INVALID_REQUEST' });
  assert.throws(() => join({ roomCode: '123' }), { code: 'ROOM_INVALID' });
  create({ displayName: '浪'.repeat(12) });
  assert.equal(lobby.sessions.size, 0);
  assert.equal(lobby.window, null);
  const a = join({ displayName: ' Ａ   船长·1', avatarId: 2 });
  const b = join({ displayName: 'A 船长·1', avatarId: 2 });
  const c = join({ avatarId: 3 });
  assert.ok(Object.isFrozen(a.profile));
  assert.equal(a.profile.displayName, b.profile.displayName);
  assert.ok(a.resultToken !== b.resultToken);
  const roster = lobby.roster(c.room);
  assert.deepEqual(roster.map(entry => entry.seatId), [1, 2, 3]);
  assert.deepEqual(roster.map(entry => entry.avatarId), [2, 2, 3]);
});

test('bounded 60 Hz catch-up consumes real steps without skipping, silence releases held commands', () => {
  const ticks = [];
  const { lobby, join } = fixture({ maxSteps: 3, onStep: room => ticks.push(room.world.tick) });
  const a = join();
  lobby.input(a, control(a, { mask: 16 }));
  assert.deepEqual(lobby.advance(100), { steps: 3, backlog: 3 });
  assert.deepEqual(lobby.advance(100), { steps: 3, backlog: 0 });
  assert.deepEqual(ticks, [1, 2, 3, 4, 5, 6]);
  lobby.advance(1100);
  assert.equal(a.seat.mask, 0);
  assert.equal(a.seat.sim._offline, true);
  assert.equal(lobby.confirm(a, 1), true);
  assert.equal(lobby.input(a, control(a, { seq: 2 })), true);
});

test('A03 a sail still held across launch must be released before the next toggle', () => {
  const { lobby, join, travel } = fixture({ waitMs: 1000 });
  const s = join({ ship: 'galleon' });
  lobby.input(s, control(s, { mask: 33 }));
  travel(1000);
  lobby.input(s, control(s, { mask: 33 }));
  travel(1017);
  assert.equal(s.seat.mask, 1);
  lobby.input(s, control(s, { seq: 2, mask: 0 }));
  lobby.input(s, control(s, { seq: 3, mask: 33 }));
  travel(1050);
  assert.equal(s.seat.mask, 33);
});

test('A15 dropped write acknowledgement is checked by reading sealed results, without resubmission', async () => {
  const store = await openCoopStore({ filename: ':memory:', rules: 'test-v1' });
  try {
    let attempts = 0;
    const adapter = { ...store, async seal(batch) {
      attempts++;
      await store.seal(batch);
      throw new Error('reply lost');
    } };
    const { lobby, join, travel } = fixture({ waitMs: 1000, store: adapter });
    const a = join(), b = join();
    travel(1000);
    a.seat.sim.health = b.seat.sim.health = 0;
    travel(1020);
    await lobby.drain();
    assert.equal(attempts, 1);
    assert.equal(lobby.storageErrors, 0);
    assert.ok(a.seat.result.saved && b.seat.result.saved);
    assert.equal(a.room.phase, 'CLOSED');
    lobby.leave(a);
    lobby.leave(b);
    assert.equal(a.seat.sim, null);
    assert.equal(b.seat.sim, null);
    assert.deepEqual(lobby.standings(a.room).map(row => row.rank), [1, 1]);
  } finally { await store.close(); }
});

test('A19 simultaneous expiration cannot use an unclaimed slot to admit a stale client', () => {
  const { lobby, join, travel } = fixture();
  const full = many(30, join);
  for (const s of full) lobby.leave(s);
  travel(59000);
  const waiting = many(31, join);
  lobby.disconnect(waiting[0], 1);
  travel(60000);
  const frozen = waiting[30];
  assert.equal(frozen.state, 'QUEUED');
  assert.equal(lobby.window.issued, 29);
  lobby.advance(90001);
  assert.equal(lobby.window.issued, 29);
  assert.equal(frozen.state, 'EXPIRED');
  assert.equal(frozen.error, 'QUEUE_EXPIRED');
  assert.equal(frozen.seat, null);
});
