import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import type { Table } from 'dexie';
import { readablePicture } from '../in-memory';
import {
  ARASAAC_ATTRIBUTION,
  type Board,
  type BoardItem,
  type Story,
  type SymbolRecord,
} from '../models';
import {
  type BuildOptions,
  buildImportUrl,
  buildKeyringSharePayload,
  buildScaleSharePayload,
  buildSharePayload,
  buildStorySharePayload,
  buildTalkSharePayload,
  buildWorksheetSharePayload,
  decodeShareFile,
  encodeLinkParam,
  encodeShareFile,
  isPhotoId,
  MAX_FILE_CHARS,
  MAX_LINK_LENGTH,
  parseArasaacId,
  ShareError,
  type ReceivedShare,
  type KeyringSharePayload,
  type ScaleSharePayload,
  type SharedSymbol,
  type SharePayload,
  type StorySharePayload,
  type TalkSharePayload,
  type WorksheetSharePayload,
} from '../share/board-share';
import type { KeyringSet } from '../keyring';
import type { Scale } from '../scale';
import { grid, type TalkBoard } from '../talk-board';
import {
  cleanWorksheet,
  mapWorksheetPictures,
  visibleContent,
  type Worksheet,
  type WorksheetContent,
  worksheetSymbolIds,
} from '../worksheet';
import { APP_DB } from './app-db';
import { ArasaacClient, type ImageOptions } from './arasaac-client';
import { newId } from './record-utils';
import { bytesMatchImageType } from '../safe-values';

export interface ShareLink {
  url: string;
  length: number;
  tooLong: boolean;
  /** Places that lost their picture because it is a personal photo. */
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
  // A file that only claims to be a picture would be stored broken, and a later restore drops it.
  if (!bytesMatchImageType(match[1], bytes)) throw new ShareError('image');
  return new Blob([bytes], { type: match[1] });
}

/** What «Поділитися» can send. */
export type Shareable = Board | Story | TalkBoard | Scale | KeyringSet | WorksheetContent;

const isStory = (item: Shareable): item is Story => 'pages' in item;
const isTalkBoard = (item: Shareable): item is TalkBoard => 'cells' in item;
const isScale = (item: Shareable): item is Scale => 'levels' in item;
const isKeyring = (item: Shareable): item is KeyringSet => 'cards' in item;
const isWorksheet = (item: Shareable): item is WorksheetContent => 'settings' in item;

const FILE_NAMES = {
  board: ['дошка', 'vsboard'],
  story: ['історія', 'vsstory'],
  scale: ['шкала', 'vsscale'],
  keyring: ['картки на брелок', 'vskeyring'],
  worksheet: ['завдання', 'vsworksheet'],
} as const;

function kindOf(item: Shareable): keyof typeof FILE_NAMES {
  if (isStory(item)) return 'story';
  if (isScale(item)) return 'scale';
  if (isKeyring(item)) return 'keyring';
  return isWorksheet(item) ? 'worksheet' : 'board';
}

/** A safe, readable file name for what is shared. */
export function shareFileName(title: string, kind: keyof typeof FILE_NAMES = 'board'): string {
  const base = title
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim();
  const [fallback, extension] = FILE_NAMES[kind];
  return `${base || fallback}.${extension}.json`;
}

function usedSymbolIds(shared: Shareable): string[] {
  if (isStory(shared)) return [...new Set(shared.pages.flatMap((page) => page.symbolIds))];
  if (isTalkBoard(shared)) {
    const visible = shared.cells.slice(0, grid(shared.size).count);
    return [...new Set(visible.flatMap((cell) => cell?.symbolId ?? []))];
  }
  if (isScale(shared)) return [...new Set(shared.levels.flatMap((level) => level.symbolId ?? []))];
  if (isKeyring(shared)) return [...new Set(shared.cards.flatMap((card) => card.symbolId ?? []))];
  if (isWorksheet(shared)) return worksheetSymbolIds(visibleContent(shared));
  const board = shared;
  const ids = new Set<string>();
  for (const item of [...board.items, board.reward]) if (item?.symbolId) ids.add(item.symbolId);
  const shape = board.style.tokenShape;
  if (shape && shape !== 'star' && shape !== 'smiley') ids.add(shape);
  return [...ids];
}

