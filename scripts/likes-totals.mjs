// Brings the counter's totals beside the registry, as `likes.json`: an instance then reads
// them where it reads the store, and calls the counter only to like. Written only when a
// total changed.   node scripts/likes-totals.mjs <counter address>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What the counter answered, checked: this file is served to every instance. */
export function checked(totals) {
  const { format, version, generatedAt, quizzes } = totals ?? {};
  if (format !== 'quizdock/likes' || version !== 1 || Number.isNaN(Date.parse(generatedAt)))
    throw new Error('Not the totals of a likes counter');
  const entries = Object.entries(quizzes ?? {});
  for (const [id, n] of entries)
    if (id.length > 600 || !Number.isInteger(n) || n < 1) throw new Error(`Not a total: ${id.slice(0, 80)}`);
  return { format, version, generatedAt, quizzes: Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1))) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL('../likes.json', import.meta.url);
  const res = await fetch(new URL('/likes.json', process.argv[2]), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`The counter answered HTTP ${res.status}`);
  const next = checked(await res.json());
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (JSON.stringify(before?.quizzes) === JSON.stringify(next.quizzes)) console.log('No total changed');
  else {
    writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`${Object.keys(next.quizzes).length} quizzes liked`);
  }
}
