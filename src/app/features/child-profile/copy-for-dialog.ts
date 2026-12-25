import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { ChildProfile } from '../../core/models';
import { swallowClicksBriefly } from '../../core/removal-focus';
import { counted } from '../../core/silent-words';
import { words } from '../../core/text-match';

/** The children to make copies for, one copy each; null is a copy without a child. */
export type CopiesFor = readonly (string | null)[];

/**
 * «Для кого копія?»: one tap on a child makes the copy. Shown only where there are profiles; the
 * other children come first, because a copy is mostly made for one of them. «Кільком дітям одразу»
 * turns the names into checkboxes, for a class that shares one schedule.
 */
@Component({
  selector: 'app-copy-for-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../library/controls.scss',
  styles: `
    /* A whole class is long: only the names scroll, so what to do with them stays in view. */
    .choices {
      display: grid;
      gap: var(--space-2, 8px);
      max-height: max(12rem, 100vh - 24rem);
      max-height: max(12rem, 100svh - 24rem);
      overflow-y: auto;
      /* Room for the focus ring, which the scrolling box would cut off. */
      margin: -6px;
      padding: 6px;
    }
    dialog[open],
    .choices {
      grid-template-columns: minmax(0, 1fr);
    }
    .choices button {
      justify-content: flex-start;
      text-align: start;
    }
    .check {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
      min-height: var(--touch-target-min, 56px);
      cursor: pointer;
    }
    .check input {
      flex: none;
      width: 1.75rem;
      height: 1.75rem;
      min-height: 0;
      accent-color: var(--primary);
    }
  `,
  template: `
    <dialog #dialog aria-label="Для кого копія?" (close)="reset()">
      <h2>Для кого копія?</h2>
      @if (several()) {
        <button #all type="button" (click)="toggleAll()">
          {{ allTicked() ? 'Зняти всі позначки' : 'Позначити всіх' }}
        </button>
        <div class="choices" role="group" aria-label="Діти">
          @for (child of others(); track child.id) {
            <label class="check">
              <input
                type="checkbox"
                [checked]="ticked().has(child.id)"
                (change)="toggle(child.id)"
              />
              {{ child.displayName }}
            </label>
          }
        </div>
        <button type="button" class="primary" [disabled]="!chosen().length" (click)="pickTicked()">
          {{ makeText() }}
        </button>
      } @else {
        <div class="choices">
          @for (choice of choices(); track choice.id) {
            <!-- Without the attribute the dialog gives the focus to the box that scrolls. -->
            <button type="button" [attr.autofocus]="$first ? '' : null" (click)="pick([choice.id])">
              {{ choice.text }}
            </button>
          }
        </div>
        @if (others().length > 1) {
          <button type="button" class="quiet" (click)="chooseSeveral()">
            Кільком дітям одразу
          </button>
        }
      }
      <button type="button" class="quiet" (click)="dialog.close()">Скасувати</button>
    </dialog>
  `,
})
export class CopyForDialog {
  readonly profiles = input.required<readonly ChildProfile[]>();
  /** The child the original belongs to. */
  readonly current = input<string>();
  readonly picked = output<CopiesFor>();

  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly all = viewChild<ElementRef<HTMLButtonElement>>('all');
  protected readonly several = signal(false);
  protected readonly ticked = signal<ReadonlySet<string>>(new Set());
  /** The child of the original has it already, so several copies are for the others. */
  protected readonly others = computed(() =>
    this.profiles().filter(({ id }) => id !== this.current()),
  );
  protected readonly choices = computed(() => {
    const own = this.profiles().find(({ id }) => id === this.current());
    return [
      ...this.others().map((p) => ({ id: p.id as string | null, text: p.displayName })),
      ...(own ? [{ id: own.id, text: `${own.displayName} (ще одна копія)` }] : []),
      { id: null, text: 'Без профілю' },
    ];
  });
  /** In the order of the list; a child deleted in another tab meanwhile drops out. */
  protected readonly chosen = computed(() =>
    this.others()
      .map(({ id }) => id)
      .filter((id) => this.ticked().has(id)),
  );
  protected readonly allTicked = computed(() => this.chosen().length === this.others().length);
  protected readonly makeText = computed(() => {
    const count = this.chosen().length;
    return count ? `Створити ${counted(count, COPIES)}` : 'Створити копії';
  });

