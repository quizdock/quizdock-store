import { readdirSync, readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { looksLikeZip, readArchive } from './archive.mjs';

// The store follows QuizDock's format and never defines it (see schema/SOURCE.md): the newest
// manifest schema QuizDock published, which validates every version up to its own.
const SCHEMA_DIR = new URL('../schema/', import.meta.url);
export const SUPPORTED_VERSION = Math.max(
  ...readdirSync(SCHEMA_DIR).flatMap((name) => {
    const m = /^quiz-bundle\.v(\d+)\.json$/.exec(name);
    return m ? [Number(m[1])] : [];
  }),
);
const schema = JSON.parse(
  readFileSync(new URL(`quiz-bundle.v${SUPPORTED_VERSION}.json`, SCHEMA_DIR), 'utf8'),
);

/** What a quiz is about, whom it is for and how hard it is: QuizDock's closed lists (its `quiz-terms.ts`). */
export const DOMAINS = [
  'general', 'geography', 'history', 'science', 'nature', 'mathematics', 'languages', 'literature', 'arts',
  'music', 'screen', 'sport', 'food', 'technology', 'society', 'work', 'other',
];
export const AUDIENCES = ['everyone', 'children', 'teenagers', 'adults'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
/** Tags past this many only make a search noisier. */
const TAGS_ENOUGH = 3;

export const LICENSES = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0'];
const LANGUAGE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
/** The sounds QuizDock stores: MP3, and AAC in an M4A. */
const SOUND_RE = /\.(mp3|m4a)$/i;
const MEDIA_PATH_RE = /^media\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const MARKDOWN_MEDIA_RE = /\]\((media\/[A-Za-z0-9][A-Za-z0-9._-]{0,120})\)/g;
const MB = 1024 * 1024;

let validateManifest;
function manifestValidator() {
  if (!validateManifest) {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    validateManifest = ajv.compile(schema);
  }
  return validateManifest;
}

/** How much a store bundle may weigh: the same default as QuizDock's `PUBLICATION_MAX_MB`. */
export function maxBytesFrom(mb) {
  const n = Number(mb);
  return (Number.isFinite(n) && n > 0 ? n : 20) * MB;
}

export const megabytes = (bytes) => `${(bytes / MB).toFixed(1)} MB`;
const EXPORT_AGAIN =
  'then make its file again (Publish → Community store, or Export for publication), unzip it and upload the new folder';

/**
 * Checks one quiz the way the store needs it, from its files (`quiz.json` and
 * `media/…`), and says what to fix in QuizDock when it cannot be published.
 * Only the media the quiz uses are kept: a leftover file from an earlier
 * version is left out, with a note.
 *
 * @param {Record<string, Uint8Array>} files
 * @returns {{ ok: true, manifest: object, media: Record<string, Uint8Array>, warnings: string[] }
 *         | { ok: false, errors: string[], warnings: string[] }}
 */
export function validateFiles(files) {
  const warnings = [];
  const fail = (...errors) => ({ ok: false, errors, warnings });

  if (!files['quiz.json']) {
    return fail(
      `The folder holds no quiz.json. Upload the folder you get by unzipping the file QuizDock makes for the store, as it is.`,
    );
  }
  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(files['quiz.json']));
  } catch {
    return fail(`The quiz cannot be read (quiz.json is not valid JSON). In QuizDock, ${EXPORT_AGAIN}.`);
  }
  if (typeof manifest?.version === 'number' && manifest.version > SUPPORTED_VERSION) {
    return fail(
      `This quiz was exported by a newer QuizDock (format version ${manifest.version}) than the store reads yet (up to ${SUPPORTED_VERSION}). It will be published once the store supports it; nothing to fix on your side.`,
    );
  }
  const validate = manifestValidator();
  if (!validate(manifest)) {
    const first = validate.errors?.[0];
    const where = first?.instancePath || '/';
    return fail(
      `The quiz does not match QuizDock's format (${where}: ${first?.message ?? 'invalid'}). In QuizDock, ${EXPORT_AGAIN}.`,
    );
  }

  const quiz = manifest.quiz;
  const errors = [];
  if (!quiz.slug) {
    errors.push(`The quiz has no short name. In QuizDock, ${EXPORT_AGAIN}: the short name is set there.`);
  }
  if (!LICENSES.includes(quiz.license)) {
    errors.push(
      `The quiz needs a licence the store accepts (CC0, CC BY or CC BY-SA). In QuizDock: quiz settings → Sharing → Licence, ${EXPORT_AGAIN}.`,
    );
  }
  if (!quiz.language || !LANGUAGE_RE.test(quiz.language)) {
    errors.push(`The quiz needs a language. In QuizDock: quiz settings → Sharing → Language, ${EXPORT_AGAIN}.`);
  }
  // The category sorts the store. A quiz made before it had one is still taken on its tags.
  if (!DOMAINS.includes(quiz.domain) && !quiz.tags?.length) {
    errors.push(`The quiz needs a category, or at least one tag. In QuizDock: quiz settings → Sharing → Category or Tags, ${EXPORT_AGAIN}.`);
  }
  const used = [...referencedMedia(manifest)].sort();
  const missing = used.filter((path) => !files[path]);
  if (missing.length) {
    errors.push(
      `The folder lacks media the quiz uses (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}). In QuizDock, ${EXPORT_AGAIN}.`,
    );
  }
  // QuizDock draws a sound from the duration and the waveform its editor measured, without
  // decoding the file: its import refuses a sound that comes without them.
  const unmeasured = used.filter((path) => {
    const meta = manifest.media?.[path];
    return (
      SOUND_RE.test(path) &&
      !(Number.isFinite(meta?.durationMs) && meta.durationMs > 0 && Array.isArray(meta?.peaks) && meta.peaks.length)
    );
  });
  if (unmeasured.length) {
    errors.push(
      `${unmeasured.length} sound(s) come without their duration and waveform (${unmeasured.slice(0, 3).join(', ')}${unmeasured.length > 3 ? '…' : ''}), so QuizDock could not import the quiz. QuizDock measures a sound when it is added in the editor: add it to your quiz there, ${EXPORT_AGAIN}.`,
    );
  }
  if (errors.length) return fail(...errors);

  if (quiz.tags?.length > TAGS_ENOUGH) {
    warnings.push(
      `${quiz.tags.length} tags: ${TAGS_ENOUGH} are enough. The store is sorted by category, tags only help the search.`,
    );
  }
  const unused = Object.keys(files).filter((p) => p.startsWith('media/') && !used.includes(p));
  if (unused.length) {
    warnings.push(
      `${unused.length} file(s) in media/ are not used by the quiz (left over from an earlier version?) and are left out. You can delete them.`,
    );
  }
  const uncredited = used.filter((path) => !manifest.media?.[path]?.credit?.trim());
  if (uncredited.length) {
    warnings.push(
      `${uncredited.length} media without a credit. You answer for the rights to every image, sound and video you publish: credit them in your QuizDock media library.`,
    );
  }
  const media = Object.fromEntries(used.map((path) => [path, files[path]]));
  return { ok: true, manifest, media, warnings };
}

