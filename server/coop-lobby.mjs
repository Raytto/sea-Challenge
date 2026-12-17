import {SessionClock} from './sea-session.mjs';
import {audit} from './sea-audit.mjs';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { playable } from '../src/catalog.js';
import { createWorld, spawn, stepWorld, markSupply } from '../src/coop-physics.js';
import { normalizeName } from './records.mjs';
import { CoopError, rankRows } from './coop-store.mjs';

const CAPACITY = 30;
const GRACE = 30000;
const HANDSHAKE = 5000;
const RESPAWN = 120;
const seed = () => randomInt(1, 2147483647);
const online = s => s.connected && !s.silent;
const deadline = s => s.lastConfirmedAt + GRACE;
const expired = (s, now) => now > deadline(s) && now > s.handshakeUntil;
const elapsedTicks = ms => Math.max(0, Math.floor(ms * 60 / 1000 + 1e-8));
const active = room => room.phase === 'WAITING' || room.phase === 'RUNNING';
const vessels = room => Array.from(room.seats.values()).filter(seat => !seat.result && !seat.respawnAt).map(seat => seat.sim);
// This is a launch description, not a simulated ocean. A local trial has
// no vessel on the server and no history to accept from an untrusted peer.
const localWorld = (seed, waiting, tick = 0) => ({
  seed, tick, waiting, monsterLevel: 0, monsters: [], splashes: [], supplies: []
});

function fail(code, message, status = 409) {
  throw new CoopError(code, status, message);
}
// Both the remembered identity and the immutable name on a voyage use
// the same public fields. A visitor cookie never identifies a boat.
export function sailorProfile({ displayName, avatarId, avatarSetVersion }) {
  if (avatarSetVersion !== 1 || ![1, 2, 3].includes(avatarId)) fail('PROFILE_INVALID', '请选择一个有效头像', 400);
  try { displayName = normalizeName(displayName); }
  catch { fail('PROFILE_INVALID', '名字限 1 至 12 字，首字请用文字或数字', 400); }
  return { displayName, avatarId, avatarSetVersion };
}

function statusOf(seat) {
  if (seat.result) return seat.result.status;
  if (seat.respawnAt) return 'RESPAWNING';
  if (seat.session.room?.localSolo) return seat.session.state === 'LEFT' ? 'LEFT' : 'ALIVE';
  return online(seat.session) ? 'ALIVE' : 'OFFLINE';
}
function publicSeat(seat) {
  const status = statusOf(seat);
  return { ...seat.profile, seatId: seat.seatId, lifeId: seat.lifeId, shipType: seat.ship, status, state: status };
}
function clearInput(seat) {
  // A held sail toggle must be released before another life/connection can
  // produce its next edge. Propulsion and rudder can be sampled immediately.
  seat.blockedSails = (seat.blockedSails | seat.mask) & 224;
  seat.commands.length = 0;
  seat.mask = 0;
  seat.lastReceivedSeq = seat.lastInputSeq;
}
function resetVessel(room, seat, others) {
  seat.sim = spawn(room.world, seat.seatId, seat.ship, others);
  seat.sim.lifeId = ++seat.lifeId;
  seat.respawnAt = 0;
  seat.lastInputSeq = 0;
  seat.lastMark = -Infinity;
  seat.applied = null;
  seat.wasAssisted = false;
  seat.waves = seat.perfect = seat.largest = 0;
  clearInput(seat);
}

function localSeat(seat) {
  seat.sim = null;
  seat.lifeId++;
  seat.respawnAt = seat.lastInputSeq = 0;
  clearInput(seat);
}

export class Lobby {
  constructor({ store, rules, emit = () => {}, onStep = () => {}, maxQueue = 600, now = 0,
    share = null, sampleSeed, waitMs = 60000, maxSteps = 8, silentMs = 1000, localSingle = true } = {}) {
    if (!rules || !Number.isFinite(now) || !Number.isInteger(waitMs) || waitMs < 1 || waitMs > 60000
        || !Number.isInteger(maxSteps) || maxSteps < 1) throw new Error('Invalid lobby configuration');
    Object.assign(this, { store, rules, emit, onStep, maxQueue, now, waitMs, maxSteps, silentMs, localSingle });
    this.share=share;
    this.newSeed=Number.isSafeInteger(sampleSeed)?()=>sampleSeed:seed;
    this.rooms = new Map();
    this.waiting = null;
    this.window = null;
    this.queue = [];
    this.sessions = new Set();
    this.intents = new WeakSet();
    this.order = this.windowId = this.watchGeneration = 0;
    this.paused = false;
    this.storageErrors = this.reviewErrors = 0;
    this.pending = new Set();
  }

