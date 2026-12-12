import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { ARASAAC_ATTRIBUTION, type Board, type BoardItem, type SymbolRecord } from '../models';
import {
  buildImportUrl,
  buildSharePayload,
  decodeShareFile,
  encodeLinkParam,
  encodeShareFile,
  isPhotoId,
  MAX_FILE_CHARS,
  MAX_LINK_LENGTH,
  parseArasaacId,
  ShareError,
  type SharedSymbol,
  type SharePayload,
} from '../share/board-share';
import { APP_DB } from './app-db';
import { ArasaacClient, type ImageOptions } from './arasaac-client';
import { newId } from './record-utils';

export interface ShareLink {
  url: string;
  length: number;
  tooLong: boolean;
  /** Cards that became empty slots because their picture is a personal photo. */
  photoSlots: number;
}

export interface ShareFile {
  blob: Blob;
  fileName: string;
  photoSlots: number;
}

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

async function toDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let data = '';
  // Chunks of a multiple of three bytes, so only the last one carries padding.
  const size = 3 * 8192;
  for (let i = 0; i < bytes.length; i += size) {
    data += btoa(String.fromCharCode(...bytes.subarray(i, i + size)));
  }
  return `data:${blob.type};base64,${data}`;
}

function fromDataUrl(data: string): Blob {
  const match = /^data:([^,;]*);base64,(.*)$/.exec(data);
  if (!match) throw new ShareError('image');
  let binary: string;
  try {
    binary = atob(match[2]);
  } catch {
    throw new ShareError('image');
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: match[1] });
}

/** A safe, readable file name for the board. */
export function shareFileName(title: string): string {
  const base = title
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim();
  return `${base || 'дошка'}.vsboard.json`;
}

function usedSymbolIds(board: Board): string[] {
  const ids = new Set<string>();
  for (const item of [...board.items, board.reward]) if (item?.symbolId) ids.add(item.symbolId);
  const shape = board.style.tokenShape;
  if (shape && shape !== 'star' && shape !== 'smiley') ids.add(shape);
  return [...ids];
}

@Injectable({ providedIn: 'root' })
export class BoardShareService {
  private readonly db = inject(APP_DB);
  private readonly client = inject(ArasaacClient);
  private readonly document = inject(DOCUMENT);
  private pending: SharePayload | null = null;

  /** Hands a file that was read in one page (the library) over to the import page. */
  handOver(payload: SharePayload): void {
    this.pending = payload;
  }

  /** What was handed over, once. A reload of the import page does not bring it back. */
  takeHandedOver(): SharePayload | null {
    const payload = this.pending;
    this.pending = null;
    return payload;
  }

  /** How many different personal photos the board uses. */
  countPhotos(board: Board): number {
    return usedSymbolIds(board).filter(isPhotoId).length;
  }

  async buildFile(board: Board, includePhotos: boolean): Promise<ShareFile> {
    const symbols = await this.gather(board, includePhotos);
    const { payload, photoSlots } = buildSharePayload(board, symbols, { includePhotos });
    const content = encodeShareFile(payload);
    if (content.length > MAX_FILE_CHARS) throw new ShareError('too-large');
    return {
      blob: new Blob([content], { type: 'application/json' }),
      fileName: shareFileName(board.title),
      photoSlots,
    };
  }

  /** A link never carries photos. */
  async buildLink(board: Board): Promise<ShareLink> {
    const symbols = await this.gather(board, false);
    const { payload, photoSlots } = buildSharePayload(board, symbols, {
      includePhotos: false,
      compact: true,
    });
    const url = buildImportUrl(await encodeLinkParam(payload), this.document.baseURI);
    return { url, length: url.length, tooLong: url.length > MAX_LINK_LENGTH, photoSlots };
  }

  /** Reads and validates a file chosen or dropped by the teacher. */
  async readFile(file: Blob): Promise<SharePayload> {
    if (file.size > MAX_FILE_CHARS * 2) throw new ShareError('too-large');
    return decodeShareFile(await file.text());
  }

