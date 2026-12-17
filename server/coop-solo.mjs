import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { CoopError } from './coop-store.mjs';

const verifier = new URL('./coop-solo-worker.mjs', import.meta.url);
const MAX_TICKS = 60 * 60 * 60;
const MAX_INPUTS = 65536;
const MAX_JOBS = 8;
const unavailable = () => new CoopError('SOLO_UNAVAILABLE', 503, '正在核验其他航程，请稍后重试');
const conflict = () => new CoopError('REQUEST_CONFLICT', 409, '本次航程已有不同的结算请求');
const invalid = () => new CoopError('SOLO_INVALID', 400, '本地航程的时长或操舵记录无效');

// Store exactly one mask per transition. Frame zero is applied *before*
// the first 1/60-second step, matching the client and the classic recorder.
function pack(ship, { ticks, inputs }, offset=0) {
  if (!Number.isSafeInteger(ticks) || ticks <= offset || ticks > MAX_TICKS
      || !Array.isArray(inputs) || !inputs.length || inputs.length > Math.min(ticks-offset, MAX_INPUTS)) throw invalid();
  const changes = new Uint32Array(inputs.length);
  const maximum = ship === 'galleon' ? 255 : 31;
  let previous = -1;
  let last = -1;
  for (let i = 0; i < inputs.length; i++) {
    const pair = inputs[i];
    if (!Array.isArray(pair) || pair.length !== 2) throw invalid();
    const [frame, mask] = pair;
    if (!Number.isInteger(frame) || frame <= previous || frame >= ticks-offset || (!i && frame !== 0)
        || !Number.isInteger(mask) || mask === last || mask < 0 || mask > maximum) throw invalid();
    changes[i] = (frame << 8) | mask;
    previous = frame;
    last = mask;
  }
  // The receipt is insensitive to whitespace and JSON object key order.
  const digest = createHash('sha256').update(String(ticks) + ':').update(changes).digest('hex');
  return { ticks, changes, digest };
}

function replay({ seed, seatId, ship, snapshot }, { ticks, changes }) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(verifier, {
      workerData: { seed, seatId, ship, ticks, changes, snapshot }, transferList: [changes.buffer],
      env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 }
    });
    let answer;
    let failed = false;
    const timeout = setTimeout(() => {
      failed = true;
      void worker.terminate();
    }, 8000);
    worker.once('message', result => { answer = result; });
    worker.once('error', () => { failed = true; });
    worker.once('exit', code => {
      clearTimeout(timeout);
      if (failed || code !== 0 || answer === undefined) reject(unavailable());
      else if (!answer || answer.survivalTicks !== ticks) {
        reject(new CoopError('SOLO_MISMATCH', 422, '航程记录与首次沉没时刻不符'));
      } else resolve(answer);
    });
  });
}

// The public finish route can request one replay, never seat settlement or a
// caller-selected seed. Serialize jobs separately from physics and SQLite.
export class SoloVerifier {
  constructor(store) {
    this.store = store;
    this.jobs = new Map();
    this.tail = Promise.resolve();
    this.closed = false;
    this.replays = 0;
  }

  async finish(credentials, payload) {
    const permit = await this.store.soloPermit(credentials);
    const packed = pack(permit.ship, payload, permit.snapshot?.w.tick||0);
    const { digest, ticks } = packed;
    if (permit.digest) {
      if (digest !== permit.digest) throw conflict();
      return this.store.result(credentials);
    }
    if (ticks > Math.floor(permit.ageMs * 60 / 1000) + 1) {
      throw new CoopError('SOLO_TOO_EARLY', 422, '航行时间尚未达到申报时长');
    }
    const { matchId } = credentials;
    const existing = this.jobs.get(matchId);
    if (existing) {
      if (digest !== existing.digest) throw conflict();
      return existing.task;
    }
    if (this.closed || this.jobs.size >= MAX_JOBS) throw unavailable();
    const start = performance.now();
    const task = this.tail.then(async () => {
      if (this.closed || performance.now() - start > 15000) throw unavailable();
      this.replays++;
      const verified = await replay(permit, packed);
      try {
        return await this.store.sealSolo(credentials, digest, verified);
      } catch (error) {
        // An unavailable acknowledgement never causes a second blind write.
        if (error.code === 'STORE_UNAVAILABLE') {
          const check = await this.store.soloPermit(credentials);
          if (check.digest === digest) return this.store.result(credentials);
        }
        throw error;
      }
    }).finally(() => this.jobs.delete(matchId));
    this.jobs.set(matchId, { digest, task });
    this.tail = task.catch(() => {});
    return task;
  }

  async close() {
    this.closed = true;
    await this.tail;
  }
}
