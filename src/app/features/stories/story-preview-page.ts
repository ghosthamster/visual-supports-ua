import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { OWN_COPY } from '../../core/own-copy-focus';
import { FROM_READY_PAGE } from '../../core/ready-page';
import { saveErrorMessage } from '../../core/storage-errors';
import { pageCountLabel } from './story-pages';
import { StoryTemplateService } from './story-template.service';
import { findStoryTemplate, STORY_TEMPLATES, storyTemplatePinnedId } from './story-templates';

/** How many other ready stories are offered below the text. */
const OTHERS = 6;

/** A ready story to read before making a copy of it. It is also a public page for search engines. */
@Component({
  selector: 'app-story-preview-page',
  imports: [RouterLink],
  templateUrl: './story-preview-page.html',
  styleUrls: ['../library/controls.scss', './story-preview-page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StoryPreviewPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly templates = inject(StoryTemplateService);
  private readonly arasaac = inject(ArasaacClient);
  private readonly id = toSignal(this.route.paramMap.pipe(map((params) => params.get('id'))), {
    requireSync: true,
  });

  protected readonly template = computed(() => findStoryTemplate(this.id()));
  protected readonly badge = computed(() => pageCountLabel(this.template()?.pages.length ?? 0));
  protected readonly pages = computed(() =>
    (this.template()?.pages ?? []).map((page) => ({
      text: page.text,
      pictures: page.words.map((word) => ({
        word,
        src: this.arasaac.imageUrl(storyTemplatePinnedId(word)!, { resolution: 300 }),
      })),
    })),
  );
  /** The stories after this one, starting over at the end, so every story is linked from others. */
  protected readonly others = computed(() => {
    const at = STORY_TEMPLATES.findIndex((item) => item.id === this.id());
    return Array.from(
      { length: OTHERS },
      (_, i) => STORY_TEMPLATES[(at + 1 + i) % STORY_TEMPLATES.length],
    );
  });
  protected readonly fromHere = { [FROM_READY_PAGE]: true };
  protected readonly attribution = ARASAAC_ATTRIBUTION;
  protected readonly creating = signal(false);
  protected readonly error = signal('');

  protected hide(event: Event): void {
    (event.target as HTMLElement).hidden = true;
  }

  protected async create(): Promise<void> {
    const template = this.template();
    if (!template || this.creating()) return;
    const url = this.router.url;
    this.creating.set(true);
    this.error.set('');
    try {
      const story = await this.templates.create(template);
      // The teacher may have gone elsewhere while the pictures were being saved.
      if (this.router.url === url)
        await this.router.navigate(['/stories', story.id, 'edit'], { info: OWN_COPY });
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося створити історію. Спробуйте ще раз.'));
    } finally {
      this.creating.set(false);
    }
  }
}
