import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { playable } from '../src/catalog.js';
import { CoopError, rankRows } from './coop-store.mjs';

const { filename, classicFilename, rules, started } = workerData;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const conflict = () => new CoopError('REQUEST_CONFLICT', 409, '同一请求或航次已有不同记录');
const unavailable = () => new CoopError('BOARD_UNAVAILABLE', 503, '全服排名暂不可用，请稍后重试');
function check(test, code = 'INVALID_REQUEST', message = '合作成绩请求无效') {
  if (!test) throw new CoopError(code, 400, message);
}

if (!filename || !rules || (classicFilename && filename !== ':memory:' && resolve(filename) === resolve(classicFilename))) {
  throw new Error('Invalid cooperative store configuration');
}
const db = new DatabaseSync(filename);
if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='runs'").get()) throw new Error('Refusing to write a classic store');
db.exec(`
  PRAGMA busy_timeout=2500;
  PRAGMA foreign_keys=ON;
  PRAGMA trusted_schema=OFF;
  PRAGMA journal_mode=WAL;
  PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS sailors (
    browser_hash TEXT PRIMARY KEY, name TEXT NOT NULL, avatar INTEGER NOT NULL CHECK(avatar BETWEEN 1 AND 3),
    version INTEGER NOT NULL CHECK(version=1), expires INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS sailors_expiry ON sailors(expires);
  CREATE TABLE IF NOT EXISTS matches (
    match_id TEXT PRIMARY KEY, room_id TEXT NOT NULL, rules TEXT NOT NULL, seed INTEGER NOT NULL,
    players INTEGER NOT NULL CHECK(players BETWEEN 1 AND 30), fingerprint TEXT NOT NULL,
    started INTEGER NOT NULL, ended INTEGER, tick INTEGER NOT NULL DEFAULT 0,
    phase TEXT NOT NULL DEFAULT 'RUNNING' CHECK(phase IN ('RUNNING','CLOSED','ABORTED'))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS seats (
    match_id TEXT NOT NULL REFERENCES matches, seat_id INTEGER NOT NULL CHECK(seat_id BETWEEN 1 AND 30),
    token_hash TEXT UNIQUE NOT NULL, ship TEXT NOT NULL, name TEXT NOT NULL, avatar INTEGER NOT NULL, version INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'ALIVE' CHECK(status IN ('ALIVE','SUNK','LEFT','TIMEOUT','ABORTED')),
    end_tick INTEGER, reason TEXT, assisted INTEGER NOT NULL DEFAULT 0,
    waves INTEGER NOT NULL DEFAULT 0, largest REAL NOT NULL DEFAULT 0, perfect INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(match_id,seat_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS published (
    id INTEGER PRIMARY KEY, match_id TEXT NOT NULL, seat_id INTEGER NOT NULL, receipt TEXT UNIQUE NOT NULL,
    ship TEXT NOT NULL, rules TEXT NOT NULL, ticks INTEGER NOT NULL CHECK(ticks>0), posted INTEGER NOT NULL,
    UNIQUE(match_id,seat_id), FOREIGN KEY(match_id,seat_id) REFERENCES seats
  ) STRICT;
  CREATE INDEX IF NOT EXISTS coop_history ON published(ship,ticks DESC,posted,id);
  CREATE INDEX IF NOT EXISTS coop_version ON published(ship,rules,ticks DESC,posted,id);
  CREATE TABLE IF NOT EXISTS requests (
    request_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, receipt TEXT NOT NULL REFERENCES published(receipt)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS review_segments (
    id INTEGER PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches, tick INTEGER NOT NULL,
    created INTEGER NOT NULL, data TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS review_age ON review_segments(created);
  CREATE TABLE IF NOT EXISTS solo_permits (
    match_id TEXT PRIMARY KEY REFERENCES matches, auth_hash TEXT NOT NULL,
    expires INTEGER NOT NULL, submission TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS solo_cuts (
    match_id TEXT PRIMARY KEY REFERENCES solo_permits, seat_id INTEGER NOT NULL,
    cut INTEGER NOT NULL CHECK(cut>=0), checkpoint TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS pending_solo ON solo_permits(expires) WHERE submission IS NULL;
`);

