// Adds a reviewed batch of words to the bundled Ukrainian dictionary.
//
// Usage: node scripts/add-vocabulary.mjs <words.json> [--out <file.ts>] [--export <NAME>] [--dry-run]
//
// <words.json> is an array of { uk, aliases?, en[], arasaacId, category, ... }. Only uk, aliases, en,
// arasaacId and category are written; any other field (source, confidence, keywords_seen, ...) is ignored.
//
// The batch is written to its own generated file, src/app/data/vocabulary-uk-round3.ts: one array per
// category (split again every MAX_CHUNK entries) under a comment header, concatenated into
// VOCABULARY_ROUND_3. vocabulary-uk.ts appends that to the hand-curated array:
//
//   VOCABULARY_UK = [...BASE_VOCABULARY, ...VOCABULARY_ROUND_3]
//
// (One array literal of 1,000+ object literals makes the TypeScript compiler give up with TS2590
// "union type too complex" while it reduces the element types, which is why the batch is chunked.)
//
// The output file is rewritten from scratch every time, so swapping a provisional JSON for the final
// one is a single command with nothing to delete first, and running the same JSON twice changes nothing.
// Words of the batch that already exist in BASE_VOCABULARY with the same pictogram id are skipped;
// any other clash is reported and nothing is written.
//
// Validation mirrors vocabulary-uk.spec.ts: every `uk` and alias is unique across the whole dictionary
// (case-insensitive, ' and ’ are the same letter), every arasaacId is unique, categories are known,
// text is lower-case Ukrainian letters only.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src/app/data');
export const DICTIONARY_FILE = join(DATA_DIR, 'vocabulary-uk.ts');
export const DEFAULT_OUT = join(DATA_DIR, 'vocabulary-uk-round3.ts');
export const DEFAULT_EXPORT = 'VOCABULARY_ROUND_3';
/** Largest array literal the generated file contains (TS2590 appears around 1,000). */
export const MAX_CHUNK = 300;