/** A photo always gets a fresh id: a local photo with the same id may be another child's. */
function freshPhotoIds(symbols: readonly SharedSymbol[]): (id: string) => string {
  const remap = new Map<string, string>();
  for (const symbol of symbols) {
    if (symbol.source === 'photo') remap.set(symbol.id, 'photo:' + newId());
  }
  return (id) => remap.get(id) ?? id;
}

@Injectable({ providedIn: 'root' })
export class BoardShareService {
  private readonly db = inject(APP_DB);
  private readonly client = inject(ArasaacClient);
  private readonly document = inject(DOCUMENT);
  private pending: ReceivedShare | null = null;

  /** Hands a file that was read in one page (the library) over to the import page. */
  handOver(payload: ReceivedShare): void {
    this.pending = payload;
  }

  /** What was handed over, once. A reload of the import page does not bring it back. */
  takeHandedOver(): ReceivedShare | null {
    const payload = this.pending;
    this.pending = null;
    return payload;
  }

  /**
   * How many different personal photos could be sent. Only stored ones count: a communication board
   * may name a photo this device never had (one that did not travel, or was missing in a backup).
   */
  countPhotos(item: Shareable): Promise<number> {
    return this.db.symbols.where(':id').anyOf(usedSymbolIds(item).filter(isPhotoId)).count();
  }

  async buildFile(item: Shareable, includePhotos: boolean): Promise<ShareFile> {
    const { payload, photoSlots } = await this.build(item, { includePhotos });
    const content = encodeShareFile(payload);
    if (content.length > MAX_FILE_CHARS) throw new ShareError('too-large');
    return {
      blob: new Blob([content], { type: 'application/json' }),
      fileName: shareFileName(item.title, kindOf(item)),
      photoSlots,
    };
  }

  /** A link never carries photos. */
  async buildLink(item: Shareable): Promise<ShareLink> {
    const { payload, photoSlots } = await this.build(item, { includePhotos: false, compact: true });
    const url = buildImportUrl(await encodeLinkParam(payload), this.document.baseURI);
    return { url, length: url.length, tooLong: url.length > MAX_LINK_LENGTH, photoSlots };
  }

  private async build(
    item: Shareable,
    options: BuildOptions,
  ): Promise<{ payload: ReceivedShare; photoSlots: number }> {
    const symbols = await this.gather(item, options.includePhotos);
    if (isStory(item)) return buildStorySharePayload(item, symbols, options);
    if (isTalkBoard(item)) return buildTalkSharePayload(item, symbols, options);
    if (isScale(item)) return buildScaleSharePayload(item, symbols, options);
    if (isKeyring(item)) return buildKeyringSharePayload(item, symbols, options);
    if (isWorksheet(item)) return buildWorksheetSharePayload(item, symbols, options);
    return buildSharePayload(item, symbols, options);
  }

  /** Reads and validates a file chosen or dropped by the teacher. */
  async readFile(file: Blob): Promise<ReceivedShare> {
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

    const mapId = freshPhotoIds(payload.symbols);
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

    await this.store(payload.symbols, mapId, now, this.db.boards, () => this.db.boards.add(board));
    return board;
  }

