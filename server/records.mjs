import { rules } from './rules.mjs';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { accessSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { playable } from '../src/catalog.js';

// Catch an incomplete release on startup rather than after the first voyage.
const VERIFIER = new URL('./verify.mjs', import.meta.url);
accessSync(VERIFIER);
const LIFETIME = 2 * 60 * 60 * 1000;
const MAX_TICKS = 30 * 60 * 60;
const MAX_CHANGES = 32768;
const BUSY = '正在核验其他航次，请稍后重试';
const USED = '这次航行已记录，请勿重复提交';
const hash = value => createHash('sha256').update(value).digest('hex');

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function check(ok, status, message) {
  if (!ok) throw new RequestError(status, message);
}

function checkShip(ship) {
  check(typeof ship === 'string' && playable.includes(ship), 400, '请选择一种有效船型');
}

export function normalizeName(value) {
  const message = '昵称限 1 至 12 字，首字用文字或数字，可含空格、点、短横线和下划线';
  check(typeof value === 'string' && value.length <= 64 && !/[\p{C}\p{Default_Ignorable_Code_Point}]/u.test(value), 400, message);
  const name = value.normalize('NFKC').trim().replace(/ +/g, ' ');
  check(/^[\p{L}\p{Nd}][\p{L}\p{Nd} ._·-]{0,11}$/u.test(name), 400, message);
  return name;
}

function packInputs(ticks, inputs, ship) {
  const message = '操舵记录不完整，无法核验';
  check(Number.isSafeInteger(ticks) && ticks > 0 && ticks <= MAX_TICKS, 400, '航行时长超出可核验范围');
  check(Array.isArray(inputs) && inputs.length > 0 && inputs.length <= MAX_CHANGES, 400, message);
  // Store one unsigned integer per transition rather than cloning arbitrary
  // arrays into a worker. The extra three bits are sail orders on the galleon.
  const changes = new Uint32Array(inputs.length);
  let prev = -1;
  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i];
    check(Array.isArray(item) && item.length === 2, 400, message);
    const [frame, mask] = item;
    check(Number.isSafeInteger(frame) && frame > prev && frame < ticks && (i !== 0 || frame === 0), 400, message);
    check(Number.isSafeInteger(mask) && mask >= 0 && mask <= (ship === 'galleon' ? 255 : 31), 400, message);
    changes[i] = (frame << 8) | mask;
    prev = frame;
  }
  return changes;
}

function replay(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(VERIFIER, {
      workerData: job,
      env: {}, execArgv: [],
      transferList: [job.changes.buffer],
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 }
    });
    let answer;
    let failed = false;
    const timer = setTimeout(() => {
      failed = true;
      void worker.terminate();
    }, 6000);
    worker.once('message', result => { answer = result; });
    worker.once('error', err => {
      failed = true;
      console.error('Replay worker failed', err.code ?? err.name);
    });
    worker.once('exit', code => {
      clearTimeout(timer);
      if (failed || code !== 0 || typeof answer !== 'boolean') {
        reject(new RequestError(503, '暂时无法核验，请稍后重试'));
      } else {
        resolve(answer);
      }
    });
  });
}

export function openRecords(filename, clock = Date.now) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA trusted_schema=OFF;
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, ship TEXT NOT NULL,
      seed INTEGER NOT NULL, issued INTEGER NOT NULL, name TEXT, ticks INTEGER, finished INTEGER, receipt TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_ship ON runs(ship, ticks DESC, finished, id) WHERE ticks IS NOT NULL;
    CREATE INDEX IF NOT EXISTS expiry ON runs(issued) WHERE ticks IS NULL;
  `);
  const sql = {
    health: db.prepare('SELECT id FROM runs LIMIT 1'),
    expire: db.prepare('DELETE FROM runs WHERE ticks IS NULL AND issued < ?'),
    start: db.prepare('INSERT INTO runs(token_hash,ship,seed,issued) VALUES(?,?,?,?)'),
    run: db.prepare('SELECT * FROM runs WHERE token_hash=?'),
    save: db.prepare('UPDATE runs SET name=?,ticks=?,finished=?,receipt=? WHERE id=? AND token_hash=? AND ticks IS NULL'),
    top: db.prepare('SELECT name,ticks FROM runs WHERE ship=? AND ticks IS NOT NULL ORDER BY ticks DESC, finished, id LIMIT 10'),
    ahead: db.prepare('SELECT count(*) AS n FROM runs WHERE ship=? AND ticks>?'),
    tied: db.prepare('SELECT count(*) AS n FROM runs WHERE ship=? AND ticks=? AND (finished,id)<(?,?)')
  };
  let nextSweep = 0;
  const active = new Map();
  // Serialize CPU work off the event loop. Bound both pending bytes and wait
  // time. Browsing a board remains available while other crews are replaying.
  let tail = Promise.resolve();

  function board(ship) {
    checkShip(ship);
    return { ship, rows: sql.top.all(ship) };
  }

  function start({ ship, rules: version }) {
    checkShip(ship);
    check(version === rules, 409, '海况规则已更新，请刷新页面后再开始挑战。');
    const now = clock();
    if (now >= nextSweep) {
      sql.expire.run(now - LIFETIME);
      nextSweep = now + 60000;
    }
    const ticket = randomBytes(24).toString('base64url');
    const seed = randomInt(1, 2147483647);
    sql.start.run(hash(ticket), ship, seed, now);
    return { ticket, seed };
  }

  function receiptFor(run, digest) {
    check(run.receipt === digest, 409, USED);
    const { ship, ticks, name, finished, id } = run;
    const rank = 1 + sql.ahead.get(ship, ticks).n + sql.tied.get(ship, ticks, finished, id).n;
    return { ...board(ship), rank, ticks, name };
  }

  function finish({ ticket, name: raw, ticks, inputs }) {
    check(typeof ticket === 'string' && /^[\w-]{32}$/.test(ticket), 400, '航次凭证无效');
    const key = hash(ticket);
    const run = sql.run.get(key);
    const now = clock();
    check(run && (run.ticks !== null || now - run.issued <= LIFETIME), 410, '航次凭证无效或已过期，请重新挑战');
    const name = normalizeName(raw);
    const changes = packInputs(ticks, inputs, run.ship);
    const digest = hash(JSON.stringify([ticks, name, inputs]));
    if (run.ticks !== null) return receiptFor(run, digest);
    // One tick of slack covers quantization of the clocks. Pauses and
    // network latency never add to a crew's score.
    check(ticks <= Math.floor((now - run.issued) * 60 / 1000) + 1, 422, '航行时间尚未达到申报时长');
    const pending = active.get(key);
    if (pending) {
      check(pending.digest === digest, 409, '正在核验该航次，请勿修改提交内容');
      return pending.promise;
    }
    check(active.size < 8, 503, BUSY);
    const promise = tail.then(async () => {
      check(clock() - now < 15000, 503, BUSY);
      const ok = await replay({ ship: run.ship, seed: run.seed, ticks, changes });
      check(ok, 422, '航行回放与成绩不符，请刷新后重新挑战');
      // This atomic transition also protects against a second process
      // attempting to record the same run during a restart.
      sql.save.run(name, ticks, now, digest, run.id, key);
      const result = sql.run.get(key);
      check(result, 410, '航次已过期，请重新挑战');
      return receiptFor(result, digest);
    }).finally(() => active.delete(key));
    tail = promise.catch(() => {});
    active.set(key, { promise, digest });
    return promise;
  }

  return {
    health() { sql.health.get(); return { ok: true }; },
    board, start, finish,
    async close() { await tail; db.close(); }
  };
}
