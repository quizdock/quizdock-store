/**
 * A selection of a collection: a list of references to quizzes, never a copy of them (QuizDock's
 * SPECIFICATIONS-STORE-SELECTIONS). `./slug` or `./folder/slug` names a quiz of the same collection,
 * anything else is a quiz's id in the store (`github.com/alice/world-capitals`).
 */
const FORMAT = 'quizdock/selection';
const VERSION = 1;
export const MAX_LINES = 50;
const NAME_MAX = 60;
const DESCRIPTION_MAX = 2000;
const SLUG_MAX = 60;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LANGUAGE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;
const AGAIN = 'In QuizDock, publish the selection again, unzip its file and upload the new folder in place of this one.';

const isSlug = (text) => text.length <= SLUG_MAX && SLUG_RE.test(text);

/**
 * What a reference names: `{ slug, folder }` in the same collection, `{ id }` in another one,
 * or null when it is neither. A path never leaves its collection.
 */
export function readReference(text) {
  if (typeof text !== 'string' || text.length > 600) return null;
  const parts = text.split('/');
  const slug = parts.at(-1);
  if (parts.some((part) => part === '' || part === '..') || !isSlug(slug)) return null;
  if (parts[0] === '.') return parts.includes('.', 1) ? null : { slug, folder: parts.slice(1, -1).join('/') };
  // A forge, an account, a short name.
  return parts.length >= 3 && !parts.includes('.') && /^[a-z0-9.-]+(:\d+)?$/i.test(parts[0]) ? { id: text } : null;
}

/**
 * Checks one selection from its `selection.json`, its references turned into ids.
 *
 * @param {Uint8Array | undefined} bytes
 * @param {{ source: string, quizzes: Map<string, string>, }} collection its `<host>/<vendor>`, and
 *   the sorting folder of each quiz it publishes, by short name
 * @returns {{ ok: true, selection: object, warnings: string[] } | { ok: false, errors: string[], warnings: string[] }}
 */
export function validateSelection(bytes, { source, quizzes }) {
  const warnings = [];
  const errors = [];
  const fail = (...said) => ({ ok: false, errors: said, warnings });
  if (!bytes) {
    return fail('The folder holds no selection.json. Upload the folder you get by unzipping the file QuizDock makes for the store, as it is.');
  }
  let said;
  try {
    said = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return fail(`The selection cannot be read (selection.json is not valid JSON). ${AGAIN}`);
  }
  if (said?.format !== FORMAT) return fail(`This is not a QuizDock selection. ${AGAIN}`);
  if (Number.isInteger(said.version) && said.version > VERSION) {
    return fail(
      `This selection was made by a newer QuizDock (format version ${said.version}) than the store reads yet (up to ${VERSION}). It will be published once the store supports it; nothing to fix on your side.`,
    );
  }
  const name = typeof said.name === 'string' ? said.name.trim() : '';
  const wrong =
    said.version !== VERSION ? 'version'
    : typeof said.slug !== 'string' || !isSlug(said.slug) ? 'slug'
    : !name || name.length > NAME_MAX ? 'name'
    : said.description != null && (typeof said.description !== 'string' || said.description.length > DESCRIPTION_MAX) ? 'description'
    : typeof said.language !== 'string' || !LANGUAGE_RE.test(said.language) ? 'language'
    : said.revision != null && !(Number.isInteger(said.revision) && said.revision >= 0) ? 'revision'
    : said.updatedAt != null && !(typeof said.updatedAt === 'string' && DATE_RE.test(said.updatedAt)) ? 'updatedAt'
    : !Array.isArray(said.quizzes) ? 'quizzes'
    : null;
  if (wrong) return fail(`The selection does not match QuizDock's format (${wrong}). ${AGAIN}`);
  if (said.quizzes.length === 0) return fail('The selection holds no quiz.');
  if (said.quizzes.length > MAX_LINES) return fail(`The selection holds more than ${MAX_LINES} quizzes.`);

  const lines = [];
  for (const [i, line] of said.quizzes.entries()) {
    const written = line?.quiz;
    const reference = readReference(written);
    const mode = line?.mode ?? 'manual';
    const autoStart = line?.autoStart ?? true;
    if (!reference || !['manual', 'auto'].includes(mode) || typeof autoStart !== 'boolean') {
      errors.push(`Quiz ${i + 1} (${JSON.stringify(written) ?? 'nothing'}) cannot be read. Write "./its-short-name" for a quiz of this collection, or its id in the store ("github.com/alice/world-capitals").`);
      continue;
    }
    // Its own collection's, however it is written.
    const own = reference.slug ?? (reference.id.startsWith(`${source}/`) ? reference.id.slice(source.length + 1) : null);
    if (own !== null && !quizzes.has(own)) {
      errors.push(`Quiz ${i + 1} (${written}): this collection publishes no quiz of that short name. Upload it into quizzes/, fix it if this report refuses it, or take it out of the selection.`);
      continue;
    }
    if (own !== null && reference.id) warnings.push(`${written} is in this collection: write "./${own}", which still holds if the collection moves.`);
    if (reference.folder && quizzes.get(own) !== reference.folder) {
      warnings.push(`${written} is now "./${[quizzes.get(own), own].filter(Boolean).join('/')}": it is found all the same, correct it when you can.`);
    }
    lines.push({ id: reference.id ?? `${source}/${own}`, mode, autoStart });
  }
  const twice = lines.find((line, i) => lines.findIndex((other) => other.id === line.id) !== i);
  if (twice) errors.push(`${twice.id} is there more than once: a selection holds each quiz once.`);
  if (errors.length) return { ok: false, errors, warnings };
  return {
    ok: true,
    warnings,
    selection: {
      slug: said.slug,
      name,
      description: said.description?.trim() || null,
      language: said.language,
      revision: said.revision ?? null,
      updatedAt: said.updatedAt ?? null,
      quizzes: lines,
    },
  };
}
