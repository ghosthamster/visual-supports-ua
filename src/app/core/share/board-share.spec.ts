// The tests below corrupt single fields of a valid payload, so they work on loosely typed JSON.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Board, Story } from '../models';
import {
  MAX_FILE_CHARS,
  MAX_INFLATED_BYTES,
  MAX_LINK_LENGTH,
  MAX_LINK_PARAM_CHARS,
  ShareError,
  SHARE_APP,
  buildImportUrl,
  buildSharePayload,
  buildStorySharePayload,
  buildKeyringSharePayload,
  buildScaleSharePayload,
  buildTalkSharePayload,
  buildWorksheetSharePayload,
  decodeLinkParam,
  decodeShareFile,
  encodeLinkParam,
  encodeShareFile,
  linkParamOf,
  parseArasaacId,
  shareErrorMessage,
  validateReceivedShare,
  validateSharePayload,
  type SharePayload,
  type SharedSymbol,
} from './board-share';
import { KEYRING_SET_DEFAULTS, type KeyringSet } from '../keyring';
import { defaultScaleLevels, type Scale } from '../scale';
import type { TalkBoard } from '../talk-board';
import { TYPES, type Kind, type WorksheetContent, type WorksheetSettings } from '../worksheet';
import { boardShare } from '../testing/share-fixtures';

const PHOTO_DATA = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

const wash: SharedSymbol = {
  id: 'arasaac:2248',
  source: 'arasaac',
  sourceId: '2248',
  labelUk: 'мити руки',
  keywords: ['мити руки', 'мити', 'hands'],
};
const dark: SharedSymbol = {
  id: 'arasaac:6061:black:red',
  source: 'arasaac',
  sourceId: '6061',
  labelUk: 'пити',
  keywords: ['пити'],
};
const photo: SharedSymbol = {
  id: 'photo:3f1c0a52-6c2e-4f9c-a1de-0d6c2f6f7b11',
  source: 'photo',
  sourceId: '',
  labelUk: 'Мама',
  keywords: ['Мама'],
  imageBase64: PHOTO_DATA,
};
const library = [wash, dark, photo];

function board(overrides: Partial<Board> = {}): Board {
  return {
    id: 'local-1',
    type: 'firstThen',
    title: 'Ранок',
    items: [
      { symbolId: wash.id, done: true, heading: 'Спочатку', color: '#d64545' },
      { symbolId: photo.id, done: false, heading: 'Потім', color: '#2f8f5b' },
    ],
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: 'Nunito',
      boardColor: '#ffffff',
      highContrast: false,
    },
    childProfileId: 'child-secret',
    createdAt: 100,
    updatedAt: 200,
    ...overrides,
  };
}

async function expectCode(promise: Promise<unknown> | (() => unknown), code: string) {
  try {
    await (typeof promise === 'function' ? promise() : promise);
  } catch (error) {
    expect(error).toBeInstanceOf(ShareError);
    expect((error as ShareError).code).toBe(code);
    return;
  }
  throw new Error(`Expected a ShareError "${code}"`);
}

/** Valid payload as a plain object, for tests that corrupt one field. */
function raw(): any {
  return JSON.parse(
    JSON.stringify(buildSharePayload(board(), library, { includePhotos: true }).payload),
  );
}

