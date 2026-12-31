// Checks registry.json, banned.json and takedowns.json together, with no dependency:
// each file has its format, and no banned account is a source of the registry.
// A ban is one pull request: the account in banned.json, its source out of registry.json.
import { readFileSync } from 'node:fs';

const read = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const errors = [];
const https = (v) => typeof v === 'string' && v.startsWith('https://');
const text = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;
const date = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

const registry = read('registry.json');
if (registry.format !== 'quizdock/registry' || registry.version !== 1 || !Array.isArray(registry.sources))
  errors.push('registry.json: not a quizdock/registry version 1');
for (const field of ['reports', 'takedowns'])
  if (registry[field] != null && !https(registry[field])) errors.push(`registry.json: ${field} is not an HTTPS address`);

const banned = read('banned.json');
if (banned.format !== 'quizdock/banned' || banned.version !== 1 || !Array.isArray(banned.accounts))
  errors.push('banned.json: not a quizdock/banned version 1');
for (const [i, a] of (banned.accounts ?? []).entries())
  if (!text(a?.host) || !text(a?.vendor) || !date(a?.at) || !text(a?.reason))
    errors.push(`banned.json: account ${i + 1} needs host, vendor, at (YYYY-MM-DD) and reason`);

const takedowns = read('takedowns.json');
if (takedowns.format !== 'quizdock/takedowns' || takedowns.version !== 1 || !Array.isArray(takedowns.quizzes))
  errors.push('takedowns.json: not a quizdock/takedowns version 1');
for (const [i, q] of (takedowns.quizzes ?? []).entries())
  if (
    !text(q?.id) ||
    (q.address != null && !text(q.address)) ||
    (q.sha256 != null && !/^[a-f0-9]{64}$/.test(q.sha256)) ||
    !date(q?.at) ||
    !text(q?.reason)
  )
    errors.push(`takedowns.json: quiz ${i + 1} needs id, address if any, at (YYYY-MM-DD), reason, and a sha256 of 64 hex digits if any`);

const key = (e) => `${String(e.host).toLowerCase()}/${String(e.vendor).toLowerCase()}`;
const bans = new Set((banned.accounts ?? []).map(key));
for (const source of registry.sources ?? [])
  if (bans.has(key(source)))
    errors.push(`registry.json: ${key(source)} is banned; remove its source (banned.json)`);

if (errors.length) {
  for (const e of errors) console.log(`::error::${e}`);
  process.exit(1);
}
console.log(`OK: ${registry.sources.length} sources, ${bans.size} banned accounts, ${takedowns.quizzes.length} takedowns`);
