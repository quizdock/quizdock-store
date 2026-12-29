import { createCounter } from './counter.mjs';

/** The public store's counter: a Cloudflare Worker on D1. Its tables come from `migrations/`. */
const d1 = (DB) => ({
  run: async (sql, ...args) => (await DB.prepare(sql).bind(...args).run()).meta?.changes ?? 0,
  all: async (sql, ...args) => (await DB.prepare(sql).bind(...args).all()).results ?? [],
});

const counterOf = (env) => createCounter({ db: d1(env.DB), registry: env.REGISTRY_URL });

export default {
  async fetch(request, env) {
    try {
      return await counterOf(env).handle(request, request.headers.get('cf-connecting-ip') ?? 'unknown');
    } catch (err) {
      console.error(err instanceof Error ? err.message : 'error');
      return Response.json({ code: 'failed' }, { status: 500 });
    }
  },
  async scheduled(_event, env) {
    await counterOf(env).tend();
  },
};
