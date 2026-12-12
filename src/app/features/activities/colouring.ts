import { SymbolRecord } from '../../core/models';

const ARASAAC_API = 'https://api.arasaac.org/v1/pictograms';

/** Only ARASAAC pictograms have a line-art twin. Photos cannot be turned into outlines. */
export function canColour(record: Pick<SymbolRecord, 'source'>): boolean {
  return record.source === 'arasaac';
}

/**
 * The black-and-white version of a pictogram, served by the same API as the colour one.
 * Skin and hair variants of the saved picture carry over. The service worker caches these
 * URLs like every other pictogram, so a sheet that was shown once also prints offline.
 */
export function lineArtUrl(record: Pick<SymbolRecord, 'source' | 'sourceId' | 'imageUrl'>) {
  if (record.source !== 'arasaac' || !/^\d+$/.test(record.sourceId)) return undefined;
  const params = new URLSearchParams({ color: 'false' });
  try {
    const saved = new URL(record.imageUrl ?? '').searchParams;
    for (const name of ['skin', 'hair']) {
      const value = saved.get(name);
      if (value) params.set(name, value);
    }
  } catch {
    // A missing or relative URL just means the default variant.
  }
  params.set('download', 'false');
  return `${ARASAAC_API}/${record.sourceId}?${params}`;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}
