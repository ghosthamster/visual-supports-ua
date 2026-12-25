import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { liveQuerySignal } from '../../core/live-query-signal';
import type { ChildProfile } from '../../core/models';
import { saveErrorMessage } from '../../core/storage-errors';
import { rememberRemovalFocus, swallowClicksBriefly } from '../../core/removal-focus';
import { RemovalStatus } from '../../core/services/removal-status';
import { UndoOffer } from '../../core/undo-offer';
import { KidHomeStore } from '../kid-home/kid-home-store';
import {
  ChildProfileRepository,
  type ProfileDetails,
} from '../../core/services/child-profile-repository';

@Component({
  selector: 'app-profile-panel',
  imports: [FormsModule, UndoOffer],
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
  private readonly kidHome = inject(KidHomeStore);
  private readonly status = inject(RemovalStatus);
  private readonly profilesQuery = liveQuerySignal(this.repo.profiles, { fallback: [] });
  protected readonly profiles = computed(() => this.profilesQuery.value() ?? []);
  /** True when the saved profiles could not be read (private mode, blocked storage). */
  protected readonly loadFailed = this.profilesQuery.failed;
  protected readonly current = signal<ChildProfile | undefined>(undefined);
  protected readonly hasOwnTiles = computed(() =>
    this.kidHome.sets().has(this.current()?.id ?? ''),
  );
  protected readonly draft = signal<ProfileDetails | undefined>(undefined);
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  /** The «Видалити» button that opened the confirm dialog: focus moves to a neighbour row. */
  private deleteTrigger: EventTarget | null = null;

  protected open(dialog: HTMLDialogElement, profile?: ChildProfile, trigger?: EventTarget | null) {
    this.deleteTrigger = trigger ?? null;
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
    const restoreFocus = details
      ? undefined
      : rememberRemovalFocus(this.deleteTrigger, '.divided', '#profiles');
    try {
      if (details && profile) await this.repo.update(profile.id, details);
      else if (details) await this.repo.create(details);
      else if (profile) await this.remove(profile);
      dialog.close();
      if (restoreFocus) swallowClicksBriefly();
      restoreFocus?.();
    } catch (error) {
      this.error.set(
        saveErrorMessage(error, 'Не вдалося зберегти зміни профілю. Спробуйте ще раз.'),
      );
    } finally {
      this.busy.set(false);
    }
  }

  /** The child's own tiles of the child screen go, and come back, with the profile. */
  private async remove({ id, displayName }: ChildProfile): Promise<void> {
    const owner = this.status.owner();
    const undo = await this.repo.delete(id);
    const tiles = this.kidHome.dropSet(id);
    this.status.announce(
      `Профіль «${displayName}» видалено.`,
      owner,
      undo &&
        (async () => {
          const restored = await undo();
          if (restored && tiles && !this.kidHome.sets().has(id)) this.kidHome.setTiles(tiles, id);
          return restored;
        }),
    );
  }
}
