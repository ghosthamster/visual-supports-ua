import { defaultScaleColors, scaleLevelSpeech, type Scale } from '../../core/scale';
import type { Story } from '../../core/models';
import { grid, type TalkBoard } from '../../core/talk-board';
import type { ScaleTemplate } from '../scales/scale-templates';

/**
 * What the shelter pack is made from. The board, the talk topic and the two stories are the
 * existing ready-made ones; they are looked up by these keys, so renaming one fails a test rather
 * than silently making the pack empty.
 */
export const SHELTER_BOARD_TEMPLATE_ID = 'shelter';
export const SHELTER_TALK_TOPIC_TITLE = 'Укриття';
/** Story templates by slot: «Коли звучить тривога», then «В укритті». */
export const SHELTER_STORY_TEMPLATE_IDS = ['air-raid', 'in-shelter'] as const;

const [COOL_1, GREEN_2, AMBER_3, ORANGE_4, RED_5] = defaultScaleColors(5);

/**
 * The pack's own copy of the feelings scale. The ready-made «Моя тривога» is not used as it is: its
 * title is ambiguous here («тривога» is also the alert), and its steps (a quiet corner, a short
 * break) cannot be done in a shelter. Everything below can: breathing, an adult's hand, water,
 * headphones, a soft toy.
 */
export const SHELTER_SCALE_TEMPLATE: ScaleTemplate = {
  id: 'shelter-feelings',
  title: 'Як я почуваюся',
  summary: 'Допомагає показати, як дитина почувається в укритті, і що їй зараз допоможе.',
  levelCount: 5,
  orientation: 'vertical',
  previewIndex: 2,
  levels: [
    {
      number: 1,
      color: COOL_1,
      label: 'Спокійно',
      description: 'Мені спокійно. Дорослий поруч.',
      vocabularyKey: 'спокійний',
      strategy: 'Я сиджу поруч із дорослим.',
    },
    {
      number: 2,
      color: GREEN_2,
      label: 'Легке хвилювання',
      description: 'Я трохи хвилююся, але можу почекати.',
      vocabularyKey: 'розгублений',
      strategy: 'Я роблю повільний вдих і видих.',
    },
    {
      number: 3,
      color: AMBER_3,
      label: 'Тривожно',
      description: 'Серце б’ється швидше, мені тривожно.',
      vocabularyKey: 'тривожно',
      strategy: 'Я п’ю воду й дихаю повільно.',
    },
    {
      number: 4,
      color: ORANGE_4,
      label: 'Дуже тривожно',
      description: 'Мені дуже неспокійно, важко чекати.',
      vocabularyKey: 'стривожений',
      strategy: 'Я надягаю навушники й беру м’яку іграшку.',
    },
    {
      number: 5,
      color: RED_5,
      label: 'Мені страшно',
      description: 'Мені дуже страшно. Потрібна підтримка дорослого.',
      vocabularyKey: 'мені страшно',
      strategy: 'Я тримаю дорослого за руку й дихаю повільно.',
    },
  ],
};

/*
 * What each part of the pack says aloud, so the voice files can be stored for offline use. The
 * schedule's show view only chimes; it reads no step aloud, so it has no function here.
 */

export function shelterTalkSpeech(board: TalkBoard): string[] {
  const visible = grid(board.size).count;
  return board.cells.slice(0, visible).flatMap((cell) => (cell?.label.trim() ? [cell.label] : []));
}

export function shelterScaleSpeech(scale: Scale): string[] {
  return scale.levels.flatMap((level) => scaleLevelSpeech(level));
}

export function shelterStorySpeech(story: Story): string[] {
  return story.pages.flatMap((page) => (page.text.trim() ? [page.text.trim()] : []));
}
