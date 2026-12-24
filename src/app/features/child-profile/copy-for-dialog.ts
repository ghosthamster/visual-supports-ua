import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { ChildProfile } from '../../core/models';
import { swallowClicksBriefly } from '../../core/removal-focus';
import { dictionaryKey, words } from '../../core/text-match';

/**
 * «Для кого копія?»: one tap on a child makes the copy. Shown only where there are profiles; the
 * other children come first, because a copy is mostly made for one of them.
 */
@Component({
  selector: 'app-copy-for-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../library/controls.scss',
  styles: `
    .choices {
      display: grid;
      gap: var(--space-2, 8px);
    }
    .choices button {
      justify-content: flex-start;
      text-align: start;
    }
  `,
  template: `
    <dialog #dialog aria-label="Для кого копія?">
      <h2>Для кого копія?</h2>
      <div class="choices">
        @for (choice of choices(); track choice.id) {
          <button type="button" (click)="pick(choice.id)">{{ choice.text }}</button>
        }
      </div>
      <button type="button" class="quiet" (click)="dialog.close()">Скасувати</button>
    </dialog>
  `,
})
export class CopyForDialog {
  readonly profiles = input.required<readonly ChildProfile[]>();
  /** The child the original belongs to. */
  readonly current = input<string>();
  /** The id of the chosen child; null for a copy without a child. */
  readonly picked = output<string | null>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly choices = computed(() => {
    const none = { id: null as string | null, text: 'Без профілю' };
    const children = this.profiles().map((p) => ({
      id: p.id as string | null,
      text: p.displayName,
    }));
    const own = children.find(({ id }) => id === this.current());
    const others = children.filter((child) => child !== own);
    return own
      ? [...others, { ...own, text: `${own.text} (ще одна копія)` }, none]
      : [...others, none];
  });

  open(): void {
    this.dialog().nativeElement.showModal();
  }

  protected pick(id: string | null): void {
    this.dialog().nativeElement.close();
    // The second click of a double click must not reach the page under the dialog.
    swallowClicksBriefly();
    this.picked.emit(id);
  }
}

/** The status line after a copy. A title that names the first child is left to the teacher. */
export function copyMadeText(
  thing: 'дошки' | 'історії',
  original: { title: string; childProfileId?: string },
  profiles: readonly ChildProfile[],
  copyFor?: string | null,
): string {
  const made = `Копію ${thing} «${original.title}» створено`;
  if (copyFor === undefined || (copyFor ?? undefined) === original.childProfileId)
    return `${made}.`;
  const name = (id?: string | null) => profiles.find((p) => p.id === id)?.displayName;
  const child = name(copyFor);
  const text = `${made} ${child ? `для профілю «${child}»` : 'без профілю'}.`;
  const old = name(original.childProfileId);
  const named = !!old && words(original.title).some((word) => word.startsWith(dictionaryKey(old)));
  return named ? `${text} У назві лишилося ім’я «${old}»: за потреби перейменуйте копію.` : text;
}
