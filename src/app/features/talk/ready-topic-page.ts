import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { ArasaacClient } from '../../core/services/arasaac-client';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { othersAfter, ReadyPreview } from '../library/ready-preview';
import { findTopic, starter, TOPICS } from './topics';

/** `/talk/ready/<id>`: a ready topic to look at before making a copy; also a page for search engines. */
@Component({
  selector: 'app-ready-topic-page',
  imports: [ReadyPreview],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-ready-preview
      [back]="{ path: '/talk', title: 'Усі дошки спілкування' }"
      [found]="!!topic()"
      [heading]="topic()?.title ?? ''"
      [summary]="'Готова дошка спілкування з піктограмами, слів: ' + cards().length + '.'"
      use="Показуйте на картинки, коли говорите самі, і давайте дитині час відповісти."
      [cards]="cards()"
      othersTitle="Інші готові теми"
      [others]="others()"
      [make]="make"
    />
  `,
})
export class ReadyTopicPage {
  private readonly repo = inject(TalkBoardRepository);
  private readonly arasaac = inject(ArasaacClient);
  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id'))),
    { requireSync: true },
  );

  protected readonly topic = computed(() => findTopic(this.id()));
  protected readonly cards = computed(() => {
    const topic = this.topic();
    if (!topic) return [];
    const { cells, pictures } = starter(topic);
    return cells.map((cell, i) => ({
      src: this.arasaac.imageUrl(Number(pictures[i].sourceId), { resolution: 300 }),
      label: cell.label,
    }));
  });
  protected readonly others = computed(() =>
    othersAfter(TOPICS, this.id()).map(({ id, title }) => ({ path: `/talk/ready/${id}`, title })),
  );

  protected readonly make = async (): Promise<string[]> => {
    const topic = this.topic()!;
    const { cells, pictures } = starter(topic);
    const board = await this.repo.create(topic.title, cells, pictures);
    return ['/talk', board.id];
  };
}
