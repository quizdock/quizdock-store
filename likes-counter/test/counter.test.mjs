import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCounter, SCHEMA, senderOf } from '../src/counter.mjs';
import { serve, sqlite } from '../src/server.mjs';
import worker from '../src/worker.mjs';

const REGISTRY = 'https://store.test/registry.json';
const CAPITALS = 'forge.test/alice/world-capitals';
const MUSIC = 'forge.test/bob/80s-music';
const token = () => randomBytes(16).toString('base64url');

/** A store of two authors; `down` names the addresses that do not answer. */
function store() {
  const pages = {
    [REGISTRY]: {
      sources: [
        { host: 'forge.test', vendor: 'alice', index: 'https://forge.test/alice/index.json' },
        { host: 'forge.test', vendor: 'bob', index: 'https://forge.test/bob/index.json' },
      ],
      takedowns: 'https://store.test/takedowns.json',
    },
    'https://forge.test/alice/index.json': {
      quizzes: [
        { id: CAPITALS, slug: 'world-capitals' },
        { id: 'forge.test/alice/taken-down', slug: 'taken-down' },
        // Not hers to speak for.
        { id: 'forge.test/carol/stolen', slug: 'stolen' },
      ],
    },
    'https://forge.test/bob/index.json': { quizzes: [{ id: MUSIC, slug: '80s-music' }] },
    'https://store.test/takedowns.json': { quizzes: [{ id: 'forge.test/alice/taken-down' }] },
  };
  const down = new Set();
  const read = [];
  const fetcher = async (url) => {
    read.push(url);
    if (down.has(url)) throw new Error('down');
    return Response.json(pages[url] ?? {}, { status: pages[url] ? 200 : 404 });
  };
  return { pages, down, read, fetcher };
}

async function setup(over = {}) {
  const shop = store();
  const clock = { now: Date.parse('2027-01-10T12:00:00Z') };
  const db = sqlite(':memory:');
  const counter = createCounter({ db, registry: REGISTRY, fetcher: shop.fetcher, now: () => clock.now, ...over });
  await counter.setup();
  const send = async (method, path, body, address = '192.0.2.1') => {
    const res = await counter.handle(
      new Request(`https://likes.test${path}`, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }),
      address,
    );
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const like = (quiz, t = token(), address) => send('PUT', `/likes/${t}`, { quiz }, address);
  const totals = async () => (await send('GET', '/likes.json')).body;
  return { ...shop, clock, db, counter, send, like, totals };
}

test('a like counts once however often it is sent, and is withdrawn by its token', async () => {
  const { like, send, totals } = await setup();
  assert.deepEqual((await totals()).quizzes, {}, 'no like yet: no zero either');
  const mine = token();
  assert.equal((await like(CAPITALS, mine)).status, 204);
  assert.equal((await like(CAPITALS, mine)).status, 204);
  assert.equal((await like(MUSIC, mine)).status, 204);
  await like(CAPITALS);
  await like(MUSIC);
  assert.deepEqual((await totals()).quizzes, { [CAPITALS]: 2, [MUSIC]: 1 });
  assert.equal((await send('DELETE', `/likes/${mine}`)).status, 204);
  assert.equal((await send('DELETE', `/likes/${mine}`)).status, 204, 'an unknown token: the same answer');
  assert.deepEqual((await totals()).quizzes, { [CAPITALS]: 1, [MUSIC]: 1 });
});

test('the totals say their format and their moment', async () => {
  const { totals } = await setup();
  assert.deepEqual(await totals(), { format: 'quizdock/likes', version: 1, generatedAt: '2027-01-10T12:00:00.000Z', quizzes: {} });
});

test('only the quizzes of the store are counted', async () => {
  const { like } = await setup();
  for (const quiz of ['forge.test/alice/taken-down', 'forge.test/carol/stolen', 'forge.test/alice/none'])
    assert.deepEqual(await like(quiz), { status: 404, body: { code: 'unknown_quiz' } });
});