/** Lower-case Ukrainian letters, apostrophe (ASCII or typographic), hyphen and spaces. */
const UK_TEXT = /^[а-щьюяєіїґ'’ -]+$/;
const UK_LETTER = /[а-щьюяєіїґ]/;

/** English comment header written above each category's entries. */
export const CATEGORY_HEADERS = {
  routine: 'Daily routine',
  hygiene: 'Hygiene',
  food: 'Food and drink',
  school: 'School',
  play: 'Play',
  emotions: 'Emotions and states',
  requests: 'Requests and social phrases',
  people: 'People and professions',
  places: 'Places',
  actions: 'Actions and verbs',
  rewards: 'Rewards',
  animals: 'Animals',
  nature: 'Nature',
  body: 'Body and health',
  clothes: 'Clothes',
  home: 'Home and household',
  transport: 'Transport',
  descriptors: 'Descriptors, opposites, shapes, positions and quantities',
  time: 'Time: months, clock, frequency and calendar events',
  sport: 'Sport and exercise',
  music: 'Music, instruments and singing',
  holidays: 'Holidays and celebrations',
  toys: 'Toys and games',
};

/**
 * Words that were deliberately removed from the dictionary for lack of an accurate pictogram
 * (vocabulary-uk.spec.ts asserts they stay out). A batch that still contains them has them dropped,
 * with a note, instead of failing.
 */
export const EXCLUDED_WORDS = [
  'гостро',
  'листівка',
  'піаніно',
  'тепло',
  'військовий',
  'сміливий',
  'день матері',
];

/** Teachers type the apostrophe in several ways; compare them as one letter. */
export const normalize = (text) => text.replaceAll('’', "'").replaceAll('ʼ', "'").toLowerCase();

/** Source files may have been checked out with Windows line endings; the parsers expect `\n`. */
export const normalizeNewlines = (source) => source.replaceAll('\r\n', '\n').replaceAll('\r', '\n');

/**
 * Throws when the base dictionary was not parsed completely: no entries at all, or fewer than the
 * `uk: '...'` lines the file contains (an array header the parser did not recognise).
 */
export function assertBaseParsed(source, base) {
  const declared = (source.match(/^[ \t]+uk:\s*["'`]/gm) ?? []).length;
  if (base.length === 0 || base.length < declared) {
    throw new Error(
      `Parsed only ${base.length} base entries but the dictionary file declares ${declared}. ` +
        'Refusing to continue: the array layout of vocabulary-uk.ts may have changed.',
    );
  }
}

/** The category names, in the order of the `VocabularyCategory` union. */
export function parseCategories(source) {
  const match = /export type VocabularyCategory =([^;]+);/.exec(normalizeNewlines(source));
  if (!match) {
    throw new Error('Cannot find `export type VocabularyCategory` in the dictionary file.');
  }
  return [...match[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
}

/**
 * Evaluates the entries (pure object literals) of every
 * `const NAME: VocabularyEntry[] = [` ... `];` array in a source file, in order.
 */
export function parseEntries(rawSource) {
  const source = normalizeNewlines(rawSource);
  // Skips the concatenating export (`= [\n  ...A,`): only arrays of object literals count.
  const header = /const \w+: VocabularyEntry\[\] = \[\n(?=\s*(?:\{|\/\/))/g;
  const entries = [];
  for (const match of source.matchAll(header)) {
    const start = match.index + match[0].length - 2;
    const end = source.indexOf('\n];', start);
    if (end === -1) throw new Error('Cannot find the end of an array of entries.');
    entries.push(...new Function(`return ${source.slice(start, end + 2)}`)());
  }
  return entries;
}

/**
 * Checks a batch against the rest of the dictionary.
 * Returns { accepted, skipped, conflicts, notes }; nothing should be written when `conflicts` is not empty.
 */
export function validateBatch(batch, existing, categories) {
  const conflicts = [];
  const notes = [];
  const skipped = [];
  const accepted = [];

  if (!Array.isArray(batch)) {
    return { accepted, skipped, notes, conflicts: ['The JSON must be an array of entries.'] };
  }

  const formOwner = new Map(); // normalised form -> uk of the owning entry
  const idOwner = new Map(); // arasaacId -> uk
  const existingByUk = new Map();
  for (const entry of existing) {
    existingByUk.set(normalize(entry.uk), entry);
    for (const form of [entry.uk, ...(entry.aliases ?? [])]) {
      formOwner.set(normalize(form), entry.uk);
    }
    if (entry.arasaacId !== undefined) idOwner.set(entry.arasaacId, entry.uk);
  }

  batch.forEach((raw, index) => {
    const where = `#${index + 1} ${JSON.stringify(raw?.uk)}`;
    const fail = (message) => conflicts.push(`${where}: ${message}`);
    const before = conflicts.length;

    if (!raw || typeof raw !== 'object') return fail('not an object');
    if (typeof raw.uk !== 'string' || !raw.uk) return fail('missing `uk`');
    if (EXCLUDED_WORDS.includes(normalize(raw.uk))) {
      notes.push(`${where}: dropped, this word was removed earlier for lack of a good pictogram`);
      return;
    }

    let uk = raw.uk;
    if (/[’ʼ]/.test(uk)) {
      uk = uk.replaceAll('’', "'").replaceAll('ʼ', "'");
      notes.push(`${where}: label apostrophe normalised to ASCII -> ${JSON.stringify(uk)}`);
    }
    const aliases = raw.aliases ?? [];
    if (!Array.isArray(aliases) || aliases.some((a) => typeof a !== 'string')) {
      return fail('`aliases` must be an array of strings');
    }
    const texts = [uk, ...aliases];
    for (const text of texts) {
      if (text !== text.trim() || text !== text.toLocaleLowerCase('uk') || /\s{2,}/.test(text)) {
        fail(`${JSON.stringify(text)} must be lower case and trimmed, without double spaces`);
      }
      if (!UK_TEXT.test(text)) {
        fail(`${JSON.stringify(text)} has characters other than lower-case Ukrainian letters`);
      } else if (!UK_LETTER.test(text)) {
        fail(
          `${JSON.stringify(text)} has no Ukrainian letter (only apostrophes, hyphens or spaces)`,
        );
      }
    }
    if (new Set(aliases).size !== aliases.length) fail('duplicate alias within the entry');
    // A typographic-apostrophe variant next to the label (м’яч beside м'яч) is intentional.
    if (aliases.includes(uk)) fail('an alias repeats the label');

    if (!Array.isArray(raw.en) || raw.en.length < 1) fail('`en` needs at least one search term');
    else if (raw.en.some((t) => typeof t !== 'string' || !t || t !== t.trim())) {
      fail('`en` terms must be non-empty trimmed strings');
    }
    if (!Number.isInteger(raw.arasaacId) || raw.arasaacId <= 0) {
      fail(`arasaacId ${JSON.stringify(raw.arasaacId)} is not a positive integer`);
    }
    if (!categories.includes(raw.category)) {
      fail(`unknown category ${JSON.stringify(raw.category)} (known: ${categories.join(', ')})`);
    }
    if (conflicts.length > before) return;

    // Already in the dictionary under the same label.
    const same = existingByUk.get(normalize(uk));
    if (same) {
      if (same.arasaacId === raw.arasaacId) {
        skipped.push(`${uk} (already in the dictionary, id ${raw.arasaacId})`);
      } else {
        fail(
          `label already exists with pictogram ${same.arasaacId}, the batch says ${raw.arasaacId}`,
        );
      }
      return;
    }

    for (const form of texts) {
      const owner = formOwner.get(normalize(form));
      if (owner !== undefined) {
        fail(`${JSON.stringify(form)} is already used by ${JSON.stringify(owner)}`);
      }
    }
    const idHolder = idOwner.get(raw.arasaacId);
    if (idHolder !== undefined) {
      fail(`arasaacId ${raw.arasaacId} is already used by ${JSON.stringify(idHolder)}`);
    }
    if (conflicts.length > before) return;

    for (const form of texts) formOwner.set(normalize(form), uk);
    idOwner.set(raw.arasaacId, uk);
    accepted.push({ uk, aliases, en: raw.en, arasaacId: raw.arasaacId, category: raw.category });
  });

  return { accepted, skipped, conflicts, notes };
}

/** Source text of the generated file: one array per category (chunked), one entry per object. */
export function renderFile(entries, categories, exportName = DEFAULT_EXPORT) {
  const lines = [
    '// Generated by scripts/add-vocabulary.mjs from a reviewed JSON batch. Do not edit by hand:',
    '// re-run `node scripts/add-vocabulary.mjs <words.json>` (it rewrites this whole file).',
    "import type { VocabularyEntry } from './vocabulary-uk';",
    '',
  ];
  const names = [];
  for (const category of categories) {
    const group = entries.filter((entry) => entry.category === category);
    for (let part = 0; part * MAX_CHUNK < group.length; part++) {
      const name = `${category.toUpperCase()}${part ? `_${part + 1}` : ''}`;
      names.push(name);
      lines.push(
        `// ${CATEGORY_HEADERS[category] ?? category}${part ? ` (part ${part + 1})` : ''}`,
        `const ${name}: VocabularyEntry[] = [`,
      );
      for (const entry of group.slice(part * MAX_CHUNK, (part + 1) * MAX_CHUNK)) {
        lines.push('  {', `    uk: ${JSON.stringify(entry.uk)},`);
        if (entry.aliases.length) lines.push(`    aliases: ${JSON.stringify(entry.aliases)},`);
        lines.push(
          `    en: ${JSON.stringify(entry.en)},`,
          `    arasaacId: ${entry.arasaacId},`,
          `    category: ${JSON.stringify(entry.category)},`,
          '  },',
        );
      }
      lines.push('];', '');
    }
  }
  lines.push(
    `export const ${exportName}: VocabularyEntry[] = [${names.map((n) => `...${n}`).join(', ')}];`,
    '',
  );
  return lines.join('\n');
}

/** Counts entries per category, in dictionary order. */
export function countByCategory(entries, categories) {
  return categories
    .map((category) => [category, entries.filter((e) => e.category === category).length])
    .filter(([, count]) => count > 0);
}

/**
 * Validates a batch against the base dictionary and writes the generated file (unless `dryRun` or
 * there are conflicts). `prettierOptions` overrides the repo's prettier config (used by the tests).
 */
export async function run({
  jsonPath,
  dictionary = DICTIONARY_FILE,
  out = DEFAULT_OUT,
  exportName = DEFAULT_EXPORT,
  dryRun = false,
  prettierOptions,
}) {
  const source = normalizeNewlines(readFileSync(dictionary, 'utf8'));
  const categories = parseCategories(source);
  const base = parseEntries(source);
  assertBaseParsed(source, base);
  const batch = JSON.parse(readFileSync(jsonPath, 'utf8'));

  const report = validateBatch(batch, base, categories);
  const result = {
    ...report,
    byCategory: countByCategory(report.accepted, categories),
    written: false,
    total: base.length + report.accepted.length,
  };
  if (report.conflicts.length || dryRun) return result;

  const options = prettierOptions ?? (await prettier.resolveConfig(out)) ?? {};
  const formatted = await prettier.format(renderFile(report.accepted, categories, exportName), {
    ...options,
    filepath: out,
  });
  // Every batch entry must survive formatting and re-parsing.
  const reparsed = parseEntries(formatted);
  if (reparsed.length !== report.accepted.length) {
    throw new Error(
      `Internal error: expected ${report.accepted.length} entries after formatting, got ${reparsed.length}.`,
    );
  }
  let current = null;
  try {
    current = readFileSync(out, 'utf8');
  } catch {
    // First run: the file does not exist yet.
  }
  if (current !== formatted) {
    writeFileSync(out, formatted);
    result.written = true;
  }
  return result;
}

export function parseArgs(argv) {
  const args = { jsonPath: undefined, out: DEFAULT_OUT, exportName: DEFAULT_EXPORT, dryRun: false };
  const valueOf = (flag, index) => {
    const value = argv[index];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`Option ${flag} needs a value.`);
    }
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--out') args.out = valueOf(arg, ++i);
    else if (arg === '--export') args.exportName = valueOf(arg, ++i);
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else args.jsonPath = arg;
  }
  if (!args.jsonPath) {
    throw new Error(
      'Usage: node scripts/add-vocabulary.mjs <words.json> [--out <file.ts>] [--export <NAME>] [--dry-run]',
    );
  }
  return args;
}

async function main() {
  let result;
  try {
    result = await run(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  }
  for (const note of result.notes) console.log(`note: ${note}`);
  if (result.skipped.length) {
    console.log(`Skipped ${result.skipped.length} already in the dictionary:`);
    for (const line of result.skipped) console.log(`  - ${line}`);
  }
  if (result.conflicts.length) {
    console.error(`\n${result.conflicts.length} conflict(s), nothing written:`);
    for (const line of result.conflicts) console.error(`  ✗ ${line}`);
    process.exit(1);
  }
  const verb = result.written ? 'Wrote' : 'Up to date:';
  console.log(
    `${verb} ${result.accepted.length} new entries; the dictionary now has ${result.total}.`,
  );
  for (const [category, count] of result.byCategory) {
    console.log(`  ${category.padEnd(12)} ${count}`);
  }
  if (result.written) {
    console.log('\nNext: node scripts/build-vocabulary-pins.mjs (regenerates the slim pin index).');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
