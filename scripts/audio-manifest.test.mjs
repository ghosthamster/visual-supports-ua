// Checks that spoken texts which have no dictionary entry still have a voice file.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { audioSize } from './audio-size.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const manifest = JSON.parse(read('public/audio/manifest.json'));

// Mirrors normalizeSpeechText in src/app/core/services/dictionary-audio.service.ts.
const normalize = (text) =>
  text
    .normalize('NFC')
    .replace(/[’ʼ‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('uk-UA');

test('every built-in sequence caption has a voice file', () => {
  const source = read('src/app/features/activities/sequences.ts');
  const labels = [...source.matchAll(/label: '((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  assert.ok(labels.length > 40, `found only ${labels.length} captions`);
  const missing = labels.filter((label) => !manifest[normalize(label)]);
  assert.deepEqual(missing, []);
});

test('every built-in story page has a voice file', () => {
  const source = read('src/app/features/stories/story-templates.ts');
  const texts = [...source.matchAll(/text: '((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  assert.ok(texts.length > 200, `found only ${texts.length} pages`);
  const missing = texts.filter((text) => !manifest[normalize(text)]);
  assert.deepEqual(missing, []);
});

test('every keyring preset label has a voice file', () => {
  const source = read('src/app/features/keyrings/keyring-presets.ts');
  const labels = [...source.matchAll(/label: '((?:[^'\\]|\\.)*)'/g)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  assert.ok(labels.length > 20, `found only ${labels.length} labels`);
  const missing = labels.filter((label) => !manifest[normalize(label)]);
  assert.deepEqual(missing, []);
});

// --- «Набір для укриття» (src/app/features/shelter) -----------------------------------------------
// The pack stores the teacher's own copies of the shelter supports and keeps their voice files for
// offline use, so everything it says aloud needs a clip. What each part says:
//  - the talk board «Укриття»: each word on it;
//  - the scale: a level's number as a word, its label and its step (see scaleLevelSpeech);
//  - the stories «Коли звучить тривога» and «Ми в укритті»: each page.
// Also check the schedule's step labels, using its label override when present.
const unquote = (text) => text.replace(/\\'/g, "'");
const quoted = (source, key) =>
  [...source.matchAll(new RegExp(`${key}: '((?:[^'\\\\]|\\\\.)*)'`, 'g'))].map((m) =>
    unquote(m[1]),
  );
const numberWords = ['', 'один', 'два', 'три', 'чотири', "п'ять"];

function shelterPackTexts() {
  const boards = read('src/app/features/library/board-templates.ts');
  const boardStart = boards.indexOf("id: 'shelter'");
  assert.ok(boardStart > 0, 'the shelter board template is gone');
  const shelterBoard = boards.slice(boardStart, boards.indexOf('\n  },', boardStart));
  const shelterSteps = shelterBoard.match(/steps: \[([\s\S]*?)\]/)?.[1];
  assert.ok(shelterSteps, 'the shelter board template has no step list');
  const steps = [
    ...shelterSteps.matchAll(/step\('((?:[^'\\]|\\.)*)'(?:, '((?:[^'\\]|\\.)*)')?\)/g),
  ];
  assert.equal(steps.length, shelterSteps.match(/\bstep\(/g)?.length, 'read every shelter step');
  const boardLabels = steps.map(([, word, label]) => unquote(label ?? word));

  const topics = read('src/app/features/talk/topics.ts');
  const start = topics.indexOf("title: 'Укриття'");
  assert.ok(start > 0, 'the talk topic «Укриття» is gone');
  const block = topics.slice(start, topics.indexOf('\n  },', start));
  const words = [
    ...block.slice(block.indexOf('words: [')).matchAll(/'((?:[^'\\]|\\.)*)'|"([^"]*)"/g),
  ].map((m) => m[1] ?? m[2]);
  assert.ok(words.length >= 10, `found only ${words.length} talk words`);

  const scale = read('src/app/features/shelter/shelter-data.ts');
  const labels = quoted(scale, 'label');
  const strategies = quoted(scale, 'strategy');
  assert.equal(labels.length, 5, 'the shelter scale must have five levels');
  assert.equal(strategies.length, 5);

  const stories = read('src/app/features/stories/story-templates.ts');
  const pages = ['air-raid', 'in-shelter'].flatMap((id) => {
    const from = stories.indexOf(`id: '${id}'`);
    assert.ok(from > 0, `story template ${id} is gone`);
    const next = stories.indexOf("\n    id: '", from + 1);
    return quoted(stories.slice(from, next === -1 ? undefined : next), 'text');
  });
  assert.ok(pages.length >= 8, `found only ${pages.length} story pages`);

  return {
    'schedule steps': boardLabels,
    'talk words': words,
    'scale numbers': numberWords.slice(1),
    'scale labels': labels,
    'scale steps': strategies,
    'story pages': pages,
  };
}

// Texts of the pack that have no clip yet: a clip costs the owner's text-to-speech key, so these are
// generated separately (node scripts/generate-voice.mjs "текст" …). Spoken text falls back to the
// device voice. A text is added here only while its clip is missing; the second test lists all of them
// as «todo» and passes once the clips exist, after which this list can be emptied.
const WAITING_FOR_CLIPS = [
  'взяти навушники',
  'Дуже тривожно',
  'Я сиджу поруч із дорослим.',
  'Я роблю повільний вдих і видих.',
  'Я п’ю воду й дихаю повільно.',
  'Я надягаю навушники й беру м’яку іграшку.',
  'Я тримаю дорослого за руку й дихаю повільно.',
].map(normalize);

test('every text the shelter pack says aloud has a voice file, except those waiting for one', () => {
  const unknown = Object.entries(shelterPackTexts()).flatMap(([part, texts]) =>
    texts
      .filter((text) => !manifest[normalize(text)] && !WAITING_FOR_CLIPS.includes(normalize(text)))
      .map((text) => `${part}: ${text}`),
  );
  assert.deepEqual(unknown, []);
});

test(
  'shelter pack voice clips still to generate',
  { todo: 'run scripts/generate-voice.mjs for these texts' },
  () => {
    const missing = Object.values(shelterPackTexts())
      .flat()
      .filter((text) => !manifest[normalize(text)]);
    assert.deepEqual([...new Set(missing)], []);
  },
);

test('every manifest entry points at an existing file', () => {
  const absent = Object.values(manifest).filter(
    (file) => !existsSync(new URL(`public/audio/uk/${file}`, root)),
  );
  assert.deepEqual(absent, []);
});

test('voice size counts each distinct clip once, including longer stories', () => {
  const clips = { a: 'word.mp3', b: 'word.mp3', c: 'story.mp3' };
  assert.deepEqual(
    audioSize(clips, (file) => (file === 'story.mp3' ? 26000 : 6400)),
    {
      count: 2,
      bytes: 32400,
    },
  );
  assert.throws(() => audioSize({ a: '../bad.mp3' }, () => 0), /Invalid voice file/);
});