async function deflate(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return toBase64Url(bytes);
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

describe('buildSharePayload', () => {
  it('keeps ARASAAC symbols by id and drops everything local', () => {
    const { payload, photoSlots } = buildSharePayload(board(), library, { includePhotos: false });
    expect(payload.app).toBe(SHARE_APP);
    expect(photoSlots).toBe(1);
    const text = JSON.stringify(payload);
    expect(text).not.toContain('local-1');
    expect(text).not.toContain('child-secret');
    expect(payload.board).not.toHaveProperty('id');
    expect(payload.board).not.toHaveProperty('childProfileId');
    expect(payload.board).not.toHaveProperty('createdAt');
    expect(payload.symbols).toEqual([wash]);
    // Progress is not shared.
    expect(payload.board.items[0].done).toBe(false);
  });

  it('turns photo cards into labelled empty slots when photos are not shared', () => {
    const { payload } = buildSharePayload(board(), library, { includePhotos: false });
    expect(payload.board.items[1]).toEqual({
      symbolId: null,
      done: false,
      label: 'Мама',
      heading: 'Потім',
      color: '#2f8f5b',
    });
    expect(JSON.stringify(payload)).not.toContain('base64');
  });

  it('prefers the card label over the photo label for an emptied slot', () => {
    const labelled = board({
      items: [
        { symbolId: photo.id, done: false, label: 'Бабуся' },
        { symbolId: wash.id, done: false },
      ],
    });
    const { payload } = buildSharePayload(labelled, library, { includePhotos: false });
    expect(payload.board.items[0].label).toBe('Бабуся');
  });

  it('includes photos only when asked and when their picture is available', () => {
    const withPhotos = buildSharePayload(board(), library, { includePhotos: true });
    expect(withPhotos.photoSlots).toBe(0);
    expect(withPhotos.payload.board.items[1].symbolId).toBe(photo.id);
    expect(withPhotos.payload.symbols.find((s) => s.id === photo.id)?.imageBase64).toBe(PHOTO_DATA);

    const noPicture = buildSharePayload(board(), [wash, { ...photo, imageBase64: undefined }], {
      includePhotos: true,
    });
    expect(noPicture.photoSlots).toBe(1);
    expect(noPicture.payload.board.items[1].symbolId).toBeNull();
  });

  it('replaces a photo token shape and reward with safe stand-ins', () => {
    const tokens = board({
      type: 'token',
      title: 'Жетони',
      items: [0, 1, 2].map(() => ({ symbolId: null, done: true })),
      reward: { symbolId: photo.id, done: false },
      style: { ...board().style, tokenCount: 3, tokenShape: photo.id },
    });
    const { payload } = buildSharePayload(tokens, library, { includePhotos: false });
    expect(payload.board.style.tokenShape).toBe('star');
    expect(payload.board.reward).toEqual({ symbolId: null, done: false, label: 'Мама' });
    expect(payload.symbols).toEqual([]);
  });

  it('turns a symbol missing on this device into an empty slot with its label', () => {
    const lost = board({
      items: [{ symbolId: 'arasaac:999', done: false, label: 'Гуляти' }, board().items[0]],
    });
    const { payload } = buildSharePayload(lost, library, { includePhotos: false });
    expect(payload.board.items[0]).toEqual({ symbolId: null, done: false, label: 'Гуляти' });
  });

  it('can leave out keywords to keep a link short', () => {
    const { payload } = buildSharePayload(board(), library, {
      includePhotos: false,
      compact: true,
    });
    expect(payload.symbols[0].keywords).toEqual([]);
  });
});

describe('file round trip', () => {
  it('returns the same board and symbols, with photos when included', () => {
    const { payload } = buildSharePayload(board(), library, { includePhotos: true });
    const decoded = decodeShareFile(encodeShareFile(payload));
    expect(decoded).toEqual(payload);
  });

  it('round-trips every board type with its style', () => {
    const schedule = board({
      type: 'schedule',
      title: 'День',
      items: [wash, dark, wash].map((s) => ({ symbolId: s.id, done: false })),
      style: {
        ...board().style,
        orientation: 'horizontal',
        showDoneColumn: true,
        showMode: 'nowNext',
        printFormat: 'a4',
        paperSize: 'a3',
        fitSheet: true,
        wordsOnly: true,
      },
    });
    const choice = board({
      type: 'choice',
      header: 'Я хочу...',
      items: [wash, dark].map((s) => ({ symbolId: s.id, done: false })),
    });
    const token = board({
      type: 'token',
      items: [0, 1, 2].map(() => ({ symbolId: null, done: false })),
      reward: { symbolId: dark.id, done: false },
      style: {
        ...board().style,
        tokenCount: 3,
        tokenShape: wash.id,
        printFormat: 'workbook',
        printCopies: 2,
      },
    });
    for (const original of [schedule, choice, token]) {
      const { payload } = buildSharePayload(original, library, { includePhotos: false });
      const decoded = boardShare(decodeShareFile(encodeShareFile(payload)));
      expect(decoded).toEqual(payload);
      expect(decoded.board.type).toBe(original.type);
      expect(decoded.board.style).toEqual(original.style);
    }
  });

  it('rejects text that is not JSON or not ours', () => {
    expect(() => decodeShareFile('not json')).toThrow(ShareError);
    expect(() => decodeShareFile('[]')).toThrow(ShareError);
    expect(() => decodeShareFile('null')).toThrow(ShareError);
    expect(() => decodeShareFile(JSON.stringify({ app: 'other', version: 1 }))).toThrow(
      /Це не файл/,
    );
    // A full app backup is not a single board.
    expect(() =>
      decodeShareFile(JSON.stringify({ app: 'visual-supports-ua', schemaVersion: 1 })),
    ).toThrow(/Це не файл/);
  });

  it('rejects an oversized file before parsing it', () => {
    expect(() => decodeShareFile(' '.repeat(MAX_FILE_CHARS + 1))).toThrow(/завелике/);
  });
});

describe('link round trip', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('compresses, decodes and validates', async () => {
    const { payload } = buildSharePayload(board(), library, {
      includePhotos: false,
      compact: true,
    });
    const param = await encodeLinkParam(payload);
    expect(param[0]).toBe('z');
    expect(param).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeLinkParam(param)).toEqual(payload);
  });

  it('uses the plain form where CompressionStream is missing, and reads both', async () => {
    const { payload } = buildSharePayload(board(), library, {
      includePhotos: false,
      compact: true,
    });
    const packed = await encodeLinkParam(payload);
    vi.stubGlobal('CompressionStream', undefined);
    const plain = await encodeLinkParam(payload);
    expect(plain[0]).toBe('r');
    expect(await decodeLinkParam(plain)).toEqual(payload);
    // Reading a compressed link is still fine while DecompressionStream exists.
    vi.unstubAllGlobals();
    expect(await decodeLinkParam(packed)).toEqual(payload);
  });

  it('says so when a compressed link cannot be read in this browser', async () => {
    const { payload } = buildSharePayload(board(), library, { includePhotos: false });
    const packed = await encodeLinkParam(payload);
    vi.stubGlobal('DecompressionStream', undefined);
    await expectCode(decodeLinkParam(packed), 'unsupported');
  });

  it('says "unsupported", not "corrupt", when the browser rejects the deflate-raw format', async () => {
    const { payload } = buildSharePayload(board(), library, { includePhotos: false });
    const packed = await encodeLinkParam(payload);
    vi.stubGlobal(
      'DecompressionStream',
      class {
        constructor() {
          throw new TypeError('Unsupported compression format: deflate-raw');
        }
      },
    );
    await expectCode(decodeLinkParam(packed), 'unsupported');
  });

  it('keeps a realistic board far below the link limit', async () => {
    const big = board({
      type: 'schedule',
      title: 'Розклад на день у класі',
      items: Array.from({ length: 10 }, (_, i) => ({
        symbolId: i % 2 ? wash.id : dark.id,
        done: false,
        label: `Крок ${i + 1}`,
      })),
    });
    const { payload } = buildSharePayload(big, library, { includePhotos: false, compact: true });
    const url = buildImportUrl(await encodeLinkParam(payload), 'https://example.test/');
    expect(url.length).toBeLessThan(MAX_LINK_LENGTH / 2);
  });

  it('builds the address relative to the base, also under a subpath', () => {
    expect(buildImportUrl('zAbc', 'https://example.test/')).toBe(
      'https://example.test/import?b=zAbc',
    );
    expect(buildImportUrl('zAbc', 'https://example.test/vs/')).toBe(
      'https://example.test/vs/import?b=zAbc',
    );
  });

  it('still builds query links, which every installed copy of the app can open', async () => {
    const { payload } = buildSharePayload(board(), library, { includePhotos: false });
    const url = new URL(buildImportUrl(await encodeLinkParam(payload), 'https://example.test/'));
    expect(url.hash).toBe('');
    expect(await decodeLinkParam(linkParamOf(url.searchParams.get('b'), url.hash)!)).toEqual(
      payload,
    );
  });

  it('reads the board from the fragment first and from an older query link otherwise', () => {
    expect(linkParamOf(null, 'b=zNew')).toBe('zNew');
    expect(linkParamOf(null, '#b=zNew')).toBe('zNew');
    expect(linkParamOf('zOld', 'b=zNew')).toBe('zNew');
    expect(linkParamOf('zOld', null)).toBe('zOld');
    expect(linkParamOf('zOld', 'top')).toBe('zOld');
    expect(linkParamOf(null, '')).toBeNull();
    expect(linkParamOf(null, null)).toBeNull();
  });

  it('handles corrupted parameters with friendly errors', async () => {
    const { payload } = buildSharePayload(board(), library, { includePhotos: false });
    const good = await encodeLinkParam(payload);
    await expectCode(decodeLinkParam(''), 'format');
    await expectCode(decodeLinkParam('x'), 'format');
    await expectCode(decodeLinkParam('qabcd'), 'format');
    await expectCode(decodeLinkParam('z!!!!'), 'corrupt');
    await expectCode(decodeLinkParam('zabcde'), 'corrupt');
    await expectCode(
      decodeLinkParam('r' + toBase64Url(new TextEncoder().encode('{oops'))),
      'corrupt',
    );
    await expectCode(decodeLinkParam(good.slice(0, Math.floor(good.length / 2))), 'corrupt');
    await expectCode(decodeLinkParam(good.slice(0, -3) + '___'), 'corrupt');
    // Invalid UTF-8 inside valid compression.
    await expectCode(
      decodeLinkParam('r' + toBase64Url(new Uint8Array([0xff, 0xfe, 0xfd]))),
      'corrupt',
    );
    expect(shareErrorMessage(new Error('x'))).toMatch(/пошкоджені/);
  });

  it('refuses oversized input, including a decompression bomb', async () => {
    await expectCode(decodeLinkParam('z' + 'A'.repeat(MAX_LINK_PARAM_CHARS)), 'too-large');
    const bomb = await deflate('0'.repeat(MAX_INFLATED_BYTES + 1000));
    expect(bomb.length).toBeLessThan(MAX_LINK_PARAM_CHARS);
    await expectCode(decodeLinkParam('z' + bomb), 'too-large');
  });

  it('never puts a photo picture in a link built from a photo-free payload', async () => {
    const { payload } = buildSharePayload(board(), library, {
      includePhotos: false,
      compact: true,
    });
    const param = await encodeLinkParam(payload);
    const json = JSON.stringify(await decodeLinkParam(param));
    expect(json).not.toContain('base64');
  });
});

