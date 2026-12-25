import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationStart,
  type ParamMap,
  Router,
  RouterLink,
} from '@angular/router';
import { interval, map } from 'rxjs';
import { liveQuerySignal } from '../../core/live-query-signal';
import { KEEP_FILTERS_DELAY_MS, ListFilterMemory } from '../../core/list-filters';
import type { Story } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { FilterChips } from '../library/filter-chips';
import { UndoOffer } from '../../core/undo-offer';
import { StoryCard } from './story-card';
import { pageCountLabel } from './story-pages';
import {
  inCategory,
  MAX_QUERY_LENGTH,
  namesAChild,
  searchReadyStories,
  searchSavedStories,
  type StoryCategoryFilter,
} from './story-search';
import { StoryTemplateService } from './story-template.service';
import {
  STORY_CATEGORIES,
  STORY_TEMPLATES,
  storyTemplatePinnedId,
  type StoryTemplate,
} from './story-templates';
import { RevealAlert } from '../../core/reveal-alert';
import { returnToPlace } from '../../core/return-to-place';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';

/** With more saved stories than this above them, the ready ones are out of sight on most screens. */
const FEW_SAVED_STORIES = 3;

/** How many ready stories are shown before «Усі готові». */
const FEATURED_STORY_TEMPLATES = 6;

/** Marks this page's own address updates, so they are not read back over newer typing. */
const FILTER_NAVIGATION = 'story-filter';

function categoryFrom(params: ParamMap): StoryCategoryFilter {
  const id = params.get('category');
  return STORY_CATEGORIES.find((category) => category.id === id)?.id ?? 'all';
}

