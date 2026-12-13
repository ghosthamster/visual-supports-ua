import type { SymbolRecord } from '../../core/models';
import {
  emptyPassportSections,
  PASSPORT_SECTION_IDS,
  type PassportSectionId,
} from '../../core/passport';
import type { CreatePassportOptions } from '../../core/services/passport-repository';
import {
  resolveScaleTemplateSymbol,
  scaleAliasMap,
  type ScaleAliasSource,
} from '../scales/scale-templates';

export interface PassportTemplateItem {
  readonly text: string;
  /** Exact `uk` key from `VOCABULARY_UK` (resolved to its pinned ARASAAC pictogram). */
  readonly vocabularyKey?: string;
}

export interface PassportTemplate {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** Vocabulary keys of the pictograms shown on the template card. */
  readonly preview: readonly string[];
  readonly sections: Readonly<Record<PassportSectionId, readonly PassportTemplateItem[]>>;
}

/**
 * Two worked examples. They hold no personal data: the name stays empty and every sentence is a
 * suggestion that the adult rewrites for the real child.
 */
export const PASSPORT_TEMPLATES: readonly PassportTemplate[] = [
  {
    id: 'cards-and-gestures',
    title: 'Спілкуюся картками й жестами',
    summary: 'Для дитини, яка ще мало говорить: картки, жести та планшет допомагають сказати більше.',
    preview: ['показувати', 'навушники', 'куточок спокою', 'музика'],
    sections: {
      communication: [
        { text: 'Показую на картки, коли чогось хочу.', vocabularyKey: 'показувати' },
        { text: 'Беру дорослого за руку й веду до того, що мені потрібно.' },
        { text: 'Кивок означає «так», а похитування головою — «ні».', vocabularyKey: 'так' },
        { text: 'Планшет із картками допомагає мені сказати більше.', vocabularyKey: 'планшет' },
      ],
      likes: [
        { text: 'Музика й пісеньки.', vocabularyKey: 'музика' },
        { text: 'Гойдалка.', vocabularyKey: 'гойдалка' },
        { text: 'Машинки: люблю вишиковувати їх у ряд.', vocabularyKey: 'машинка' },
        { text: 'Малювати.', vocabularyKey: 'малювати' },
      ],
      dislikes: [
        { text: 'Дуже гучні звуки та крики.', vocabularyKey: 'кричати' },
        { text: 'Несподівані зміни: краще попередьте мене заздалегідь.' },
      ],
      calming: [
        { text: 'Навушники.', vocabularyKey: 'навушники' },
        { text: 'Тихий куточок, де можна побути наодинці.', vocabularyKey: 'куточок спокою' },
        { text: 'Повільні вдихи разом із дорослим.', vocabularyKey: 'подихати' },
        { text: 'Міцні обійми, коли я про них прошу.', vocabularyKey: 'обійняти' },
      ],
      unwell: [
        { text: 'Закриваю вуха руками.', vocabularyKey: 'закривати вуха' },
        { text: 'Плачу або кричу.', vocabularyKey: 'плакати' },
        { text: 'Відвертаюся й не відповідаю.' },
        { text: 'Тримаюся за голову чи живіт, коли щось болить.', vocabularyKey: 'голова' },
      ],
      important: [
        { text: 'Алергії: впишіть, на що саме (наприклад, на арахіс).', vocabularyKey: 'алергія' },
        {
          text: 'Ліки: впишіть назву, час і дозу — або «ліків немає». Телефон батьків: впишіть тут.',
          vocabularyKey: 'ліки',
        },
      ],
    },
  },
  {
    id: 'speech-and-sensory',
    title: 'Говорю, але шум і зміни втомлюють',
    summary: 'Для дитини, яка говорить і потребує тиші й часу, щоб звикнути до змін.',
    preview: ['говорити', 'книга', 'навушники', 'перерва'],
    sections: {
      communication: [
        { text: 'Говорю фразами, але не завжди можу пояснити, що не так.', vocabularyKey: 'говорити' },
        { text: 'Краще працюють короткі прості речення.' },
        { text: 'Допомагає, коли поруч зі словами показують картинки.', vocabularyKey: 'показувати' },
        { text: 'Мені може знадобитися кілька секунд, щоб відповісти.' },
      ],
      likes: [
        { text: 'Книжки та енциклопедії.', vocabularyKey: 'книга' },
        { text: 'Малювати й будувати.', vocabularyKey: 'малювати' },
        { text: 'Знати наперед, що буде далі.' },
        { text: 'Гратися наодинці в тиші.' },
      ],
      dislikes: [
        { text: 'Гучний натовп і галас.', vocabularyKey: 'кричати' },
        { text: 'Зміни в розкладі без попередження й поспіх між справами.' },
      ],
      calming: [
        { text: 'Навушники.', vocabularyKey: 'навушники' },
        { text: 'Тихий куточок.', vocabularyKey: 'куточок спокою' },
        { text: 'Склянка води й кілька хвилин тиші.', vocabularyKey: 'вода' },
        { text: 'Коротка перерва, коли я прошу.', vocabularyKey: 'перерва' },
      ],
      unwell: [
        { text: 'Замовкаю або, навпаки, говорю дедалі швидше.' },
        { text: 'Втома: позіхаю, потираю очі, мені важко зосередитися.', vocabularyKey: 'втомлений' },
        { text: 'Закриваю вуха, коли звуків забагато.', vocabularyKey: 'закривати вуха' },
        { text: 'Ходжу туди-сюди й повторюю одну й ту саму фразу.' },
      ],
      important: [
        {
          text: 'Алергії: впишіть, на що саме. Їм лише знайомі страви, не змушуйте пробувати нове.',
          vocabularyKey: 'алергія',
        },
        { text: 'Про біль я кажу не завжди: запитайте мене прямо, чи щось болить.', vocabularyKey: 'лікар' },
      ],
    },
  },
];

/** Every library record a template needs, in the order its items use them. */
export function passportTemplatePictures(
  template: PassportTemplate,
  dictionary?: ScaleAliasSource,
): SymbolRecord[] {
  const aliases = scaleAliasMap(dictionary);
  const keys = PASSPORT_SECTION_IDS.flatMap((id) =>
    template.sections[id].flatMap((item) => (item.vocabularyKey ? [item.vocabularyKey] : [])),
  );
  return [...new Set(keys)].map((key) => resolveScaleTemplateSymbol(key, aliases));
}

/** What `PassportRepository.create` needs to make a passport from a template. */
export function buildPassportFromTemplate(
  template: PassportTemplate,
  dictionary?: ScaleAliasSource,
): CreatePassportOptions {
  const sections = emptyPassportSections();
  for (const id of PASSPORT_SECTION_IDS) {
    sections[id] = template.sections[id].map((item) => ({
      text: item.text,
      symbolId: item.vocabularyKey ? resolveScaleTemplateSymbol(item.vocabularyKey).id : null,
    }));
  }
  return { name: '', sections, pictures: passportTemplatePictures(template, dictionary) };
}