describe('validateSharePayload', () => {
  it('rejects unknown or invalid versions', () => {
    const newer = raw();
    newer.version = 2;
    expect(() => validateSharePayload(newer)).toThrow(/новішою версією/);
    for (const version of [0, -1, 1.5, '1', null, undefined]) {
      const bad = raw();
      bad.version = version;
      expect(() => validateSharePayload(bad), String(version)).toThrow(ShareError);
    }
  });

  it('reports an unknown board type in plain words', async () => {
    const odd = raw();
    odd.board.type = 'storybook';
    await expectCode(() => validateSharePayload(odd), 'type');
    expect(() => validateSharePayload(odd)).toThrow(/не підтримується/);
  });

  it('rejects wrong types and over-long strings', () => {
    const cases: ((p: any) => void)[] = [
      (p) => (p.board.title = 5),
      (p) => (p.board.title = 'я'.repeat(201)),
      (p) => (p.board.title = '  '),
      (p) => (p.board.items[0].label = 5),
      (p) => (p.board.items[0].heading = 'я'.repeat(201)),
      (p) => (p.board.items[0].color = 'red; background: url(x)'),
      (p) => (p.board.items[0].symbolId = 7),
      (p) => (p.board.style.symbolSize = 'XXL'),
      (p) => (p.board.style.boardColor = 'url(javascript:alert(1))'),
      (p) => (p.board.style.highContrast = 'yes'),
      (p) => (p.board.style.paperSize = 'a0'),
      (p) => (p.board.style.fitSheet = 'yes'),
      (p) => (p.board.style.printFormat = 'poster'),
      (p) => (p.board.style.printCopies = 0),
      (p) => (p.board.style.fontFamily = 'x'.repeat(101)),
      (p) => (p.board.items = 'nope'),
      (p) => (p.board = null),
      (p) => (p.board = []),
      (p) => (p.symbols = {}),
    ];
    for (const [i, corrupt] of cases.entries()) {
      const bad = raw();
      corrupt(bad);
      expect(() => validateSharePayload(bad), `case ${i}`).toThrow(ShareError);
    }
  });

  it('enforces item counts per board type', () => {
    const tooMany = raw();
    tooMany.board.items = Array.from({ length: 4 }, () => ({ symbolId: null, done: false }));
    expect(() => validateSharePayload(tooMany)).toThrow(ShareError);
    const tooFew = raw();
    tooFew.board.items = [{ symbolId: null, done: false }];
    expect(() => validateSharePayload(tooFew)).toThrow(ShareError);
    const huge = raw();
    huge.board.type = 'schedule';
    huge.board.items = Array.from({ length: 11 }, () => ({ symbolId: null, done: false }));
    expect(() => validateSharePayload(huge)).toThrow(ShareError);
    const token = raw();
    token.board.type = 'token';
    token.board.items = Array.from({ length: 5 }, () => ({ symbolId: null, done: false }));
    token.board.style.tokenCount = 3;
    expect(() => validateSharePayload(token)).toThrow(ShareError);
    token.board.style.tokenCount = 5;
    expect(validateSharePayload(token).board.items).toHaveLength(5);
    token.board.items.length = 4;
    token.board.style.tokenCount = 4;
    expect(() => validateSharePayload(token)).toThrow(ShareError);
  });

  it('rejects items that point at a symbol the file does not contain', () => {
    const bad = raw();
    bad.board.items[0].symbolId = 'arasaac:123';
    expect(() => validateSharePayload(bad)).toThrow(ShareError);
    const shape = raw();
    shape.board.type = 'token';
    shape.board.items = [0, 1, 2].map(() => ({ symbolId: null, done: false }));
    shape.board.style.tokenCount = 3;
    shape.board.style.tokenShape = 'arasaac:555';
    expect(() => validateSharePayload(shape)).toThrow(ShareError);
  });

  it('validates symbols strictly', () => {
    const cases: ((s: any[]) => void)[] = [
      (s) => (s[0].id = 'arasaac:abc'),
      (s) => (s[0].id = 'arasaac:0'),
      (s) => (s[0].id = 'arasaac:2248:default:default'),
      (s) => (s[0].id = 'arasaac:2248:purple:red'),
      (s) => (s[0].sourceId = '1'),
      (s) => (s[0].source = 'dyvogra'),
      (s) => (s[0].labelUk = ' '),
      (s) => (s[0].keywords = 'a'),
      (s) => (s[0].keywords = Array.from({ length: 21 }, () => 'a')),
      (s) => (s[0].imageBase64 = PHOTO_DATA),
      (s) => (s[1].id = 'photo:../../etc'),
      (s) => (s[1].imageBase64 = 'data:text/html;base64,PHNjcmlwdD4='),
      (s) => (s[1].imageBase64 = 'data:image/svg+xml;base64,PHN2Zz4='),
      (s) => (s[1].imageBase64 = 'https://evil.test/a.jpg'),
      (s) => delete s[1].imageBase64,
      (s) => s.push({ ...s[0] }),
      (s) => (s[0].imageUrl = 'https://evil.test/x.png'),
    ];
    for (const [i, corrupt] of cases.entries()) {
      const bad = raw();
      // The id of the first symbol is changed together with its card, to isolate the symbol.
      corrupt(bad.symbols);
      const result = () => validateSharePayload(bad);
      if (i === cases.length - 1) {
        // Unknown extra fields are ignored, never copied.
        expect(JSON.stringify(result())).not.toContain('evil.test');
      } else {
        expect(result, `case ${i}`).toThrow(ShareError);
      }
    }
  });

  it('accepts ARASAAC skin and hair variants only in their canonical form', () => {
    expect(parseArasaacId('arasaac:6061:black:red')).toEqual({
      arasaacId: 6061,
      skin: 'black',
      hair: 'red',
    });
    expect(parseArasaacId('arasaac:6061:default:red')).toEqual({ arasaacId: 6061, hair: 'red' });
    expect(parseArasaacId('arasaac:6061:white:default')).toEqual({
      arasaacId: 6061,
      skin: 'white',
    });
    expect(parseArasaacId('arasaac:6061')).toEqual({ arasaacId: 6061 });
    expect(parseArasaacId('arasaac:6061:white')).toBeUndefined();
    expect(parseArasaacId('arasaac:6061:white:red:extra')).toBeUndefined();
    expect(parseArasaacId('photo:abc')).toBeUndefined();
  });

  it('copies only known fields and ignores prototype pollution', () => {
    const payload = JSON.parse(
      JSON.stringify(raw()).replace(
        '"app":',
        '"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"extra":1,"app":',
      ),
    );
    payload.board.items[0].__proto__ = { polluted: true };
    payload.board.items[0].onclick = 'alert(1)';
    payload.board.childProfileId = 'child-secret';
    payload.board.id = 'steal';
    payload.board.createdAt = 1;
    const result = validateSharePayload(payload);
    expect(({} as any).polluted).toBeUndefined();
    const text = JSON.stringify(result);
    expect(text).not.toContain('alert(1)');
    expect(text).not.toContain('child-secret');
    expect(text).not.toContain('steal');
    expect(Object.keys(result.board).sort()).toEqual(['items', 'style', 'title', 'type']);
  });

  it('accepts every schedule show mode, including one step at a time, and falls back for others', () => {
    const schedule = (showMode: string) => {
      const payload = raw();
      const item = payload.board.items[0];
      payload.board.type = 'schedule';
      payload.board.items = [item, { ...item }, { ...item }];
      payload.board.style.showMode = showMode;
      return payload;
    };
    for (const showMode of ['all', 'nowNext', 'step']) {
      expect(validateSharePayload(schedule(showMode)).board.style.showMode).toBe(showMode);
    }
    // A mode from a newer version falls back to the default («Усі кроки») instead of failing.
    for (const unknown of ['carousel', 7, null]) {
      const result = validateSharePayload(schedule(unknown as string));
      expect(result.board.style).not.toHaveProperty('showMode');
      expect(result.board.items).toHaveLength(3);
    }
  });

  it('takes «words only» for a schedule, a week and a first-then board, and for no other', () => {
    for (const [type, kept] of [
      ['firstThen', true],
      ['week', true],
      ['choice', undefined],
    ] as const) {
      const payload = raw();
      payload.board.type = type;
      payload.board.style.wordsOnly = true;
      if (type === 'week') {
        payload.board.days = [payload.board.items.length, 0, 0, 0, 0].map((count) => ({ count }));
      }
      expect(validateSharePayload(payload).board.style.wordsOnly).toBe(kept);
    }
  });

  it('resets progress, drops settings that do not belong to the type and unused symbols', () => {
    const payload = raw();
    payload.board.items[0].done = true;
    payload.board.style.orientation = 'vertical';
    payload.board.style.tokenCount = 5;
    payload.board.header = 'Не тут';
    payload.board.reward = { symbolId: null, done: false };
    payload.symbols.push({ ...dark });
    const result = validateSharePayload(payload);
    expect(result.board.items[0].done).toBe(false);
    expect(result.board.style).not.toHaveProperty('orientation');
    expect(result.board.style).not.toHaveProperty('tokenCount');
    expect(result.board).not.toHaveProperty('header');
    expect(result.board).not.toHaveProperty('reward');
    expect(result.symbols.map((s) => s.id).sort()).toEqual([photo.id, wash.id].sort());
  });

  it('keeps the board header for every type except first-then', () => {
    const items = (n: number) =>
      Array.from({ length: n }, () => ({ symbolId: wash.id, done: false }));
    const cases = [
      ['choice', 2, true],
      ['schedule', 3, true],
      ['token', 3, true],
      ['firstThen', 2, false],
    ] as const;
    for (const [type, count, kept] of cases) {
      const payload = raw();
      payload.board.type = type;
      payload.board.items = items(count);
      payload.board.header = 'Мій заголовок';
      payload.board.style.tokenCount = 3;
      if (type === 'token') payload.board.reward = { symbolId: null, done: false, label: 'м’яч' };
      const result = validateSharePayload(payload);
      expect(result.board.header, type).toBe(kept ? 'Мій заголовок' : undefined);
    }
  });

  it('rejects malformed base64 in a photo picture', () => {
    const bad = [
      'data:image/jpeg;base64,A',
      'data:image/jpeg;base64,AAA',
      'data:image/jpeg;base64,AAAAA',
      'data:image/jpeg;base64,AAAA=',
      'data:image/jpeg;base64,A===',
      'data:image/jpeg;base64,AA=A',
      'data:image/jpeg;base64,',
      'data:image/jpeg;base64,=',
      'data:image/jpeg;base64,AAAA\nAAAA',
    ];
    for (const data of bad) {
      const payload = raw();
      payload.symbols[1].imageBase64 = data;
      expect(() => validateSharePayload(payload), data).toThrow(ShareError);
    }
    for (const data of ['data:image/png;base64,AAAA', 'data:image/webp;base64,QQ==', PHOTO_DATA]) {
      const payload = raw();
      payload.symbols[1].imageBase64 = data;
      expect(() => validateSharePayload(payload), data).not.toThrow();
      // Everything accepted can be decoded.
      expect(() => atob(data.split(',')[1])).not.toThrow();
    }
  });

  it('refuses photos when asked to, as links do', async () => {
    expect(() => validateSharePayload(raw(), { allowPhotos: false })).toThrow(ShareError);
    expect(() => validateSharePayload(raw())).not.toThrow();
    // A link someone crafted by hand, with a photo and its picture inside.
    const crafted = 'r' + toBase64Url(new TextEncoder().encode(JSON.stringify(raw())));
    await expectCode(decodeLinkParam(crafted), 'corrupt');
    const packed = 'z' + (await deflate(JSON.stringify(raw())));
    await expectCode(decodeLinkParam(packed), 'corrupt');
  });

  it('rejects ARASAAC ids with leading zeros', () => {
    expect(parseArasaacId('arasaac:002248')).toBeUndefined();
    expect(parseArasaacId('arasaac:02248:black:red')).toBeUndefined();
    expect(parseArasaacId('arasaac:2248')).toEqual({ arasaacId: 2248 });
    const payload = raw();
    payload.symbols[0].id = 'arasaac:002248';
    expect(() => validateSharePayload(payload)).toThrow(ShareError);
  });

  it('accepts a 200-character label and keyword, so a re-export reads back', () => {
    const long = 'я'.repeat(200);
    const longSymbol: SharedSymbol = { ...wash, labelUk: long, keywords: [long] };
    const { payload } = buildSharePayload(board(), [longSymbol, photo], { includePhotos: true });
    const again = validateSharePayload(JSON.parse(encodeShareFile(payload)));
    expect(again.symbols.find((s) => s.id === wash.id)?.keywords).toEqual([long]);
  });

  it('normalises legacy font stacks to a bare font name', () => {
    const payload = raw();
    payload.board.style.fontFamily = "'Andika', sans-serif";
    expect(validateSharePayload(payload).board.style.fontFamily).toBe('Andika');
    payload.board.style.fontFamily = 'Comic Sans';
    expect(validateSharePayload(payload).board.style.fontFamily).toBe('Nunito');
  });

  it('is not fooled by a payload that looks like one from a newer app without a version', () => {
    const payload: Partial<SharePayload> = raw();
    delete payload.version;
    expect(() => validateSharePayload(payload)).toThrow(ShareError);
  });
});

