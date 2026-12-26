import { TEMPLATE_GROUPS } from './board-templates';
import { BOARD_TEMPLATES } from './board-templates.gallery';
import { galleryGroups, matchesQuery, stepCountLabel } from './template-gallery';

const find = (id: string) => BOARD_TEMPLATES.find((t) => t.id === id)!;

describe('template gallery', () => {
  it('lists every template once, section by section in display order', () => {
    const groups = galleryGroups(BOARD_TEMPLATES, 'all', '');
    expect(groups.map((g) => g.group.id)).toEqual(TEMPLATE_GROUPS.map((g) => g.id));
    expect(groups.flatMap((g) => g.templates)).toHaveLength(BOARD_TEMPLATES.length);
    for (const { group, templates } of groups) {
      expect(templates.every((t) => t.group === group.id)).toBe(true);
    }
  });

  it('narrows to one section', () => {
    const groups = galleryGroups(BOARD_TEMPLATES, 'hygiene', '');
    expect(groups).toHaveLength(1);
    expect(groups[0].group.title).toBe('Гігієна крок за кроком');
    expect(groups[0].templates.map((t) => t.id)).toContain('wash-hands');
  });

  it('filters by title or step name, ignoring case, and drops empty sections', () => {
    expect(matchesQuery(find('wash-hands'), 'МИТИ')).toBe(true);
    expect(matchesQuery(find('wash-hands'), 'мило')).toBe(true);
    expect(matchesQuery(find('wash-hands'), 'планшет')).toBe(false);
    // Every typed word has to match somewhere in the title or the steps.
    expect(matchesQuery(find('wash-hands'), 'мити кран')).toBe(true);
    expect(matchesQuery(find('wash-hands'), 'мити планшет')).toBe(false);
    expect(matchesQuery(find('wash-hands'), '   ')).toBe(true);

    const groups = galleryGroups(BOARD_TEMPLATES, 'all', 'планшет');
    const ids = groups.flatMap((g) => g.templates.map((t) => t.id));
    expect(ids).toEqual(expect.arrayContaining(['ft-task-tablet', 'tokens-3-tablet']));
    expect(groups.every((g) => g.templates.length > 0)).toBe(true);
    expect(galleryGroups(BOARD_TEMPLATES, 'all', 'qwertyuiop')).toEqual([]);
  });

  it('combines the section and the text filter', () => {
    expect(galleryGroups(BOARD_TEMPLATES, 'hygiene', 'планшет')).toEqual([]);
    expect(galleryGroups(BOARD_TEMPLATES, 'firstThen', 'планшет')).toHaveLength(1);
  });

  it('matches the renamed step, not only the dictionary word', () => {
    // «кран» is shown as «відкрити кран» on the board.
    expect(matchesQuery(find('wash-hands'), 'відкрити')).toBe(true);
  });

  it('finds the safety boards and Easter by the words a teacher types', () => {
    const wanted: Record<string, string[]> = {
      lost: ['загублюся', 'загубився', 'загубилась', 'загубилася', 'загубитися', 'заблукала'],
      'unknown-object': ['міна', 'міни', 'мінна безпека', 'підозрілий предмет', '101'],
      shelter: ['сирена', 'бомбосховище'],
      'night-alarm': ['сирена вночі', 'відбій', 'повітряна тривога', 'нічна тривога'],
      morning: ['ранок'],
      toilet: ['горщик', 'на горщик', 'горшок', 'унітаз', 'памперс', 'підгузок', 'підгузник'],
      'go-to-bed': ['не спить', 'спатки', 'засинати'],
      'bus-ride': ['маршрутка'],
      'dress-winter': ['одягатися', 'вдягатися'],
      dentist: ['до стоматолога', 'зубний', 'до зубного', 'лікувати зуби', 'відкрити рот'],
      easter: ['Пасха', 'паска', 'великодній кошик', 'крашанки'],
      'minute-of-silence': ['хвилина мовчання', '9:00', "дев'ята"],
    };
    for (const [id, queries] of Object.entries(wanted)) {
      for (const query of queries) expect(matchesQuery(find(id), query), query).toBe(true);
    }
    const ids = (query: string) => BOARD_TEMPLATES.filter((t) => matchesQuery(t, query));
    expect(ids('міна').map((t) => t.id)).toEqual(['unknown-object']);
    expect(ids('паска').map((t) => t.id)).toEqual(['easter']);
  });

  it('counts steps in Ukrainian', () => {
    expect(stepCountLabel(1)).toBe('1 крок');
    expect(stepCountLabel(2)).toBe('2 кроки');
    expect(stepCountLabel(4)).toBe('4 кроки');
    expect(stepCountLabel(5)).toBe('5 кроків');
    expect(stepCountLabel(7)).toBe('7 кроків');
    expect(stepCountLabel(11)).toBe('11 кроків');
    expect(stepCountLabel(21)).toBe('21 крок');
  });
});
