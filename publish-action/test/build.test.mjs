import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { buildIndex, MAX_QUIZZES, reportMarkdown } from '../src/build.mjs';
import { validateZip } from '../src/validate.mjs';
import { bundle, files, manifest, themeFiles, themeManifest, writeFolder } from './helpers.mjs';

const MB = 1024 * 1024;

function run(setup, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qs-'));
  const dir = join(root, 'quizzes');
  const outDir = join(root, 'out');
  if (setup) {
    mkdirSync(dir);
    setup(dir);
  }
  const result = buildIndex({
    dir,
    outDir,
    baseUrl: 'https://github.com/alice/quizdock-store-collection/releases/download/quizzes/',
    maxBytes: 20 * MB,
    host: 'github.com',
    vendor: 'alice',
    repository: 'quizdock-store-collection',
    now: new Date('2026-09-25T12:00:00Z'),
    ...options,
  });
  return { ...result, outDir };
}

test('builds one zip per quiz folder, named after its slug, with an index', () => {
  const { index, outDir } = run((dir) => {
    writeFolder(dir, 'world-capitals.quizdock (1)');
    writeFolder(dir, 'music', files(manifest({ slug: '80s-music', title: '80s music', tags: undefined, domain: 'music', audience: 'adults', difficulty: 'legendary', revision: 7 })));
  });
  assert.deepEqual(readdirSync(outDir).sort(), ['80s-music.quizdock.zip', 'index.json', 'world-capitals.quizdock.zip']);
  const entry = index.quizzes.find((q) => q.slug === 'world-capitals');
  // A quiz from before: tags, and nothing said of the rest.
  const terms = ({ tags, domain, audience, difficulty }) => ({ tags, domain, audience, difficulty });
  assert.deepEqual(terms(entry), { tags: ['geography'], domain: null, audience: null, difficulty: null });
  assert.deepEqual(terms(index.quizzes.find((q) => q.slug === '80s-music')), {
    tags: [],
    domain: 'music',
    audience: 'adults',
    difficulty: null,
  });
  assert.equal(index.quizzes.find((q) => q.slug === '80s-music').revision, 7);
  assert.equal(entry.id, 'github.com/alice/world-capitals');
  assert.equal(entry.url, 'https://github.com/alice/quizdock-store-collection/releases/download/quizzes/world-capitals.quizdock.zip');
  assert.equal(entry.questionCount, 1);
  assert.equal(entry.revision, null);
  assert.deepEqual(JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8')), index);
  // The zip it builds is a bundle QuizDock (and the store) reads.
  const zip = new Uint8Array(readFileSync(join(outDir, 'world-capitals.quizdock.zip')));
  assert.equal(validateZip(zip, { maxBytes: 20 * MB }).ok, true);
});

test('the same files always give the same zip', () => {
  const a = run((dir) => writeFolder(dir, 'q'));
  const b = run((dir) => writeFolder(dir, 'other-name'));
  assert.equal(a.index.quizzes[0].sha256, b.index.quizzes[0].sha256);
});

test('only the media the quiz uses go into the zip', () => {
  const { outDir, report } = run((dir) =>
    writeFolder(dir, 'q', files(manifest(), {
      'media/paris.webp': new Uint8Array(10),
      'media/old.webp': new Uint8Array(10),
    })),
  );
  const entries = Object.keys(unzipSync(new Uint8Array(readFileSync(join(outDir, 'world-capitals.quizdock.zip')))));
  assert.deepEqual(entries.sort(), ['media/paris.webp', 'quiz.json']);
  assert.match(report[0].warnings[0], /not used by the quiz/);
});

test('a zip or loose files in quizzes/ are refused with what to do instead', () => {
  const { report, index } = run((dir) => {
    writeFileSync(join(dir, 'world-capitals.quizdock.zip'), bundle());
    writeFileSync(join(dir, 'quiz.json'), '{}');
    writeFolder(dir, 'good');
  });
  assert.equal(index.quizzes.length, 1);
  assert.match(report.find((r) => r.file.endsWith('.zip')).errors[0], /Unzip it on your computer/);
  assert.match(report.find((r) => r.file === 'quiz.json').errors[0], /uploaded one by one/);
});

test('one invalid quiz does not stop the others', () => {
  const { index, report } = run((dir) => {
    writeFolder(dir, 'good');
    writeFolder(dir, 'bad', files(manifest({ slug: 'bad', license: 'MIT' })));
  });
  assert.deepEqual(index.quizzes.map((q) => q.slug), ['world-capitals']);
  assert.match(report.find((r) => r.file === 'bad').errors[0], /Licence/);
  assert.equal(report.find((r) => r.file === 'bad').path, 'bad/quiz.json');
});

test('two folders with one slug: neither is published, the author decides', () => {
  const { index, report } = run((dir) => {
    writeFolder(dir, 'world-capitals.quizdock');
    writeFolder(dir, 'world-capitals.quizdock (1)', files(manifest({ title: 'World capitals, again' })));
  });
  assert.equal(index.quizzes.length, 0);
  for (const r of report) assert.match(r.errors[0], /Several folders carry the short name "world-capitals"/);
});

test('past what a store lists per collection, the quizzes beyond are refused and the others stay listed', () => {
  const { index, report, outDir } = run(
    (dir) => {
      for (const slug of ['a', 'b', 'c']) writeFolder(dir, slug, files(manifest({ slug })));
    },
    { maxQuizzes: 2 },
  );
  assert.deepEqual(index.quizzes.map((q) => q.slug), ['a', 'b']);
  assert.deepEqual(readdirSync(outDir).sort(), ['a.quizdock.zip', 'b.quizdock.zip', 'index.json']);
  assert.match(report.find((r) => r.file === 'c').errors[0], /already publishes 2 quizzes/);
  assert.deepEqual(report.find((r) => r.file === 'a').errors, []);
});

test('a collection holds 500 quizzes by default, what QuizDock reads from one source', () => {
  assert.equal(MAX_QUIZZES, 500);
});

test('a folder over the limit is refused without reading it all', () => {
  const { report } = run(
    (dir) => writeFolder(dir, 'q', files(manifest(), { 'media/paris.webp': new Uint8Array(2 * MB) })),
    { maxBytes: MB },
  );
  assert.match(report[0].errors[0], /weighs more than 1\.0 MB/);
});

test('the first run, with no quiz yet, publishes an empty index', () => {
  const { index, report } = run(null);
  assert.deepEqual(index.quizzes, []);
  assert.match(reportMarkdown({ index, report, notices: [] }), /No quiz yet/);
});

test('the index says its repository, whatever its name; without one, a notice', () => {
  const named = run((dir) => writeFolder(dir, 'q'), { repository: 'my-quizzes' });
  assert.equal(named.index.source.repository, 'my-quizzes');
  assert.deepEqual(named.notices, []);
  const { index, notices } = run((dir) => writeFolder(dir, 'q'), { repository: undefined });
  assert.equal(index.source.repository, null);
  assert.match(notices[0], /--repository/);
});

test('a quiz without a format version is listed as the first one: 0 would refuse the whole index', () => {
  const { index } = run((dir) => {
    writeFolder(dir, 'by-hand', files(manifest({}, { version: undefined })));
    writeFolder(dir, 'older', files(manifest({ slug: 'older' }, { version: 0 })));
  });
  assert.deepEqual(index.quizzes.map((q) => q.bundleVersion), [1, 1]);
});

test('publishes the themes folder too, each theme its own zip and index entry', () => {
  const root = mkdtempSync(join(tmpdir(), 'qs-'));
  const themesDir = join(root, 'themes');
  mkdirSync(themesDir);
  writeFolder(themesDir, 'autumn.quizdock-theme (1)', themeFiles());
  writeFolder(themesDir, 'nameless', themeFiles(themeManifest({ slug: undefined, name: 'Été indien', license: 'CC0-1.0' })));
  writeFolder(themesDir, 'bad', themeFiles(themeManifest({ slug: 'bad', license: null })));
  const { index, report, outDir } = run((dir) => writeFolder(dir, 'q'), { themesDir });
  assert.deepEqual(
    readdirSync(outDir).sort(),
    ['autumn.quizdock-theme.zip', 'ete-indien.quizdock-theme.zip', 'index.json', 'world-capitals.quizdock.zip'],
  );
  assert.equal(index.quizzes[0].kind, 'quiz');
  const autumn = index.themes.find((t) => t.slug === 'autumn');
  assert.equal(autumn.kind, 'theme');
  assert.equal(autumn.id, 'github.com/alice/themes/autumn');
  assert.equal(autumn.parent, 'classic');
  const zip = unzipSync(new Uint8Array(readFileSync(join(outDir, 'autumn.quizdock-theme.zip'))));
  assert.deepEqual(Object.keys(zip).sort(), ['media/leaves.webp', 'theme.json']);
  const bad = report.find((r) => r.file === 'themes/bad');
  assert.match(bad.errors[0], /licence/);
  assert.match(reportMarkdown({ index, report, notices: [] }), /2\*\* theme\(s\)/);
});

test('a theme with an imported font needs a font licence the store accepts', () => {
  const root = mkdtempSync(join(tmpdir(), 'qs-'));
  const themesDir = join(root, 'themes');
  mkdirSync(themesDir);
  const font = (license) =>
    themeFiles(themeManifest({ overrides: { font: { file: 'media/f.woff2', license } } }, { media: {} }), {
      'media/f.woff2': new Uint8Array(10),
    });
  writeFolder(themesDir, 'ofl', font('OFL-1.1'));
  const ok = run(null, { themesDir });
  assert.equal(ok.index.themes.length, 1);
  assert.deepEqual(ok.report[0].errors, []);
});

const png = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
};