describe('shared stories', () => {
  const story: Story = {
    id: 'local-story',
    title: 'Я мию руки',
    pages: [
      { symbolIds: [wash.id, photo.id], text: 'Я мию руки.' },
      { symbolIds: [], text: '' },
    ],
    style: { fontSize: 'L', letterCase: 'asTyped' },
    createdAt: 1,
    updatedAt: 1,
  };
  const rawStory = (): any =>
    JSON.parse(
      JSON.stringify(buildStorySharePayload(story, library, { includePhotos: true }).payload),
    );

  it('uses a version that copies of the app from before stories answer with «newer version»', () => {
    const payload = rawStory();
    expect(payload.version).toBe(2);
    // What those copies run.
    expect(() => validateSharePayload(payload)).toThrow(/новішою версією/);
  });

  it('keeps boards on version 1, so those copies still open them', () => {
    expect(raw().version).toBe(1);
  });

  it('round-trips through a file and a link', async () => {
    expect(decodeShareFile(encodeShareFile(rawStory()))).toEqual(rawStory());
    const { payload } = buildStorySharePayload(story, library, {
      includePhotos: false,
      compact: true,
    });
    expect(await decodeLinkParam(await encodeLinkParam(payload))).toEqual(payload);
  });

  it('never takes photos from a link', async () => {
    await expectCode(decodeLinkParam(await encodeLinkParam(rawStory())), 'corrupt');
  });

  it('rejects anything malformed and copies nothing unknown', () => {
    const cases: ((value: any) => void)[] = [
      (v) => (v.story = null),
      (v) => (v.story.title = '  '),
      (v) => (v.story.title = 'х'.repeat(201)),
      (v) => (v.story.pages = []),
      (v) => (v.story.pages = Array(21).fill({ symbolIds: [], text: '' })),
      (v) => (v.story.pages[0].symbolIds = ['arasaac:999']),
      (v) => (v.story.pages[0].symbolIds = [wash.id, wash.id, wash.id]),
      (v) => (v.story.pages[0].text = 5),
      (v) => (v.story.pages[0].text = 'х'.repeat(1001)),
      (v) => (v.story.style.fontSize = 'XXL'),
      (v) => (v.story.style.letterCase = 'x'),
      (v) => (v.story.autoRead = 'yes'),
      (v) => (v.symbols[0].id = 'javascript:1'),
      (v) => (v.symbols[1].imageBase64 = 'data:image/svg+xml;base64,AAAA'),
      (v) => v.symbols.push(v.symbols[0]),
    ];
    for (const [i, corrupt] of cases.entries()) {
      const bad = rawStory();
      corrupt(bad);
      expect(() => validateReceivedShare(bad), `case ${i}`).toThrow(ShareError);
    }
    const extra = rawStory();
    extra.story.pages[0].recordingId = 'r1';
    extra.story.childProfileId = 'c1';
    extra.symbols[0].imageUrl = 'https://example.com/x.png';
    expect(validateReceivedShare(extra)).toEqual(rawStory());
  });

  it('tells the sender when a text is too long to be received', () => {
    const long = { ...story, pages: [{ symbolIds: [], text: 'х'.repeat(1001) }] };
    expect(() => buildStorySharePayload(long, [], { includePhotos: false })).toThrow(
      /Задовгий текст/,
    );
  });
});

