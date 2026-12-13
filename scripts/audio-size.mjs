// Run before ng build so Angular hashes this alongside the lazy voice files.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function audioSize(manifest, sizeOf) {
  const files = new Set(Object.values(manifest));
  let bytes = 0;
  for (const file of files) {
    if (!/^[A-Za-z0-9]+\.mp3$/.test(file)) throw new Error(`Invalid voice file: ${file}`);
    bytes += sizeOf(file);
  }
  return { count: files.size, bytes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const audio = new URL('../public/audio/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', audio), 'utf8'));
  const size = audioSize(manifest, (file) => statSync(new URL(`uk/${file}`, audio)).size);
  writeFileSync(new URL('size.json', audio), JSON.stringify(size) + '\n');
}
