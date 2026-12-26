import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { ScaleRepository } from '../../core/services/scale-repository';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { othersAfter, ReadyPreview } from '../library/ready-preview';
import { buildScaleFromTemplate, findScaleTemplate, SCALE_TEMPLATES } from './scale-templates';

/** `/scales/ready/<id>`: a ready scale to read before making a copy; also a page for search engines. */
@Component({
  selector: 'app-ready-scale-page',
  imports: [ReadyPreview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-ready-preview
      [back]="{ path: '/scales', title: 'Усі шкали' }"
      [found]="!!template()"
      [heading]="template()?.title ?? ''"
      [summary]="template()?.summary ?? ''"
      use="Познайомте дитину зі шкалою, коли все спокійно, і показуйте рівень разом."
      [cards]="cards()"
      othersTitle="Інші готові шкали"
      [others]="others()"
      [show]="'/scales/ready/' + template()?.id + '/show'"
      [make]="make"
    />
  `,
})
export class ReadyScalePage {
  private readonly repo = inject(ScaleRepository);
  private readonly dictionary = inject(VocabularyService);
  private readonly arasaac = inject(ArasaacClient);
  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id'))),
    { requireSync: true },
  );

  protected readonly template = computed(() => findScaleTemplate(this.id()));
  protected readonly cards = computed(() => {
    const template = this.template();
    if (!template) return [];
    const { pictures } = buildScaleFromTemplate(template);
    return template.levels.map((level, i) => ({
      src: this.arasaac.imageUrl(Number(pictures[i].sourceId), { resolution: 300 }),
      label: level.label,
      place: `Рівень ${level.number}`,
      text: `${level.description} ${level.strategy}`,
      color: level.color,
    }));
  });
  protected readonly others = computed(() =>
    othersAfter(SCALE_TEMPLATES, this.id()).map(({ id, title }) => ({
      path: `/scales/ready/${id}`,
      title,
    })),
  );

  protected readonly make = async (): Promise<string[]> => {
    // Read before the wait: the teacher may open another ready scale meanwhile.
    const template = this.template()!;
    // As in the list: the dictionary only adds search words to the saved pictures.
    const dictionary = await this.dictionary.load().catch(() => undefined);
    const scale = await this.repo.create(buildScaleFromTemplate(template, dictionary));
    return ['/scales', scale.id];
  };
}