/**
 * The same checks on a zip, within the archive limits of QuizDock's importer:
 * a built bundle must read back as QuizDock reads it.
 *
 * @param {Uint8Array} bytes
 * @param {{ maxBytes: number }} options
 */
export function validateZip(bytes, { maxBytes }) {
  if (!looksLikeZip(bytes)) {
    return { ok: false, errors: ['This is not a QuizDock bundle.'], warnings: [] };
  }
  try {
    const files = readArchive(
      bytes,
      (name) => name === 'quiz.json' || /^media\/[^/]+$/.test(name),
      { maxEntries: 2000, maxEntryBytes: maxBytes, maxTotalBytes: 2 * maxBytes },
    );
    return validateFiles(files);
  } catch (err) {
    return {
      ok: false,
      errors: [
        err.code === 'too_large'
          ? `The quiz is too large once unpacked. In QuizDock, lighten its media, ${EXPORT_AGAIN}.`
          : `The file is damaged and cannot be read. In QuizDock, ${EXPORT_AGAIN}.`,
      ],
      warnings: [],
    };
  }
}

/** Every media path the manifest points at: fields holding a path, and images inside Markdown. */
function referencedMedia(manifest) {
  const paths = new Set();
  const walk = (value, key) => {
    if (typeof value === 'string') {
      if (MEDIA_PATH_RE.test(value) && key !== 'name') paths.add(value);
      for (const m of value.matchAll(MARKDOWN_MEDIA_RE)) paths.add(m[1]);
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item, key);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        // `media` at the top level is keyed by path: its keys describe files, they are not uses.
        if (value === manifest && k === 'media') continue;
        walk(v, k);
      }
    }
  };
  walk(manifest);
  return paths;
}

