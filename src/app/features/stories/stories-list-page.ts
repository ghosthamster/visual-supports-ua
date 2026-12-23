import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { interval, map } from 'rxjs';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { Story } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { RemovalStatus } from '../../core/services/removal-status';
import { StoryRepository } from '../../core/services/story-repository';
import { StoryCard } from './story-card';
import { pageCountLabel } from './story-pages';
import { StoryTemplateService } from './story-template.service';
import { STORY_TEMPLATES, storyTemplatePinnedId, type StoryTemplate } from './story-templates';
import { savedFirst } from '../../core/saved-first';
import { saveErrorMessage } from '../../core/storage-errors';

/** How many ready stories are shown before «Усі готові». */
const FEATURED_STORY_TEMPLATES = 6;

@Component({
  selector: 'app-stories-list-page',
  imports: [NgTemplateOutlet, RouterLink, StoryCard],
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
  private navigationGeneration = 0;

  constructor() {
    // A message left over from an earlier visit must not be announced again, and a delete
    // started on another page must not announce here.
    this.removalStatus.claim(this.destroyRef);
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.navigationGeneration++;
      }
    });
  }

  protected readonly readyTemplates = STORY_TEMPLATES.map((template) => ({
    template,
    badge: pageCountLabel(template.pages.length),
    pictures: template.preview.map((word) =>
      this.arasaac.imageUrl(storyTemplatePinnedId(word)!, { resolution: 300 }),
    ),
  }));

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
  protected readonly shownTemplates = computed(() =>
    // Collapse only where the «Усі готові» toggle is shown (saved stories first). Read
    // allTemplates first: the linked signal must see every load, including an empty one.
    !this.allTemplates() && this.savedFirst()
      ? this.readyTemplates.slice(0, FEATURED_STORY_TEMPLATES)
      : this.readyTemplates,
  );
  private readonly profilesQuery = liveQuerySignal(inject(ChildProfileRepository).profiles, {
    fallback: [],
  });
  protected readonly profiles = computed(() => this.profilesQuery.value() ?? []);
  protected readonly names = computed(
    () => new Map(this.profiles().map((profile) => [profile.id, profile.displayName])),
  );
  protected readonly profileId = signal('');
  protected readonly selected = computed(() =>
    this.names().has(this.profileId()) ? this.profileId() : '',
  );
  protected readonly query = signal('');
  protected readonly creating = signal(false);
  protected readonly error = signal('');
  /** Announced to screen readers after a story is deleted (set by the story card). */
  private readonly removalStatus = inject(RemovalStatus);
  protected readonly status = this.removalStatus.message;
  protected readonly now = toSignal(interval(60000).pipe(map(() => Date.now())), {
    initialValue: Date.now(),
  });

  protected readonly visible = computed(() => {
    const term = this.query().trim().toLocaleLowerCase('uk');
    const profile = this.selected();
    return this.stories()?.filter(
      (story) =>
        (!profile || story.childProfileId === profile) &&
        story.title.toLocaleLowerCase('uk').includes(term),
    );
  });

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
