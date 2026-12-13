import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import type { KeyringCard } from '../../core/keyring';
import { arasaacImageUrl, resolveVocabularyEntry } from '../card-sets/card-sets.data';

export interface KeyringPresetCard {
  /** Exact `uk` key of the dictionary word whose pinned picture is used. */
  readonly word: string;
  /** What the card says; the teacher can change it. */
  readonly label: string;
}

export interface KeyringPreset {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** Index of the card whose picture is shown on the preset button. */
  readonly previewIndex: number;
  readonly cards: readonly KeyringPresetCard[];
}

export const KEYRING_PRESETS: readonly KeyringPreset[] = [
  {
    id: 'requests',
    title: 'Мої прохання',
    summary: 'Десять головних прохань, які дитина може показати без слів.',
    previewIndex: 0,
    cards: [
      { word: 'мені потрібна перерва', label: 'Мені потрібна перерва' },
      { word: 'допоможи', label: 'Допоможіть' },
      { word: 'піти в туалет', label: 'Туалет' },
      { word: 'пити', label: 'Пити' },
      { word: 'стоп', label: 'Стоп' },
      { word: 'тихо', label: 'Тихіше, будь ласка' },
      { word: 'так', label: 'Так' },
      { word: 'ні', label: 'Ні' },
      { word: 'мені боляче', label: 'Болить' },
      { word: 'я хочу додому', label: 'Я хочу додому' },
    ],
  },
  {
    id: 'feelings',
    title: 'Емоції',
    summary: 'Вісім станів, які дитині легше показати, ніж назвати.',
    previewIndex: 0,
    cards: [
      { word: 'мені весело', label: 'Мені весело' },
      { word: 'сумний', label: 'Мені сумно' },
      { word: 'сердитий', label: 'Я сердитий' },
      { word: 'наляканий', label: 'Мені страшно' },
      { word: 'втомлений', label: 'Я втомився' },
      { word: 'спокійний', label: 'Мені спокійно' },
      { word: 'здивований', label: 'Я здивований' },
      { word: 'тривожно', label: 'Мені тривожно' },
    ],
  },
  {
    id: 'rules',
    title: 'Правила класу',
    summary: 'Шість коротких правил, які можна показати, не перебиваючи урок.',
    previewIndex: 0,
    cards: [
      { word: 'слухати', label: 'Слухаю' },
      { word: 'підняти руку', label: 'Піднімаю руку' },
      { word: 'сидіти тихо', label: 'Сиджу тихо' },
      { word: 'спокійні руки', label: 'Спокійні руки' },
      { word: 'чекати', label: 'Чекаю' },
      { word: 'ділитися', label: 'Ділюся' },
    ],
  },
];

/** The pinned ARASAAC picture of a dictionary word as a library record. */
export function keyringPresetPicture(word: string): SymbolRecord {
  const entry = resolveVocabularyEntry(word);
  if (!entry?.arasaacId) throw new Error(`У словнику немає піктограми для «${word}».`);
  return {
    id: `arasaac:${entry.arasaacId}`,
    source: 'arasaac',
    sourceId: String(entry.arasaacId),
    labelUk: entry.uk,
    // The slim pin index has no aliases; the full dictionary stays lazy.
    keywords: [entry.uk],
    imageUrl: arasaacImageUrl(entry.arasaacId),
    attribution: ARASAAC_ATTRIBUTION,
  };
}

export function buildKeyringPreset(preset: KeyringPreset): {
  title: string;
  cards: Omit<KeyringCard, 'id'>[];
  pictures: SymbolRecord[];
} {
  const pictures = preset.cards.map((card) => keyringPresetPicture(card.word));
  return {
    title: preset.title,
    cards: preset.cards.map((card, i) => ({ symbolId: pictures[i].id, label: card.label })),
    pictures,
  };
}
