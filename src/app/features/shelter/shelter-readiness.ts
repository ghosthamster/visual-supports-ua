import type { Board, Story } from '../../core/models';
import { scaleLevelSpeech, type Scale } from '../../core/scale';
import type { OfflineAppState } from '../../core/services/offline-app.service';
import { grid, type TalkBoard } from '../../core/talk-board';
import { shelterScaleSpeech, shelterStorySpeech, shelterTalkSpeech } from './shelter-data';

/** The stored items the pack points at (a missing one is simply absent). */
export interface ShelterItems {
  readonly board?: Board;
  readonly talk?: TalkBoard;
  readonly scale?: Scale;
  readonly stories: readonly Story[];
}

/** Every picture id the pack's items use, once each. */
export function shelterSymbolIds(items: ShelterItems): string[] {
  const ids = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (id) ids.add(id);
  };
  items.board?.items.forEach((item) => add(item.symbolId));
  add(items.board?.reward?.symbolId);
  if (items.talk) {
    const visible = grid(items.talk.size).count;
    items.talk.cells.slice(0, visible).forEach((cell) => add(cell?.symbolId));
  }
  items.scale?.levels.forEach((level) => add(level.symbolId));
  items.stories.forEach((story) =>
    story.pages.forEach((page) => page.symbolIds.forEach((id) => add(id))),
  );
  return [...ids];
}

/** Every text the pack's items say aloud, once each (the schedule says nothing). */
export function shelterVoiceTexts(items: ShelterItems): string[] {
  return [
    ...new Set([
      ...(items.talk ? shelterTalkSpeech(items.talk) : []),
      ...(items.scale ? shelterScaleSpeech(items.scale) : []),
      ...items.stories.flatMap((story) => shelterStorySpeech(story)),
    ]),
  ];
}

/**
 * The pack's texts that the teacher's own recording speaks in place of the voice files, so the
 * device never has to read them. A text counts only when every place that says it has a recording.
 */
export function shelterRecordedTexts(
  items: ShelterItems,
  recordings: ReadonlySet<string>,
): ReadonlySet<string> {
  const recorded = new Map<string, boolean>();
  const track = (text: string, isRecorded: boolean) =>
    recorded.set(text, (recorded.get(text) ?? true) && isRecorded);
  if (items.talk) {
    const visible = grid(items.talk.size).count;
    for (const cell of items.talk.cells.slice(0, visible)) {
      if (cell?.label.trim()) track(cell.label, recordings.has(cell.recordingId ?? ''));
    }
  }
  // A level's recording replaces its label and strategy; the number word is always a voice file.
  for (const level of items.scale?.levels ?? []) {
    const [number, ...rest] = scaleLevelSpeech(level);
    track(number, false);
    for (const text of rest) track(text, recordings.has(level.recordingId ?? ''));
  }
  for (const story of items.stories) {
    for (const page of story.pages) {
      if (page.text.trim()) track(page.text.trim(), recordings.has(page.recordingId ?? ''));
    }
  }
  return new Set([...recorded].flatMap(([text, isRecorded]) => (isRecorded ? [text] : [])));
}

/** What a check of the stored pictures and voice files found. */
export interface ShelterCheck {
  /** Pictures without a stored image that do not ship with the app, so they need the network. */
  readonly missingPictures: number;
  /** Dictionary clips still needed, or unresolved texts if the manifest could not be read. */
  readonly missingVoices: number;
  /** Texts with neither a teacher recording nor a dictionary clip. */
  readonly unvoiced: number;
}

export type ShelterStatus =
  /** Everything the pack needs is stored. */
  | { readonly kind: 'ready' }
  /** So many pictures and voice files are still to be stored. */
  | { readonly kind: 'incomplete'; readonly pictures: number; readonly voices: number }
  /** Pictures and voice files are stored; `count` phrases have none, so the device voice reads them. */
  | { readonly kind: 'device-voice'; readonly count: number }
  /** The pack is stored; the app itself is still being stored, could not be, or never will be. */
  | { readonly kind: 'app-saving' | 'app-failed' | 'app-unsupported' };

/** Turns a check into the one line the hub shows. */
export function shelterStatus({
  missingPictures,
  missingVoices,
  unvoiced,
}: ShelterCheck): ShelterStatus {
  if (missingPictures || missingVoices) {
    return { kind: 'incomplete', pictures: missingPictures, voices: missingVoices };
  }
  if (unvoiced > 0) return { kind: 'device-voice', count: unvoiced };
  return { kind: 'ready' };
}

/**
 * What the hub says about the pack and the app together. A stored pack is of no use when the app
 * does not open, so «ready» needs both. Undefined while either is unknown.
 */
export function shelterStatusWithApp(
  pack: ShelterStatus | undefined,
  app: OfflineAppState | undefined,
): ShelterStatus | undefined {
  if (!pack || pack.kind === 'incomplete' || app === 'stored') return pack;
  return app && { kind: `app-${app}` };
}

/** What is really missing: a teacher without a network may go on when all the pictures are there. */
function missingText(pictures: number, voices: number): string {
  if (!pictures) return `Картинки є. Бракує записів голосу (${voices}).`;
  const both = voices ? ` і записів голосу (${voices})` : '';
  return `Збережено не все: бракує картинок (${pictures})${both}.`;
}

export function shelterStatusText(status: ShelterStatus): string {
  switch (status.kind) {
    case 'ready':
      return 'Готово до роботи без інтернету';
    case 'incomplete':
      return `${missingText(status.pictures, status.voices)} Перевірте інтернет і натисніть «Спробувати ще».`;
    case 'device-voice':
      return `Картинки збережено. Деякі фрази читатиме голос пристрою (${status.count}).`;
    case 'app-saving':
      return 'Набір збережено. Ще зберігаємо сам застосунок. Не закривайте сторінку й не вимикайте інтернет.';
    case 'app-failed':
      return 'Набір збережено, а сам застосунок ще не весь. Без інтернету він може не відкритися. Перевірте інтернет і вільне місце на пристрої.';
    case 'app-unsupported':
      return 'Набір збережено, але без інтернету він тут не відкриється: цей браузер або приватне вікно не зберігає сайти. Відкрийте сайт у звичайному вікні іншого браузера і створіть набір там або надрукуйте його.';
  }
}
