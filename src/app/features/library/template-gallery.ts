import type { BoardTemplate, TemplateGroup, TemplateGroupId } from './board-templates';
import { TEMPLATE_GROUPS } from './board-templates';

export interface GalleryGroup {
  group: TemplateGroup;
  templates: readonly BoardTemplate[];
}

/** Trimmed and lower-cased the Ukrainian way: how the filter compares text. */
export function normalizeQuery(text: string): string {
  return text.trim().toLocaleLowerCase('uk');
}

/** True when the title or any step name contains every word the teacher typed. */
export function matchesQuery(template: BoardTemplate, query: string): boolean {
  const words = normalizeQuery(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = normalizeQuery(
    [
      template.title,
      ...template.steps.map((s) => s.label ?? s.word),
      template.reward ? (template.reward.label ?? template.reward.word) : '',
    ].join(' '),
  );
  return words.every((word) => haystack.includes(word));
}

/**
 * The templates for the gallery, by section in display order. `group` narrows to one section
 * («all» keeps every section); empty sections are left out.
 */
export function galleryGroups(
  templates: readonly BoardTemplate[],
  group: TemplateGroupId | 'all',
  query: string,
): GalleryGroup[] {
  return TEMPLATE_GROUPS.filter((g) => group === 'all' || g.id === group)
    .map((g) => ({
      group: g,
      templates: templates.filter((t) => t.group === g.id && matchesQuery(t, query)),
    }))
    .filter((entry) => entry.templates.length > 0);
}

/** «7 кроків», «1 крок», «2 кроки»: the step count line on a tile. */
export function stepCountLabel(count: number): string {
  const tens = count % 100;
  const last = count % 10;
  const word =
    tens >= 11 && tens <= 14
      ? 'кроків'
      : last === 1
        ? 'крок'
        : last >= 2 && last <= 4
          ? 'кроки'
          : 'кроків';
  return `${count} ${word}`;
}
