import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HideBrokenPicture } from '../../core/hide-broken-picture';
import type { KeyringCard, KeyringSet } from '../../core/keyring';
import type { SymbolRecord } from '../../core/models';
import { KeyringRepository } from '../../core/services/keyring-repository';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { formatCardLabel, resolveCardFontStack } from '../card-sets/card-sets.data';
import { symbolImageUrls } from './keyring-images';

/** Show mode: the cards big on the screen, a tap reads the label aloud. */
@Component({
  selector: 'app-keyring-show-page',
  imports: [HideBrokenPicture, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <a class="vs-btn vs-btn--secondary" [routerLink]="backLink()">← Назад</a>
      @if (set(); as current) {
        <h1>{{ current.title }}</h1>
      }
    </div>

    @if (error()) {
      @if (!set()) {
        <h1>Не вдалося відкрити набір</h1>
      }
      <p role="alert">{{ error() }}</p>
    } @else if (set(); as current) {
      @if (!current.cards.length) {
        <p role="status">У наборі ще немає карток.</p>
      }
      <ul class="cards" data-one-press [style.font-family]="fontStack(current)">
        @for (card of current.cards; track card.id) {
          <li>
            <button type="button" class="card" (click)="speak(card)">
              @if (image(card); as url) {
                <img appHideBroken crossorigin="anonymous" [src]="url" alt="" />
              }
              <span class="label">{{ text(current, card) }}</span>
            </button>
          </li>
        }
      </ul>
    } @else {
      <p role="status">Відкриваємо набір…</p>
    }
  `,
  styleUrl: './keyring-show-page.scss',
  providers: [UkSpeechService],
})
export class KeyringShowPage {
  private readonly repo = inject(KeyringRepository);
  private readonly route = inject(ActivatedRoute);
  private readonly speech = inject(UkSpeechService);
  private generation = 0;

  protected readonly set = signal<KeyringSet | undefined>(undefined);
  protected readonly error = signal('');
  private readonly records = signal<ReadonlyMap<string, SymbolRecord>>(new Map());
  private readonly images = symbolImageUrls(this.records);
  protected readonly backLink = signal<string[]>(['/keyrings']);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('id');
      if (id) void this.load(id);
    });
  }

  protected image(card: KeyringCard): string | undefined {
    return card.symbolId ? this.images().get(card.symbolId) : undefined;
  }

  protected text(set: KeyringSet, card: KeyringCard): string {
    return formatCardLabel(card.label, set.letterCase);
  }

  protected fontStack(set: KeyringSet): string {
    return resolveCardFontStack(set.fontFamily);
  }

  protected speak(card: KeyringCard): void {
    this.speech.speak(card.label);
  }

  private async load(id: string): Promise<void> {
    const gen = ++this.generation;
    this.error.set('');
    this.set.set(undefined);
    this.backLink.set(['/keyrings', id]);
    try {
      const found = await this.repo.get(id);
      if (gen !== this.generation) return;
      if (!found) {
        this.error.set('Набір не знайдено. Можливо, його видалено.');
        return;
      }
      const pictures = await this.repo.pictures(found);
      if (gen !== this.generation) return;
      this.records.set(pictures);
      this.set.set(found);
    } catch {
      if (gen === this.generation) this.error.set('Не вдалося відкрити набір.');
    }
  }
}