test('a preview.png next to the manifest is published beside the zip, never inside it', () => {
  const { index, outDir } = run((dir) => {
    writeFolder(dir, 'with', { ...files(), 'preview.png': png() });
    writeFolder(dir, 'without', files(manifest({ slug: 'plain', title: 'Plain' })));
  });
  const byslug = Object.fromEntries(index.quizzes.map((q) => [q.slug, q.preview]));
  assert.equal(
    byslug['world-capitals'],
    'https://github.com/alice/quizdock-store-collection/releases/download/quizzes/world-capitals.quizdock.preview.png',
  );
  assert.equal(byslug.plain, null);
  assert.ok(readdirSync(outDir).includes('world-capitals.quizdock.preview.png'));
  const zipped = unzipSync(readFileSync(join(outDir, 'world-capitals.quizdock.zip')));
  assert.ok(!Object.keys(zipped).includes('preview.png'));
});

const webp = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set([...'RIFF'].map((c) => c.charCodeAt(0)));
  bytes.set([...'WEBP'].map((c) => c.charCodeAt(0)), 8);
  return bytes;
};

test('a preview.webp is published under its own extension, and wins over a preview.png', () => {
  const { index, outDir } = run((dir) =>
    writeFolder(dir, 'both', { ...files(), 'preview.png': png(), 'preview.webp': webp() }),
  );
  assert.match(index.quizzes[0].preview, /world-capitals\.quizdock\.preview\.webp$/);
  assert.deepEqual(readdirSync(outDir).filter((n) => n.includes('preview')), ['world-capitals.quizdock.preview.webp']);
});

