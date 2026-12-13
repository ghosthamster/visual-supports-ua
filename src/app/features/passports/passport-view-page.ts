import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  PASSPORT_IDENTITY_COLOR,
  PASSPORT_IDENTITY_TITLE,
  PASSPORT_SECTIONS,
  passportItemText,
  passportLabel,
  type PassportItem,
} from '../../core/passport';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { pickReadableTextColor } from '../boards/color-contrast';
import { PassportData } from './passport-data';

/** «Перегляд»: the passport on screen, every item with a button that reads it aloud. */
@Component({
  selector: 'app-passport-view-page',
  imports: [RouterLink],
  providers: [PassportData, UkSpeechService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './passport-view-page.html',
  styleUrl: './passport-view-page.scss',
})
export class PassportViewPage {
  private readonly route = inject(ActivatedRoute);
  private readonly speech = inject(UkSpeechService);
  protected readonly data = inject(PassportData);

  protected readonly identityTitle = PASSPORT_IDENTITY_TITLE;
  protected readonly identityColor = PASSPORT_IDENTITY_COLOR;
  protected readonly unavailable = this.speech.unavailable;
  /** Index of the item that was read last, to mark it. */
  protected readonly speaking = signal<string | null>(null);

  /** Only sections that have something to read. */
  protected readonly sections = computed(() => {
    const passport = this.data.passport();
    const labels = this.data.labels();
    if (!passport) return [];
    return PASSPORT_SECTIONS.flatMap((meta) => {
      const items = passport.sections[meta.id].flatMap((item, index) => {
        const text = passportItemText(item, labels);
        return text
          ? [{ key: `${meta.id}-${index}`, item, text, label: this.labelOf(item) }]
          : [];
      });
      return items.length ? [{ meta, items }] : [];
    });
  });
  protected readonly label = computed(() => {
    const passport = this.data.passport();
    return passport ? passportLabel(passport) : '';
  });

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      // Angular reuses this component when only the passport id changes.
      this.speech.stop();
      this.speaking.set(null);
      if (id) void this.data.load(id);
    });
  }

  protected textColor(hex: string): string {
    return pickReadableTextColor(hex) ?? '#ffffff';
  }

  /** Reads `text` aloud; an empty name or text is skipped. */
  protected speak(text: string, key: string): void {
    if (!text.trim()) return;
    this.speaking.set(key);
    this.speech.speak(text.trim());
  }

  protected readName(): void {
    const passport = this.data.passport();
    if (!passport?.name.trim()) return;
    const age = passport.age.trim();
    this.speak(`Мене звати ${passport.name.trim()}.${age ? ' ' + age + '.' : ''}`, 'name');
  }

  protected labelOf(item: PassportItem): string {
    return passportItemText(item, this.data.labels()).slice(0, 80);
  }
}