test('two collections of one account are counted apart, a like without its repository under its own name', async () => {
  const { send, totals, pages } = await setup();
  const index = (repository) => ({ source: { repository }, quizzes: [{ id: CAPITALS, slug: 'world-capitals' }] });
  pages['https://forge.test/alice/index.json'] = index('geography');
  pages['https://forge.test/alice/more.json'] = {
    ...index(undefined),
    source: { homepage: 'https://forge.test/alice/history' },
  };
  pages[REGISTRY].sources.push({ host: 'forge.test', vendor: 'alice', index: 'https://forge.test/alice/more.json' });
  const like = async (body) => (await send('PUT', `/likes/${token()}`, body)).status;
  const [first, second] = ['geography', 'history'].map((name) => `forge.test/alice/${name}/world-capitals`);
  assert.equal(await like({ quiz: CAPITALS, address: first }), 204);
  assert.equal(await like({ address: second }), 204);
  assert.equal(await like({ quiz: CAPITALS }), 204);
  assert.equal(await like({ quiz: CAPITALS, address: 'forge.test/alice/none/world-capitals' }), 404);
  assert.deepEqual((await totals()).quizzes, { [first]: 1, [second]: 1, [CAPITALS]: 1 });
});

test('a quiz taken down stays out, whatever its author calls their repository', async () => {
  const { send, pages } = await setup();
  const at = 'https://forge.test/alice/index.json';
  pages['https://store.test/takedowns.json'] = {
    quizzes: [{ id: CAPITALS, address: 'forge.test/alice/history/world-capitals' }],
  };
  // Read on the forge: the registry's address names the repository, not the index.
  pages[REGISTRY].sources[0].index = 'https://forge.test/alice/history/index.json';
  pages['https://forge.test/alice/history/index.json'] = { ...pages[at], source: { repository: 'renamed' } };
  const like = async (body) => (await send('PUT', `/likes/${token()}`, body)).status;
  for (const address of ['forge.test/alice/renamed/world-capitals', 'forge.test/alice/history/world-capitals'])
    assert.equal(await like({ quiz: CAPITALS, address }), 404);
  assert.equal(await like({ quiz: CAPITALS }), 404);
});

test('a quiz just published is found, without the store being read at each unknown one', async () => {
  const { like, pages, read, clock } = await setup();
  await like(CAPITALS);
  const before = read.length;
  pages['https://forge.test/bob/index.json'].quizzes.push({ id: 'forge.test/bob/new', slug: 'new' });
  assert.equal((await like('forge.test/bob/new')).status, 404, 'too soon after the last reading');
  assert.equal(read.length, before);
  clock.now += 6 * 60_000;
  assert.equal((await like('forge.test/bob/new')).status, 204);
});

test('a quiz that leaves the store leaves the totals, and finds its likes back; a source that is down does not', async () => {
  const { like, totals, pages, down, counter } = await setup();
  await like(CAPITALS);
  await like(MUSIC);
  down.add('https://forge.test/bob/index.json');
  await counter.tend();
  assert.deepEqual((await totals()).quizzes, { [CAPITALS]: 1, [MUSIC]: 1 });
  down.clear();
  const { quizzes } = pages['https://forge.test/bob/index.json'];
  pages['https://forge.test/bob/index.json'].quizzes = [];
  await counter.tend();
  assert.deepEqual((await totals()).quizzes, { [CAPITALS]: 1 });
  pages['https://forge.test/bob/index.json'].quizzes = quizzes;
  await counter.tend();
  assert.deepEqual((await totals()).quizzes, { [CAPITALS]: 1, [MUSIC]: 1 });
  pages[REGISTRY].sources.pop();
  await counter.tend();
  assert.deepEqual((await totals()).quizzes, { [CAPITALS]: 1 }, 'a source out of the registry');
});

test('a store that does not answer never makes a quiz unknown', async () => {
  const { like, totals, down, read, clock } = await setup();
  down.add('https://forge.test/bob/index.json');
  assert.equal((await like(CAPITALS)).status, 204);
  assert.deepEqual(await like(MUSIC), { status: 503, body: { code: 'store_unreadable' } });
  down.add(REGISTRY);
  const before = read.length;
  assert.equal((await like(CAPITALS)).status, 204, 'a known quiz asks nothing of the store');
  assert.equal(read.length, before);
  down.clear();
  clock.now += 6 * 60_000;
  assert.equal((await like(MUSIC)).status, 204);
  assert.deepEqual((await totals()).quizzes, { [CAPITALS]: 2, [MUSIC]: 1 });
});

