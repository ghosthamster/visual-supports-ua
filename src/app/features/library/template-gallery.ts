import { hasTerm, searchKey, searchTerms } from '../../core/text-match';
import type { BoardTemplate, TemplateGroup, TemplateGroupId } from './board-templates';
import { TEMPLATE_GROUPS } from './board-templates';

export interface GalleryGroup {
  group: TemplateGroup;
  templates: readonly BoardTemplate[];
}

/** True when the title, step names and keywords contain every word the teacher typed. */
export function matchesQuery(template: BoardTemplate, query: string): boolean {
  const terms = searchTerms(query);
  if (!terms.length) return true;
  const key = searchKey(
    [
      template.title,
      ...template.steps.map((s) => s.label ?? s.word),
      template.reward ? (template.reward.label ?? template.reward.word) : '',
      ...(template.keywords ?? []),
    ].join(' '),
  );
  return terms.every((term) => hasTerm(key, term));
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