  pause(value = true) { this.paused = !!value; }

  // An intent confers no place in line. The gateway keeps the caller's
  // requestId -> authenticated intent mapping. A public request ID is no key.
  create({ rules, ship, requestId, ...identity },
    soloAuth = randomBytes(32).toString('hex')) {
    if (rules !== this.rules) fail('RULES_MISMATCH', '游戏规则已更新，请刷新后再加入');
    if (this.paused) fail('MATCHING_PAUSED', '新匹配暂时关闭，请稍后再试', 503);
    if (typeof requestId !== 'string' || !/^[\w.:-]{1,96}$/.test(requestId)) fail('INVALID_REQUEST', '请求编号无效', 400);
    if (!playable.includes(ship)) fail('PROFILE_INVALID', '请选择有效船型', 400);
    const profile = Object.freeze({ ship, ...sailorProfile(identity) });
    const session = {
      requestId, profile, soloAuth, resultToken: randomBytes(24).toString('base64url'),
      state: 'PENDING', room: null, seat: null, queueId: null, generation: 0, position: 0, reserved: false,
      connectionEpoch: 1, connected: false, silent: false, lastConfirmedAt: 0, handshakeUntil: 0, error: null
    };
    this.intents.add(session);
    return session;
  }

  join(s, now = this.now) {
    if (!this.intents.has(s)) fail('INVALID_REQUEST', '请先确认参赛资料', 400);
    if (s.state !== 'PENDING') {
      this.#valid(s, now);
      return this.status(s);
    }
    this.advance(now);
    if (this.paused) fail('MATCHING_PAUSED', '新匹配暂时关闭，请稍后再试', 503);
    if (this.#full() && this.queue.length >= this.maxQueue) fail('QUEUE_FULL', '排队人数已达上限，请稍后再试', 503);
    if (!this.window) this.#open(this.now);
    s.generation = ++this.order;
    s.connected = true;
    s.lastConfirmedAt = this.now;
    s.state = 'QUEUED';
    if (this.#full()) s.queueId = randomUUID();
    this.sessions.add(s);
    this.queue.push(s);
    this.#allocate();
    return this.status(s);
  }

  #open(at) {
    this.window = {
      id: ++this.windowId,
      startAt: at + this.waitMs, issued: 0, reserved: 0
    };
  }

  #full() {
    return this.window && (this.window.issued + this.window.reserved >= CAPACITY || this.now >= this.window.startAt);
  }

