import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, Injectable } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import type { SymbolRecord } from '../../core/models';
import { LEAVE_SHOW, leaveToReadyPage } from '../../core/ready-page';
import type { Scale } from '../../core/scale';
import { ScaleRepository } from '../../core/services/scale-repository';
import { ScaleShowPage } from './scale-show-page';
import { buildScaleFromTemplate, findScaleTemplate } from './scale-templates';

/** What show mode asks the storage for: a ready scale, kept only in memory. */
@Injectable()
class ReadyScaleRepository implements Pick<ScaleRepository, 'get' | 'pictures' | 'save'> {
  private records = new Map<string, SymbolRecord>();

  async get(id: string): Promise<Scale | undefined> {
    const template = findScaleTemplate(id);
    if (!template) return undefined;
    const { pictures, ...content } = buildScaleFromTemplate(template);
    this.records = new Map(pictures.map((picture) => [picture.id, picture]));
    return { ...content, id, sound: true, createdAt: 0, updatedAt: 0 };
  }

  async pictures(): Promise<Map<string, SymbolRecord>> {
    return this.records;
  }

  async save(scale: Scale): Promise<Scale> {
    return scale;
  }
}

/** `/scales/ready/<id>/show`: show mode of a ready scale without a copy. */
@Component({
  selector: 'app-ready-scale-show-page',
  imports: [ScaleShowPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    { provide: ScaleRepository, useClass: ReadyScaleRepository },
    {
      provide: LEAVE_SHOW,
      useFactory: () => {
        const [location, router, route] = [
          inject(Location),
          inject(Router),
          inject(ActivatedRoute),
        ];
        return () =>
          leaveToReadyPage(location, router, ['/scales/ready', route.snapshot.paramMap.get('id')!]);
      },
    },
  ],
  template: `<app-scale-show-page />`,
})
export class ReadyScaleShowPage {}
