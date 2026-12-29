import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8 } from 'fflate';
import { readFileSync } from 'node:fs';
import { questionCount, SUPPORTED_VERSION, validateFiles, validateZip } from '../src/validate.mjs';
import { bundle, files, manifest, question } from './helpers.mjs';

const MB = 1024 * 1024;
const errorOf = (result) => (result.ok ? null : result.errors.join(' | '));

test('an unzipped export for publication is accepted', () => {
  const result = validateFiles(files());
  assert.equal(result.ok, true, errorOf(result));
  assert.deepEqual(Object.keys(result.media), ['media/paris.webp']);
  assert.deepEqual(result.warnings, []);
});

test('what QuizDock blocks, the store refuses too, saying where to fix it', () => {
  const cases = [
    [manifest({ license: 'MIT' }), /Sharing → Licence/],
    [manifest({ license: undefined }), /Sharing → Licence/],
    [manifest({ tags: [] }), /Sharing → Category/],
    // Neither a tag nor a category of the list.
    [manifest({ tags: undefined, domain: 'harbours' }), /Sharing → Category/],
    [manifest({ language: undefined }), /Sharing → Language/],
    [manifest({ slug: undefined }), /short name/],
  ];
  for (const [json, message] of cases) {
    const result = validateFiles(files(json));
    assert.equal(result.ok, false);
    assert.match(errorOf(result), message);
    assert.match(errorOf(result), /make its file again .*, unzip it/);
  }
});

test('no quiz.json, a missing media, a manifest outside the format, a newer QuizDock', () => {
  assert.match(errorOf(validateFiles({ 'media/a.webp': new Uint8Array(1) })), /no quiz\.json/);
  assert.match(errorOf(validateFiles(files(manifest(), {}))), /lacks media.*media\/paris\.webp/);
  assert.match(errorOf(validateFiles(files(manifest({ slug: 'Not A Slug' })))), /QuizDock's format/);
  assert.match(errorOf(validateFiles(files(manifest({}, { version: SUPPORTED_VERSION + 1 })))), /newer QuizDock.*nothing to fix/);
});

test('a matching question (version 12), as items or as steps', () => {
  const options = [
    { text: 'Titan', color: 'green', shape: 'square', fields: { match: 'Saturn' } },
    { text: 'Phobos', color: 'red', shape: 'triangle', fields: { match: 'Mars' } },
  ];
  const matching = { type: 'matching', prompt: 'Match each moon with its planet.', options };
  const asItems = manifest({}, { version: 12, items: [question, { kind: 'question', ...matching }] });
  const asSteps = {
    ...manifest({}, { version: 12 }),
    items: undefined,
    steps: [{ ...matching, elements: [{ kind: 'image', visual: 'media/paris.webp' }] }],
  };
  for (const json of [asItems, asSteps]) {
    const result = validateFiles(files(json));
    assert.equal(result.ok, true, errorOf(result));
  }
  assert.equal(questionCount(asSteps), 1);
});

test('media left over from an earlier version are left out, with a note', () => {
  const result = validateFiles(files(manifest(), {
    'media/paris.webp': new Uint8Array(10),
    'media/old.webp': new Uint8Array(10),
  }));
  assert.equal(result.ok, true, errorOf(result));
  assert.deepEqual(Object.keys(result.media), ['media/paris.webp']);
  assert.match(result.warnings[0], /1 file\(s\) in media\/ are not used/);
});

test('a category stands for tags, and tags for a category; more than three tags is a warning', () => {
  const said = (quiz) => {
    const result = validateFiles(files(manifest(quiz)));
    assert.equal(result.ok, true, errorOf(result));
    return result.warnings;
  };
  assert.deepEqual(said({ domain: 'geography', tags: [] }), []);
  assert.deepEqual(said({ domain: 'other', tags: undefined }), []);
  assert.deepEqual(said({ tags: ['a', 'b', 'c'] }), []);
  // Fields the format's copy here does not know are no reason to refuse.
  assert.deepEqual(said({ domain: 'food', audience: 'adults', difficulty: 'hard' }), []);
  assert.match(said({ tags: ['a', 'b', 'c', 'd'] })[0], /4 tags: 3 are enough/);
});

test('media without a credit: a warning, never a refusal', () => {
  const result = validateFiles(files(manifest({}, { media: {} })));
  assert.equal(result.ok, true, errorOf(result));
  assert.match(result.warnings[0], /1 media without a credit/);
});

test('images inside Markdown count as used media', () => {
  const json = manifest({}, { items: [{ ...question, media: undefined, prompt: 'Where? ![map](media/map.webp)' }] });
  assert.match(errorOf(validateFiles(files(json, {}))), /media\/map\.webp/);
});

test('a zip is checked the same way, within the archive limits', () => {
  assert.equal(validateZip(bundle(), { maxBytes: 20 * MB }).ok, true);
  assert.match(errorOf(validateZip(strToU8('hello'), { maxBytes: MB })), /not a QuizDock bundle/);
  // Zeros deflate to almost nothing: small file, large once unpacked.
  const bomb = bundle(manifest(), { 'media/paris.webp': new Uint8Array(3 * MB) });
  assert.match(errorOf(validateZip(bomb, { maxBytes: MB })), /too large once unpacked/);
});

test('a quiz written as its steps, as QuizDock exports it now, is accepted', () => {
  // QuizDock's sample, as its Export for publication writes it: with a short name and tags.
  const sample = JSON.parse(readFileSync(new URL('fixtures/discover-china.quiz.json', import.meta.url), 'utf8'));
  const json = { ...sample, quiz: { ...sample.quiz, slug: 'discover-china', tags: ['geography'] } };
  assert.equal(json.version, 11);
  const used = Object.keys(sample.media);
  const result = validateFiles(files(json, Object.fromEntries(used.map((p) => [p, new Uint8Array(10)]))));
  assert.equal(result.ok, true, errorOf(result));
  assert.equal(questionCount(json), json.steps.filter((s) => s.type !== 'slide').length);
  assert.ok(questionCount(json) > 0);
});

test('a sound without its duration and waveform is refused: QuizDock could not import the quiz', () => {
  const withSound = (meta) =>
    files(
      manifest({}, {
        items: [{ ...question, audio: 'media/anthem.mp3' }],
        media: {
          'media/paris.webp': { alt: 'Paris', credit: 'Own work' },
          'media/anthem.mp3': { credit: 'Own work', ...meta },
        },
      }),
      { 'media/paris.webp': new Uint8Array(100), 'media/anthem.mp3': new Uint8Array(100) },
    );
  const peaks = Array.from({ length: 200 }, () => 0.3);
  const measured = validateFiles(withSound({ durationMs: 25000, peaks }));
  assert.equal(measured.ok, true, errorOf(measured));
  for (const meta of [{}, { durationMs: 25000 }, { peaks }]) {
    const result = validateFiles(withSound(meta));
    assert.equal(result.ok, false);
    assert.match(errorOf(result), /1 sound\(s\) come without their duration and waveform \(media\/anthem\.mp3\)/);
    assert.match(errorOf(result), /add it to your quiz there/);
  }
});
