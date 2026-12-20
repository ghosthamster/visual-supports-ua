// Adds the sha256 hashes of index.html's inline scripts to the Content-Security-Policy in the built
// `_headers`.
//
// public/_headers declares the policy with `script-src 'self'` only. The built index.html carries
// three small inline scripts: the theme script from src/index.html, the critical-CSS loader that
// Angular's build adds (it switches the stylesheet from media="print" to "all"), and the
// modulepreload snippet from scripts/preload-chunks.mjs. The last one changes with every build, so
// the hashes are computed here, from the final file, after preload-chunks and before
// immutable-headers (see package.json). Without them the stylesheet would never load, so the build
// fails rather than ship a policy that does not match the page.
//
// The service worker caches index.html together with its response headers, so a cached page and
// its policy always come from the same deploy.
//
// Usage: node scripts/csp-headers.mjs [outputDir]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_OUTPUT_DIR = 'dist/visual-supports-ua/browser';
/** Cloudflare ignores `_headers` lines longer than this. */
export const MAX_LINE_LENGTH = 2000;
const CSP_LINE = /^(\s+Content-Security-Policy(?:-Report-Only)?:\s*)(.*)$/m;
/** Script types the browser executes; JSON-LD and other data blocks are not scripts. */
const EXECUTABLE = new Set(['', 'text/javascript', 'application/javascript', 'module']);

/** The text of every inline (no `src`) executable `<script>` in an HTML document, in order. */
export function inlineScripts(html) {
  const scripts = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = match[1];
    if (/\ssrc\s*=/i.test(attrs)) continue;
    const type = /\stype\s*=\s*["']?([^"'\s>]*)/i.exec(attrs)?.[1].toLowerCase() ?? '';
    if (EXECUTABLE.has(type)) scripts.push(match[2]);
  }
  return scripts;
}

/** Inline event-handler attributes or javascript: URLs, which hashes in script-src cannot allow. */
export function inlineHandlers(html) {
  const found = [];
  const withoutScripts = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  for (const tag of withoutScripts.matchAll(/<[a-z][^>]*>/gi)) {
    for (const attr of tag[0].matchAll(/\s(on[a-z]+)\s*=/gi)) found.push(attr[1]);
    if (/=\s*["']?\s*javascript:/i.test(tag[0])) found.push('javascript: URL');
  }
  return found;
}

/** The CSP source expression for a script's text: `'sha256-<base64>'` over its UTF-8 bytes. */
export function hashSource(text) {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

/**
 * Returns the `_headers` text with `hashes` added to the script-src directive of its (single)
 * Content-Security-Policy line. Hashes from an earlier run are replaced, so it is safe to run twice.
 */
export function withScriptHashes(headers, hashes) {
  const line = CSP_LINE.exec(headers);
  if (!line) throw new Error('_headers has no Content-Security-Policy line');
  if (CSP_LINE.test(headers.slice(line.index + line[0].length))) {
    throw new Error('_headers has more than one Content-Security-Policy line');
  }
  const directives = line[2].split(';').map((part) => part.trim());
  const at = directives.findIndex((part) => /^script-src\s/i.test(part));
  if (at === -1) throw new Error('the Content-Security-Policy has no script-src directive');
  const kept = directives[at].split(/\s+/).filter((token) => !/^'sha256-/.test(token));
  directives[at] = [...kept, ...hashes].join(' ');
  const policy = directives.filter(Boolean).join('; ');
  if ((line[1] + policy).trimStart().length > MAX_LINE_LENGTH) {
    throw new Error(`the Content-Security-Policy is longer than ${MAX_LINE_LENGTH} characters`);
  }
  return (
    headers.slice(0, line.index) + line[1] + policy + headers.slice(line.index + line[0].length)
  );
}

export function run(dir = DEFAULT_OUTPUT_DIR) {
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const handlers = inlineHandlers(html);
  if (handlers.length) {
    throw new Error(`index.html has inline handlers the CSP would block: ${handlers.join(', ')}`);
  }
  const hashes = [...new Set(inlineScripts(html).map(hashSource))];
  const file = join(dir, '_headers');
  writeFileSync(file, withScriptHashes(readFileSync(file, 'utf8'), hashes));
  console.log(`csp-headers: allowed ${hashes.length} inline scripts in ${file}.`);
  return hashes;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run(process.argv[2]);
