import { searchTopics } from './topic-search';
import { TOPICS } from './topics';

const ids = (query: string) => searchTopics(query).map((topic) => topic.id);

describe('searchTopics', () => {
  it('leads from the words of a parent or a new assistant to the first board', () => {
    expect(TOPICS[0].id).toBe('core-words');
    for (const query of [
      'не говорить',
      'дитина не говорить',
      'Невербальна',
      'невербальний',
      'мовчить',
      'спілкування',
      'базові слова',
    ]) {
      expect(ids(query), query).toEqual(['core-words']);
    }
  });

  it('finds a topic by its title before the boards that only have the word', () => {
    expect(ids('лікар')).toEqual(['doctor']);
    expect(ids('суп')).toContain('canteen');
    expect(ids('стоматолог')).toEqual(['doctor']);
    for (const query of ['горщик', 'памперс', 'памперси', 'підгузок', 'підгузник']) {
      expect(ids(query), query).toEqual(['toilet']);
    }
    expect(ids('стрижка')).toEqual(['hairdresser']);
    expect(ids('боїться')).toEqual(['feelings']);
  });

  it('finds nothing for other words and for an empty search', () => {
    expect(ids('qwertyuiop')).toEqual([]);
    expect(ids('  ')).toEqual([]);
  });
});