@Component({
  selector: 'app-stories-list-page',
  imports: [FilterChips, NgTemplateOutlet, RevealAlert, RouterLink, StoryCard, UndoOffer],
  templateUrl: './stories-list-page.html',
  styleUrls: ['../library/controls.scss', './stories-list-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StoriesListPage {
  private readonly repo = inject(StoryRepository);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly templateService = inject(StoryTemplateService);
  private readonly arasaac = inject(ArasaacClient);
  private readonly route = inject(ActivatedRoute);
  private readonly filterMemory = inject(ListFilterMemory);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private navigationGeneration = 0;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly maxQueryLength = MAX_QUERY_LENGTH;
  /**
   * The search and the category live in the address, so a story's preview can lead back to them. The
   * child, and a search that names one, are only kept with the entry of the history.
   */
  protected readonly query = signal('');
  protected readonly profileId = signal('');
  protected readonly category = signal(categoryFrom(this.route.snapshot.queryParamMap));

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart && !this.isFilterNavigation()) {
        clearTimeout(this.saveTimer);
        this.navigationGeneration++;
      }
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      if (this.isFilterNavigation()) return;
      const kept = this.filterMemory.kept();
      this.query.set(kept.query ?? params.get('q') ?? '');
      this.profileId.set(kept.profileId ?? '');
      this.category.set(categoryFrom(params));
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.saveTimer));
    returnToPlace(() => !!this.visible());
    // Deleting the last story a search finds hides the heading that would get the focus.
    let before = { query: '', count: 0 };
    effect(() => {
      const now = { query: this.query(), count: this.savedMatches()?.length ?? 0 };
      const deleted = before.count > 0 && !now.count && before.query === now.query;
      before = now;
      if (deleted && this.nothingFound()) this.focusAfterRender('#nothing-found', true);
    });
  }

  protected readonly readyTemplates = STORY_TEMPLATES.map((template) => ({
    template,
    badge: pageCountLabel(template.pages.length),
    pictures: template.preview.map((word) =>
      this.arasaac.imageUrl(storyTemplatePinnedId(word)!, { resolution: 300 }),
    ),
  }));

  private readonly tiles = new Map(this.readyTemplates.map((tile) => [tile.template.id, tile]));

  private readonly storiesQuery = liveQuerySignal<Story[]>(this.repo.stories, { fallback: [] });
  protected readonly loadFailed = this.storiesQuery.failed;
  protected readonly stories = this.storiesQuery.value;
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.stories);
  /** Keep all templates open if the page started empty, even when another tab saves a story. */
  protected readonly allTemplates = linkedSignal({
    source: this.stories,
    computation: (stories, previous) =>
      previous?.source === undefined ? stories?.length === 0 : previous.value,
  });
  protected readonly filtering = computed(() => !!this.query().trim() || this.category() !== 'all');
  /** The ready stories the search finds, in every category. */
  protected readonly readyMatches = computed(() =>
    searchReadyStories(this.query()).map((template) => this.tiles.get(template.id)!),
  );
  private readonly readyInCategory = computed(() =>
    this.readyMatches().filter(({ template }) => inCategory(template, this.category())),
  );
  /**
   * The counts follow the search. Sections without a match are left out, so that on a phone the
   * stories found are not pushed below rows of empty chips.
   */
  protected readonly chips = computed(() =>
    [{ id: 'all' as const, title: 'Усі' }, ...STORY_CATEGORIES]
      .map(({ id, title }) => ({
        id,
        title,
        count: this.readyMatches().filter(({ template }) => inCategory(template, id)).length,
      }))
      .filter(({ id, count }) => count || id === 'all' || id === this.category()),
  );
  protected readonly shownTemplates = computed(() => {
    // Collapse only where the «Усі готові» toggle is shown (saved stories first). Read
    // allTemplates first: the linked signal must see every load, including an empty one.
    const collapsed = !this.allTemplates() && this.savedFirst();
    if (this.filtering()) return this.readyInCategory();
    return collapsed ? this.readyTemplates.slice(0, FEATURED_STORY_TEMPLATES) : this.readyTemplates;
  });
  private readonly profilesQuery = liveQuerySignal(inject(ChildProfileRepository).profiles, {
    fallback: [],
  });
  protected readonly profiles = computed(() => this.profilesQuery.value() ?? []);
  protected readonly names = computed(
    () => new Map(this.profiles().map((profile) => [profile.id, profile.displayName])),
  );
  /**
   * False while a filter waits for the names of the children: other stories would be shown first, and
   * the place in the list lost.
   */
  private readonly filterReady = computed(
    () =>
      (!this.profileId() && !this.query().trim()) ||
      !!this.profilesQuery.value() ||
      this.profilesQuery.failed(),
  );
  protected readonly selected = computed(() =>
    this.names().has(this.profileId()) ? this.profileId() : '',
  );
  protected readonly creating = signal(false);
  protected readonly error = signal('');
  protected readonly now = toSignal(interval(60000).pipe(map(() => Date.now())), {
    initialValue: Date.now(),
  });

  private readonly savedMatches = computed(() => {
    const stories = this.stories();
    if (!stories || !this.filterReady()) return undefined;
    return searchSavedStories(stories, this.query(), this.names());
  });
  protected readonly visible = computed(() => {
    const profile = this.selected();
    return this.savedMatches()?.filter((story) => !profile || story.childProfileId === profile);
  });

  /** Neither the teacher's stories (of any profile) nor the ready ones (of any category) match. */
  protected readonly nothingFound = computed(
    () => !this.readyMatches().length && !this.loadFailed() && this.savedMatches()?.length === 0,
  );
  protected readonly foundText = computed(() => {
    if (!this.filtering()) return '';
    if (this.nothingFound()) return 'Нічого не знайдено';
    const category = STORY_CATEGORIES.find(({ id }) => id === this.category());
    const ready = `${category ? `готових у розділі «${category.title}»` : 'готових'}\u00a0—\u00a0${this.readyInCategory().length}`;
    // The category narrows the ready stories only, so without a search only they are counted.
    const saved = this.query().trim() && !this.loadFailed() ? this.visible() : undefined;
    return saved
      ? `Знайдено: ваших історій\u00a0—\u00a0${saved.length}, ${ready}`
      : `Знайдено: ${ready}`;
  });
  /** A search found stories in both groups, and many saved ones push the ready ones down the page. */
  protected readonly readyBelow = computed(
    () =>
      this.savedFirst() &&
      !!this.query().trim() &&
      (this.visible()?.length ?? 0) > FEW_SAVED_STORIES &&
      !!this.readyInCategory().length,
  );
  protected readonly noReadyText = computed(() =>
    this.readyMatches().length
      ? 'У цьому розділі збігів немає.'
      : 'Серед готових історій збігів немає.',
  );
  protected readonly filterParams = computed(() => ({
    // The address goes to the browser's history and to whoever gets the link: no child's name there.
    q: namesAChild(this.query(), this.names().values()) ? null : this.query().trim() || null,
    category: this.category() === 'all' ? null : this.category(),
  }));

  protected setQuery(query: string): void {
    this.query.set(query);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveFilter(), KEEP_FILTERS_DELAY_MS);
  }

  protected chooseProfile(childProfileId: string): void {
    this.profileId.set(childProfileId);
    this.saveFilter();
  }

  protected setCategory(category: StoryCategoryFilter): void {
    this.category.set(category);
    this.saveFilter();
  }

  /** The buttons that call these disappear, so the focus moves on. */
  protected clearQuery(): void {
    this.query.set('');
    this.saveFilter();
    this.searchInput().nativeElement.focus();
  }

  /** The heading gets the focus, so the next Tab is the first control of the ready stories. */
  protected goToReady(): void {
    const heading = this.host.nativeElement.querySelector<HTMLElement>('#ready-stories');
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: 'start' });
  }

  protected showAllCategories(): void {
    this.setCategory('all');
    // Not the search field: on a phone its keyboard would cover the stories just shown.
    this.focusAfterRender('app-filter-chips [aria-pressed="true"]');
  }

  protected showAllProfiles(): void {
    this.chooseProfile('');
    this.searchInput().nativeElement.focus();
  }

  /** Puts the filter in the address and the history without adding a step to «Назад» or scrolling the page. */
  protected saveFilter(): void {
    clearTimeout(this.saveTimer);
    // A navigation of its own would cancel the one that opens a new story or another page.
    if (this.creating() || (this.router.currentNavigation() && !this.isFilterNavigation())) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: this.filterParams(),
      queryParamsHandling: 'merge',
      state: this.filterMemory.state({ query: this.query(), profileId: this.profileId() }),
      // The address may stay the same: a child is never in it.
      onSameUrlNavigation: 'reload',
      replaceUrl: true,
      scroll: 'manual',
      info: FILTER_NAVIGATION,
    });
  }

  private focusAfterRender(selector: string, onlyIfLost = false): void {
    afterNextRender(
      () => {
        const active = document.activeElement;
        if (onlyIfLost && active && active !== document.body) return;
        this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
      },
      { injector: this.injector },
    );
  }

  private isFilterNavigation(): boolean {
    return this.router.currentNavigation()?.extras.info === FILTER_NAVIGATION;
  }

  protected hide(event: Event): void {
    (event.target as HTMLElement).hidden = true;
  }

  protected async createBlank(): Promise<void> {
    await this.open((childProfileId) =>
      childProfileId ? this.repo.create({ childProfileId }) : this.repo.create(),
    );
  }

  protected async createFromTemplate(template: StoryTemplate): Promise<void> {
    await this.open((childProfileId) =>
      this.templateService.create(template, childProfileId ? { childProfileId } : {}),
    );
  }

  private async open(make: (childProfileId: string) => Promise<Story>): Promise<void> {
    if (this.creating()) return;
    const navGen = this.navigationGeneration;
    this.creating.set(true);
    this.error.set('');
    try {
      const story = await make(this.selected());
      if (!this.destroyRef.destroyed && this.navigationGeneration === navGen) {
        await this.router.navigate(['/stories', story.id, 'edit']);
      }
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.error.set(
          saveErrorMessage(error, 'Не вдалося створити або відкрити історію. Спробуйте ще раз.'),
        );
      }
    } finally {
      this.creating.set(false);
    }
  }
}
