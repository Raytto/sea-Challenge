import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';

export class CoopError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const fail = () => new CoopError('STORE_UNAVAILABLE', 503, '合作成绩服务暂不可用，请稍后查询回执');
const digest = value => createHash('sha256').update(value).digest('hex');

// Live rooms and persisted snapshots use the very same competition ranking.
// Unfinished boats share first. Invalid finishes have neither a time nor a rank.
export function rankRows(rows) {
  const group = row => row.status === 'ALIVE' || row.status === 'OFFLINE' ? 0 : row.status === 'SUNK' ? 1 : 2;
  rows.sort((a, b) => group(a) - group(b) || b.survivalTicks - a.survivalTicks || a.seatId - b.seatId);
  let previous;
  for (const [i, row] of rows.entries()) {
    row.rank = group(row) === 2 ? null : !group(row) ? 1
      : previous?.status === 'SUNK' && row.survivalTicks === previous.survivalTicks ? previous.rank : i + 1;
    previous = row;
  }
  return rows;
}

function member({ matchId, resultToken }) {
  if (typeof matchId !== 'string' || !/^[\w-]{1,96}$/.test(matchId)
      || typeof resultToken !== 'string' || !/^[\w-]{32}$/.test(resultToken)) {
    throw new CoopError('RESULT_NOT_FOUND', 404, '无法查到本人航次');
  }
  return { matchId, tokenHash: digest(resultToken) };
}

// Keep SQLite, including busy waits, WAL syncs and the read-only classic
// leaderboard, off the 60 Hz owner thread. No gameplay callback awaits SQL.
export async function openCoopStore({ filename, classicFilename, rules, clock = Date.now }) {
  const worker = new Worker(new URL('./coop-store-worker.mjs', import.meta.url), {
    workerData: { filename, classicFilename, rules, started: clock() }, env: {}, execArgv: []
  });
  const pending = new Map();
  let serial = 0;
  let closed = false;
  let closing;
  let soloPending = 0;
  function stop() {
    closed = true;
    for (const task of pending.values()) task.reject(fail());
    pending.clear();
  }
  worker.on('error', stop);
  worker.on('exit', stop);
  worker.on('message', ({ id, value, error, permits }) => {
    if (permits !== undefined) soloPending = permits;
    const task = pending.get(id);
    if (!task) return;
    pending.delete(id);
    if (error) task.reject(new CoopError(error.code, error.status, error.message));
    else task.resolve(value);
  });
  function send(op, data = {}) {
    // Reserve space for the outcome of an entire fleet even under read load.
    const limit = op === 'seal' || op === 'begin' || op === 'sealSolo' ? 512 : 128;
    if (closed || closing || (op !== 'close' && pending.size >= limit)) return Promise.reject(fail());
    return new Promise((resolve, reject) => {
      const id = ++serial;
      worker.postMessage({ op, id, data, now: clock() });
      pending.set(id, { resolve, reject });
    });
  }
  try {
    await send('health');
  } catch (error) {
    await worker.terminate();
    throw error;
  }
  return {
    health: () => send('health'),
    sailor: value => send('sailor', { key: digest(value) }),
    saveSailor: (value, profile, ttl) => send('saveSailor', { key: digest(value), profile, ttl }),
    detach: data => send('detach',data),
    async begin({ matchId, roomId, seed, entries, soloAuth }) {
      const players = entries.map(({ seatId, resultToken, ship, displayName, avatarId, avatarSetVersion }) => ({
        seatId, ...member({ matchId, resultToken }), ship, displayName, avatarId, avatarSetVersion
      }));
      return send('begin', { matchId, roomId, seed, players, soloAuth });
    },
    get soloPending() { return soloPending; },
    expireSolo: () => send('expireSolo'),
    async soloPermit(data) {
      return send('soloPermit', { ...member(data), authHash: data.authHash });
    },
    async sealSolo(data, digest, result) {
      return send('sealSolo', { ...member(data), authHash: data.authHash, digest, result });
    },
    async leaveSolo(data) {
      return send('leaveSolo', { ...member(data), authHash: data.authHash });
    },
    seal: data => send('seal', data),
    review: data => send('review', data),
    async result(data) {
      return send('result', member(data));
    },
    async board({ ship, scope = 'all', matchId, resultToken }) {
      const owner = matchId != null || resultToken != null ? member({ matchId, resultToken }) : {};
      return send('board', { ship, scope, ...owner });
    },
    async publish({ matchId, resultToken, requestId, scope = 'all' }) {
      return send('publish', { ...member({ matchId, resultToken }), requestId, scope });
    },
    close() {
      if (closed && !closing) return Promise.resolve();
      return closing ??= send('close').finally(() => worker.terminate());
    }
  };
}
