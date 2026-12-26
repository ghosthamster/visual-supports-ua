import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { keptFilters } from '../../core/list-filters';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { Board } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { resolveVocabularyEntry } from '../card-sets/card-sets.data';
import { BoardTemplateService } from './board-template.service';
import { BOARD_TEMPLATES } from './board-templates.gallery';
import {
  BOARD_TYPE_BADGE,
  TEMPLATE_GROUPS,
  templatePreview,
  type BoardTemplate,
  type TemplateGroupId,
} from './board-templates';
import { ReadyStoriesLink } from '../stories/ready-stories-link';
import { FilterChips } from './filter-chips';
import { galleryGroups, stepCountLabel } from './template-gallery';
import { TemplateTile } from './template-tile';
import { RevealAlert } from '../../core/reveal-alert';
import { saveErrorMessage } from '../../core/storage-errors';

interface GalleryTile {
  template: BoardTemplate;
  badge: string;
  /** «7 кроків» for step-by-step schedules; empty for the other board types. */
  steps: string;
  pictures: string[];
}

/**
 * Every ready-made board, by section, with a section filter and a text filter. It is a lazy
 * page: picture ids come from the bundled dictionary, which the home page never downloads.
 */
@Component({
  selector: 'app-templates-page',
  imports: [FilterChips, ReadyStoriesLink, RevealAlert, RouterLink, TemplateTile],
  templateUrl: './templates-page.html',
  styleUrls: ['./controls.scss', './templates-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TemplatesPage {
  private readonly router = inject(Router);
  private readonly arasaac = inject(ArasaacClient);
  private readonly templates = inject(BoardTemplateService);

  protected readonly total = BOARD_TEMPLATES.length;
  protected readonly chips = [
    { id: 'all' as const, title: 'Усі', count: BOARD_TEMPLATES.length },
    ...TEMPLATE_GROUPS.map((group) => ({
      id: group.id,
      title: group.title,
      count: BOARD_TEMPLATES.filter((t) => t.group === group.id).length,
    })),
  ];
  protected readonly filters = keptFilters();
  protected readonly group = signal<TemplateGroupId | 'all'>(
    TEMPLATE_GROUPS.find(({ id }) => id === this.filters.kept.type)?.id ?? 'all',
  );
  protected readonly query = signal(this.filters.kept.query ?? '');
  private readonly profilesQuery = liveQuerySignal(inject(ChildProfileRepository).profiles, {
    fallback: [],
  });
  /** The search may come from the home page, where a child's name is typed too. */
  protected readonly childNames = computed(() =>
    (this.profilesQuery.value() ?? []).map(({ displayName }) => displayName),
  );
  protected readonly creating = signal(false);
  protected readonly error = signal('');

  protected readonly sections = computed(() =>
    galleryGroups(BOARD_TEMPLATES, this.group(), this.query()).map(({ group, templates }) => ({
      group,
      tiles: templates.map((template) => this.tile(template)),
    })),
  );
  protected readonly found = computed(() =>
    this.sections().reduce((sum, section) => sum + section.tiles.length, 0),
  );

  constructor() {
    this.filters.follow(() => ({
      query: this.query(),
      type: this.group() === 'all' ? '' : this.group(),
    }));
  }

  private readonly tileCache = new Map<string, GalleryTile>();

  protected async create(template: BoardTemplate): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    this.error.set('');
    try {
      const board: Board = await this.templates.create(template);
      await this.router.navigate(['/board', board.id, 'edit']);
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося створити або відкрити дошку. Перевірте збережені дошки.',
        ),
      );
    } finally {
      this.creating.set(false);
    }
  }

  protected reset(): void {
    this.group.set('all');
    this.query.set('');
  }

  private tile(template: BoardTemplate): GalleryTile {
    let tile = this.tileCache.get(template.id);
    if (!tile) {
      tile = this.makeTile(template);
      this.tileCache.set(template.id, tile);
    }
    return tile;
  }

  private makeTile(template: BoardTemplate): GalleryTile {
    return {
      template,
      badge: BOARD_TYPE_BADGE[template.type],
      steps: template.type === 'schedule' ? stepCountLabel(template.steps.length) : '',
      pictures: templatePreview(template).flatMap((word) => {
        const id = resolveVocabularyEntry(word)?.arasaacId;
        return id ? [this.arasaac.imageUrl(id, { resolution: 300 })] : [];
      }),
    };
  }
}