/** Questions in a manifest (slides do not count). */
export function questionCount(manifest) {
  // Written as its steps (versions 11 and 12) or as its items.
  if (Array.isArray(manifest.steps)) return manifest.steps.filter((step) => step.type !== 'slide').length;
  return (manifest.items ?? []).filter((item) => item.kind === 'question').length;
}

// A theme bundle (QuizDock's theme library export), on the same terms.
const themeSchema = JSON.parse(
  readFileSync(new URL('../schema/theme-bundle.v1.json', import.meta.url), 'utf8'),
);
const SUPPORTED_THEME_VERSION = 1;
export const FONT_LICENSES = ['OFL-1.1', ...LICENSES];
const EXPORT_THEME_AGAIN =
  'then export the theme again from the themes page, unzip it and upload the new folder';

let validateThemeManifest;
function themeValidator() {
  if (!validateThemeManifest) {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    validateThemeManifest = ajv.compile(themeSchema);
  }
  return validateThemeManifest;
}

/** A theme's short name: its own, else made from its name as QuizDock names its export. */
export function themeSlug(theme) {
  if (theme.slug) return theme.slug;
  return (
    theme.name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'theme'
  );
}

/**
 * Checks one theme the way the store needs it, from its files (`theme.json` and
 * `media/…`): QuizDock's format, a licence the store accepts, an imported font under
 * a licence it accepts, every file it uses present. Credits are the author's
 * responsibility: a warning, never a refusal.
 *
 * @param {Record<string, Uint8Array>} files
 */
export function validateThemeFiles(files) {
  const warnings = [];
  const fail = (...errors) => ({ ok: false, errors, warnings });

  if (!files['theme.json']) {
    return fail(
      `The folder holds no theme.json. Upload the folder you get by unzipping a theme exported from QuizDock's themes page, as it is.`,
    );
  }
  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(files['theme.json']));
  } catch {
    return fail(`The theme cannot be read (theme.json is not valid JSON). In QuizDock, ${EXPORT_THEME_AGAIN}.`);
  }
  if (typeof manifest?.version === 'number' && manifest.version > SUPPORTED_THEME_VERSION) {
    return fail(
      `This theme was exported by a newer QuizDock (format version ${manifest.version}) than the store reads yet (up to ${SUPPORTED_THEME_VERSION}). It will be published once the store supports it; nothing to fix on your side.`,
    );
  }
  const validate = themeValidator();
  if (!validate(manifest)) {
    const first = validate.errors?.[0];
    return fail(
      `The theme does not match QuizDock's format (${first?.instancePath || '/'}: ${first?.message ?? 'invalid'}). In QuizDock, ${EXPORT_THEME_AGAIN}.`,
    );
  }
  const theme = manifest.theme;
  if (!theme.overrides) {
    return fail(`This names a theme shipped with QuizDock, which every instance already has: nothing to publish.`);
  }
  const errors = [];
  if (!LICENSES.includes(theme.license)) {
    errors.push(
      `The theme needs a licence the store accepts (CC0, CC BY or CC BY-SA): set "license" in theme.json to CC0-1.0, CC-BY-4.0 or CC-BY-SA-4.0.`,
    );
  }
  const font = theme.overrides.font;
  if (font?.file && !FONT_LICENSES.includes(font.license)) {
    errors.push(
      `The theme's font needs a licence the store accepts (OFL, CC0, CC BY or CC BY-SA). In QuizDock, import the font again with its licence, ${EXPORT_THEME_AGAIN}.`,
    );
  }
  const used = [...referencedMedia(manifest)].sort();
  const missing = used.filter((path) => !files[path]);
  if (missing.length) {
    errors.push(
      `The folder lacks files the theme uses (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}). In QuizDock, ${EXPORT_THEME_AGAIN}.`,
    );
  }
  if (errors.length) return fail(...errors);

  const unused = Object.keys(files).filter((p) => p.startsWith('media/') && !used.includes(p));
  if (unused.length) {
    warnings.push(
      `${unused.length} file(s) in media/ are not used by the theme and are left out. You can delete them.`,
    );
  }
  const uncredited = used.filter(
    (path) => path !== font?.file && !manifest.media?.[path]?.credit?.trim(),
  );
  if (uncredited.length) {
    warnings.push(
      `${uncredited.length} picture(s), icon(s) or sound(s) without a credit. You answer for the rights to every file you publish: credit them in your QuizDock media library.`,
    );
  }
  const media = Object.fromEntries(used.map((path) => [path, files[path]]));
  return { ok: true, manifest, media, warnings };
}
