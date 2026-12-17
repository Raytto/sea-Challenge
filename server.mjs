import { createServer } from 'node:http';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { isIP } from 'node:net';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RequestError, check, openRecords } from './server/records.mjs';

const HOME = dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 512 * 1024;
const ROUTES = new Map([
  ['/api/health', 'GET'], ['/api/board', 'GET'],
  ['/api/start', 'POST'], ['/api/finish', 'POST']
]);
const MIME = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.webm': 'video/webm', '.woff2': 'font/woff2'
}));

function json(res, status, data) {
  if (res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function body(req, limit) {
  check(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''), 415, '请使用 JSON 格式');
  check(!req.headers['content-encoding'], 415, '不接受压缩请求');
  const sizeError = '请求内容过长';
  check(Number(req.headers['content-length'] ?? 0) <= limit, 413, sizeError);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= limit, 413, sizeError);
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new RequestError(400, '请求格式有误');
  }
  check(value && typeof value === 'object' && !Array.isArray(value), 400, '请求格式有误');
  return value;
}

function checkOrigin(req, origin) {
  // No CORS. Nginx supplies a canonical Host and overwrites X-Real-IP.
  const site = req.headers['sec-fetch-site'];
  check(!site || site === 'same-origin' || site === 'none', 403, '请从游戏页面提交');
  const source = req.headers.origin;
  if (!source) return;
  const expected = origin || ('http://' + req.headers.host);
  check(source === expected, 403, '请从游戏页面提交');
}

function limiter(clock, trustProxy) {
  const buckets = new Map();
  const limits = { '/api/start': [24, 360], '/api/finish': [30, 240], '/api/board': [240, 3600] };
  let sweep = 0;
  function spend(key, capacity, now) {
    check(buckets.has(key) || buckets.size < 16384, 429, '请求较多，请稍后再试');
    const bucket = buckets.get(key) ?? { time: now, tokens: capacity };
    bucket.tokens = Math.min(capacity, bucket.tokens + Math.max(0, now - bucket.time) * capacity / 60000);
    bucket.time = now;
    if (bucket.tokens < 1) throw new RequestError(429, '操作过于频繁，请稍后再试');
    bucket.tokens--;
    buckets.set(key, bucket);
  }
  return (req, path) => {
    if (path === '/api/health') return;
    const now = clock();
    if (now >= sweep) {
      for (const [key, state] of buckets) if (now - state.time >= 60000) buckets.delete(key);
      sweep = now + 30000;
    }
    const forwarded = req.headers['x-real-ip'];
    const ip = trustProxy && req.socket.remoteAddress === '127.0.0.1' && isIP(forwarded)
      ? forwarded : req.socket.remoteAddress;
    const [perClient, total] = limits[path];
    spend(path + ':' + ip, perClient, now);
    spend(path, total, now);
  };
}

// Local testing only. Production nginx serves the built page directly.
async function staticAsset(req, res, path, root) {
  check(root && (req.method === 'GET' || req.method === 'HEAD'), 404, '未找到页面');
  let filename;
  try {
    filename = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1));
  } catch {
    throw new RequestError(400, '网址格式有误');
  }
  const mime = MIME.get(extname(filename).toLowerCase());
  check(mime && !filename.includes('\0') && !filename.includes(':'), 404, '未找到页面');
  const base = await realpath(root).catch(() => null);
  check(base, 404, '请先运行构建');
  const target = await realpath(resolve(base, filename)).catch(() => null);
  check(target && target.startsWith(base + sep), 404, '未找到页面');
  const bytes = await readFile(target).catch(() => null);
  check(bytes, 404, '未找到页面');
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': bytes.length });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

export function createGameServer({
  database = resolve(HOME, 'data', 'records.sqlite'),
  origin = '', trustProxy = false, clock = Date.now, staticRoot = resolve(HOME, 'dist')
} = {}) {
  if (!database.trim()) throw new Error('DB_PATH must be a persistent file path');
  if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
  const records = openRecords(database, clock);
  const throttle = limiter(clock, trustProxy);
  const server = createServer({
    requestTimeout: 15000, headersTimeout: 8000, maxHeaderSize: 8192,
    connectionsCheckingInterval: 2000, keepAliveTimeout: 5000
  }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      check(req.url.startsWith('/') && !req.url.startsWith('//') && !req.url.includes('\\'), 400, '网址格式有误');
      const { pathname: path, searchParams: params } = new URL(req.url, 'http://localhost');
      if (!path.startsWith('/api/')) {
        await staticAsset(req, res, path, staticRoot);
        return;
      }
      check(ROUTES.has(path), 404, '接口不存在');
      if (req.method !== ROUTES.get(path)) {
        res.setHeader('Allow', ROUTES.get(path));
        throw new RequestError(405, '请求方式有误');
      }
      checkOrigin(req, origin);
      throttle(req, path);
      switch (path) {
        case '/api/health': return json(res, 200, records.health());
        case '/api/board': return json(res, 200, records.board(params.get('ship')));
        case '/api/start': return json(res, 200, records.start(await body(req, 1024)));
        case '/api/finish': return json(res, 200, await records.finish(await body(req, MAX_BODY)));
      }
    } catch (err) {
      if (res.destroyed) return;
      if (!req.complete) res.setHeader('Connection', 'close');
      if (err instanceof RequestError) {
        if (err.status === 429 || err.status === 503) res.setHeader('Retry-After', '3');
        return json(res, err.status, { error: err.message });
      }
      // Do not log request bodies, names, IPs or raw tickets.
      console.error('Game service error', err.code ?? err.name);
      json(res, 500, { error: '暂时无法读取航行记录，请稍后重试' });
    }
  });
  server.maxConnections = 128;
  server.closedDatabase = new Promise((done, fail) => {
    server.once('close', () => records.close().then(done, fail));
  });
  return server;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const port = Number(process.env.PORT || 18743);
  const server = createGameServer({
    database: process.env.DB_PATH,
    origin: process.env.PUBLIC_ORIGIN,
    trustProxy: process.env.TRUST_PROXY === '1'
  });
  server.listen(port, '127.0.0.1', () => console.log('Sea Challenge listening on 127.0.0.1:' + server.address().port));
  const stop = () => server.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
