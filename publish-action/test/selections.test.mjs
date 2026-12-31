import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildIndex, reportMarkdown } from '../src/build.mjs';
import { readReference } from '../src/selections.mjs';
import { files, manifest, writeFolder } from './helpers.mjs';

const said = (over = {}) => ({
  format: 'quizdock/selection',
  version: 1,
  slug: 'tour',
  revision: 2,
  name: 'Tour',
  description: 'All of them.',
  language: 'en',
  quizzes: [{ quiz: './world-capitals', mode: 'auto', autoStart: false }, { quiz: 'github.com/quizdock/samples/discover-japan' }],
  ...over,
});

/** A collection: `music` in a sorting folder, `world-capitals` at the root, and these selections. */
function run(selections) {
  const root = mkdtempSync(join(tmpdir(), 'qs-'));
  const [dir, selectionsDir, outDir] = ['quizzes', 'selections', 'out'].map((n) => join(root, n));
  mkdirSync(join(dir, 'arts'), { recursive: true });
  mkdirSync(selectionsDir);
  writeFolder(dir, 'world-capitals.quizdock (1)');
  writeFolder(join(dir, 'arts'), 'x', files(manifest({ slug: 'music', title: 'Music' })));
  for (const [name, value] of Object.entries(selections)) {
    mkdirSync(join(selectionsDir, name), { recursive: true });
    writeFileSync(join(selectionsDir, name, 'selection.json'), typeof value === 'string' ? value : JSON.stringify(value));
  }
  const build = () =>
    buildIndex({ dir, selectionsDir, outDir, baseUrl: 'https://x.example/q/', maxBytes: 20 << 20, host: 'github.com', vendor: 'alice', repository: 'quizdock-store-collection' });
  return { ...build(), build, selectionsDir, outDir };
}
const errorsOf = (report, name) => report.find((r) => r.file === `selections/${name}`).errors;
const warningsOf = (report, name) => report.find((r) => r.file === `selections/${name}`).warnings;

test('a reference is relative when it starts with "./", an address otherwise', () => {
  assert.deepEqual(readReference('./music'), { slug: 'music', folder: '' });
  assert.deepEqual(readReference('./arts/old songs/music'), { slug: 'music', folder: 'arts/old songs' });
  assert.deepEqual(readReference('github.com/alice/songs/music'), { address: 'github.com/alice/songs/music' });
  assert.deepEqual(readReference('github.com/alice/music'), { former: 'github.com/alice/music' });
  for (const wrong of ['music', 'arts/music', '../music', './../music', './a/../music', './a/./music', './', '/music', './Music', 'https://github.com/alice/music', 'local:01ABC', 'a//b', '', null, 3])
    assert.equal(readReference(wrong), null, String(wrong));
});

test('lists a selection whole, its references as addresses, each with its pace', () => {
  const { index, report } = run({ 'europe/tour.quizdock-selection': said() });
  assert.deepEqual(index.selections, [
    {
      kind: 'selection',
      id: 'github.com/alice/selections/tour',
      slug: 'tour',
      preview: null,
      sha256: index.selections[0].sha256,
      revision: 2,
      updatedAt: null,
      name: 'Tour',
      description: 'All of them.',
      language: 'en',
      quizzes: [
        { id: 'github.com/alice/world-capitals', address: 'github.com/alice/quizdock-store-collection/world-capitals', mode: 'auto', autoStart: false },
        { id: 'github.com/quizdock/discover-japan', address: 'github.com/quizdock/samples/discover-japan', mode: 'manual', autoStart: true },
      ],
    },
  ]);
  assert.equal(index.quizzes.length, 2);
  assert.match(reportMarkdown({ index, report, notices: [] }), /1\*\* selection\(s\)/);
});

test('finds a quiz by its short name wherever it is sorted, and says the path to correct', () => {
  const at = (quiz) => {
    const { index, report } = run({ s: said({ quizzes: [{ quiz }] }) });
    return [index.selections[0].quizzes[0].address, warningsOf(report, 's').length];
  };
  assert.deepEqual(at('./arts/music'), ['github.com/alice/quizdock-store-collection/music', 0]);
  assert.deepEqual(at('./music'), ['github.com/alice/quizdock-store-collection/music', 0]);
  assert.deepEqual(at('./old/music'), ['github.com/alice/quizdock-store-collection/music', 1]);
  assert.deepEqual(at('github.com/alice/quizdock-store-collection/music'), ['github.com/alice/quizdock-store-collection/music', 1]);
  assert.deepEqual(at('github.com/alice/music'), ['github.com/alice/quizdock-store-collection/music', 1]);
});

