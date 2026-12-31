import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { posix, join } from 'node:path';
import { zipSync } from 'fflate';
import {
  AUDIENCES,
  DIFFICULTIES,
  megabytes,
  questionCount,
  themeSlug,
  validateFiles,
  validateThemeFiles,
} from './validate.mjs';
import { validateSelection } from './selections.mjs';

/** The most quizzes QuizDock reads from one source: an index with more is refused whole. */
export const MAX_QUIZZES = 500;
/** The most selections, likewise. */
export const MAX_SELECTIONS = 200;
/** How deep an author's own sorting folders may go under `quizzes/`, `themes/` or `selections/`. */
const MAX_DEPTH = 3;
/** The optional picture of an entry, next to its manifest: WebP first, the lighter of the two. */
const PREVIEWS = [
  { file: 'preview.webp', ext: 'webp', is: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  { file: 'preview.png', ext: 'png', is: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v) },
];
const PREVIEW_MAX_BYTES = 500 * 1024;
/** The sorting folder an entry is in, under `quizzes/`; empty when it is in none. */
const dirname = (path) => posix.dirname(path).replace(/^\.$/, '');
const ascii = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));

/**
 * A fixed date for every entry, built from local fields: fflate writes the
 * zip's DOS time from local time, so the same files give the same bytes on
 * any machine, in any time zone.
 */
const ZIP_DATE = new Date(1980, 0, 1, 0, 0, 0);

/**
 * Reads every quiz folder of `dir` (`<folder>/quiz.json` and `<folder>/media/`)
 * and every theme folder of `themesDir` (`<folder>/theme.json` and `media/`),
 * and every selection of `selectionsDir` (`<folder>/selection.json`),
 * validates each one on its own, and writes to `outDir` a reproducible
 * `<slug>.quizdock.zip` per publishable quiz and `<slug>.quizdock-theme.zip`
 * per publishable theme, with their `index.json`. The
 * zips are built here: the repository holds the quizzes as files, readable
 * and diffable, never as archives. An invalid quiz is left out and reported;
 * the others are still published.
 *
 * @param {{
 *   dir: string, themesDir?: string, selectionsDir?: string, outDir: string, baseUrl: string, maxBytes: number,
 *   host: string, vendor: string, repository?: string,
 *   homepage?: string, issues?: string, now?: Date, maxQuizzes?: number,
 * }} options
 */
