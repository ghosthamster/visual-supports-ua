import type { Board, Story } from '../../core/models';
import type { Scale } from '../../core/scale';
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

/** What a check of the stored pictures and voice files found. */
export interface ShelterCheck {
  /** Pictures that are stored without their image, so they need the network. */
  readonly missingPictures: number;
  readonly voice:
    | {
        /** A service worker controls the page, so files fetched now are kept for offline use. */
        readonly controlled: boolean;
        /** The voice manifest was read; false when it could not be (offline, never stored). */
        readonly manifestRead: boolean;
        /** Voice files not stored yet. */
        readonly missingFiles: number;
        /** The pack's voiced texts, the most that can be missing when the manifest is unread. */
        readonly texts: number;
      }
    | undefined;
}

export type ShelterStatus =
  /** Everything the pack needs is stored. */
  | { readonly kind: 'ready' }
  /** `count` pictures and voice files are still to be stored. */
  | { readonly kind: 'incomplete'; readonly count: number }
  /** The pictures are stored, but no service worker keeps voices for offline use yet. */
  | { readonly kind: 'no-worker' };

/** Turns a check into the one line the hub shows. */
export function shelterStatus(check: ShelterCheck): ShelterStatus {
  const { voice, missingPictures } = check;
  let missingVoices = 0;
  if (voice?.controlled) missingVoices = voice.manifestRead ? voice.missingFiles : voice.texts;
  const count = missingPictures + missingVoices;
  if (count > 0) return { kind: 'incomplete', count };
  if (voice && !voice.controlled) return { kind: 'no-worker' };
  return { kind: 'ready' };
}

export function shelterStatusText(status: ShelterStatus): string {
  switch (status.kind) {
    case 'ready':
      return 'Готово до роботи без інтернету';
    case 'incomplete':
      return `Не все збережено: ${status.count}`;
    case 'no-worker':
      return 'Картинки збережено. Щоб голоси працювали без інтернету, оновіть сторінку.';
  }
}