test('a preview that is too heavy or not a PNG is left out with a warning, the quiz still published', () => {
  const { index, report, outDir } = run((dir) => {
    writeFolder(dir, 'heavy', { ...files(), 'preview.png': png(600 * 1024) });
    writeFolder(dir, 'fake', { ...files(manifest({ slug: 'fake', title: 'Fake' })), 'preview.png': new Uint8Array(64) });
  });
  assert.deepEqual(index.quizzes.map((q) => q.preview), [null, null]);
  assert.ok(!readdirSync(outDir).some((name) => name.endsWith('.png')));
  assert.match(report.find((r) => r.file === 'heavy').warnings.join(), /weighs more than 500 kB/);
  assert.match(report.find((r) => r.file === 'fake').warnings.join(), /not a PNG/);
  assert.ok(report.every((r) => r.errors.length === 0));
});

test('an author sorts a collection into folders of their own, quizzes and themes alike', () => {
  const root = mkdtempSync(join(tmpdir(), 'qs-'));
  const themesDir = join(root, 'themes');
  mkdirSync(themesDir);
  writeFolder(join(themesDir, 'seasons'), 'autumn.quizdock-theme', themeFiles());
  const { index, report } = run(
    (dir) => {
      writeFolder(join(dir, 'geography', 'europe'), 'capitals.quizdock');
      writeFolder(join(dir, 'music'), '80s', files(manifest({ slug: '80s-music', title: '80s music' })));
      writeFolder(dir, 'flat', files(manifest({ slug: 'flat', title: 'Flat' })));
      writeFileSync(join(dir, 'music', 'notes.txt'), 'x');
    },
    { themesDir },
  );
  assert.deepEqual(index.quizzes.map((q) => q.slug), ['80s-music', 'flat', 'world-capitals']);
  assert.deepEqual(index.themes.map((t) => t.slug), ['autumn']);
  assert.deepEqual(
    report.map((r) => [r.file, r.errors.length]),
    [
      ['flat', 0],
      ['geography/europe/capitals.quizdock', 0],
      ['music/80s', 0],
      ['music/notes.txt', 1],
      ['themes/seasons/autumn.quizdock-theme', 0],
    ],
  );
});

test('a folder without a quiz and without folders is still reported as an incomplete quiz', () => {
  const { index, report } = run((dir) => {
    mkdirSync(join(dir, 'broken', 'media'), { recursive: true });
    writeFileSync(join(dir, 'broken', 'media', 'a.webp'), 'x');
  });
  assert.equal(index.quizzes.length, 0);
  assert.match(report[0].errors[0], /holds no quiz\.json/);
});
