import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { BoardTemplateService, pinnedId } from './board-template.service';
import { BOARD_TEMPLATES } from './board-templates.gallery';
import {
  boardTemplateCards,
  boardTemplateKind,
  boardTemplateUse,
  findBoardTemplate,
} from './ready-boards';
import { othersAfter, ReadyPreview } from './ready-preview';

/** `/templates/<id>`: a ready board to look at before making a copy; also a page for search engines. */
@Component({
  selector: 'app-ready-board-page',
  imports: [ReadyPreview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-ready-preview
      [back]="{ path: '/templates', title: 'Усі готові дошки' }"
      [found]="!!template()"
      [heading]="template()?.title ?? ''"
      [summary]="summary()"
      [use]="use()"
      [cards]="cards()"
      othersTitle="Інші готові дошки"
      [others]="others()"
      [show]="'/templates/' + template()?.id + '/show'"
      [make]="make"
    />
  `,
})
export class ReadyBoardPage {
  private readonly templates = inject(BoardTemplateService);
  private readonly arasaac = inject(ArasaacClient);
  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id'))),
    { requireSync: true },
  );

  protected readonly template = computed(() => findBoardTemplate(this.id()));
  protected readonly summary = computed(() => {
    const template = this.template();
    return template ? `${boardTemplateKind(template)}.` : '';
  });
  protected readonly use = computed(() => {
    const template = this.template();
    return template ? boardTemplateUse(template) : '';
  });
  protected readonly cards = computed(() => {
    const template = this.template();
    return (template ? boardTemplateCards(template) : []).map(({ word, label, place }) => ({
      src: this.arasaac.imageUrl(pinnedId(word)!, { resolution: 300 }),
      label,
      place,
    }));
  });
  protected readonly others = computed(() =>
    othersAfter(BOARD_TEMPLATES, this.id()).map(({ id, title }) => ({
      path: `/templates/${id}`,
      title,
    })),
  );

  protected readonly make = async (): Promise<string[]> => {
    const board = await this.templates.create(this.template()!);
    return ['/board', board.id, 'edit'];
  };
}
