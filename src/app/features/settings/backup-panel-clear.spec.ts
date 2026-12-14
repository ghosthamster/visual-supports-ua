import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VOICE_OFFLINE_STORAGE_KEY } from '../../core/services/voice-download.service';
import { VOICE_STORAGE_KEY } from '../../core/services/voice-settings.service';
import { BackupService } from '../../core/services/backup.service';
import { THEME_STORAGE_KEY } from '../../core/theme.service';
import { STORAGE_KEY as ACTIVITIES_KEY } from '../activities/activity-config';
import { CARD_SETS_PRINT_SETTINGS_KEY } from '../card-sets/card-sets.data';
import { STORAGE_KEY as GAMES_KEY } from '../games/game-config';
import { KID_HOME_STORAGE_KEY } from '../kid-home/kid-home-config';
import { KID_SESSION_STORAGE_KEY } from '../kid-home/kid-session';
import { WELCOME_DISMISSED_KEY } from '../library/welcome-state';
import { PAPER_KEY } from '../paper/paper-options';
import { TIMER_STORAGE_KEY } from '../timer/timer-settings';
import { BackupPanel } from './backup-panel';

/**
 * «Видалити всі дані» says that all local data is deleted. The IndexedDB part is covered by the
 * backup specs; this spec looks at what is left in `localStorage` and `sessionStorage`.
 *
 * The test titled `[B-5]` is a known bug, kept as `it.fails`: it passes while the bug exists and
 * starts failing (so somebody must turn it into a plain `it`) the day it is fixed.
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
    welcome: WELCOME_DISMISSED_KEY,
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

  it.fails(
    '[B-5] «delete all data» leaves games, activities, paper, timer, kid-home and other settings in the browser',
    async () => {
      await pressDeleteAll();
      expect(survivors()).toEqual([]);
    },
  );
});