test('its version is what it says: neither its number, its picture nor how a reference is written', () => {
  const sha = (over) => run({ s: said(over) }).index.selections[0].sha256;
  const first = sha();
  assert.equal(sha({ revision: 9, updatedAt: '2026-12-29T10:00:00Z' }), first);
  assert.equal(sha({ quizzes: [{ ...said().quizzes[0], quiz: 'github.com/alice/world-capitals' }, said().quizzes[1]] }), first);
  assert.notEqual(sha({ name: 'Other' }), first);
  assert.notEqual(sha({ quizzes: said().quizzes.toReversed() }), first);
  assert.notEqual(sha({ quizzes: [{ quiz: './world-capitals' }, said().quizzes[1]] }), first);
});

test('takes a quiz of another collection of the same account, one of the same short name too', () => {
  const { index, report } = run({
    s: said({ quizzes: [{ quiz: './music' }, { quiz: 'github.com/alice/history/music' }, { quiz: 'github.com/alice/kings' }] }),
  });
  assert.deepEqual(errorsOf(report, 's'), []);
  assert.deepEqual(index.selections[0].quizzes.map(({ id, address }) => [id, address]), [
    ['github.com/alice/music', 'github.com/alice/quizdock-store-collection/music'],
    ['github.com/alice/music', 'github.com/alice/history/music'],
    // Without its repository: said, and left to the reader.
    ['github.com/alice/kings', undefined],
  ]);
  assert.match(warningsOf(report, 's').join(), /github\.com\/alice\/<repository>\/kings/);
});

test('a selection of its own quizzes keeps the version it had before addresses said the repository', () => {
  const { index } = run({ s: said({ quizzes: said().quizzes.slice(0, 1) }) });
  const before = {
    name: 'Tour',
    description: 'All of them.',
    language: 'en',
    quizzes: [{ id: 'github.com/alice/world-capitals', mode: 'auto', autoStart: false }],
  };
  assert.equal(index.selections[0].sha256, createHash('sha256').update(JSON.stringify(before)).digest('hex'));
});

test('refuses alone what it cannot publish, and says why', () => {
  const quiz = (text) => said({ quizzes: [{ quiz: text }] });
  const { index, report } = run({
    good: said({ slug: 'good' }),
    gone: quiz('./deleted'),
    'gone-id': quiz('github.com/alice/quizdock-store-collection/deleted'),
    local: quiz('local:01ABC'),
    twice: said({ quizzes: [{ quiz: './music' }, { quiz: 'github.com/alice/music' }] }),
    empty: said({ quizzes: [] }),
    many: said({ quizzes: Array.from({ length: 51 }, (_, i) => ({ quiz: `github.com/bob/q${i}` })) }),
    broken: '{',
    other: { format: 'quizdock/quiz' },
    newer: said({ version: 2 }),
    unnamed: said({ name: ' ' }),
    'same-1': said({ slug: 'same' }),
    'same-2': said({ slug: 'same' }),
  });
  assert.deepEqual(index.selections.map((s) => s.slug), ['good']);
  for (const [name, why] of Object.entries({
    gone: /publishes no quiz/, 'gone-id': /publishes no quiz/, local: /cannot be read/, twice: /more than once/, empty: /no quiz/, many: /more than 50/,
    broken: /not valid JSON/, other: /not a QuizDock selection/, newer: /newer QuizDock/, unnamed: /\(name\)/, 'same-1': /short name "same"/, 'same-2': /short name "same"/,
  }))
    assert.match(errorsOf(report, name)[0], why, name);
});

test('publishes its picture beside the index, and refuses a zip or a loose file', () => {
  const { build, selectionsDir, outDir } = run({ s: said() });
  writeFileSync(join(selectionsDir, 's', 'preview.png'), Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a));
  writeFileSync(join(selectionsDir, 'tour.zip'), 'zip');
  writeFileSync(join(selectionsDir, 'selection.json'), '{}');
  const { index, report } = build();
  assert.equal(index.selections[0].preview, 'https://x.example/q/tour.quizdock-selection.preview.png');
  assert.ok(readdirSync(outDir).includes('tour.quizdock-selection.preview.png'));
  assert.match(errorsOf(report, 'tour.zip')[0], /Unzip it/);
  assert.match(errorsOf(report, 'selection.json')[0], /whole folder/);
});