  open(): void {
    this.dialog().nativeElement.showModal();
    // The second click of a double click on «Дублювати» must not land on a child's name.
    swallowClicksBriefly();
  }

  protected chooseSeveral(): void {
    this.several.set(true);
    // The second click of a double click must not tick the child that comes under the pointer.
    swallowClicksBriefly();
    afterNextRender(() => this.all()?.nativeElement.focus(), { injector: this.injector });
  }

  protected toggle(id: string): void {
    this.ticked.update((ticked) => {
      const next = new Set(ticked);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected toggleAll(): void {
    this.ticked.set(new Set(this.allTicked() ? [] : this.others().map(({ id }) => id)));
  }

  protected pickTicked(): void {
    const chosen = this.chosen();
    if (chosen.length) this.pick(chosen);
  }

  protected pick(ids: CopiesFor): void {
    this.dialog().nativeElement.close();
    // The second click of a double click must not reach the page under the dialog.
    swallowClicksBriefly();
    this.picked.emit(ids);
  }

  /** The next copy starts with one tap for one child again. */
  protected reset(): void {
    this.several.set(false);
    this.ticked.set(new Set());
  }
}

const COPIES = ['копію', 'копії', 'копій'] as const;
/** More names than this would fill a phone's screen: the first ones and a number say enough. */
const MAX_NAMED = 5;

/** What follows a name in its other case forms: «Максима», «Максимові», «Соні», «Сонин». */
const nameEnding = /^(?:[аяоеуюиіїй]|[оеє][мюї]|[оеє]ві|і[вй]|ин[аеуі]?|ов[аеуі]?)$/u;

/** True when a title has the child's name in it; each word of a longer name counts. */
function hasName(title: string, name: string): boolean {
  const titleWords = words(title);
  return words(name).some((part) => {
    // «Соня» → «Сон»: an ending must follow, or the board «Сон» would seem to name the child.
    const stem = part.length > 2 ? part.replace(/[аяоеій]$/u, '') : part;
    return titleWords.some(
      (word) =>
        word === part ||
        (part.length > 2 && word.startsWith(stem) && nameEnding.test(word.slice(stem.length))),
    );
  });
}

/** The status line after a copy. A title that names the first child is left to the teacher. */
export function copyMadeText(
  thing: 'дошки' | 'історії',
  original: { title: string; childProfileId?: string },
  profiles: readonly ChildProfile[],
  copiesFor?: CopiesFor,
): string {
  const name = (id?: string | null) => profiles.find((p) => p.id === id)?.displayName;
  const several = !!copiesFor && copiesFor.length > 1;
  let text: string;
  if (several) {
    const names = copiesFor.map((id) => `«${name(id) ?? 'Без профілю'}»`);
    const listed = names.length > MAX_NAMED ? names.slice(0, MAX_NAMED - 1) : names;
    const rest = names.length - listed.length;
    text =
      `Створено ${counted(names.length, COPIES)} ${thing} «${original.title}»: ` +
      `для профілів ${listed.join(', ')}${rest ? ` та ще ${rest}` : ''}.`;
  } else {
    const made = `Копію ${thing} «${original.title}» створено`;
    if (!copiesFor || (copiesFor[0] ?? undefined) === original.childProfileId) return `${made}.`;
    const child = name(copiesFor[0]);
    text = `${made} ${child ? `для профілю «${child}»` : 'без профілю'}.`;
  }
  const old = name(original.childProfileId);
  return old && hasName(original.title, old)
    ? `${text} У назві лишилося ім’я «${old}»: за потреби перейменуйте ${several ? 'копії' : 'копію'}.`
    : text;
}
