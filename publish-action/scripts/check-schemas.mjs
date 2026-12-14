// Checks that every schema in schema/ is identical to QuizDock's at the tag SOURCE.md names.
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../schema/', import.meta.url);
const tag = /^Tag: (\S+)$/m.exec(readFileSync(new URL('SOURCE.md', dir), 'utf8'))?.[1];
if (!tag) throw new Error('schema/SOURCE.md names no tag');
let failed = false;
for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
  const url = `https://raw.githubusercontent.com/quizdock/quizdock/${tag}/schema/${name}`;
  const res = await fetch(url);
  const same = res.ok && Buffer.from(await res.arrayBuffer()).equals(readFileSync(new URL(name, dir)));
  console.log(`${same ? 'ok  ' : 'DIFF'} ${name} (${tag})`);
  failed ||= !same;
}
if (failed) {
  console.log('::error::schema/ differs from QuizDock at the tag in schema/SOURCE.md');
  process.exit(1);
}
