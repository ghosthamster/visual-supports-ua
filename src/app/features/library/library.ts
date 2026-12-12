import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, from, interval, map, of } from 'rxjs';
import type { Board, BoardType, ChildProfile } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { BoardCard } from './board-card';
import { templates } from './templates';
import { TemplateIllustration } from './template-illustration';

@Component({
  selector: 'app-library',
  imports: [BoardCard, RouterLink, TemplateIllustration],
  templateUrl: './library.html',
  styleUrls: ['./controls.scss', './library.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Library {
  private readonly repo = inject(BoardRepository);
  private readonly router = inject(Router);
  protected readonly templates = templates;
  protected readonly loadFailed = signal(false);
  protected readonly boards = toSignal<Board[]>(
    from(this.repo.boards).pipe(
      catchError(() => {
        // IndexedDB can be blocked or full (e.g. some private modes).
        this.loadFailed.set(true);
        return of([] as Board[]);
      }),
    ),
  );
  protected readonly profiles = toSignal<ChildProfile[], ChildProfile[]>(
    inject(ChildProfileRepository).profiles,
    {
      initialValue: [],
    },
  );
  protected readonly names = computed(
    () => new Map(this.profiles().map((p) => [p.id, p.displayName])),
  );
  protected readonly profileId = signal('');
  protected readonly selected = computed(() =>
    this.names().has(this.profileId()) ? this.profileId() : '',
  );
  protected readonly query = signal('');
  protected readonly creating = signal(false);
  protected readonly error = signal('');
  protected readonly now = toSignal(interval(60000).pipe(map(() => Date.now())), {
    initialValue: Date.now(),
  });
  protected readonly visible = computed(() => {
    const term = this.query().trim().toLocaleLowerCase('uk');
    const profile = this.selected();
    return this.boards()?.filter(
      (b) =>
        (!profile || b.childProfileId === profile) &&
        b.title.toLocaleLowerCase('uk').includes(term),
    );
  });

  protected async create(type: BoardType) {
    if (this.creating()) return;
    this.creating.set(true);
    this.error.set('');
    try {
      const childProfileId = this.selected();
      const board = childProfileId
        ? await this.repo.create(type, { childProfileId })
        : await this.repo.create(type);
      await this.router.navigate(['/board', board.id, 'edit']);
    } catch {
      this.error.set('Не вдалося створити або відкрити дошку. Перевірте збережені дошки.');
    } finally {
      this.creating.set(false);
    }
  }
}