  /** Saves a received story as a new one, by the same rules as {@link importBoard}. */
  async importStory(payload: StorySharePayload): Promise<Story> {
    const now = Date.now();
    const { story: shared } = payload;
    const mapId = freshPhotoIds(payload.symbols);
    const story: Story = {
      id: newId(),
      title: shared.title.trim(),
      pages: shared.pages.map((page) => ({
        symbolIds: page.symbolIds.map(mapId),
        text: page.text,
      })),
      style: { ...shared.style },
      ...(shared.autoRead ? { autoRead: true } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await this.store(payload.symbols, mapId, now, this.db.stories, () =>
      this.db.stories.add(story),
    );
    return story;
  }

  /** Saves a received communication board as a new one, by the same rules as {@link importBoard}. */
  async importTalkBoard(payload: TalkSharePayload): Promise<TalkBoard> {
    const now = Date.now();
    const { talkBoard: shared } = payload;
    const mapId = freshPhotoIds(payload.symbols);
    const board: TalkBoard = {
      ...shared,
      id: newId(),
      title: shared.title.trim(),
      cells: shared.cells.map(
        (cell) =>
          cell && {
            ...cell,
            // A stored cell always names a picture. One that did not travel gets an id that nothing
            // has, which every view shows as a tile with the word alone (as after a restore).
            symbolId: cell.symbolId ? mapId(cell.symbolId) : 'photo:' + newId(),
          },
      ),
      createdAt: now,
      updatedAt: now,
    };
    await this.store(payload.symbols, mapId, now, this.db.talkBoards, () =>
      this.db.talkBoards.add(board),
    );
    return board;
  }

  /** Saves a received scale as a new one, by the same rules as {@link importBoard}. */
  async importScale(payload: ScaleSharePayload): Promise<Scale> {
    const now = Date.now();
    const { scale: shared } = payload;
    const mapId = freshPhotoIds(payload.symbols);
    const scale: Scale = {
      ...shared,
      id: newId(),
      title: shared.title.trim(),
      levels: shared.levels.map((level) => ({
        ...level,
        symbolId: level.symbolId && mapId(level.symbolId),
      })),
      createdAt: now,
      updatedAt: now,
    };
    await this.store(payload.symbols, mapId, now, this.db.scales, () => this.db.scales.add(scale));
    return scale;
  }

  /** Saves a received set of keyring cards as a new one, by the same rules as {@link importBoard}. */
  async importKeyring(payload: KeyringSharePayload): Promise<KeyringSet> {
    const now = Date.now();
    const { keyring: shared } = payload;
    const mapId = freshPhotoIds(payload.symbols);
    const set: KeyringSet = {
      ...shared,
      id: newId(),
      title: shared.title.trim(),
      cards: shared.cards.map(({ symbolId, label }) => ({
        id: newId(),
        symbolId: symbolId && mapId(symbolId),
        label: label.trim(),
      })),
      createdAt: now,
      updatedAt: now,
    };
    await this.store(payload.symbols, mapId, now, this.db.keyringSets, () =>
      this.db.keyringSets.add(set),
    );
    return set;
  }

  /** Saves a received worksheet as a new one, by the same rules as {@link importBoard}. */
  async importWorksheet(payload: WorksheetSharePayload): Promise<Worksheet> {
    const now = Date.now();
    const mapId = freshPhotoIds(payload.symbols);
    const sheet = cleanWorksheet({
      ...mapWorksheetPictures(payload.worksheet, mapId),
      id: newId(),
      createdAt: now,
      updatedAt: now,
    });
    if (!sheet) throw new ShareError('corrupt');
    await this.store(payload.symbols, mapId, now, this.db.worksheets, () =>
      this.db.worksheets.add(sheet),
    );
    return sheet;
  }

  /** Stores the received item together with the pictures this device lacks, or nothing at all. */
  private async store(
    symbols: readonly SharedSymbol[],
    mapId: (id: string) => string,
    now: number,
    table: Table,
    addItem: () => PromiseLike<unknown>,
  ): Promise<void> {
    // Decode every photo before touching the database: a bad file must not look like a full disk.
    const photos = symbols
      .filter((symbol) => symbol.source === 'photo')
      .map((symbol) => this.toRecord({ ...symbol, id: mapId(symbol.id) }, now));

    const added: SymbolRecord[] = [];
    await this.db.transaction('rw', this.db.symbols, table, async () => {
      await this.db.symbols.bulkAdd(photos);
      for (const symbol of symbols) {
        if (symbol.source === 'photo' || (await this.db.symbols.get(symbol.id))) continue;
        const record = this.toRecord(symbol, now);
        await this.db.symbols.add(record);
        added.push(record);
      }
      await addItem();
    });
    void this.cacheImages(added);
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

  private async gather(item: Shareable, includePhotos: boolean): Promise<SharedSymbol[]> {
    const records = await this.db.symbols.bulkGet(usedSymbolIds(item));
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
          // Without a readable picture it is sent as if the photos were left out: only its label.
          const image = await readablePicture(record, (id) => this.db.symbols.get(id));
          if (image) shared.imageBase64 = await toDataUrl(image);
        }
        out.push(shared);
      }
    }
    return out;
  }
}