describe('shared communication boards', () => {
  const talk: TalkBoard = {
    id: 'local-talk',
    title: 'Урок',
    size: '2×2',
    cells: [
      { symbolId: wash.id, label: 'мити', group: 'actions' },
      { symbolId: photo.id, label: 'мама' },
      null,
      null,
    ],
    sound: true,
    sentence: true,
    createdAt: 1,
    updatedAt: 1,
  };
  const rawTalk = (): any =>
    JSON.parse(
      JSON.stringify(buildTalkSharePayload(talk, library, { includePhotos: true }).payload),
    );

  it('round-trips through a file and a link, with its own version', async () => {
    expect(rawTalk().version).toBe(3);
    expect(decodeShareFile(encodeShareFile(rawTalk()))).toEqual(rawTalk());
    const { payload } = buildTalkSharePayload(talk, library, { includePhotos: false });
    expect(await decodeLinkParam(await encodeLinkParam(payload))).toEqual(payload);
    await expectCode(decodeLinkParam(await encodeLinkParam(rawTalk())), 'corrupt');
  });

  it('rejects anything malformed and copies nothing unknown', () => {
    const cases: ((value: any) => void)[] = [
      (v) => (v.talkBoard = []),
      (v) => (v.talkBoard.title = ''),
      (v) => (v.talkBoard.size = '9×9'),
      (v) => v.talkBoard.cells.pop(),
      (v) => v.talkBoard.cells.push(null),
      (v) => (v.talkBoard.cells[0].label = ' '),
      (v) => (v.talkBoard.cells[0].group = 'x'),
      (v) => (v.talkBoard.cells[0].symbolId = 'arasaac:999'),
      (v) => delete v.talkBoard.cells[0].symbolId,
      (v) => (v.talkBoard.sound = 1),
      (v) => delete v.talkBoard.sentence,
    ];
    for (const [i, corrupt] of cases.entries()) {
      const bad = rawTalk();
      corrupt(bad);
      expect(() => validateReceivedShare(bad), `case ${i}`).toThrow(ShareError);
    }
    const extra = rawTalk();
    extra.talkBoard.cells[0].recordingId = 'r1';
    extra.talkBoard.id = 'x';
    expect(validateReceivedShare(extra)).toEqual(rawTalk());
  });
});

