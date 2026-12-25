import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { AppSettings, SymbolRecord } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { GAME_TOPICS } from '../games/game-topics';
import { configOf, vocabularyPicture, type WorksheetContent } from './activity-config';
import { ActivitySheets } from './activity-sheets';
import { findBuiltinSequence } from './sequences';
import { worksheets } from './worksheets';

/** The sheets of a worksheet that is not stored here: one that a colleague has sent. */
@Component({
  selector: 'app-worksheet-preview',
  imports: [ActivitySheets],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (incomplete()) {
      <p role="status">
        У вашій версії застосунку немає частини цього завдання, тому воно може відрізнятися від
        надісланого. Підключіться до інтернету, оновіть сторінку й відкрийте його ще раз.
      </p>
    }
    @if (result().note; as note) {
      <p>{{ note }}</p>
    }
    @if (result().hint; as hint) {
      <p>{{ hint }} Це можна зробити після збереження.</p>
    } @else {
      <app-activity-sheets [pages]="result().pages" [options]="options()" [settings]="settings()" />
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class WorksheetPreview {
  readonly content = input.required<WorksheetContent>();
  /** The pictures that came with it. The dictionary words are found here. */
  readonly records = input.required<readonly SymbolRecord[]>();

  protected readonly settings = signal<AppSettings | undefined>(undefined);
  /** A word of the dictionary and a library picture can be the same one: like the page, it counts once. */
  private readonly config = computed(() => {
    const content = this.content();
    const symbols = this.symbols();
    const ids = content.pictures.map((key) => symbols.get(key)?.id ?? key);
    const pictures = content.pictures.filter((_, index) => ids.indexOf(ids[index]) === index);
    return configOf({ ...content, pictures });
  });
  protected readonly options = computed(() => this.config().options[this.config().kind]);
  private readonly words = computed(() => {
    const { pictures, settings } = this.content();
    return [
      ...pictures,
      ...(settings.categories ?? []).flatMap(({ image }) => image ?? []),
      ...(settings.sequencing?.customSteps ?? []).map(({ key }) => key),
      ...(settings.work?.then ? [settings.work.then] : []),
    ].filter((key) => key.startsWith('word:'));
  });
  private readonly symbols = computed(() => {
    const symbols = new Map(this.records().map((record) => [record.id, record]));
    for (const key of this.words()) {
      const record = vocabularyPicture(key);
      if (record) symbols.set(key, record);
    }
    return symbols;
  });
  /** A newer app may know words, topics and sequences that this one replaces or leaves out. */
  protected readonly incomplete = computed(() => {
    const { sorting, columns, sequencing } = this.content().settings;
    return (
      this.words().some((key) => !this.symbols().has(key)) ||
      (sorting?.source === 'topics' &&
        sorting.topics.slice(0, columns).some((id) => !GAME_TOPICS.some((t) => t.id === id))) ||
      (sequencing?.source === 'preset' && !findBuiltinSequence(sequencing.presetId))
    );
  });
  protected readonly result = computed(() =>
    worksheets(this.config(), this.symbols(), this.settings()?.letterCase),
  );

  constructor() {
    inject(SettingsService)
      .load()
      .then((settings) => this.settings.set(settings))
      .catch(() => undefined);
  }
}
