/**
 * The store's likes: which quizzes are liked, how many times. No account, no cookie,
 * nothing about who liked or from which server.
 *
 *   PUT    /likes/<token>  { "address": "<address>" }   counts a like; sent again, still one
 *   DELETE /likes/<token>                       withdraws it
 *   GET    /likes.json                          the totals
 *
 * TEMPORARY: `{ "quiz": "<host>/<vendor>/<slug>" }`, the address without its repository, is what a
 * QuizDock from before sends. It is counted under that name, which a newer one adds to the other.
 *
 * `<token>` is drawn at random by the caller for that one like: it proves the right to
 * withdraw it and links it to nothing else. Only its hash is kept.
 *
 * The same code runs as a Cloudflare Worker (`worker.mjs`, D1) and as a plain Node
 * server (`server.mjs`, SQLite). `db` is what they have in common: `run(sql, ...args)`
 * gives the rows changed, `all(sql, ...args)` the rows.
 */

/** 128 random bits, base64url. */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const ID_MAX = 600;
const BODY_MAX = 2048;
/** Likes one address may send in a UTC day: a school stands behind one. */
export const DAILY_LIMIT = 200;
/** An unknown quiz has the store read again, no more often than this. */
const REFRESH_MS = 5 * 60_000;
const FETCH_MS = 8_000;

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS likes (token TEXT PRIMARY KEY, quiz TEXT NOT NULL, day TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS likes_quiz ON likes (quiz)`,
  // The store's quizzes as last read, so that a like asks nothing of the store.
  `CREATE TABLE IF NOT EXISTS quizzes (id TEXT PRIMARY KEY, source TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS store_read (one INTEGER PRIMARY KEY CHECK (one = 1), at INTEGER NOT NULL, whole INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS senders (day TEXT NOT NULL, hash TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, hash))`,
];

const day = (now) => new Date(now).toISOString().slice(0, 10);
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const answer = (status, code) =>
  code ? Response.json({ code }, { status }) : new Response(null, { status });

/**
 * What a store offers: the addresses of each source, the former ones too, `null` for one that does not answer.
 * Throws when the registry itself cannot be read.
 */
export async function readStore(registry, fetcher = fetch) {
  const json = async (url) => {
    const res = await fetcher(url, { signal: AbortSignal.timeout(FETCH_MS), redirect: 'follow' });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
  };
  const { sources = [], takedowns } = await json(registry);
  const out = [];
  if (takedowns)
    try {
      for (const t of (await json(takedowns)).quizzes ?? []) if (!t.sha256) out.push(t);
    } catch {
      /* As QuizDock: unreadable takedowns leave the store open. */
    }
  const read = new Map();
  await Promise.all(
    sources.map(async (source) => {
      try {
        const { quizzes = [], source: said } = await json(source.index);
        // The registry's address first, which the source's author does not write.
        const registered = repositoryAt(source, source.index);
        const repository = registered ?? said?.repository ?? repositoryFrom(source, said?.homepage);
        // As QuizDock reads it: a source speaks for its own quizzes only.
        const own = quizzes.filter((q) => q.id === `${source.host}/${source.vendor}/${q.slug}`);
        const names = own.map((q) => [
          q.id,
          repository ? `${source.host}/${source.vendor}/${repository}/${q.slug}` : q.id,
        ]);
        // An address its author wrote a part of is no proof: the former one counts too.
        const isOut = ([former, address]) =>
          out.some((t) =>
            t.address && registered ? t.address === address : [t.address, t.id].some((a) => a === address || a === former),
          );
        const left = names.filter((both) => !isOut(both));
        read.set(source.index, [...new Set(left.flat())]);
      } catch {
        read.set(source.index, null);
      }
    }),
  );
  return read;
}

/** The repository an address of a source's own forge is in, as QuizDock reads it. */
function repositoryAt({ host, vendor }, address) {
  const url = new URL(address);
  if (url.host !== host || !url.pathname.startsWith(`/${vendor}/`)) return null;
  const [name, ...rest] = url.pathname.slice(vendor.length + 2).split('/');
  // A file of the account itself is in none.
  return rest.length > 0 && /^[\w.-]+$/.test(name) ? name : null;
}

/** The repository of an index made before it said one, read from its home page. */
function repositoryFrom(source, homepage) {
  if (!homepage) return null;
  const home = `${homepage.replace(/\/+$/, '')}/`;
  const name = repositoryAt(source, home);
  return new URL(home).pathname === `/${source.vendor}/${name}/` ? name : null;
}

/** One sender: an IPv4 address, or the /64 of an IPv6 one, which a single home or server holds whole. */
export function senderOf(address) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(':')) return address;
  const [head, tail = ''] = address.toLowerCase().split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = address.includes('::')
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
    : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

export function createCounter({ db, registry, fetcher, now = Date.now, limit = DAILY_LIMIT }) {
  /** Reads the store again. A source that does not answer keeps the quizzes it had. */
  async function refresh() {
    let read = null;
    try {
      read = await readStore(registry, fetcher);
      for (const [source, ids] of read) {
        if (!ids) continue;
        const list = JSON.stringify(ids);
        await db.run('DELETE FROM quizzes WHERE source = ? AND id NOT IN (SELECT value FROM json_each(?))', source, list);
        await db.run('INSERT OR REPLACE INTO quizzes (id, source) SELECT value, ? FROM json_each(?)', source, list);
      }
      await db.run('DELETE FROM quizzes WHERE source NOT IN (SELECT value FROM json_each(?))', JSON.stringify([...read.keys()]));
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      read = null;
    }
    const whole = read !== null && [...read.values()].every(Boolean);
    await db.run(
      `INSERT INTO store_read (one, at, whole) VALUES (1, ?, ?)
       ON CONFLICT (one) DO UPDATE SET at = excluded.at, whole = excluded.whole`,
      now(),
      whole ? 1 : 0,
    );
    return whole;
  }

  const offers = async (quiz) => (await db.all('SELECT 1 AS yes FROM quizzes WHERE id = ?', quiz)).length > 0;

  /** Whether the store offers a quiz: true, false, or null when the store could not be read whole. */
  async function known(quiz) {
    if (await offers(quiz)) return true;
    const [last] = await db.all('SELECT at, whole FROM store_read');
    const whole = last && now() - last.at < REFRESH_MS ? last.whole === 1 : await refresh();
    if (await offers(quiz)) return true;
    return whole ? false : null;
  }

  /** Counts a request of an address, by a hash whose salt is drawn each day and never leaves the database. */
  async function within(address) {
    const today = day(now());
    await db.run('INSERT OR IGNORE INTO salts (day, salt) VALUES (?, ?)', today, hex(crypto.getRandomValues(new Uint8Array(32))));
    const [{ salt }] = await db.all('SELECT salt FROM salts WHERE day = ?', today);
    const hash = await sha256(`${salt}|${senderOf(address)}`);
    const [{ count }] = await db.all(
      `INSERT INTO senders (day, hash, count) VALUES (?, ?, 1)
       ON CONFLICT (day, hash) DO UPDATE SET count = count + 1 RETURNING count`,
      today,
      hash,
    );
    return count <= limit;
  }

  async function like(request, token, address) {
    if (!(await within(address))) return answer(429, 'too_many');
    const text = await request.text();
    let quiz;
    try {
      const said = text.length <= BODY_MAX ? JSON.parse(text) : null;
      quiz = said?.address ?? said?.quiz;
    } catch {
      quiz = null;
    }
    if (typeof quiz !== 'string' || !quiz || quiz.length > ID_MAX) return answer(400, 'bad_request');
    const offered = await known(quiz);
    if (offered === null) return answer(503, 'store_unreadable');
    if (!offered) return answer(404, 'unknown_quiz');
    // The first quiz a token was sent for stands.
    await db.run('INSERT OR IGNORE INTO likes (token, quiz, day) VALUES (?, ?, ?)', await sha256(token), quiz, day(now()));
    return answer(204);
  }

  async function totals() {
    // Taken down or gone, a quiz leaves the totals; its likes are there if it comes back.
    const rows = await db.all(
      'SELECT l.quiz, COUNT(*) AS n FROM likes l JOIN quizzes q ON q.id = l.quiz GROUP BY l.quiz ORDER BY l.quiz',
    );
    return Response.json(
      {
        format: 'quizdock/likes',
        version: 1,
        generatedAt: new Date(now()).toISOString(),
        quizzes: Object.fromEntries(rows.map((r) => [r.quiz, Number(r.n)])),
      },
      { headers: { 'cache-control': 'public, max-age=60', 'access-control-allow-origin': '*' } },
    );
  }

  return {
    async setup() {
      for (const sql of SCHEMA) await db.run(sql);
    },
    /** Every hour: the store read again; the past days' addresses go, and their salts with them. */
    async tend() {
      const today = day(now());
      await db.run('DELETE FROM senders WHERE day < ?', today);
      await db.run('DELETE FROM salts WHERE day < ?', today);
      await refresh();
    },
    async handle(request, address) {
      const { pathname } = new URL(request.url);
      if (pathname === '/likes.json')
        return request.method === 'GET' || request.method === 'HEAD' ? totals() : answer(405, 'method');
      const token = /^\/likes\/([^/]+)$/.exec(pathname)?.[1];
      if (!token) return answer(404, 'not_found');
      if (!TOKEN.test(token)) return answer(400, 'bad_token');
      if (request.method === 'PUT') return like(request, token, address);
      if (request.method === 'DELETE') {
        // Never limited: it takes the like's own token, and one must be able to take a like back.
        await db.run('DELETE FROM likes WHERE token = ?', await sha256(token));
        return answer(204);
      }
      return answer(405, 'method');
    },
  };
}