describe('shared scales', () => {
  const scale: Scale = {
    id: 'local-scale',
    title: 'Гучність голосу',
    levelCount: 3,
    levels: defaultScaleLevels(3).map((level, i) => ({
      ...level,
      symbolId: [wash.id, photo.id, null][i],
      ...(i === 0 ? { description: 'Тихо', strategy: 'Говорю пошепки' } : {}),
    })),
    orientation: 'vertical',
    sound: true,
    createdAt: 1,
    updatedAt: 1,
  };
  const rawScale = (): any =>
    JSON.parse(
      JSON.stringify(buildScaleSharePayload(scale, library, { includePhotos: true }).payload),
    );

  it('round-trips through a file and a link, with its own version', async () => {
    expect(rawScale().version).toBe(4);
    expect(decodeShareFile(encodeShareFile(rawScale()))).toEqual(rawScale());
    const { payload, photoSlots } = buildScaleSharePayload(scale, library, {
      includePhotos: false,
    });
    expect(photoSlots).toBe(1);
    expect(await decodeLinkParam(await encodeLinkParam(payload))).toEqual(payload);
    await expectCode(decodeLinkParam(await encodeLinkParam(rawScale())), 'corrupt');
  });

  it('tells the sender when a text is longer than a receiver accepts', async () => {
    const long = { ...scale, title: 'я'.repeat(201) };
    await expectCode(
      () => buildScaleSharePayload(long, library, { includePhotos: false }),
      'text-too-long',
    );
  });

  it('rejects anything malformed and copies nothing unknown', () => {
    const cases: ((value: any) => void)[] = [
      (v) => (v.scale = []),
      (v) => (v.scale.title = ' '),
      (v) => (v.scale.levelCount = 4),
      (v) => (v.scale.levelCount = 5),
      (v) => v.scale.levels.pop(),
      (v) => (v.scale.levels[0].number = 2),
      (v) => (v.scale.levels[0].color = 'red;background:url(x)'),
      (v) => (v.scale.levels[0].label = ' '),
      (v) => (v.scale.levels[0].strategy = 5),
      (v) => (v.scale.levels[0].symbolId = 'arasaac:999'),
      (v) => delete v.scale.levels[0].symbolId,
      (v) => (v.scale.orientation = 'diagonal'),
      (v) => (v.scale.sound = 1),
    ];
    for (const [i, corrupt] of cases.entries()) {
      const bad = rawScale();
      corrupt(bad);
      expect(() => validateReceivedShare(bad), `case ${i}`).toThrow(ShareError);
    }
    const extra = rawScale();
    extra.scale.levels[0].recordingId = 'r1';
    extra.scale.id = 'x';
    expect(validateReceivedShare(extra)).toEqual(rawScale());
  });
});