  #createRoom() {
    const { startAt } = this.window;
    const roomId = randomUUID();
    const simAt = startAt - this.waitMs;
    const world = (this.localSingle ? localWorld : createWorld)(seed(), true, elapsedTicks(this.now - simAt));
    const room = {
      roomId, matchId: null, startAt, simAt, phase: 'WAITING', phaseEpoch: 1, world,
      localTrial: this.localSingle, localSolo: false,
      roomEventSeq: 0, rosterRevision: 0, watchGeneration: ++this.watchGeneration,
      seats: new Map(), total: 0, alive: 0, review: [], lastReview: 0
    };
    if(this.share)room.lane=new SessionClock(room,this.share,true,this.now);
    this.rooms.set(roomId, room);
    this.waiting = room;
    return room;
  }

  // Queue, reservations and consumed slots are mutated synchronously.
  // Exiting an issued slot never refunds it. A reservation is not a ship.
  #allocate() {
    if (!this.window) return;
    const admitted = [];
    let transition = false;
    let position = 0;
    for (let i = 0; i < this.queue.length;) {
      const s = this.queue[i];
      if (!expired(s, this.now) && this.now < this.window.startAt && (s.reserved || !this.#full())) {
        if (online(s)) {
          if (s.reserved) this.window.reserved--;
          s.reserved = false;
          this.queue.splice(i, 1);
          const room = this.waiting ?? this.#createRoom();
          const seat = {
            seatId: ++this.window.issued, lifeId: 0, profile: s.profile, ship: s.profile.ship,
            result: null, session: s, commands: []
          };
          if (!room.lane && room.localTrial && room.seats.size) {
            // Rebase the returning pilot and the newcomer on the same
            // authoritative sea. The existing minute is never restarted.
            room.localTrial = false;
            room.phaseEpoch++;
            room.world = createWorld(room.world.seed, true, elapsedTicks(this.now - room.simAt));
            resetVessel(room, room.seats.values().next().value, []);
            transition = true;
          }
          if(room.lane){
            localSeat(seat);
            room.localTrial=!room.seats.size;
            room.lane.admit(seat,this.now);
          }else if (room.localTrial) localSeat(seat);
          else resetVessel(room, seat, vessels(room));
          room.seats.set(seat.seatId, seat);
          room.alive = room.total = room.seats.size;
          s.room = room;
          s.seat = seat;
          s.position = 0;
          s.state = 'WAITING';
          admitted.push(s);
          continue;
        }
        if (!s.reserved) {
          s.reserved = true;
          this.window.reserved++;
        }
      }
      s.position = s.reserved ? 0 : ++position;
      i++;
    }
    if (admitted.length) {
      const room = this.waiting;
      room.rosterRevision++;
      if (transition) {
        const first = room.seats.values().next().value;
        if (!admitted.includes(first.session)) this.emit('room', room, { type: 'TrialMode', previous: first.seatId });
      }
      for (const s of admitted) this.emit('session', s, { type: 'Admitted', ...this.status(s) });
      this.#roster(room, false);
    }
    for (const s of this.queue) {
      const key = [this.window.id, s.position, this.waiting?.roomId].join('/');
      if (s.queueKey === key || !online(s)) continue;
      s.queueKey = key;
      this.emit('session', s, { type: 'QueueStatus', ...this.status(s) });
    }
  }

  cancel(s, { queueId, generation }, now = this.now) {
    if (!s.queueId || s.queueId !== queueId || s.generation !== generation) fail('QUEUE_INVALID', '排队凭据不匹配');
    if (s.state === 'LEFT') return this.status(s);
    this.#valid(s, now);
    if (s.state !== 'QUEUED') fail('ALREADY_ADMITTED', '已经入场，请确认是否退出试航');
    return this.leave(s, now);
  }

  leave(s, now = this.now) {
    if (s.room?.localSolo) {
      s.state = 'LEFT';
      s.connected = false;
      return this.status(s);
    }
    if (this.sessions.has(s)) {
      this.advance(now);
      if (this.sessions.has(s)) this.#drop(s, false);
    }
    return this.status(s);
  }

  #drop(s, timeout) {
    const { state, room, seat } = s;
    this.sessions.delete(s);
    s.connected = false;
    s.handshakeUntil = 0;
    s.state = timeout ? 'EXPIRED' : 'LEFT';
    if (timeout) {
      s.error = state === 'QUEUED' ? 'QUEUE_EXPIRED' : 'RESUME_EXPIRED';
      this.emit('session', s, { type: 'Error', code: s.error,
        message: state === 'QUEUED' ? '排队连接超时，请重新加入' : '离线时间过长，已退出本次挑战' });
    }
    if (state === 'QUEUED') {
      this.queue.splice(this.queue.indexOf(s), 1);
      if (s.reserved) this.window.reserved--;
      s.reserved = false;
      this.#allocate();
    } else if (state === 'WAITING') {
      room.seats.delete(seat.seatId);
      s.seat = s.room = null;
      room.alive = room.total = room.seats.size;
      if(room.lane&&room.total){
        room.localTrial=room.total===1;
        room.lane.resign(seat,this.now);
        this.#roster(room);this.#allocate();return;
      }
      if (!room.total) {
        room.phase = 'CLOSED';
        this.rooms.delete(room.roomId);
        this.waiting = null;
      } else if (this.localSingle && room.total === 1) {
        room.localTrial = true;
        room.phaseEpoch++;
        room.world = localWorld(room.world.seed, true, elapsedTicks(this.now - room.simAt));
        const remaining = room.seats.values().next().value;
        localSeat(remaining);
        room.rosterRevision++;
        this.emit('room', room, { type: 'TrialMode', previous: remaining.seatId });
      } else this.#roster(room);
      this.#allocate();
    } else if (state === 'RUNNING') {
      room.lane?.resign(seat,this.now);
      this.#settle(room, [seat], timeout ? 'TIMEOUT' : 'LEFT');
    } else if (state === 'FINISHED') {
      this.#release(room);
    }
  }

  #valid(s, now) {
    if (s.room?.localSolo) {
      if (s.state !== 'RUNNING' || (now > s.soloAt + GRACE && now > s.handshakeUntil)) {
        fail('RESUME_EXPIRED', '本地出航凭据已下发，不能重新开始原航程', 410);
      }
      return;
    }
    if (this.sessions.has(s) && expired(s, now)) this.#drop(s, true);
    if (s.error === 'QUEUE_EXPIRED') fail(s.error, '排队连接超时，请重新加入', 410);
    if (s.error === 'WAITING_ENDED') fail(s.error, '上一轮试航已结束，请重新匹配', 410);
    if (!this.sessions.has(s)) fail('RESUME_EXPIRED', '已退出本次挑战，请重新开始', 410);
  }

  #link(s, lost) {
    if (s.seat && !s.seat.result) {
      clearInput(s.seat);
      s.room.lane?.online(s.seat,!lost,this.now);
      this.#event(s.room, { type: lost ? 'SeatLost' : 'SeatResumed', seatId: s.seat.seatId, lifeId: s.seat.lifeId });
      this.#roster(s.room);
    } else if (s.state === 'QUEUED' && !lost) {
      s.queueKey = null;
      this.#allocate();
    }
  }

  confirm(s, epoch, now = this.now) {
    if (!s.connected || !this.sessions.has(s) || s.connectionEpoch !== epoch || expired(s, now)) return false;
    s.lastConfirmedAt = Math.max(now, s.lastConfirmedAt);
    if (s.silent) {
      s.silent = false;
      this.#link(s, false);
    }
    return true;
  }

  disconnect(s, epoch, now = this.now) {
    if (s.room?.localSolo && s.connectionEpoch === epoch) {
      s.connected = false;
      return true;
    }
    if (!s.connected || !this.sessions.has(s) || s.connectionEpoch !== epoch) return false;
    s.connected = false;
    if (!s.silent) this.#link(s, true);
    if (expired(s, now)) this.#drop(s, true);
    return true;
  }

  // Starting a takeover revokes old controls immediately. Retrying a ticket
  // during the same handshake cannot move the original five-second limit.
  resume(s, now = this.now) {
    this.#valid(s, now);
    if (s.handshakeUntil && now <= s.handshakeUntil) return s.connectionEpoch;
    this.disconnect(s, s.connectionEpoch, now);
    s.handshakeUntil = now + HANDSHAKE;
    return ++s.connectionEpoch;
  }

  ready(s, epoch, now = this.now) {
    this.#valid(s, now);
    if (s.connectionEpoch !== epoch || !s.handshakeUntil || now > s.handshakeUntil) {
      fail('STALE_CONNECTION', '接管请求已失效，请重新连接');
    }
    s.handshakeUntil = 0;
    s.connected = true;
    s.silent = false;
    s.lastConfirmedAt = now;
    if (!s.room?.localSolo) this.#link(s, false);
    return this.status(s);
  }

  #driver(s, data) {
    return data && online(s) && !s.room?.localSolo && !s.room?.localTrial
      && !expired(s, this.now) && (s.state === 'WAITING' || s.state === 'RUNNING') && !s.seat.respawnAt
      && data.connectionEpoch === s.connectionEpoch && data.phaseEpoch === s.room.phaseEpoch
      && data.lifeId === s.seat.lifeId && (data.roomId === undefined || data.roomId === s.room.roomId)
      && (data.matchId === undefined || data.matchId === s.room.matchId)
      && (data.ship === undefined || data.ship === s.profile.ship)
      && (data.seatId === undefined || data.seatId === s.seat.seatId);
  }

  input(s, data) {
    if (!this.#driver(s, data)) return false;
    const { seq, mask } = data;
    const { seat } = s;
    if (!Number.isInteger(seq) || seq <= seat.lastReceivedSeq || seq > 0xffffffff || seat.commands.length >= 32
        || !Number.isInteger(mask) || mask < 0 || mask > (seat.ship === 'galleon' ? 255 : 31)) return false;
    if(s.room.lane)return s.room.lane.steer(seat,mask,seq);
    // Retain edges (a quick sail tap and release may arrive between steps).
    seat.commands.push({ seq, mask });
    seat.lastReceivedSeq = seq;
    return true;
  }

  mark(s, data) {
    if (!this.#driver(s, data) || s.state !== 'RUNNING' || !Number.isSafeInteger(data.id)
        || s.room.world.tick - s.seat.lastMark < 120) return false;
    if(s.room.lane){
      if(data.id<1||data.id>10000)return false;
      s.seat.lastMark=s.room.world.tick;
      return s.room.lane.mark(s.seat,data.id);
    }
    const event = markSupply(s.room.world, s.seat.sim, data.id);
    if (!event) return false;
    s.seat.lastMark = s.room.world.tick;
    this.#event(s.room, event);
    return true;
  }

  roster(room) { return Array.from(room.seats.values(), publicSeat); }

  standings(room) {
    return rankRows(Array.from(room.seats.values(), seat => ({
      ...publicSeat(seat), source: 'coop', survivalTicks: seat.result ? seat.result.survivalTicks : room.world.tick
    })));
  }

  status(s) {
    const { state, profile, room, seat, connectionEpoch, queueId, generation, error } = s;
    const until = room?.localSolo ? s.soloAt + GRACE : deadline(s);
    const remainingMs = Math.min(GRACE, Math.max(0, Math.ceil(until - this.now)));
    const base = { state, profile, connectionEpoch, queueId, generation, remainingMs, error };
    if (state === 'QUEUED') {
      const waitMs = s.reserved ? 0 : Math.max(0, this.window.startAt - this.now)
        + this.waitMs * Math.floor((s.position - 1) / CAPACITY);
      return {
        ...base, position: s.position, reserved: s.reserved, waitMs: Math.ceil(waitMs),
        watchRoom: this.waiting?.roomId ?? null, watchGeneration: this.waiting?.watchGeneration ?? 0,
        total: this.waiting?.total ?? 0, window: this.window.id + (s.reserved ? 0 : Math.ceil(s.position / CAPACITY))
      };
    }
    if (!room) return base;
    const { roomId, matchId, phase, phaseEpoch, alive, total, roomEventSeq, rosterRevision } = room;
    return {
      ...base, roomId, matchId, phase, phaseEpoch, alive, total, roomEventSeq, rosterRevision,
      localTrial: room.localTrial, localSolo: room.localSolo,
      seatId: seat.seatId, lifeId: seat.lifeId, tick: room.world.tick, status: statusOf(seat),
      startInMs: Math.max(0, Math.ceil(room.startAt - this.now)),
      acceptedThroughInputSeq: seat.lastInputSeq, includedThroughEventSeq: roomEventSeq,
      ...(seat.result ? { result: { ...seat.result }, rows: this.standings(room) } : {})
    };
  }

  #event(room, data) {
    const { roomId, matchId, phaseEpoch, world } = room;
    const roomEventSeq = ++room.roomEventSeq;
    const event = { ...data, roomId, matchId, phaseEpoch, roomEventSeq,
      eventId: (matchId ?? roomId) + ':' + roomEventSeq, tick: world.tick };
    if (matchId && !['RosterBaseline', 'FinalStandings', 'MatchStart'].includes(data.type)) {
      room.review.push({ ...data, tick: world.tick, roomEventSeq });
    }
    this.emit('room', room, event);
  }

  #roster(room, bump = true) {
    if (bump) room.rosterRevision++;
    this.#event(room, { type: 'RosterBaseline', rosterRevision: room.rosterRevision,
      entries: this.roster(room), alive: room.alive, total: room.total });
  }

  #launch(room) {
    if (!Array.from(room.seats.values()).some(seat => online(seat.session)||
        this.share&&seat.session.connected&&!expired(seat.session,this.now))) {
      room.phase = 'CLOSED';
      this.rooms.delete(room.roomId);
      for (const { session: s } of room.seats.values()) {
        this.sessions.delete(s);
        s.connected = false;
        s.state = 'EXPIRED';
        s.error = 'WAITING_ENDED';
        s.room = s.seat = null;
        this.emit('session', s, { type: 'Error', code: s.error, message: '上一轮试航已结束，请重新匹配' });
      }
      return;
    }
    room.phase = 'RUNNING';
    room.matchId = randomUUID();
    room.phaseEpoch++;
    room.simAt = room.startAt;
    const newSeed = this.newSeed();
    const launchSeed = newSeed === room.world.seed ? newSeed % 2147483646 + 1 : newSeed;
    room.alive = room.total = room.seats.size;
    room.localTrial = false;
    room.localSolo = this.localSingle && room.total === 1;
    room.world = room.localSolo||this.share ? localWorld(launchSeed, false) : createWorld(launchSeed);
    room.lane=this.share&&!room.localSolo?new SessionClock(room,this.share,false,this.now):null;
    const fleet = [];
    const entries = [];
    let soloAuth;
    for (const seat of room.seats.values()) {
      if (room.localSolo) {
        localSeat(seat);
        seat.session.soloAt = this.now;
        soloAuth = seat.session.soloAuth;
        this.sessions.delete(seat.session);
        this.rooms.delete(room.roomId);
      } else if(room.lane) {
        localSeat(seat);seat.lastMark=-Infinity;
        room.lane.admit(seat,this.now);
        if(!online(seat.session))room.lane.online(seat,false,this.now);
      } else {
        resetVessel(room, seat, fleet);
        fleet.push(seat.sim);
      }
      seat.session.state = 'RUNNING';
      entries.push({ ...seat.profile, seatId: seat.seatId, resultToken: seat.session.resultToken });
    }
    room.lane?.hub.refresh(this.now,true);
    if (this.store) this.#write(room, this.store.begin({
      matchId: room.matchId, roomId: room.roomId, seed: room.world.seed, entries, soloAuth
    }));
    room.rosterRevision++;
    this.#event(room, { type: 'MatchStart', seed: room.world.seed, alive: room.alive, total: room.total,
      rosterRevision: room.rosterRevision, entries: this.roster(room) });
    if (!room.localSolo) this.#roster(room, false);
  }

  async #readBack(room, settled) {
    // An interrupted acknowledgement does not imply rollback. Trust only
    // the exact outcome returned for every participant in this transaction.
    if (!settled.length || !this.store.result) throw new Error('No receipt');
    const records = await Promise.all(settled.map(async ({ session, result }) => {
      const stored = await this.store.result({ matchId: room.matchId, resultToken: session.resultToken });
      const saved = stored.result;
      if (!saved || !['seatId', 'status', 'matchId', 'tick', 'survivalTicks', 'reason', 'wasAssisted',
        'ship', 'displayName', 'avatarId', 'avatarSetVersion', 'waves', 'largest', 'perfect']
        .every(field => saved[field] === result[field])) throw new Error('Unconfirmed result');
      return stored;
    }));
    return records[0];
  }

  #write(room, operation, settled = []) {
    room.writes = (room.writes ?? 0) + 1;
    const task = operation.catch(() => this.#readBack(room, settled)).then(() => {
      for (const { session, result } of settled) {
        result.saved = true;
        this.emit('session', session, { type: 'ResultSaved', matchId: room.matchId, result: { ...result } });
      }
    }).catch(() => {
      // No speculative second write after an unknown commit outcome.
      // Existing voyages keep sailing. Further matching waits for recovery.
      this.storageErrors++;
      this.pause();
      room.saveError = true;
      for (const { session } of settled.length ? settled : room.seats.values()) {
        this.emit('session', session, { type: 'Error', code: 'RESULT_PENDING', message: '成绩暂未确认，请稍后查询回执' });
      }
    }).finally(() => {
      this.pending.delete(task);
      if (!--room.writes && room.phase === 'FINALIZING') this.#close(room);
    });
    this.pending.add(task);
  }

  #close(room) {
    room.phase = 'CLOSED';
    this.rooms.delete(room.roomId);
    this.#release(room);
  }

  #release(room) {
    if (room.phase !== 'CLOSED') return;
    for (const seat of room.seats.values()) if (this.sessions.has(seat.session)) return;
    // The gateway may still retain the small records for receipt queries.
    for (const seat of room.seats.values()) seat.sim = null;
    const { seed, tick } = room.world;
    room.world = { seed, tick, waiting: false, monsters: [], splashes: [], supplies: [] };
  }

  #flushReview(room) {
    if (!room.review.length) return;
    if (this.store?.review) {
      const segment = { matchId: room.matchId, tick: room.world.tick, events: room.review };
      this.store.review(segment).catch(() => { this.reviewErrors++; });
    }
    room.review = [];
    room.lastReview = room.world.tick;
  }

  #settle(room, seats, status, tick=room.world.tick) {
    const valid = status === 'SUNK';
    for (const seat of seats) {
      const { session, seatId, waves, largest, perfect, wasAssisted } = seat;
      const reason = valid ? seat.sim.reason : status === 'TIMEOUT' ? '离线超时'
        : status === 'ABORTED' ? '对局服务中断' : '主动退出';
      clearInput(seat);
      if(seat.sim)seat.sim.dead = true;
      if (valid || status === 'ABORTED') session.state = 'FINISHED';
      seat.result = {
        ...seat.profile, seatId, shipType: seat.ship, source: 'coop', matchId: room.matchId,
        status, valid, tick, survivalTicks: valid ? tick : null, reason,
        waves, largest, perfect, wasAssisted, saved: false
      };
      room.alive--;
      if(valid&&room.lane)room.lane.hub.remove(seat.seatId,this.now);
    }
    if (!room.alive) room.phase = 'FINALIZING';
    // All terminal boats in one physics step have reached the same rank
    // boundary before emitting the first private card or database transaction.
    const rows = this.standings(room);
    for (const seat of seats) {
      this.#event(room, { type: valid ? 'Sunk' : 'Abandoned', seatId: seat.seatId, lifeId: seat.lifeId,
        reason: seat.result.reason, status, alive: room.alive, total: room.total });
      if (seat.session.state === 'FINISHED') this.emit('session', seat.session, {
        type: 'PersonalResult', result: { ...seat.result }, rows, matchId: room.matchId
      });
    }
    this.#roster(room);
    if (this.store) this.#write(room, this.store.seal({
      matchId: room.matchId, tick, results: seats.map(seat => ({ ...seat.result }))
    }), seats);
    if (!room.alive) {
      this.#flushReview(room);
      this.#event(room, { type: 'FinalStandings', rows, total: room.total, alive: 0 });
      if (!this.store) this.#close(room);
    }
  }

  #inspect(room) {
    const lane=room.lane;
    if(!lane||lane.trial||lane.busy||lane.failed||room.phase!=='RUNNING'||room.localSolo||
       !(lane.check||room.alive===1||lane.through-lane.auditAt>=3600)||lane.through<=lane.auditAt||this.now<lane.nextCheck)return;
    const spec=lane.spec();
    // Freeze exactly the stamped prefix. Inputs arriving during replay
    // belong to the next suffix and remain usable during a solo transfer.
    const count=spec.rows.length;
    spec.rows=spec.rows.slice();
    lane.check=false;lane.busy=true;lane.nextCheck=this.now+450;
    const job=this.share.verify(spec).then(data=>{
      if(room.phase!=='RUNNING'||lane!==room.lane)return;
      lane.snapshot=data.snapshot;lane.tape.splice(0,count);lane.auditAt=spec.through;
      for(const event of data.events)room.review.push(event);
      const byTick=new Map();
      for(const loss of data.dead){
        const seat=room.seats.get(loss.seatId);
        if(!seat||seat.result)continue;
        for(const name of ['sim','waves','perfect','largest','wasAssisted'])seat[name]=loss[name];
        if(!byTick.has(loss.tick))byTick.set(loss.tick,[]);
        byTick.get(loss.tick).push(seat);
      }
      for(const [at,group] of byTick)this.#settle(room,group,'SUNK',at);
      if(room.phase!=='RUNNING'||room.alive!==1)return;
      const remaining=[...room.seats.values()].find(a=>!a.result);
      if(!remaining||!online(remaining.session))return;
      const match=lane.snapshot.seats.find(t=>t.seatId===remaining.seatId);
      if(!match||lane.snapshot.seats.length!==1)return;
      // Finish the short interval since the worker read its snapshot. Do
      // not skip a single physical step or reroll a pending attack.
      if(lane.through-lane.auditAt>120){lane.check=true;return}
      const tail=audit(lane.spec());
      if(tail.dead.length){
        const loss=tail.dead[0];
        for(const k of ['sim','waves','perfect','largest','wasAssisted'])remaining[k]=loss[k];
        this.#settle(room,[remaining],'SUNK',loss.tick);return;
      }
      this.#detach(room,remaining,tail.snapshot);
    }).catch(()=>{
      lane.failed=true;this.storageErrors++;this.pause();
      for(const a of room.seats.values())this.emit('session',a.session,{type:'Error',code:'RESULT_PENDING',message:'航程核验未完成，未写入未确认的成绩'});
    }).finally(()=>{lane.busy=false;this.pending.delete(job)});
    this.pending.add(job);
  }

  #detach(room,a,snapshot){
    const s=a.session;
    const tick=snapshot.w.tick;
    room.carry=snapshot;
    room.lane=null;room.localSolo=true;
    room.world=localWorld(snapshot.w.seed,false,tick);
    room.phaseEpoch++;s.soloAt=this.now;
    this.rooms.delete(room.roomId);
    this.#flushReview(room);
    for(const other of room.seats.values())this.sessions.delete(other.session);
    const ready=()=>{
      if(s.connected)this.share.handoff(s);
      for(const other of room.seats.values()){
        if(other!==a&&other.session.connected)this.emit('session',other.session,{type:'Offshore',matchId:room.matchId});
      }
    };
    // The database writer serializes this behind the verified terminal
    // rows. The receipt must exist before dropping the final socket.
    const req={matchId:room.matchId,seatId:a.seatId,authHash:s.soloAuth,snapshot};
    const commit=this.store?this.store.detach(req):Promise.resolve(tick);
    const pending=commit.then(cut=>{
      if(cut!==tick)throw Error('invalid cut');
      ready();
    }).catch(async()=>{
      const saved=await this.store?.soloPermit({matchId:room.matchId,resultToken:s.resultToken,authHash:s.soloAuth}).catch(()=>null);
      if(saved?.snapshot?.w.tick===tick){ready();return}
      this.storageErrors++;this.pause();
      this.emit('session',s,{type:'Error',code:'SERVICE_INTERRUPTED',message:'未能确认独航存档，请稍后查看成绩'});
    }).finally(()=>this.pending.delete(pending));
    this.pending.add(pending);
  }

  #step(room) {
    const { world } = room;
    const waiting = room.phase === 'WAITING';
    const ships = [];
    const masks = new Map();
    for (const seat of room.seats.values()) {
      if (seat.result || seat.respawnAt) continue;
      const command = seat.commands.shift();
      if (command) {
        seat.blockedSails &= command.mask;
        seat.mask = command.mask & ~seat.blockedSails;
        seat.lastInputSeq = command.seq;
      }
      const mask = online(seat.session) ? seat.mask : -1;
      if (mask < 0) seat.wasAssisted = true;
      if (!waiting && mask !== seat.applied) {
        room.review.push([world.tick + 1, seat.seatId, mask]);
        seat.applied = mask;
      }
      ships.push(seat.sim);
      masks.set(seat.seatId, mask);
    }
    for (const event of stepWorld(world, ships, masks)) this.#event(room, event);
    const sunk = [];
    let change = false;
    for (const seat of room.seats.values()) {
      if (seat.result) continue;
      if (seat.respawnAt) {
        if (seat.respawnAt <= world.tick && this.now < room.startAt) {
          resetVessel(room, seat, vessels(room));
          this.#event(room, { type: 'Respawn', seatId: seat.seatId, lifeId: seat.lifeId });
          change = true;
        }
        continue;
      }
      const { dead, event } = seat.sim;
      if (!waiting && event?.tick === world.tick) {
        seat.waves++;
        seat.largest = Math.max(seat.largest, event.height);
        if (event.quality === 'perfect') seat.perfect++;
      }
      if (!dead) continue;
      if (waiting) {
        seat.respawnAt = world.tick + RESPAWN;
        clearInput(seat);
        this.#event(room, { type: 'Sunk', seatId: seat.seatId, lifeId: seat.lifeId,
          reason: seat.sim.reason, respawnAt: seat.respawnAt });
        change = true;
      } else sunk.push(seat);
    }
    if (change) this.#roster(room);
    if (sunk.length) this.#settle(room, sunk, 'SUNK');
    if (room.review.length >= 128 || world.tick - room.lastReview >= 300) this.#flushReview(room);
    this.onStep(room);
  }

  advance(now) {
    if (!Number.isFinite(now)) throw new Error('Invalid monotonic time');
    this.now = Math.max(now, this.now);
    for (const s of this.sessions) {
      if (expired(s, this.now)) this.#drop(s, true);
      else if (online(s) && this.now - s.lastConfirmedAt > this.silentMs) {
        s.silent = true;
        this.#link(s, true);
      }
    }
    let steps = 0;
    let backlog = 0;
    for (const room of this.rooms.values()) {
      if (!active(room)) continue;
      const until = room === this.waiting ? Math.min(this.now, room.startAt) : this.now;
      const goal = elapsedTicks(until - room.simAt);
      if(room.lane){
        room.lane.advance(this.now,goal);
        if(room.phase==='RUNNING')this.#inspect(room);
        if(room.world.tick-room.lastReview>=300)this.#flushReview(room);
        continue;
      }
      if (room.localTrial) {
        room.world.tick = goal;
        continue;
      }
      let used = 0;
      while (room.world.tick < goal && used < this.maxSteps && active(room)) {
        this.#step(room);
        used++;
      }
      steps = Math.max(steps, used);
      if (active(room)) backlog = Math.max(backlog, goal - room.world.tick);
    }
    // Close admissions at the boundary even during catch-up. Never skip
    // physics steps to clear debt or create another simultaneous lobby.
    while (this.window && this.now >= this.window.startAt) {
      const at = this.window.startAt;
      const room = this.waiting;
      if (room && room.world.tick < elapsedTicks(at - room.simAt)) break;
      this.waiting = this.window = null;
      if (room) this.#launch(room);
      if (!this.queue.length) break;
      this.#open(at);
      for (const s of this.queue) s.reserved = false;
      this.#allocate();
    }
    return { steps, backlog };
  }

  async drain() { while(this.pending.size)await Promise.all(this.pending); }

  abort() {
    this.pause();
    for (const room of this.rooms.values()) {
      if (room.phase === 'RUNNING') {
        this.#settle(room, Array.from(room.seats.values()).filter(seat => !seat.result), 'ABORTED');
      }
    }
    for (const s of this.sessions) {
      if (s.state === 'QUEUED' || s.state === 'WAITING') {
        this.emit('session', s, { type: 'Error', code: 'SERVICE_INTERRUPTED', message: '对局服务中断，请重新匹配' });
        this.#drop(s, false);
      }
    }
  }
}
