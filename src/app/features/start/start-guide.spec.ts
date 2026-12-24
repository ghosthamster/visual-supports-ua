import { BOARD_TEMPLATES } from '../library/board-templates.gallery';
import { SCALE_TEMPLATES } from '../scales/scale-templates';
import { STORY_TEMPLATES } from '../stories/story-templates';
import { TOPICS } from '../talk/topics';
import { GUIDE_MORE, GUIDE_STEPS } from './start-guide';

describe('the guide «як почати»', () => {
  it('gives every part a button that opens something that exists', () => {
    const known = new Set([
      '/passports',
      ...BOARD_TEMPLATES.map(({ id }) => `/templates/${id}`),
      ...SCALE_TEMPLATES.map(({ id }) => `/scales/ready/${id}`),
      ...TOPICS.map(({ id }) => `/talk/ready/${id}`),
      ...STORY_TEMPLATES.map(({ id }) => `/stories/ready/${id}`),
    ]);
    for (const part of [...GUIDE_STEPS, ...GUIDE_MORE]) {
      expect(part.links.length, part.title).toBeGreaterThan(0);
      for (const { path } of part.links) expect(known.has(path), path).toBe(true);
    }
  });

  it('names each ready item once', () => {
    for (const list of [BOARD_TEMPLATES, SCALE_TEMPLATES, TOPICS]) {
      expect(new Set(list.map(({ id }) => id)).size).toBe(list.length);
    }
  });
});
