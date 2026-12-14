// Generates read-aloud MP3s for Ukrainian texts that have no voice file yet, and adds them to
// public/audio/manifest.json. Uses Google Cloud Text-to-Speech, voice uk-UA-Chirp3-HD-Aoede, the
// same voice as every existing clip.
//
//   GOOGLE_TTS_KEY_FILE=/path/to/key-file node scripts/generate-voice.mjs "Текст один" "Текст два"
//   GOOGLE_TTS_KEY_FILE=... node scripts/generate-voice.mjs --from texts.json   (a JSON array)
//   node scripts/generate-voice.mjs --dry-run "Текст"                           (no key needed)
//
// The API key belongs to the project owner. It is read from a file (or GOOGLE_TTS_KEY), sent
// only in a request header, and never printed, committed or used by the app or CI.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const MANIFEST = new URL('public/audio/manifest.json', root);
const AUDIO_DIR = new URL('public/audio/uk/', root);
const VOICE = 'uk-UA-Chirp3-HD-Aoede';
const ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';

/** Mirrors normalizeSpeechText in src/app/core/services/speech-text.ts (the manifest key). */
export function normalizeSpeechText(text) {
  return text
    .normalize('NFC')
    .replace(/[’ʼ‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('uk-UA');
}

/** Content-hashed file name of a clip: the first 16 hex digits of sha1(manifest key). */
export function voiceFileName(text) {
  return `${createHash('sha1').update(normalizeSpeechText(text)).digest('hex').slice(0, 16)}.mp3`;
}

/** The manifest as the app expects it: one line, keys sorted, trailing newline kept as found. */
export function serializeManifest(manifest, trailingNewline) {
  const sorted = Object.fromEntries(
    Object.keys(manifest)
      .sort()
      .map((k) => [k, manifest[k]]),
  );
  return JSON.stringify(sorted) + (trailingNewline ? '\n' : '');
}

/** Texts whose manifest key is missing, or whose file is missing, deduplicated by key. */
export function missingTexts(texts, manifest, fileExists) {
  const seen = new Set();
  return texts.filter((text) => {
    const key = normalizeSpeechText(text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return !manifest[key] || !fileExists(manifest[key]);
  });
}

function readKey() {
  if (process.env.GOOGLE_TTS_KEY) return process.env.GOOGLE_TTS_KEY.trim();
  const file = process.env.GOOGLE_TTS_KEY_FILE;
  if (!file)
    throw new Error('Set GOOGLE_TTS_KEY_FILE (a file holding the API key) or GOOGLE_TTS_KEY.');
  return readFileSync(file, 'utf8').trim();
}

async function synthesize(text, key) {
  // Spoken as a sentence start, like the existing clips.
  const spoken = text.trim().charAt(0).toLocaleUpperCase('uk-UA') + text.trim().slice(1);
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
      body: JSON.stringify({
        input: { text: spoken },
        voice: { languageCode: 'uk-UA', name: VOICE },
        audioConfig: { audioEncoding: 'MP3', sampleRateHertz: 24000 },
      }),
    });
    if (response.ok) {
      const { audioContent } = await response.json();
      const audio = Buffer.from(audioContent, 'base64');
      if (audio.length > 500) return audio;
    } else if (response.status < 500 && response.status !== 429) {
      throw new Error(`Text-to-Speech refused «${text}»: HTTP ${response.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
  }
  throw new Error(`Text-to-Speech failed for «${text}» after 5 attempts`);
}

async function main(args) {
  const dryRun = args.includes('--dry-run');
  const fromIndex = args.indexOf('--from');
  const texts =
    fromIndex >= 0
      ? JSON.parse(readFileSync(args[fromIndex + 1], 'utf8'))
      : args.filter((arg) => !arg.startsWith('--'));
  const raw = readFileSync(MANIFEST, 'utf8');
  const manifest = JSON.parse(raw);
  const todo = missingTexts(texts, manifest, (file) => existsSync(new URL(file, AUDIO_DIR)));
  console.log(`${texts.length} texts, ${todo.length} need a voice file.`);
  if (dryRun || todo.length === 0) {
    for (const text of todo) console.log(`  ${voiceFileName(text)}  ${text}`);
    return;
  }
  const key = readKey();
  for (const text of todo) {
    const file = voiceFileName(text);
    writeFileSync(new URL(file, AUDIO_DIR), await synthesize(text, key));
    manifest[normalizeSpeechText(text)] = file;
    console.log(`  ${file}  ${text}`);
  }
  writeFileSync(MANIFEST, serializeManifest(manifest, raw.endsWith('\n')));
  console.log('Manifest updated. Run `npm run test:scripts` before committing.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
