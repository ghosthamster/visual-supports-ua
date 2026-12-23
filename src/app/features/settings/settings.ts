import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, from, map, of } from 'rxjs';
import { type AppSettings, HAIR_OPTIONS, SKIN_OPTIONS } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SettingsService } from '../../core/services/settings.service';
import { BackupPanel } from './backup-panel';
import { NumberShapePanel } from './number-shape-panel';
import { OfflineVoicePanel } from './offline-voice-panel';
import { ProfilePanel } from './profile-panel';
import { VoicePanel } from './voice-panel';
import { saveErrorMessage } from '../../core/storage-errors';

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    BackupPanel,
    NumberShapePanel,
    OfflineVoicePanel,
    ProfilePanel,
    RouterLink,
    VoicePanel,
  ],
  templateUrl: './settings.html',
  styleUrls: ['../library/controls.scss', './panel.scss', './settings.scss'],
})
export class Settings {
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly settings = inject(SettingsService);
  private readonly profilesRepo = inject(ChildProfileRepository, { optional: true });
  protected readonly draft = signal<AppSettings | undefined>(undefined);
  protected readonly error = signal('');
  protected readonly saved = signal(false);
  protected readonly busy = signal(false);
  private readonly profilesLoaded = this.profilesRepo
    ? toSignal(
        from(this.profilesRepo.profiles).pipe(
          map(() => true),
          catchError(() => of(true)),
        ),
        { initialValue: false },
      )
    : signal(true);
  private readonly fragmentTarget = signal<{ id: string; seq: number } | null>(null);
  private readonly contentReady = computed(
    () => (this.draft() !== undefined || this.error() !== '') && this.profilesLoaded(),
  );
  private lastScrolledSeq = 0;
  /** Shortcuts at the top: the page is long. Backup comes before the number-shape panel, which loads
   * later; a panel above #backup would push it down after the jump scroll. */
  protected readonly sections = [
    { id: 'defaults', title: 'Нові дошки' },
    { id: 'profiles', title: 'Профілі дітей' },
    { id: 'voice', title: 'Голос' },
    { id: 'offline-voice', title: 'Голос без інтернету' },
    { id: 'backup', title: 'Резервна копія' },
    { id: 'number-shapes', title: 'Набір числових фігур' },
  ] as const;
  protected readonly skins = SKIN_OPTIONS;
  protected readonly hair = HAIR_OPTIONS;
  protected readonly skinNames = {
    white: 'Світлий',
    black: 'Темний',
    assian: 'Світло-золотистий',
    mulatto: 'Світло-коричневий',
    aztec: 'Смаглявий',
  };
  protected readonly hairNames = {
    blonde: 'Біляве',
    brown: 'Каштанове',
    darkBrown: 'Темно-каштанове',
    gray: 'Сиве',
    darkGray: 'Темно-сіре',
    red: 'Руде',
    black: 'Чорне',
  };

  constructor() {
    void this.load();

    let seq = 0;
    this.route?.fragment.pipe(takeUntilDestroyed()).subscribe((fragment) => {
      this.fragmentTarget.set(fragment ? { id: fragment, seq: ++seq } : null);
    });

    afterRenderEffect(() => {
      const targetFragment = this.fragmentTarget();
      if (!targetFragment || !this.contentReady() || targetFragment.seq === this.lastScrolledSeq) {
        return;
      }
      const target = this.document.getElementById(targetFragment.id);
      if (!target || !this.host.nativeElement.contains(target)) {
        return;
      }
      this.lastScrolledSeq = targetFragment.seq;
      target.scrollIntoView?.({ behavior: 'auto', block: 'start' });
      target.focus({ preventScroll: true });
    });
  }

  protected jump(id: string): void {
    const target = this.document.getElementById(id);
    if (!target || !this.host.nativeElement.contains(target)) return;
    target.scrollIntoView?.({ behavior: 'auto', block: 'start' });
    target.focus({ preventScroll: true });
  }

  protected async load() {
    this.error.set('');
    this.saved.set(false);
    this.draft.set(undefined);
    try {
      this.draft.set(await this.settings.load());
    } catch {
      this.error.set('Не вдалося завантажити налаштування.');
    }
  }

  protected async save(value: AppSettings) {
    if (this.busy()) return;
    this.busy.set(true);
    this.saved.set(false);
    this.error.set('');
    try {
      await this.settings.save({ ...value });
      this.saved.set(true);
    } catch (error) {
      this.error.set(
        saveErrorMessage(error, 'Не вдалося зберегти налаштування. Спробуйте ще раз.'),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