describe('shared keyring cards', () => {
  const set: KeyringSet = {
    ...KEYRING_SET_DEFAULTS,
    id: 'local-set',
    title: 'Мої потреби',
    cards: [
      { id: 'local-card', symbolId: wash.id, label: 'мити' },
      { id: 'c2', symbolId: photo.id, label: 'мама' },
      { id: 'c3', symbolId: wash.id, label: 'ще раз' },
    ],
    createdAt: 1,
    updatedAt: 1,
  };
  const rawSet = (): any =>
    JSON.parse(
      JSON.stringify(buildKeyringSharePayload(set, library, { includePhotos: true }).payload),
    );

  it('round-trips through a file and a link, with its own version', async () => {
    expect(rawSet().version).toBe(5);
    expect(JSON.stringify(rawSet())).not.toContain('local-');
    expect(rawSet().symbols).toHaveLength(2);
    expect(decodeShareFile(encodeShareFile(rawSet()))).toEqual(rawSet());
    const { payload, photoSlots } = buildKeyringSharePayload(set, library, {
      includePhotos: false,
    });
    expect(photoSlots).toBe(1);
    expect(payload.keyring.cards[1]).toEqual({ symbolId: null, label: 'мама' });
    expect(await decodeLinkParam(await encodeLinkParam(payload))).toEqual(payload);
    await expectCode(decodeLinkParam(await encodeLinkParam(rawSet())), 'corrupt');
  });

  it('rejects anything malformed and copies nothing unknown', () => {
    const cases: ((value: any) => void)[] = [
      (v) => (v.keyring = []),
      (v) => (v.keyring.title = ' '),
      (v) => (v.keyring.title = 'я'.repeat(61)),
      (v) => (v.keyring.size = 'XL'),
      (v) => (v.keyring.sides = 'both'),
      (v) => (v.keyring.holeCorner = 'middle'),
      (v) => (v.keyring.fontFamily = 'Comic'),
      (v) => (v.keyring.rounded = 1),
      (v) => (v.keyring.cards = Array(61).fill(v.keyring.cards[0])),
      (v) => (v.keyring.cards[0].label = ''),
      (v) => (v.keyring.cards[0].label = 'я'.repeat(41)),
      (v) => (v.keyring.cards[0].symbolId = 'arasaac:999'),
      (v) => delete v.keyring.cards[0].symbolId,
    ];
    for (const [i, corrupt] of cases.entries()) {
      const bad = rawSet();
      corrupt(bad);
      expect(() => validateReceivedShare(bad), `case ${i}`).toThrow(ShareError);
    }
    const extra = rawSet();
    extra.keyring.id = 'x';
    extra.keyring.cards[0].id = 'y';
    expect(validateReceivedShare(extra)).toEqual(rawSet());
  });
});

