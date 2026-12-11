import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { ChildProfile } from '../../core/models';
import {
  ChildProfileRepository,
  type ProfileDetails,
} from '../../core/services/child-profile-repository';

@Component({
  selector: 'app-profile-panel',
  imports: [FormsModule],
  templateUrl: './profile-panel.html',
  styleUrls: ['../library/controls.scss', './panel.scss'],
  styles: `
    .swatch {
      border: var(--line);
      border-radius: 50%;
      width: 28px;
      height: 28px;
      flex: none;
    }
    .profile {
      flex-wrap: nowrap;
      min-width: 0;
    }
    input[type='color'] {
      padding: 5px;
      cursor: pointer;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePanel {
  private readonly repo = inject(ChildProfileRepository);
  protected readonly profiles = toSignal<ChildProfile[], ChildProfile[]>(this.repo.profiles, {
    initialValue: [],
  });
  protected readonly current = signal<ChildProfile | undefined>(undefined);
  protected readonly draft = signal<ProfileDetails | undefined>(undefined);
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected open(dialog: HTMLDialogElement, profile?: ChildProfile) {
    this.error.set('');
    this.current.set(profile);
    this.draft.set(
      profile
        ? { ...profile }
        : { displayName: '', boardColor: '#ffffff', preferredSymbolSize: 'M' },
    );
    dialog.showModal();
  }

  protected async submit(dialog: HTMLDialogElement, details?: ProfileDetails) {
    if (this.busy()) return;
    const profile = this.current();
    this.busy.set(true);
    this.error.set('');
    try {
      if (details && profile) await this.repo.update(profile.id, details);
      else if (details) await this.repo.create(details);
      else if (profile) await this.repo.delete(profile.id);
      dialog.close();
    } catch {
      this.error.set('Не вдалося зберегти зміни профілю. Спробуйте ще раз.');
    } finally {
      this.busy.set(false);
    }
  }
}