  /**
   * Saves a received board as a new one: new id, never overwrites. Pictures the teacher does not
   * have yet are added; the ones they already have (and their labels) stay as they are.
   */
  async importBoard(payload: SharePayload): Promise<Board> {
    const now = Date.now();
    const { board: shared } = payload;

    // A photo always gets a fresh id: a local photo with the same id may be another child's.
    const remap = new Map<string, string>();
    for (const symbol of payload.symbols) {
      if (symbol.source === 'photo') remap.set(symbol.id, 'photo:' + newId());
    }
    const mapId = (id: string): string => remap.get(id) ?? id;
    const mapItem = (item: BoardItem): BoardItem => ({
      ...item,
      symbolId: item.symbolId ? mapId(item.symbolId) : null,
      done: false,
    });

    const style = { ...shared.style };
    if (style.tokenShape) style.tokenShape = mapId(style.tokenShape);
    const board: Board = {
      id: newId(),
      type: shared.type,
      title: shared.title,
      items: shared.items.map(mapItem),
      style,
      createdAt: now,
      updatedAt: now,
    };
    if (shared.days) board.days = shared.days.map((day) => ({ ...day }));
    if (shared.header !== undefined) board.header = shared.header;
    if (shared.reward) board.reward = mapItem(shared.reward);

    // Decode every photo before touching the database: a bad file must not look like a full disk.
    const photos = payload.symbols
      .filter((symbol) => symbol.source === 'photo')
      .map((symbol) => this.toRecord({ ...symbol, id: mapId(symbol.id) }, now));

    const added: SymbolRecord[] = [];
    await this.db.transaction('rw', this.db.symbols, this.db.boards, async () => {
      await this.db.symbols.bulkAdd(photos);
      for (const symbol of payload.symbols) {
        if (symbol.source === 'photo' || (await this.db.symbols.get(symbol.id))) continue;
        const record = this.toRecord(symbol, now);
        await this.db.symbols.add(record);
        added.push(record);
      }
      await this.db.boards.add(board);
    });
    void this.cacheImages(added);
    return board;
  }

  private toRecord(symbol: SharedSymbol, now: number): SymbolRecord {
    if (symbol.source === 'photo') {
      return {
        id: symbol.id,
        source: 'photo',
        sourceId: '',
        labelUk: symbol.labelUk,
        keywords: symbol.keywords.length ? symbol.keywords : [symbol.labelUk],
        imageBlob: fromDataUrl(symbol.imageBase64 ?? ''),
        imageVersion: newId(),
        attribution: '',
        lastUsedAt: now,
      };
    }
    // The picture address is always rebuilt here, never taken from the file.
    const { arasaacId, skin, hair } = parseArasaacId(symbol.id) ?? { arasaacId: 0 };
    const options: ImageOptions = {
      ...(skin ? { skin: skin as ImageOptions['skin'] } : {}),
      ...(hair ? { hair: hair as ImageOptions['hair'] } : {}),
    };
    return {
      id: symbol.id,
      source: 'arasaac',
      sourceId: String(arasaacId),
      labelUk: symbol.labelUk,
      keywords: symbol.keywords.length ? symbol.keywords : [symbol.labelUk],
      imageUrl: this.client.imageUrl(arasaacId, options),
      attribution: ARASAAC_ATTRIBUTION,
      lastUsedAt: now,
    };
  }

  /** Keeps pictures for offline use and printing. Best effort: the remote address still works. */
  private async cacheImages(records: SymbolRecord[]): Promise<void> {
    await Promise.allSettled(
      records
        .filter((record) => record.source === 'arasaac' && record.imageUrl)
        .map(async (record) => {
          const imageBlob = await this.client.fetchImageBlob(record.imageUrl!);
          await this.db.transaction('rw', this.db.symbols, async () => {
            const current = await this.db.symbols.get(record.id);
            if (current && !current.imageBlob) {
              await this.db.symbols.update(record.id, { imageBlob, imageVersion: newId() });
            }
          });
        }),
    );
  }

  private async gather(board: Board, includePhotos: boolean): Promise<SharedSymbol[]> {
    const records = await this.db.symbols.bulkGet(usedSymbolIds(board));
    const out: SharedSymbol[] = [];
    for (const record of records) {
      if (!record) continue;
      if (record.source === 'arasaac' && parseArasaacId(record.id)) {
        out.push({
          id: record.id,
          source: 'arasaac',
          sourceId: record.sourceId,
          labelUk: record.labelUk,
          keywords: record.keywords,
        });
      } else if (record.source === 'photo') {
        const shared: SharedSymbol = {
          id: record.id,
          source: 'photo',
          sourceId: '',
          labelUk: record.labelUk,
          keywords: record.keywords,
        };
        if (includePhotos && record.imageBlob && PHOTO_TYPES.includes(record.imageBlob.type)) {
          shared.imageBase64 = await toDataUrl(record.imageBlob);
        }
        out.push(shared);
      }
    }
    return out;
  }
}