describe('shared worksheets', () => {
  const step = (key: string, label: string) => ({ key, label });
  const names = ['Їжа', 'Іграшки', 'Одяг'];
  const settings: Record<Kind, Partial<WorksheetSettings>> = {
    pairs: { words: true },
    lotto: { side: 3, boards: 4 },
    sort: {
      columns: 3,
      categories: names.map((name, i) => ({ name, image: [wash.id, photo.id, 'word:шапка'][i] })),
      sorting: { source: 'custom', topics: ['topic:fruit', 'topic:toys', 'topic:clothes'] },
    },
    same: { choices: 5 },
    colour: { colouring: { perPage: 4, label: 'outline' } },
    trace: {
      tracing: {
        source: 'text',
        text: 'мама, тато',
        copies: 3,
        size: 'medium',
        style: 'outline',
        rows: 7,
        picture: true,
        letterCase: 'upper',
      },
    },
    sequence: {
      sequencing: {
        source: 'custom',
        presetId: 'wash-hands',
        customSteps: [step(photo.id, 'мама кличе'), step(wash.id, ''), step('word:їсти', 'обід')],
        cardNumbers: true,
        answerKey: true,
        size: 'medium',
      },
    },
    connect: { connect: { letterCase: 'lower', answerKey: true } },
    work: { work: { then: photo.id, direction: 'across' } },
  };
  const sheet = (kind: Kind): WorksheetContent => ({
    title: 'Для групи',
    kind,
    pictures:
      kind === 'sequence'
        ? []
        : ['word:яблуко', wash.id, ...(kind === 'colour' ? [] : [photo.id]), dark.id],
    settings: { count: 4, labels: true, seed: 42, ...settings[kind] },
  });
  const build = (content: WorksheetContent, includePhotos = true) =>
    buildWorksheetSharePayload(content, library, { includePhotos });
  const rawSheet = (kind: Kind): any => JSON.parse(JSON.stringify(build(sheet(kind)).payload));

  it.each(TYPES.map(({ id }) => id))('round-trips «%s» through a file and a link', async (kind) => {
    const { payload, photoSlots } = build(sheet(kind));
    expect(photoSlots).toBe(0);
    expect(payload.version).toBe(6);
    expect(payload.worksheet).toEqual(sheet(kind));
    expect(decodeShareFile(encodeShareFile(payload))).toEqual(payload);

    const light = build(sheet(kind), false);
    expect(light.photoSlots).toBe(
      kind === 'colour' ? 0 : kind === 'sort' || kind === 'work' ? 2 : 1,
    );
    expect(JSON.stringify(light.payload)).not.toContain('photo:');
    expect(await decodeLinkParam(await encodeLinkParam(light.payload))).toEqual(light.payload);
    // Colouring has no photo to refuse.
    if (kind === 'colour') return;
    await expectCode(decodeLinkParam(await encodeLinkParam(payload)), 'corrupt');
  });

  it('leaves out ids, dates and a picture this device does not have', () => {
    const stored = { ...sheet('pairs'), id: 'local-1', createdAt: 1, updatedAt: 2 };
    stored.pictures = ['arasaac:999', ...stored.pictures];
    const { payload, photoSlots } = build(stored);
    expect(photoSlots).toBe(0);
    expect(payload.worksheet).toEqual(sheet('pairs'));

    const steps = structuredClone(sheet('sequence'));
    steps.settings.sequencing!.customSteps[1].key = 'arasaac:999';
    const shared = build(steps, false).payload.worksheet;
    expect(shared.settings.sequencing!.customSteps).toEqual([step('word:їсти', 'обід')]);
  });

  it('never sends or takes what the page of the worksheet hides', () => {
    const topics = structuredClone(sheet('sort'));
    topics.settings.sorting!.source = 'topics';
    const preset = structuredClone(sheet('sequence'));
    preset.settings.sequencing!.source = 'preset';
    const two = structuredClone(sheet('sort'));
    two.settings.columns = 2;
    const words = structuredClone(sheet('trace'));
    words.settings.tracing!.source = 'pictures';

    for (const content of [topics, preset]) {
      const { payload } = build(content);
      expect(payload.symbols).toEqual([]);
      expect(JSON.stringify(payload)).not.toMatch(/мама|Їжа|яблуко/);
      const hostile = { ...payload, worksheet: content, symbols: library };
      expect(validateReceivedShare(JSON.parse(JSON.stringify(hostile)))).toEqual(payload);
    }
    expect(build(two).payload.worksheet.settings.categories![2]).toEqual({ name: '', image: null });
    expect(build(words).payload.worksheet.settings.tracing!.text).toBe('');

    // Colouring skips photos, so one in its list is on no sheet.
    const colour = sheet('colour');
    const withPhoto = { ...colour, pictures: [photo.id, ...colour.pictures] };
    const { payload, photoSlots } = build(withPhoto);
    expect(photoSlots).toBe(0);
    expect(payload).toEqual(build(colour).payload);
    const hostile = { ...payload, worksheet: withPhoto, symbols: library };
    expect(validateReceivedShare(JSON.parse(JSON.stringify(hostile)))).toEqual(payload);
  });

  it('sends «Потім» when it is not among the signs, and leaves it empty without its photo', () => {
    const work = sheet('work');
    work.pictures = ['word:коло', 'word:квадрат'];
    const full = build(work).payload;
    expect(full.symbols.map(({ id }) => id)).toEqual([photo.id]);
    expect(full.worksheet.settings.work!.then).toBe(photo.id);
    const light = build(work, false);
    expect(light.photoSlots).toBe(1);
    expect(light.payload.worksheet.settings.work).toEqual({ then: null, direction: 'across' });
    expect(decodeShareFile(encodeShareFile(light.payload))).toEqual(light.payload);
  });

  it('says «newer version» about a kind it does not know', async () => {
    const newer = rawSheet('pairs');
    newer.worksheet.kind = 'maze';
    await expectCode(() => validateReceivedShare(newer), 'version');
  });

  it('rejects anything malformed and copies nothing unknown', () => {
    const cases: [Kind, (value: any) => void][] = [
      ['pairs', (v) => (v.worksheet = [])],
      ['pairs', (v) => (v.worksheet.title = ' ')],
      ['pairs', (v) => (v.worksheet.title = 'я'.repeat(201))],
      ['pairs', (v) => (v.worksheet.kind = 1)],
      ['pairs', (v) => (v.worksheet.pictures = 'word:кіт')],
      ['pairs', (v) => (v.worksheet.pictures = [1])],
      ['pairs', (v) => (v.worksheet.pictures = Array(501).fill('word:кіт'))],
      ['pairs', (v) => (v.worksheet.pictures = ['arasaac:999'])],
      ['pairs', (v) => (v.worksheet.pictures = ['https://example.org/a.png'])],
      ['pairs', (v) => (v.worksheet.settings = null)],
      ['pairs', (v) => (v.worksheet.settings.count = 9)],
      ['pairs', (v) => (v.worksheet.settings.seed = 0.5)],
      ['pairs', (v) => (v.worksheet.settings.words = 'yes')],
      ['lotto', (v) => (v.worksheet.settings.side = 9)],
      ['sort', (v) => (v.worksheet.settings.categories[0].image = 'photo:other')],
      ['sort', (v) => v.worksheet.settings.categories.pop()],
      ['trace', (v) => (v.worksheet.settings.tracing.rows = 1000)],
      ['sequence', (v) => (v.worksheet.settings.sequencing.customSteps[0].key = 'arasaac:999')],
      [
        'sequence',
        (v) =>
          (v.worksheet.settings.sequencing.customSteps = Array(7).fill(step('word:кіт', 'кіт'))),
      ],
      ['work', (v) => (v.worksheet.settings.work.then = 'arasaac:999')],
      ['work', (v) => (v.worksheet.settings.work.direction = 'up')],
      ['work', (v) => delete v.worksheet.settings.work],
      ['pairs', (v) => v.symbols.push(v.symbols[0])],
      ['pairs', (v) => (v.symbols[0].id = 'arasaac:1')],
    ];
    for (const [i, [kind, corrupt]] of cases.entries()) {
      const bad = rawSheet(kind);
      corrupt(bad);
      expect(() => validateReceivedShare(bad), `case ${i}`).toThrow(ShareError);
    }
    const extra = rawSheet('sort');
    extra.worksheet.id = 'x';
    extra.worksheet.contentEdit = {};
    extra.worksheet.settings.boards = 3;
    extra.worksheet.settings.categories[0].onclick = 'y';
    extra.symbols.push({ ...wash, id: 'arasaac:77', sourceId: '77' });
    expect(validateReceivedShare(extra)).toEqual(rawSheet('sort'));
  });
});
