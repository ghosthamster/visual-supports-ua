import { describe, expect, it } from 'vitest';

/**
 * ARASAAC pictograms are cross-origin. A plain <img> loads them as opaque (no-cors) responses,
 * which the service worker deliberately does not cache (`cacheOpaqueResponses` stays off), so
 * they would be missing offline. `crossorigin="anonymous"` makes the request CORS-enabled (both
 * ARASAAC hosts send `Access-Control-Allow-Origin: *`) and therefore cacheable. blob:/data: URLs
 * work fine with the attribute too, so every <img> in the app must carry it.
 */
interface NodeFs {
  readdirSync(dir: string, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  readFileSync(path: string, encoding: 'utf8'): string;
}
interface NodeProcess {
  cwd(): string;
  getBuiltinModule(id: string): unknown;
}

const nodeProcess = (globalThis as { process?: NodeProcess }).process!;
const fs = nodeProcess.getBuiltinModule('node:fs') as NodeFs;
const srcDir = `${nodeProcess.cwd()}/src`;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path);
    const isSource = /\.(html|ts)$/.test(entry.name) && !/\.(spec|d)\.ts$/.test(entry.name);
    return isSource ? [path] : [];
  });
}

/** Every `<img ...>` start tag (templates, including inline ones in components). */
function imgTags(source: string): string[] {
  return source.match(/<img\s[^>]*>/g) ?? [];
}

describe('<img> elements', () => {
  const files = sourceFiles(srcDir);

  it('scans the source tree and finds the app images', () => {
    const total = files.reduce((n, file) => n + imgTags(fs.readFileSync(file, 'utf8')).length, 0);
    expect(total).toBeGreaterThan(5);
  });

  it('all carry crossorigin="anonymous" so ARASAAC pictograms are cacheable offline', () => {
    const offenders = files.flatMap((file) =>
      imgTags(fs.readFileSync(file, 'utf8'))
        .filter((tag) => !/\scrossorigin="anonymous"/.test(tag))
        .map((tag) => `${file.slice(srcDir.length + 1)}: ${tag.replace(/\s+/g, ' ')}`),
    );
    expect(offenders).toEqual([]);
  });
});
