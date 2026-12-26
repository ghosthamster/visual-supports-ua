import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { liveQuerySignal } from '../../core/live-query-signal';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { swallowTapBurst } from '../../core/repeated-tap';
import { RemovalStatus } from '../../core/services/removal-status';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { saveErrorMessage } from '../../core/storage-errors';
import { UndoOffer } from '../../core/undo-offer';
import { TalkBoard } from '../../core/talk-board';
import { createTalkTile } from '../kid-home/kid-home-config';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { ShareDialog } from '../share/share-dialog';
import { SymbolImage } from '../symbols/symbol-image';
import { starter, Topic, TOPICS } from './topics';
import { RevealAlert } from '../../core/reveal-alert';
import { savedFirst } from '../../core/saved-first';

@Component({
  selector: 'app-talk-list',
  imports: [NgTemplateOutlet, RevealAlert, RouterLink, ShareDialog, SymbolImage, UndoOffer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './talk.scss',
  template: `
    <header class="page-head">
      <div class="page-head__text">
        <h1>Дошки спілкування</h1>
        <p class="page-head__sub">
          Виберіть тему або створіть власну дошку. Дитина зможе показувати слова на папері чи
          торкатися їх на екрані.
        </p>
      </div>
      <div class="page-head__actions">
        <button type="button" class="vs-btn" [disabled]="busy()" (click)="create()">
          + Порожня дошка
        </button>
        <a class="vs-btn vs-btn--quiet" routerLink="/import">Відкрити надіслану</a>
      </div>
    </header>
    @if (loadFailed()) {
      <p role="alert">
        Не вдалося відкрити збережені дошки. Можливо, браузер блокує сховище (приватний режим) або
        інша вкладка із цим застосунком не дає його оновити. Закрийте інші вкладки й оновіть
        сторінку.
      </p>
    }
    @if (error()) {
      <p role="alert" appRevealAlert>{{ error() }}</p>
    }
    <!-- Saved boards come first once there are some; a new teacher starts with the topics. -->
    <!-- The topics are rendered once, in one place, so they keep their elements (and focus) when the
         first saved board arrives; only the saved section moves in front of them. -->
    <!-- Outside the moving sections, so the live region exists before any message. -->
    <app-undo-offer thing="дошку" heading="saved-heading" />
    @if (savedFirst()) {
      <ng-container *ngTemplateOutlet="savedSection" />
    }
    <ng-container *ngTemplateOutlet="readySection" />
    @if (!savedFirst()) {
      <ng-container *ngTemplateOutlet="savedSection" />
    }

    <ng-template #readySection>
      <h2>Готові теми</h2>
      <div class="topics">
        @for (topic of topics; track topic.title) {
          <button
            type="button"
            class="topic vs-card vs-card--interactive"
            [disabled]="busy()"
            (click)="create(topic)"
          >
            <app-symbol-image [symbol]="topic.picture" />
            <span
              >{{ topic.title }}
              @if ($first) {
                <small>Почніть звідси</small>
              }
            </span>
          </button>
        }
      </div>
    </ng-template>

    <ng-template #savedSection>
      <h2 id="saved-heading">Збережені дошки</h2>
      @for (board of boards(); track board.id) {
        <div class="row saved vs-card">
          <a class="saved-title" [routerLink]="['/talk', board.id]"
            >{{ board.title }} · {{ board.size }}</a
          >
          <div class="saved-actions">
            <a
              class="vs-btn vs-btn--secondary"
              [attr.aria-label]="'Показати дошку «' + board.title + '»'"
              [routerLink]="['/talk', board.id, 'show']"
            >
              Показати
            </a>
            <a
              class="vs-btn vs-btn--quiet"
              [attr.aria-label]="'Друк дошки «' + board.title + '»'"
              [routerLink]="['/talk', board.id]"
              [queryParams]="{ print: 1 }"
            >
              Друк
            </a>
            <button
              type="button"
              class="vs-btn vs-btn--quiet"
              [attr.aria-disabled]="busy()"
              [attr.aria-label]="'Дублювати дошку «' + board.title + '»'"
              (click)="duplicate(board, $event)"
            >
              Дублювати
            </button>
            <button
              type="button"
              class="vs-btn vs-btn--quiet"
              [attr.aria-label]="'Поділитися дошкою «' + board.title + '»'"
              (click)="share.open()"
            >
              Поділитися
            </button>
            <button
              type="button"
              class="vs-btn vs-btn--quiet vs-btn--danger"
              [attr.aria-label]="'Видалити «' + board.title + '»'"
              (click)="confirm.showModal()"
            >
              Видалити
            </button>
          </div>
          <app-share-dialog #share [talkBoard]="board" />
          <dialog
            #confirm
            class="confirm-dialog"
            [attr.aria-label]="'Видалити дошку «' + board.title + '»'"
            (cancel)="busy() ? $event.preventDefault() : undefined"
          >
            <h3>Видалити дошку «{{ board.title }}»?</h3>
            <p>Повернути її можна буде лише одразу, поки відкрита ця сторінка.</p>
            <div class="confirm-actions">
              <button
                type="button"
                class="vs-btn vs-btn--secondary"
                [disabled]="busy()"
                (click)="confirm.close()"
              >
                Скасувати
              </button>
              <button
                type="button"
                class="vs-btn vs-btn--danger"
                [disabled]="busy()"
                (click)="remove(board, $event, confirm)"
              >
                Видалити
              </button>
            </div>
          </dialog>
        </div>
      } @empty {
        @if (boards()) {
          <p>Тут з’являться створені на цьому пристрої дошки.</p>
        }
      }
    </ng-template>
  `,
})
export class TalkList {
  private readonly repo = inject(TalkBoardRepository);
  private readonly kidHome = inject(KidHomeStore);
  private readonly router = inject(Router);
  protected readonly topics = TOPICS.map((topic) => ({
    ...topic,
    picture: starter(topic).pictures[topic.preview],
  }));
  private readonly boardsQuery = liveQuerySignal<TalkBoard[]>(this.repo.boards);
  protected readonly boards = this.boardsQuery.value;
  protected readonly loadFailed = this.boardsQuery.failed;
  /** Saved items come first once there are some; see savedFirst. */
  protected readonly savedFirst = savedFirst(this.boards);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly status = inject(RemovalStatus);

  protected async create(topic?: Topic) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const preset = topic && starter(topic);
      const board = await this.repo.create(topic?.title, preset?.cells, preset?.pictures);
      await this.router.navigate(['/talk', board.id]);
    } catch (error) {
      this.error.set(
        saveErrorMessage(
          error,
          'Не вдалося створити дошку. Перевірте, чи є вільне місце на пристрої.',
        ),
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected async duplicate(board: TalkBoard, tap: Event): Promise<void> {
    if (this.busy()) return;
    // The second tap of a double tap must not make another copy.
    swallowTapBurst(document, tap);
    this.busy.set(true);
    this.error.set('');
    // The page that is showing the status line now; a late message must not reach another page.
    const statusOwner = this.status.owner();
    try {
      await this.repo.duplicate(board.id);
      this.status.note(`Копію дошки «${board.title}» створено.`, statusOwner);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося створити копію дошки.'));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * `dialog` is the confirm dialog: it stays open (its button disabled) until the delete is done,
   * so a double click on «Видалити» cannot reach the link lying under it.
   */
  protected async remove(board: TalkBoard, event: Event, dialog: HTMLDialogElement) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const restoreFocus = rememberRemovalFocus(event.target, '.saved', '#saved-heading');
    const statusOwner = this.status.owner();
    let deleted = false;
    try {
      const keepTile = this.kidHome.keepTile(createTalkTile(board.id).id);
      const undo = keepTile(await this.repo.delete(board.id));
      deleted = true;
      this.status.announce(`Дошку «${board.title}» видалено.`, statusOwner, undo);
    } catch (error) {
      this.error.set(saveErrorMessage(error, 'Не вдалося видалити дошку.'));
    } finally {
      this.busy.set(false);
      dialog.close();
      if (deleted) {
        // A second click of a double click must not reach the page under the closing dialog.
        swallowClicksBriefly();
        restoreFocus();
      }
    }
  }
}
