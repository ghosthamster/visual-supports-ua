import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { BoardPrintPages } from '../boards';
import { BoardLoadState } from './board-load-state';
import { BoardSession } from './board-session';

@Component({
  selector: 'app-board-print-page',
  imports: [BoardLoadState, BoardPrintPages, RouterLink],
  providers: [BoardSession],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './board-print-page.scss',
  template: `
    @if (session.preview(); as board) {
      <div class="print-tools no-print">
        <a
          class="vs-btn vs-btn--secondary"
          [routerLink]="session.fromLibrary ? ['/'] : ['/board', board.id, 'edit']"
          replaceUrl
          >← Назад</a
        >
        <label
          ><input
            type="checkbox"
            [checked]="cutMarks()"
            (change)="cutMarks.set(!cutMarks())"
          />Мітки обрізання</label
        >
        <label
          ><input type="checkbox" [checked]="velcro()" (change)="velcro.set(!velcro())" />Місця для
          липучок</label
        >
        <button
          type="button"
          class="vs-btn"
          [disabled]="attribution() === undefined"
          (click)="print()"
        >
          Друкувати
        </button>
      </div>
      @if (attribution() !== undefined) {
        <app-board-print-pages
          [boards]="[board]"
          [symbolImages]="session.images()"
          [symbolLabels]="session.labels()"
          [attribution]="attribution()!"
          [class.no-cuts]="!cutMarks()"
          [showCutMarks]="cutMarks()"
          [showVelcroDots]="velcro()"
        />
      }
    } @else {
      <app-board-load-state />
    }
  `,
})
export class BoardPrintPage {
  protected readonly session = inject(BoardSession);
  protected readonly attribution = signal<string | undefined>(undefined);
  protected readonly cutMarks = signal(true);
  protected readonly velcro = signal(true);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    inject(SettingsService)
      .load()
      .then((settings) => this.attribution.set(settings.attributionText))
      .catch(() => this.attribution.set(ARASAAC_ATTRIBUTION));
    const params = toSignal(inject(ActivatedRoute).queryParamMap);
    afterRenderEffect(() => {
      if (
        params()?.get('auto') === '1' &&
        this.session.preview() &&
        this.attribution() !== undefined
      ) {
        void this.print();
      }
    });
  }

  protected async print(): Promise<void> {
    const images = this.element.nativeElement.querySelectorAll('img');
    await Promise.allSettled([
      document.fonts?.ready,
      ...Array.from(images, (image) => image.decode?.()),
    ]);
    if (!this.destroyRef.destroyed) window.print();
  }
}
