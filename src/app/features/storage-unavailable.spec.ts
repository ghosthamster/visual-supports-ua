import { type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_QUERY_TIMEOUT_MS } from '../core/live-query-signal';
import { setupTestDb } from '../core/services/test-db';
import { ChildProfileRepository } from '../core/services/child-profile-repository';
import { KeyringRepository } from '../core/services/keyring-repository';
import { PassportRepository } from '../core/services/passport-repository';
import { ScaleRepository } from '../core/services/scale-repository';
import { StoryRepository } from '../core/services/story-repository';
import { TalkBoardRepository } from '../core/services/talk-board-repository';
import { KeyringsListPage } from './keyrings/keyrings-list-page';
import { PassportsListPage } from './passports/passports-list-page';
import { ScalesListPage } from './scales/scales-list-page';
import { ProfilePanel } from './settings/profile-panel';
import { StoriesListPage } from './stories/stories-list-page';
import { TalkList } from './talk/talk-list';

/**
 * When IndexedDB is unavailable (private mode, an upgrade another tab blocks) a Dexie live query
 * either errors or stays silent. A page must neither crash nor stay blank: it says what happened.
 */
describe('list pages without a working database', () => {
  const failing = () => throwError(() => new Error('database is closed'));

  const pages: [string, Type<unknown>, string][] = [
    ['stories', StoriesListPage, 'Не вдалося відкрити збережені історії'],
    ['scales', ScalesListPage, 'Не вдалося відкрити збережені шкали'],
    ['keyrings', KeyringsListPage, 'Не вдалося відкрити збережені набори'],
    ['passports', PassportsListPage, 'Не вдалося відкрити збережені паспорти'],
    ['talk boards', TalkList, 'Не вдалося відкрити збережені дошки'],
  ];

  function configure(page: string, source: () => unknown) {
    setupTestDb();
    const stubs = {
      stories: [StoryRepository, { stories: source(), create: vi.fn() }],
      scales: [ScaleRepository, { scales: source(), create: vi.fn() }],
      keyrings: [KeyringRepository, { sets: source(), create: vi.fn() }],
      passports: [PassportRepository, { passports: source(), create: vi.fn() }],
      'talk boards': [TalkBoardRepository, { boards: source(), create: vi.fn() }],
    } as const;
    const [token, value] = stubs[page as keyof typeof stubs];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: token, useValue: value },
        { provide: ChildProfileRepository, useValue: { profiles: source() } },
      ],
    });
  }

  async function render(component: Type<unknown>) {
    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const alerts = (root: HTMLElement) =>
    [...root.querySelectorAll('[role="alert"]')].map((el) => el.textContent?.replace(/\s+/g, ' '));

  describe.each(pages)('%s page', (name, component, message) => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => vi.useRealTimers());

    it('shows a clear message when reading the saved items fails', async () => {
      configure(name, failing);
      const root = await render(component);
      expect(alerts(root).join(' ')).toContain(message);
      expect(root.textContent).not.toContain('Завантажуємо');
      expect(root.textContent).not.toContain('Тут будуть ваші історії');
    });

    it('shows the same message when the database stays silent', async () => {
      configure(name, () => NEVER);
      const fixture = TestBed.createComponent(component);
      fixture.detectChanges();
      expect(alerts(fixture.nativeElement).join(' ')).not.toContain(message);
      await vi.advanceTimersByTimeAsync(LIVE_QUERY_TIMEOUT_MS);
      fixture.detectChanges();
      expect(alerts(fixture.nativeElement).join(' ')).toContain(message);
      expect(fixture.nativeElement.textContent).not.toContain('Завантажуємо');
    });
  });

  describe('profile list in the settings', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => vi.useRealTimers());

    it('does not crash when the profiles cannot be read, and says so', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: ChildProfileRepository, useValue: { profiles: failing() } }],
      });
      const root = await render(ProfilePanel);
      expect(root.querySelector('.profile')).toBeNull();
      expect(alerts(root).join(' ')).toContain('Не вдалося відкрити збережені профілі');
    });

    it('says so when the database stays silent', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: ChildProfileRepository, useValue: { profiles: NEVER } }],
      });
      const fixture = TestBed.createComponent(ProfilePanel);
      fixture.detectChanges();
      expect(alerts(fixture.nativeElement)).toEqual([]);
      await vi.advanceTimersByTimeAsync(LIVE_QUERY_TIMEOUT_MS);
      fixture.detectChanges();
      expect(alerts(fixture.nativeElement).join(' ')).toContain('збережені профілі');
    });
  });
});