function write(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// The seed and two capability hashes are enough to verify a detached
// voyage after a restart, but only with precisely the same physics.
const permits = db.prepare('SELECT count(*) n FROM solo_permits WHERE submission IS NULL');
const expiredPermits = 'SELECT match_id FROM solo_permits WHERE expires<? AND submission IS NULL';
function expireSolo(now) {
  db.prepare(`UPDATE seats SET status='TIMEOUT',reason='本地航次核验已过期',end_tick=0
    WHERE status='ALIVE' AND match_id IN (` + expiredPermits + ')').run(now);
  db.prepare(`UPDATE matches SET phase='CLOSED',ended=? WHERE phase='RUNNING'
    AND match_id IN (` + expiredPermits + ')').run(now, now);
  db.prepare("UPDATE solo_permits SET submission='TIMEOUT' WHERE expires<? AND submission IS NULL").run(now);
}

// A shared ocean cannot be recovered by replaying one boat. Keep completed
// seats and discard only the live, unverified ones on an interrupted match.
write(() => {
  expireSolo(started);
  db.prepare(`UPDATE matches SET phase='ABORTED',ended=? WHERE phase='RUNNING'
    AND (rules<>? OR match_id NOT IN (SELECT match_id FROM solo_permits WHERE submission IS NULL))`)
    .run(started, rules);
  db.exec(`UPDATE seats SET status='ABORTED',reason='对局服务中断，本次未完成的航程不计成绩'
    WHERE status='ALIVE' AND match_id IN (SELECT match_id FROM matches WHERE phase='ABORTED');
    UPDATE solo_permits SET submission='ABORTED' WHERE submission IS NULL
    AND match_id IN (SELECT match_id FROM matches WHERE phase='ABORTED')`);
});

const match = db.prepare('SELECT * FROM matches WHERE match_id=?');
const owner = db.prepare(`SELECT s.*,m.rules,m.phase,m.tick,m.seed,m.started,p.id,p.receipt,p.posted,
  v.auth_hash,v.expires,v.submission,
  EXISTS(SELECT 1 FROM solo_cuts c WHERE c.match_id=s.match_id AND c.seat_id<>s.seat_id) AS offshore
  FROM seats s
  JOIN matches m USING(match_id) LEFT JOIN published p USING(match_id,seat_id)
  LEFT JOIN solo_permits v ON v.match_id=s.match_id AND NOT EXISTS
    (SELECT 1 FROM solo_cuts c WHERE c.match_id=s.match_id AND c.seat_id<>s.seat_id)
  WHERE s.match_id=? AND s.token_hash=?`);
const entries = db.prepare('SELECT * FROM seats WHERE match_id=? ORDER BY seat_id');
const insertSeat = db.prepare(`INSERT INTO seats(match_id,seat_id,token_hash,ship,name,avatar,version)
  VALUES(?,?,?,?,?,?,?)`);
const sealSeat = db.prepare(`UPDATE seats SET status=?,end_tick=?,reason=?,assisted=?,waves=?,largest=?,perfect=?
  WHERE match_id=? AND seat_id=? AND status='ALIVE'`);

function begin({ matchId, roomId, seed, players, soloAuth }, now) {
  const fingerprint = digest(soloAuth ? [roomId, seed, rules, players, soloAuth] : [roomId, seed, rules, players]);
  const old = match.get(matchId);
  if (old && old.fingerprint !== fingerprint) throw conflict();
  if (old) return { matchId, phase: old.phase };
  db.prepare(`INSERT INTO matches(match_id,room_id,rules,seed,players,fingerprint,started) VALUES(?,?,?,?,?,?,?)`)
    .run(matchId, roomId, rules, seed, players.length, fingerprint, now);
  for (const player of players) {
    const { seatId, tokenHash, ship, displayName, avatarId, avatarSetVersion } = player;
    check(playable.includes(ship) && [1, 2, 3].includes(avatarId) && avatarSetVersion === 1);
    insertSeat.run(matchId, seatId, tokenHash, ship, displayName, avatarId, avatarSetVersion);
  }
  if (soloAuth !== undefined) {
    check(players.length === 1 && typeof soloAuth === 'string' && /^[0-9a-f]{64}$/.test(soloAuth));
    db.prepare('INSERT INTO solo_permits(match_id,auth_hash,expires) VALUES(?,?,?)')
      .run(matchId, soloAuth, now + 7200000);
  }
  return { matchId, phase: 'RUNNING' };
}

function seal({ matchId, tick, results }, now) {
  check(Number.isSafeInteger(tick) && tick >= 0 && results.length > 0 && results.length <= 30);
  const before = entries.all(matchId);
  for (const result of results) {
    const { seatId, status, reason, survivalTicks, wasAssisted, waves = 0, largest = 0, perfect = 0 } = result;
    check(['SUNK', 'LEFT', 'TIMEOUT', 'ABORTED'].includes(status));
    check(status === 'SUNK' ? survivalTicks === tick && tick > 0 : survivalTicks == null);
    const old = before.find(row => row.seat_id === seatId);
    check(old);
    const values = [status, tick, reason, Number(!!wasAssisted), waves, largest, perfect];
    if (old.status !== 'ALIVE') {
      const stored = [old.status, old.end_tick, old.reason, old.assisted, old.waves, old.largest, old.perfect];
      if (values.some((v, i) => v !== stored[i])) throw conflict();
    } else if (!sealSeat.run(...values, matchId, seatId).changes) throw conflict();
  }
  const all = entries.all(matchId);
  const phase = all.some(row => row.status === 'ALIVE') ? 'RUNNING'
    : all.some(row => row.status === 'ABORTED') ? 'ABORTED' : 'CLOSED';
  db.prepare(`UPDATE matches SET tick=max(tick,?),phase=?,ended=coalesce(ended,?) WHERE match_id=?`)
    .run(tick, phase, phase === 'RUNNING' ? null : now, matchId);
  return { matchId, phase };
}

function own(data) {
  const seat = owner.get(data.matchId, data.tokenHash);
  if (!seat) throw new CoopError('RESULT_NOT_FOUND', 404, '无法查到本人航次');
  return seat;
}
function profile(row) {
  return {
    ship: row.ship, shipType: row.ship, displayName: row.name, avatarId: row.avatar,
    avatarSetVersion: row.version, source: 'coop'
  };
}
function standing(row, tick) {
  const survivalTicks = row.status === 'ALIVE' ? tick : row.status === 'SUNK' ? row.end_tick : null;
  return { ...profile(row), seatId: row.seat_id, status: row.status, survivalTicks };
}
function result(data) {
  const seat = own(data);
  const { match_id: matchId, status, phase, tick, reason, receipt, waves, largest, perfect, assisted } = seat;
  const rows = rankRows(entries.all(matchId).map(row => standing(row, tick)));
  const record = status === 'ALIVE' ? null : {
    ...standing(seat, tick), reason, waves, largest, perfect, wasAssisted: !!assisted,
    valid: status === 'SUNK', tick: seat.end_tick, matchId, saved: true
  };
  return { matchId, phase, result: record, rows, published: !!receipt, receipt, tick,
    ...(seat.offshore ? { offshore:true } : {}),
    ...(seat.auth_hash ? { localSolo: true, seatId: seat.seat_id } : {}) };
}

function detach({matchId,seatId,authHash,snapshot},now){
  const game=match.get(matchId);
  const live=entries.all(matchId).filter(a=>a.status==='ALIVE');
  check(game&&game.rules===rules&&game.phase==='RUNNING'&&live.length===1&&live[0].seat_id===seatId);
  check(typeof authHash==='string'&&/^[0-9a-f]{64}$/.test(authHash)&&snapshot.w.seed===game.seed&&
    !snapshot.w.waiting&&snapshot.w.tick>=game.tick&&snapshot.seats.length===1&&
    snapshot.seats[0].seatId===seatId&&snapshot.seats[0].ship===live[0].ship);
  const checkpoint=JSON.stringify(snapshot);
  const old=db.prepare('SELECT * FROM solo_cuts JOIN solo_permits USING(match_id) WHERE match_id=?').get(matchId);
  if(old){
    if(old.seat_id!==seatId||old.checkpoint!==checkpoint||old.auth_hash!==authHash)throw conflict();
    return old.cut;
  }
  db.prepare('INSERT INTO solo_permits(match_id,auth_hash,expires) VALUES(?,?,?)')
    .run(matchId,authHash,now+7200000);
  db.prepare('INSERT INTO solo_cuts(match_id,seat_id,cut,checkpoint) VALUES(?,?,?,?)')
    .run(matchId,seatId,snapshot.w.tick,checkpoint);
  db.prepare('UPDATE matches SET tick=? WHERE match_id=?').run(snapshot.w.tick,matchId);
  return snapshot.w.tick;
}
function soloPermit(data, now) {
  const seat = own(data);
  if (!seat.auth_hash || seat.auth_hash !== data.authHash) {
    throw new CoopError('RESULT_NOT_FOUND', 404, '无法查到本人航次');
  }
  if (seat.status !== 'SUNK' && (seat.status !== 'ALIVE' || seat.rules !== rules || now > seat.expires)) {
    throw new CoopError('SOLO_EXPIRED', 410, '本地航次已退出、过期或规则已更新');
  }
  const prior=db.prepare('SELECT checkpoint FROM solo_cuts WHERE match_id=? AND seat_id=?').get(seat.match_id,seat.seat_id);
  return { ship: seat.ship, seed: seat.seed, seatId: seat.seat_id,
    ...(prior?{snapshot:JSON.parse(prior.checkpoint)}:{}),
    ageMs: now - seat.started, digest: seat.submission };
}

function sealSolo(data, now, leaving = false) {
  const permit = soloPermit(data, now);
  if (permit.digest) {
    if (!leaving && data.digest !== permit.digest) throw conflict();
    return result(data);
  }
  const { matchId } = data;
  const final = leaving ? { reason: '主动退出', status: 'LEFT', survivalTicks: null }
    : { ...data.result, status: 'SUNK' };
  const tick = final.survivalTicks ?? 0;
  if (!leaving) {
    check(typeof data.digest === 'string' && /^[0-9a-f]{64}$/.test(data.digest));
    check(tick > 0 && tick <= Math.floor(permit.ageMs * 60 / 1000) + 1);
  }
  seal({ matchId, tick, results: [{ ...final, seatId: permit.seatId }] }, now);
  db.prepare('UPDATE solo_permits SET submission=? WHERE match_id=?')
    .run(leaving ? 'LEFT' : data.digest, matchId);
  return result(data);
}

// Take a fresh read-only snapshot per merged query. A missing, replaced or
// unhealthy classic file cannot silently turn the combined view into coop-only.
function classicRows(ship, target) {
  let classic;
  try {
    if (!classicFilename) throw unavailable();
    classic = new DatabaseSync(classicFilename, { readOnly: true });
    classic.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=250; BEGIN');
    const rows = classic.prepare(`SELECT id,name,ticks,finished AS posted FROM runs
      WHERE ship=? AND ticks IS NOT NULL ORDER BY ticks DESC,finished,id LIMIT 10`).all(ship);
    const ahead = target ? classic.prepare(`SELECT count(*) n FROM runs
      WHERE ship=? AND (ticks>? OR (ticks=? AND finished<=?))`)
      .get(ship, target.end_tick, target.end_tick, target.posted).n : 0;
    classic.exec('COMMIT');
    return { rows: rows.map(row => ({ ...row, ship, source: 'classic', avatar: 0, version: 0 })), ahead };
  } catch {
    throw unavailable();
  } finally {
    classic?.close();
  }
}

function historyRow(item, rank, me) {
  return { ...profile(item), source: item.source, status: 'SUNK', rank, survivalTicks: item.ticks, me };
}
function board({ ship, scope, matchId, tokenHash }, now) {
  check(playable.includes(ship) && (scope === 'all' || scope === 'rules'));
  const self = matchId ? own({ matchId, tokenHash }) : null;
  if (self) check(self.ship === ship);
  const versionRules = self?.rules ?? rules;
  const target = self?.status === 'SUNK' ? { ...self, posted: self.posted ?? now } : null;
  const old = scope === 'all' ? classicRows(ship, target) : { rows: [], ahead: 0 };
  const filter = scope === 'all' ? 'p.ship=?' : 'p.ship=? AND p.rules=?';
  const args = scope === 'all' ? [ship] : [ship, versionRules];
  const recent = db.prepare(`SELECT p.id,p.ship,p.ticks,p.posted,s.name,s.avatar,s.version,'coop' AS source
    FROM published p JOIN seats s USING(match_id,seat_id)
    WHERE ` + filter + ' ORDER BY p.ticks DESC,p.posted,p.id LIMIT 10').all(...args);
  // Exact timestamp ties use classic first, then the original numeric source ID.
  const rows = [...old.rows, ...recent].sort((a, b) => b.ticks - a.ticks || a.posted - b.posted
    || (a.source === b.source ? a.id - b.id : a.source === 'classic' ? -1 : 1))
    .slice(0, 10).map((item, i) => historyRow(item, i + 1, item.source === 'coop' && item.id === self?.id));
  let me = null;
  if (target) {
    const ahead = db.prepare('SELECT count(*) n FROM published p WHERE ' + filter
      + ' AND (p.ticks>? OR (p.ticks=? AND (p.posted,p.id)<(?,?)))')
      .get(...args, target.end_tick, target.end_tick, target.posted, target.id ?? Number.MAX_SAFE_INTEGER).n;
    me = { ...historyRow({ ...target, source: 'coop', ticks: target.end_tick }, 1 + old.ahead + ahead, true),
      estimated: !target.receipt };
  }
  return { ship, scope, rows, me, version: digest([ship, scope, versionRules, rows, me]).slice(0, 16) };
}

function publish(data, now) {
  const { requestId, scope, matchId } = data;
  check(typeof requestId === 'string' && /^[\w.:-]{1,96}$/.test(requestId) && ['all', 'rules'].includes(scope));
  const seat = own(data);
  if (seat.status === 'ALIVE') throw new CoopError('RESULT_PENDING', 409, '本次航行仍在进行');
  if (seat.status !== 'SUNK') throw new CoopError('RESULT_INVALID', 409, '本次航行无可公开成绩');
  const fingerprint = digest([matchId, seat.seat_id, scope]);
  const receipt = write(() => {
    const previous = db.prepare('SELECT * FROM requests WHERE request_id=?').get(requestId);
    if (previous && previous.fingerprint !== fingerprint) throw conflict();
    if (previous) return previous.receipt;
    const key = seat.receipt ?? randomBytes(18).toString('base64url');
    if (!seat.receipt) db.prepare(`INSERT INTO published(match_id,seat_id,receipt,ship,rules,ticks,posted)
      VALUES(?,?,?,?,?,?,?)`).run(matchId, seat.seat_id, key, seat.ship, seat.rules, seat.end_tick, now);
    db.prepare('INSERT INTO requests(request_id,fingerprint,receipt) VALUES(?,?,?)').run(requestId, fingerprint, key);
    return key;
  });
  // Committing the receipt and displaying a fresh rank are independent.
  let view = null;
  try { view = board({ ...data, ship: seat.ship }, now); } catch {}
  return { receipt, published: true, board: view };
}

let nextSweep = 0;
function review({ matchId, tick, events }, now) {
  const payload = JSON.stringify(events);
  check(Buffer.byteLength(payload) <= 256 * 1024);
  db.prepare('INSERT INTO review_segments(match_id,tick,created,data) VALUES(?,?,?,?)').run(matchId, tick, now, payload);
  if (now >= nextSweep) {
    db.prepare('DELETE FROM review_segments WHERE created<? OR id <= (SELECT max(id)-10000 FROM review_segments)')
      .run(now - 86400000);
    nextSweep = now + 60000;
  }
}

// Only a digest reaches SQLite. Identity changes never rewrite a seat or
// reveal the browser that saved the name to other people on that voyage.
const findSailor = db.prepare(`SELECT name AS displayName, avatar AS avatarId, version AS avatarSetVersion
  FROM sailors WHERE browser_hash=? AND expires>?`);
const pruneSailors = db.prepare('DELETE FROM sailors WHERE expires<=?');
pruneSailors.run(started);
function saveSailor({ key, profile, ttl }, now) {
  pruneSailors.run(now);
  if (!profile) {
    db.prepare('DELETE FROM sailors WHERE browser_hash=?').run(key);
    return null;
  }
  db.prepare(`INSERT INTO sailors(browser_hash,name,avatar,version,expires) VALUES(?,?,?,?,?)
    ON CONFLICT(browser_hash) DO UPDATE SET name=excluded.name,avatar=excluded.avatar,
      version=excluded.version,expires=excluded.expires`)
    .run(key, profile.displayName, profile.avatarId, profile.avatarSetVersion, now + ttl);
  return findSailor.get(key, now);
}

const handlers = {
  sailor: ({ key }, now) => findSailor.get(key, now) ?? null,
  saveSailor: (data, now) => write(() => saveSailor(data, now)),
  detach: (data, now) => write(() => detach(data, now)),
  begin: (data, now) => write(() => begin(data, now)),
  seal: (data, now) => write(() => seal(data, now)),
  soloPermit,
  sealSolo: (data, now) => write(() => sealSolo(data, now)),
  leaveSolo: (data, now) => write(() => sealSolo(data, now, true)),
  expireSolo: (_, now) => write(() => expireSolo(now)),
  review, board, result, publish,
  health() { db.prepare('SELECT 1 FROM matches LIMIT 1').get(); return { ok: true }; },
  close() { db.close(); }
};
parentPort.on('message', ({ op, data, id, now }) => {
  try {
    const value = handlers[op](data, now);
    const count = op === 'close' || op === 'review' ? undefined : permits.get().n;
    parentPort.postMessage({ id, value, permits: count });
  } catch (error) {
    const safe = error instanceof CoopError ? error : op === 'board' ? unavailable()
      : new CoopError('STORE_UNAVAILABLE', 503, '合作成绩服务暂不可用，请稍后查询回执');
    parentPort.postMessage({ id, error: { code: safe.code, status: safe.status, message: safe.message } });
  }
  if (op === 'close') parentPort.close();
});