export function buildIndex(options) {
  const { dir, outDir, baseUrl, maxBytes, host, vendor } = options;
  const notices = [];
  if (!options.repository) {
    notices.push(
      'The index does not say which repository it comes from (--repository): two collections of one account cannot be told apart.',
    );
  }

  const report = [];
  const valid = [];
  for (const { name, kind } of listEntries(dir, 'quiz.json')) {
    if (kind === 'file') {
      report.push({ file: name, path: name, errors: [strayFileMessage(name)], warnings: [] });
      continue;
    }
    // Annotations point at a file: the folder's manifest.
    const path = `${name}/quiz.json`;
    const files = readFolder(join(dir, name), 'quiz.json', maxBytes);
    if (!files) {
      report.push({
        file: name,
        path,
        errors: [
          `The folder weighs more than ${megabytes(maxBytes)}. In QuizDock, lighten or remove the quiz's heaviest media, then make its file again (Publish → Community store, or Export for publication), unzip it and upload the new folder in place of this one.`,
        ],
        warnings: [],
      });
      continue;
    }
    const result = validateFiles(files);
    if (!result.ok) {
      report.push({ file: name, path, errors: result.errors, warnings: result.warnings });
      continue;
    }
    const zip = buildZip(files['quiz.json'], result.media);
    if (zip.length > maxBytes) {
      report.push({
        file: name,
        path,
        errors: [
          `The quiz weighs ${megabytes(zip.length)}, over the ${megabytes(maxBytes)} limit. In QuizDock, lighten or remove its heaviest media, then make its file again (Publish → Community store, or Export for publication), unzip it and upload the new folder.`,
        ],
        warnings: result.warnings,
      });
      continue;
    }
    const entry = { file: name, path, slug: result.manifest.quiz.slug, errors: [], warnings: result.warnings };
    report.push(entry);
    valid.push({ entry, zip, manifest: result.manifest, preview: readPreview(join(dir, name), entry.warnings) });
  }

  // Two folders, one slug: two versions of a quiz, or two quizzes with the
  // same title. Only the author can tell, so neither is published.
  const bySlug = Map.groupBy(valid, (v) => v.manifest.quiz.slug);
  const published = [];
  for (const [slug, group] of bySlug) {
    if (group.length > 1) {
      const names = group.map((v) => v.entry.file).join(', ');
      for (const v of group) {
        v.entry.errors.push(
          `Several folders carry the short name "${slug}" (${names}). If they are versions of the same quiz, delete the older folder. If they are different quizzes, duplicate one of them in QuizDock, give the copy another title and publish it instead.`,
        );
      }
      continue;
    }
    published.push(group[0]);
  }

  // QuizDock refuses a whole index past its limit, so the collection would vanish
  // from every instance: the quizzes beyond it, in short-name order, are refused instead.
  const maxQuizzes = options.maxQuizzes ?? MAX_QUIZZES;
  published.sort((a, b) => a.manifest.quiz.slug.localeCompare(b.manifest.quiz.slug));
  for (const beyond of published.splice(maxQuizzes)) {
    beyond.entry.errors.push(
      `This collection already publishes ${maxQuizzes} quizzes, the most the store lists from one collection. Delete a quiz you no longer want listed, or publish this one from a second collection.`,
    );
  }

  mkdirSync(outDir, { recursive: true });
  const quizzes = published
    .map(({ zip, manifest, preview }) => {
      const { quiz } = manifest;
      const asset = `${quiz.slug}.quizdock.zip`;
      writeFileSync(join(outDir, asset), zip);
      const picture = preview && `${quiz.slug}.quizdock.preview.${preview.ext}`;
      if (preview) writeFileSync(join(outDir, picture), preview.bytes);
      return {
        kind: 'quiz',
        // Its former address, for a QuizDock from before the repository was part of it.
        id: `${host}/${vendor}/${quiz.slug}`,
        slug: quiz.slug,
        url: `${baseUrl.replace(/\/$/, '')}/${asset}`,
        preview: preview ? `${baseUrl.replace(/\/$/, '')}/${picture}` : null,
        sha256: createHash('sha256').update(zip).digest('hex'),
        size: zip.length,
        // A quiz without one, written by hand, reads as the first. Never 0: QuizDock refuses the whole index for it.
        bundleVersion: Math.max(1, manifest.version ?? 1),
        // Its publication counter: what a quiz shipped with QuizDock is compared by.
        revision: Number.isInteger(quiz.revision) && quiz.revision >= 0 ? quiz.revision : null,
        title: quiz.title.trim(),
        description: quiz.description ?? null,
        language: quiz.language,
        tags: quiz.tags ?? [],
        // As the quiz says them: a category a later QuizDock adds is its readers' to show as "other".
        // An audience or a difficulty outside its list says nothing.
        domain: quiz.domain ?? null,
        audience: AUDIENCES.includes(quiz.audience) ? quiz.audience : null,
        difficulty: DIFFICULTIES.includes(quiz.difficulty) ? quiz.difficulty : null,
        license: quiz.license,
        questionCount: questionCount(manifest),
        updatedAt: quiz.updatedAt ?? null,
      };
    });

  const index = {
    format: 'quizdock/index',
    version: 1,
    source: {
      host,
      vendor,
      // With it, the address of an entry: `<host>/<vendor>/<repository>/<slug>`.
      repository: options.repository ?? null,
      homepage: options.homepage ?? null,
      issues: options.issues ?? null,
    },
    generatedAt: (options.now ?? new Date()).toISOString(),
    quizzes,
    themes: options.themesDir ? buildThemes(options, report, outDir) : [],
    selections: options.selectionsDir
      ? buildSelections(options, new Map(published.map((v) => [v.manifest.quiz.slug, dirname(v.entry.file)])), report, outDir)
      : [],
  };
  writeFileSync(join(outDir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  return { index, report, notices };
}

/**
 * The bundle as QuizDock reads it, always the same bytes for the same files
 * (with the fflate version the lockfile pins): entries sorted, a fixed date,
 * everything deflated at QuizDock's own level. Media are not all compressed
 * already: a video straight from a phone can shrink by half.
 */
export function buildZip(manifest, media, name = 'quiz.json') {
  const entries = { [name]: [manifest, { mtime: ZIP_DATE }] };
  for (const path of Object.keys(media).sort()) entries[path] = [media[path], { mtime: ZIP_DATE }];
  return zipSync(entries, { level: 6 });
}

/** What sits in the quizzes folder: quiz folders, and anything else to report. */
function listEntries(dir, manifestName, prefix = '', depth = 0) {
  let names;
  try {
    names = readdirSync(join(dir, prefix));
  } catch (err) {
    if (err.code === 'ENOENT') return []; // the first run
    throw err;
  }
  const entries = [];
  for (const name of names.filter((n) => !n.startsWith('.')).sort()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (!statSync(join(dir, path)).isDirectory()) entries.push({ name: path, kind: 'file' });
    else if (depth < MAX_DEPTH && isGroup(join(dir, path), manifestName))
      entries.push(...listEntries(dir, manifestName, path, depth + 1));
    else entries.push({ name: path, kind: 'folder' });
  }
  return entries;
}

/**
 * A folder an author made to sort a collection: it holds no manifest of its own,
 * only other folders. `media` is the one folder an entry itself holds.
 */
function isGroup(folder, manifestName) {
  const names = readdirSync(folder).filter((n) => !n.startsWith('.'));
  if (names.includes(manifestName)) return false;
  return names.some((n) => n !== 'media' && statSync(join(folder, n)).isDirectory());
}

function strayFileMessage(name) {
  if (name.toLowerCase().endsWith('.zip')) {
    return 'This is a zip. Unzip it on your computer, upload the folder you get into quizzes/, then delete this file.';
  }
  if (name === 'quiz.json') {
    return 'The quiz files were uploaded one by one. Upload the whole folder instead (the one you get by unzipping the export), then delete these files.';
  }
  return 'Only quiz folders belong in quizzes/. Delete this file.';
}

/**
 * The themes of `themesDir`, checked, zipped into `outDir` and reported into
 * `report` (`themes/<folder>`): the entries of the index's `themes`.
 */
function buildThemes(options, report, outDir) {
  const { themesDir, baseUrl, maxBytes, host, vendor } = options;
  const folder = themesDir.split(/[\\/]/).filter(Boolean).pop();
  const valid = [];
  for (const { name, kind } of listEntries(themesDir, 'theme.json')) {
    const file = `${folder}/${name}`;
    if (kind === 'file') {
      report.push({ file, path: name, root: folder, errors: [strayThemeMessage(name)], warnings: [] });
      continue;
    }
    const path = `${name}/theme.json`;
    const files = readFolder(join(themesDir, name), 'theme.json', maxBytes);
    const result = files
      ? validateThemeFiles(files)
      : { ok: false, errors: [`The folder weighs more than ${megabytes(maxBytes)}. Lighten the theme's pictures or sounds in QuizDock, then export it again.`], warnings: [] };
    if (!result.ok) {
      report.push({ file, path, root: folder, errors: result.errors, warnings: result.warnings });
      continue;
    }
    const zip = buildZip(files['theme.json'], result.media, 'theme.json');
    const entry = { file, path, root: folder, errors: [], warnings: result.warnings };
    report.push(entry);
    if (zip.length > maxBytes) {
      entry.errors.push(`The theme weighs ${megabytes(zip.length)}, over the ${megabytes(maxBytes)} limit. Lighten its pictures or sounds in QuizDock, then export it again.`);
      continue;
    }
    valid.push({
      entry,
      zip,
      manifest: result.manifest,
      slug: themeSlug(result.manifest.theme),
      preview: readPreview(join(themesDir, name), entry.warnings),
    });
  }
  const themes = [];
  for (const [slug, group] of Map.groupBy(valid, (v) => v.slug)) {
    if (group.length > 1) {
      const names = group.map((v) => v.entry.file).join(', ');
      for (const v of group) {
        v.entry.errors.push(`Several folders carry the short name "${slug}" (${names}). Delete the older one, or rename one of the themes in QuizDock and export it again.`);
      }
      continue;
    }
    const { zip, manifest, preview } = group[0];
    const { theme } = manifest;
    const asset = `${slug}.quizdock-theme.zip`;
    writeFileSync(join(outDir, asset), zip);
    const picture = preview && `${slug}.quizdock-theme.preview.${preview.ext}`;
    if (preview) writeFileSync(join(outDir, picture), preview.bytes);
    themes.push({
      kind: 'theme',
      id: `${host}/${vendor}/themes/${slug}`,
      slug,
      url: `${baseUrl.replace(/\/$/, '')}/${asset}`,
      preview: preview ? `${baseUrl.replace(/\/$/, '')}/${picture}` : null,
      sha256: createHash('sha256').update(zip).digest('hex'),
      size: zip.length,
      bundleVersion: manifest.version,
      name: theme.name.trim(),
      parent: theme.parent,
      license: theme.license,
      accessible: theme.accessibility?.status === 'compliant',
    });
  }
  return themes.sort((a, b) => a.slug.localeCompare(b.slug));
}

/**
 * The selections of `selectionsDir`, checked and reported into `report`: the entries of the
 * index's `selections`, whole, their references as ids. `quizzes`: the sorting folder of each
 * quiz published, by short name.
 */
function buildSelections(options, quizzes, report, outDir) {
  const { selectionsDir, baseUrl, maxBytes, host, vendor, repository } = options;
  const root = selectionsDir.split(/[\\/]/).filter(Boolean).pop();
  const valid = [];
  for (const { name, kind } of listEntries(selectionsDir, 'selection.json')) {
    const file = `${root}/${name}`;
    if (kind === 'file') {
      report.push({ file, path: name, root, errors: [straySelectionMessage(name)], warnings: [] });
      continue;
    }
    const files = readFolder(join(selectionsDir, name), 'selection.json', maxBytes) ?? {};
    const result = validateSelection(files['selection.json'], { host, vendor, repository, quizzes });
    const entry = { file, path: `${name}/selection.json`, root, errors: result.errors ?? [], warnings: result.warnings };
    report.push(entry);
    if (result.ok) valid.push({ entry, selection: result.selection, preview: readPreview(join(selectionsDir, name), entry.warnings) });
  }
  const published = [];
  for (const [slug, group] of Map.groupBy(valid, (v) => v.selection.slug)) {
    if (group.length === 1) published.push(group[0]);
    else {
      const names = group.map((v) => v.entry.file).join(', ');
      for (const v of group) v.entry.errors.push(`Several folders carry the short name "${slug}" (${names}). Delete the older one, or publish one of them under another name.`);
    }
  }
  published.sort((a, b) => a.selection.slug.localeCompare(b.selection.slug));
  for (const beyond of published.splice(MAX_SELECTIONS)) {
    beyond.entry.errors.push(`This collection already publishes ${MAX_SELECTIONS} selections, the most the store lists from one collection.`);
  }
  return published.map(({ selection, preview }) => {
    const { slug, revision, updatedAt, ...says } = selection;
    const picture = preview && `${slug}.quizdock-selection.preview.${preview.ext}`;
    if (preview) writeFileSync(join(outDir, picture), preview.bytes);
    return {
      kind: 'selection',
      id: `${host}/${vendor}/selections/${slug}`,
      slug,
      preview: preview ? `${baseUrl.replace(/\/$/, '')}/${picture}` : null,
      // Of what it says, references resolved: another one is another version, whatever its number.
      sha256: createHash('sha256').update(JSON.stringify({ ...says, quizzes: hashed(says.quizzes) })).digest('hex'),
      revision,
      updatedAt,
      ...says,
      quizzes: says.quizzes.map(({ own, ...line }) => line),
    };
  });
}

/** Its collection's quizzes by their former address alone, as before: the same selection is the same version. */
const hashed = (quizzes) =>
  quizzes.map(({ own, address, ...line }) => (own || !address ? line : { ...line, address }));

function straySelectionMessage(name) {
  if (name.toLowerCase().endsWith('.zip')) {
    return 'This is a zip. Unzip it on your computer, upload the folder you get into selections/, then delete this file.';
  }
  if (name === 'selection.json') {
    return 'The selection was uploaded without its folder. Upload the whole folder instead (the one you get by unzipping the file), then delete this one.';
  }
  return 'Only selection folders belong in selections/. Delete this file.';
}

/**
 * The picture an author may put next to `quiz.json`, `theme.json` or `selection.json` to show the
 * entry in a catalogue. It is optional and never part of the zip; one that cannot
 * be used is a warning, the entry is published without it.
 */
function readPreview(folder, warnings) {
  for (const { file, ext, is } of PREVIEWS) {
    const full = join(folder, file);
    let bytes;
    try {
      if (!statSync(full).isFile()) continue;
      if (statSync(full).size > PREVIEW_MAX_BYTES) {
        warnings.push(
          `${file} weighs more than ${PREVIEW_MAX_BYTES / 1024} kB: it is left out. Save it as WebP, 1280 × 720 at most, and upload it again.`,
        );
        return null;
      }
      bytes = readFileSync(full);
    } catch {
      continue;
    }
    if (!is(bytes)) {
      warnings.push(`${file} is not a ${ext === 'webp' ? 'WebP' : 'PNG'} picture: it is left out. Export it again in that format and upload it.`);
      return null;
    }
    return { bytes, ext };
  }
  return null;
}

function strayThemeMessage(name) {
  if (name.toLowerCase().endsWith('.zip')) {
    return 'This is a zip. Unzip it on your computer, upload the folder you get into themes/, then delete this file.';
  }
  if (name === 'theme.json') {
    return 'The theme files were uploaded one by one. Upload the whole folder instead (the one you get by unzipping the export), then delete these files.';
  }
  return 'Only theme folders belong in themes/. Delete this file.';
}

/**
 * The manifest (`quiz.json`, `theme.json`) and the flat `media/` of a folder;
 * `null` when the folder holds more than `maxBytes` (nothing more is read).
 */
function readFolder(folder, manifestName, maxBytes) {
  const files = {};
  let total = 0;
  const add = (path, full) => {
    total += statSync(full).size;
    if (total > maxBytes) return false;
    files[path] = new Uint8Array(readFileSync(full));
    return true;
  };
  const manifest = join(folder, manifestName);
  try {
    if (statSync(manifest).isFile() && !add(manifestName, manifest)) return null;
  } catch {
    // no manifest: the validation says so
  }
  let media = [];
  try {
    media = readdirSync(join(folder, 'media'));
  } catch {
    // no media: fine for a quiz without images
  }
  for (const name of media.sort()) {
    const full = join(folder, 'media', name);
    if (!statSync(full).isFile()) continue;
    if (!add(`media/${name}`, full)) return null;
  }
  return files;
}

/** The report as Markdown: what was published, what was not and why. */
export function reportMarkdown({ index, report, notices }) {
  const lines = ['# Quiz publication', ''];
  for (const notice of notices) lines.push(`> ${notice}`, '');
  const failed = report.filter((r) => r.errors.length);
  const themes = index.themes?.length
    ? ` and **${index.themes.length}** theme(s)`
    : '';
  const selections = index.selections?.length ? ` and **${index.selections.length}** selection(s)` : '';
  lines.push(`**${index.quizzes.length}** quiz(zes)${themes}${selections} published, **${failed.length}** not published.`, '');
  for (const r of report) {
    const status = r.errors.length ? '❌' : '✅';
    lines.push(`## ${status} ${r.file}`);
    for (const e of r.errors) lines.push(`- ${e}`);
    for (const w of r.warnings) lines.push(`- ⚠️ ${w}`);
    lines.push('');
  }
  if (report.length === 0) {
    lines.push('No quiz yet: unzip a QuizDock export and upload its folder into `quizzes`.');
  }
  return `${lines.join('\n')}\n`;
}

