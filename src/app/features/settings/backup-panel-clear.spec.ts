import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VOICE_OFFLINE_STORAGE_KEY } from '../../core/services/voice-download.service';
import { VOICE_STORAGE_KEY } from '../../core/services/voice-settings.service';
import { BackupService } from '../../core/services/backup.service';
import { BACKUP_REMINDER_KEY } from '../../core/services/backup-reminder';
import { THEME_STORAGE_KEY } from '../../core/theme.service';
import { STORAGE_KEY as ACTIVITIES_KEY } from '../activities/activity-config';
import { CARD_SET_CHANGES_KEY } from '../card-sets/card-set-changes';
import { CARD_SETS_PRINT_SETTINGS_KEY } from '../card-sets/card-sets.data';
import { STORAGE_KEY as GAMES_KEY } from '../games/game-config';
import { KID_HOME_STORAGE_KEY } from '../kid-home/kid-home-config';
import { KID_SESSION_STORAGE_KEY } from '../kid-home/kid-session';
import { WELCOME_DISMISSED_KEY } from '../library/welcome-state';
import { PAPER_KEY } from '../paper/paper-options';
import { TIMER_STORAGE_KEY } from '../timer/timer-settings';
import { createTimerTile } from '../kid-home/kid-home-config';
import { KidHomeStore } from '../kid-home/kid-home-store';
import { KidSession } from '../kid-home/kid-session';
import { WelcomeState } from '../library/welcome-state';
import { VoiceDownloadService } from '../../core/services/voice-download.service';
import { BackupPanel } from './backup-panel';

/**
 * «Видалити всі дані» says that all local data is deleted. The IndexedDB part is covered by the
 * backup specs; this spec looks at what is left in `localStorage` and `sessionStorage`.
 *
 * The `[B-5]` test once documented a bug (keys were left behind). It stays as a guard.
 */
describe('«Видалити всі дані» and browser storage', () => {
  const clearAll = vi.fn(() => Promise.resolve());
  /** Every key the app writes; the owner of each is named in its module. */
  const local = {
    theme: THEME_STORAGE_KEY,
    voice: VOICE_STORAGE_KEY,
    'offline voice marker': VOICE_OFFLINE_STORAGE_KEY,
    'kid home': KID_HOME_STORAGE_KEY,
    timer: TIMER_STORAGE_KEY,
    paper: PAPER_KEY,
    games: GAMES_KEY,
    activities: ACTIVITIES_KEY,
    'card sets print settings': CARD_SETS_PRINT_SETTINGS_KEY,
    'card set changes': CARD_SET_CHANGES_KEY,
    welcome: WELCOME_DISMISSED_KEY,
    'backup reminder': BACKUP_REMINDER_KEY,
  };
  const session = { 'kid session': KID_SESSION_STORAGE_KEY };

  async function pressDeleteAll() {
    const fixture = TestBed.createComponent(BackupPanel);
    const panel = fixture.componentInstance as unknown as {
      typed: { set(value: string): void };
      clear(dialog: HTMLDialogElement): Promise<void> | undefined;
    };
    panel.typed.set('ВИДАЛИТИ');
    await panel.clear({ close: vi.fn() } as unknown as HTMLDialogElement);
  }
  /** The theme goes back to «auto», which the theme service stores; that is a reset, not a leftover. */
  const left = (storage: Storage, key: string) =>
    storage.getItem(key) !== null &&
    !(key === THEME_STORAGE_KEY && storage.getItem(key) === 'auto');
  const survivors = () =>
    [
      ...Object.entries(local).filter(([, key]) => left(localStorage, key)),
      ...Object.entries(session).filter(([, key]) => left(sessionStorage, key)),
    ].map(([name]) => name);

  beforeEach(() => {
    clearAll.mockClear();
    TestBed.configureTestingModule({
      providers: [{ provide: BackupService, useValue: { clearAll } }],
    });
    for (const key of Object.values(local)) localStorage.setItem(key, '{"x":1}');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    for (const key of Object.values(session)) sessionStorage.setItem(key, '1');
  });
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('removes the database, the theme and the read-aloud voice', async () => {
    await pressDeleteAll();
    expect(clearAll).toHaveBeenCalledOnce();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('auto');
    expect(localStorage.getItem(VOICE_STORAGE_KEY)).toBeNull();
  });

  it('[B-5] «delete all data» removes games, activities, paper, timer, kid-home and other settings from the browser', async () => {
    await pressDeleteAll();
    expect(survivors()).toEqual([]);
  });

  it('also resets what the app keeps in memory, so open lists refresh without a reload', async () => {
    const kidHome = TestBed.inject(KidHomeStore);
    kidHome.setTiles([createTimerTile(60)]);
    expect(kidHome.tiles().length).toBeGreaterThan(0);
    const session = TestBed.inject(KidSession);
    session.start();
    const welcome = TestBed.inject(WelcomeState);
    welcome.dismiss();
    const download = TestBed.inject(VoiceDownloadService);
    download.complete.set(true);

    await pressDeleteAll();

    expect(kidHome.tiles()).toEqual([]);
    expect(session.active()).toBe(false);
    expect(welcome.isDismissed()).toBe(false);
    expect(download.complete()).toBe(false);
  });
});
