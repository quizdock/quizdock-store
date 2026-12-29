import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { createCounter } from './counter.mjs';

/** A SQLite file, seen as the counter wants it. */
export function sqlite(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  return {
    run: async (sql, ...args) => Number(db.prepare(sql).run(...args).changes),
    all: async (sql, ...args) => db.prepare(sql).all(...args),
    close: () => db.close(),
  };
}

/** Serves a counter over HTTP. `proxied`: behind a proxy of yours, which gives the caller's address. */
export function serve(counter, { proxied = false } = {}) {
  return createServer(async (req, res) => {
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const forwarded = proxied ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() : '';
      const withBody = req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(new URL(req.url ?? '/', 'http://counter'), {
        method: req.method,
        ...(withBody ? { body: Buffer.concat(chunks) } : {}),
      });
      const answer = await counter.handle(request, forwarded || req.socket.remoteAddress || 'unknown');
      res.writeHead(answer.status, Object.fromEntries(answer.headers));
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await answer.arrayBuffer()));
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const registry = process.env.REGISTRY_URL;
  if (!registry) {
    console.error("REGISTRY_URL is needed: the address of your store's registry.json");
    process.exit(1);
  }
  const db = sqlite(process.env.LIKES_DB ?? '/data/likes.db');
  const limit = Number(process.env.DAILY_LIMIT) || undefined;
  const counter = createCounter({ db, registry, ...(limit ? { limit } : {}) });
  await counter.setup();
  await counter.tend();
  setInterval(() => counter.tend().catch((err) => console.error(err.message)), 60 * 60_000).unref();
  const server = serve(counter, { proxied: process.env.BEHIND_PROXY === 'true' });
  const port = Number(process.env.PORT) || 8080;
  server.listen(port, () => console.log(`Counting the likes of ${registry} on port ${port}`));
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
}