test('what is not a like is refused', async () => {
  const { send } = await setup();
  const t = token();
  assert.equal((await send('PUT', '/likes/short', { quiz: CAPITALS })).status, 400);
  assert.equal((await send('PUT', `/likes/${t}`, 'not json')).status, 400);
  assert.equal((await send('PUT', `/likes/${t}`, { quiz: 7 })).status, 400);
  assert.equal((await send('PUT', `/likes/${t}`, 'null')).status, 400);
  assert.equal((await send('PUT', `/likes/${t}`, { quiz: CAPITALS, pad: 'x'.repeat(3000) })).status, 400);
  assert.equal((await send('POST', `/likes/${t}`, { quiz: CAPITALS })).status, 405);
  assert.equal((await send('POST', '/likes.json', {})).status, 405);
  assert.equal((await send('GET', '/')).status, 404);
});

test('an address sends so many a day, and is forgotten the next', async () => {
  const { like, send, db, counter, clock } = await setup({ limit: 2 });
  assert.equal((await like(CAPITALS)).status, 204);
  assert.equal((await like(CAPITALS)).status, 204);
  assert.deepEqual(await like(CAPITALS), { status: 429, body: { code: 'too_many' } });
  assert.equal((await send('DELETE', `/likes/${token()}`)).status, 204, 'taking one back is never limited');
  assert.equal((await like(CAPITALS, token(), '192.0.2.2')).status, 204, 'another address');
  clock.now += 24 * 3600_000;
  assert.equal((await like(CAPITALS)).status, 204);
  await counter.tend();
  assert.deepEqual((await db.all('SELECT DISTINCT day FROM senders')).map((r) => r.day), ['2027-01-11']);
  assert.deepEqual((await db.all('SELECT day FROM salts')).map((r) => r.day), ['2027-01-11']);
});

test('one sender: an IPv4 address, or a whole /64', () => {
  assert.equal(senderOf('::ffff:192.0.2.7'), '192.0.2.7');
  assert.equal(senderOf('2001:db8:0:1::5'), senderOf('2001:0db8::1:ffff:0:0:9'));
  assert.notEqual(senderOf('2001:db8:0:1::5'), senderOf('2001:db8:0:2::5'));
  assert.equal(senderOf('::1'), '0:0:0:0::/64');
});

test('neither the token nor the address is kept', async () => {
  const { like, db } = await setup();
  const mine = token();
  await like(CAPITALS, mine, '198.51.100.23');
  const kept = JSON.stringify([await db.all('SELECT * FROM likes'), await db.all('SELECT * FROM senders'), await db.all('SELECT * FROM salts')]);
  assert.ok(!kept.includes(mine) && !kept.includes('198.51.100.23'));
  assert.deepEqual(Object.keys((await db.all('SELECT * FROM likes'))[0]), ['token', 'quiz', 'day']);
});

test('served by Node, over HTTP', async () => {
  const { counter } = await setup();
  const server = serve(counter).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const put = await fetch(`${base}/likes/${token()}`, { method: 'PUT', body: JSON.stringify({ quiz: MUSIC }) });
    assert.equal(put.status, 204);
    const res = await fetch(`${base}/likes.json`);
    assert.equal(res.headers.get('content-type'), 'application/json');
    assert.deepEqual((await res.json()).quizzes, { [MUSIC]: 1 });
    assert.equal((await fetch(`${base}/likes/${token()}`, { method: 'PUT', body: 'x'.repeat(5000) })).status, 413);
  } finally {
    server.close();
  }
});

test('served by the Worker, on its migrations', async () => {
  const db = sqlite(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  const statements = readdirSync(dir).sort().flatMap((f) =>
    readFileSync(new URL(f, dir), 'utf8').replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean),
  );
  assert.deepEqual(statements, SCHEMA, 'the migrations and SCHEMA say the same tables');
  for (const sql of statements) await db.run(sql);
  const DB = {
    prepare: (sql) => ({
      bind: (...args) => ({
        run: async () => ({ meta: { changes: await db.run(sql, ...args) } }),
        all: async () => ({ results: await db.all(sql, ...args) }),
      }),
    }),
  };
  const real = globalThis.fetch;
  globalThis.fetch = store().fetcher;
  try {
    const env = { DB, REGISTRY_URL: REGISTRY };
    const headers = { 'cf-connecting-ip': '192.0.2.9' };
    const put = await worker.fetch(new Request(`https://w.test/likes/${token()}`, { method: 'PUT', headers, body: JSON.stringify({ quiz: MUSIC }) }), env);
    assert.equal(put.status, 204);
    assert.deepEqual((await (await worker.fetch(new Request('https://w.test/likes.json'), env)).json()).quizzes, { [MUSIC]: 1 });
    await worker.scheduled({}, env);
  } finally {
    globalThis.fetch = real;
  }
});
