import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import type { Board, ChildProfile, Story } from '../../core/models';
import type { AppDb } from '../../core/db';
import { BoardRepository } from '../../core/services/board-repository';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { setupTestDb } from '../../core/services/test-db';
import type { TalkBoard } from '../../core/talk-board';
import { ShowSoundService } from '../boards/show-sound.service';
import { TIMER_STORAGE_KEY } from '../timer/timer-settings';
import { ScreenWakeLock } from '../timer/wake-lock.service';
import {
  createBoardTile,
  createStoryTile,
  createTalkTile,
  createTimerTile,
  loadKidHomeConfig,
  saveKidHomeConfig,
} from './kid-home-config';
import { ADULT_CHALLENGE_GENERATOR } from './adult-exit-dialog';
import { KidHomeStore } from './kid-home-store';
import { ADULT_EXIT_HOLD_MS, KidScreenPage } from './kid-screen-page';
import { KidSession } from './kid-session';
import { KidSetupPage } from './kid-setup-page';

async function waitFor<T>(check: () => T | null | undefined | false, label: string): Promise<T> {
  for (let i = 0; i < 60; i++) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

describe('Kid home pages and ?from=kid child modes', () => {
  let db: AppDb;
  let wakeLock: { acquire: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    wakeLock = {
      acquire: vi.fn(async () => true),
      release: vi.fn(async () => undefined),
    };
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };

    db = setupTestDb();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ScreenWakeLock, useValue: wakeLock },
        { provide: ADULT_CHALLENGE_GENERATOR, useValue: () => ({ a: 7, b: 5, answer: 12 }) },
      ],
    });
  });

  afterEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await db.delete();
    vi.restoreAllMocks();
  });

  async function seedData(): Promise<{
    profileA: ChildProfile;
    profileB: ChildProfile;
    boardA: Board;
    boardB: Board;
    storyA: Story;
    talk: TalkBoard;
  }> {
    const profileRepo = TestBed.inject(ChildProfileRepository);
    const boardRepo = TestBed.inject(BoardRepository);
    const storyRepo = TestBed.inject(StoryRepository);
    const talkRepo = TestBed.inject(TalkBoardRepository);

    const profileA = await profileRepo.create({
      displayName: 'Оленка',
      boardColor: '#e0f2fe',
      preferredSymbolSize: 'L',
    });
    const profileB = await profileRepo.create({
      displayName: 'Максим',
      boardColor: '#fef3c7',
      preferredSymbolSize: 'M',
    });

    const boardA = await boardRepo.create('firstThen', { childProfileId: profileA.id }, (b) => ({
      ...b,
      title: 'Ранковий план',
    }));
    const boardB = await boardRepo.create('choice', { childProfileId: profileB.id }, (b) => ({
      ...b,
      title: 'Вибір гри',
    }));
    const storyA = await storyRepo.create({ childProfileId: profileA.id }, (s) => ({
      ...s,
      title: 'Я мию руки',
      pages: [{ symbolIds: [], text: 'Я мию руки з милом.' }],
    }));
    const talk = await talkRepo.create('Урок', []);

    return { profileA, profileB, boardA, boardB, storyA, talk };
  }

  it('setup filters by child profile, adds, reorders, persists, and drops deleted items', async () => {
    const { profileA, boardA, storyA, talk } = await seedData();

    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/kid/setup', KidSetupPage);
    const root = harness.routeNativeElement as HTMLElement;

    await waitFor(
      () => root.textContent?.includes('Ранковий план') && root.textContent?.includes('Урок'),
      'picker items to load',
    );
    harness.detectChanges();

    // Filter by profile A: shows Olena's board & story, hides Maxim's board, keeps talk board.
    const select = root.querySelector<HTMLSelectElement>('select')!;
    select.value = profileA.id;
    select.dispatchEvent(new Event('change'));
    harness.detectChanges();

    expect(root.textContent).toContain('Ранковий план');
    expect(root.textContent).not.toContain('Вибір гри');
    expect(root.textContent).toContain('Я мию руки');
    expect(root.textContent).toContain('Урок');

    // Add board, story, talk board, and a 2-minute timer.
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Додати дошку «Ранковий план»"]')!
      .click();
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Додати історію «Я мию руки»"]')!
      .click();
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Додати дошку спілкування «Урок»"]')!
      .click();
    Array.from(root.querySelectorAll<HTMLButtonElement>('.preset-btn'))
      .find((b) => b.textContent?.trim() === '2 хв')!
      .click();
    harness.detectChanges();
    Array.from(root.querySelectorAll<HTMLButtonElement>('.timer-controls .pick-btn'))[0].click();
    harness.detectChanges();

    expect(loadKidHomeConfig().tiles.map((t) => t.id)).toEqual([
      `board:${boardA.id}`,
      `story:${storyA.id}`,
      `talk:${talk.id}`,
      'timer:120',
    ]);

    // Move story up to position 1 via keyboard-accessible button.
    const moveUpStory = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Перемістити «Я мию руки» вище"]',
    )!;
    moveUpStory.click();
    harness.detectChanges();

    expect(loadKidHomeConfig().tiles.map((t) => t.id)).toEqual([
      `story:${storyA.id}`,
      `board:${boardA.id}`,
      `talk:${talk.id}`,
      'timer:120',
    ]);

    // Deleting the board removes it gracefully from selected tiles and storage.
    await TestBed.inject(BoardRepository).delete(boardA.id);
    await waitFor(() => !root.textContent?.includes('Ранковий план'), 'deleted board pruned');
    harness.detectChanges();
    expect(loadKidHomeConfig().tiles.map((t) => t.id)).toEqual([
      `story:${storyA.id}`,
      `talk:${talk.id}`,
      'timer:120',
    ]);
    expect(page).toBeTruthy();
  });

  it('kid screen renders tiles, acquires/releases wake lock, hides deleted items, and opens/returns from child modes', async () => {
    const { boardA, storyA, talk } = await seedData();
    saveKidHomeConfig({
      tiles: [
        createBoardTile(boardA.id),
        createBoardTile('deleted-board-id'),
        createStoryTile(storyA.id),
        createTalkTile(talk.id),
        createTimerTile(180),
      ],
    });
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify({ durationSec: 600, sound: false }));

    const router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/kid', KidScreenPage);
    const root = harness.routeNativeElement as HTMLElement;

    await waitFor(
      () => root.querySelectorAll('.kid-tile').length === 4,
      '4 resolved tiles (deleted board skipped)',
    );
    harness.detectChanges();

    expect(wakeLock.acquire).toHaveBeenCalled();
    const tileTexts = Array.from(root.querySelectorAll('.kid-tile__label')).map((el) =>
      el.textContent?.trim(),
    );
    expect(tileTexts).toEqual(['Ранковий план', 'Я мию руки', 'Урок', 'Таймер · 3 хв']);

    // No editor links on /kid.
    expect(root.querySelectorAll('a')).toHaveLength(0);

    // 1. Open board show mode and exit -> returns to /kid.
    root.querySelectorAll<HTMLButtonElement>('.kid-tile')[0].click();
    await waitFor(() => router.url.includes(`/board/${boardA.id}/show?from=kid`), 'board show url');
    harness.detectChanges();
    expect(wakeLock.release).toHaveBeenCalled();
    await waitFor(
      () => harness.routeNativeElement?.querySelector('dialog.show-dialog'),
      'board show dialog',
    );
    harness.routeNativeElement!.querySelector('dialog.show-dialog')!.dispatchEvent(
      new Event('cancel', { cancelable: true }),
    );
    await waitFor(() => router.url === '/kid', 'return from board show to /kid');

    // 2. Open story reader and exit -> returns to /kid.
    await waitFor(() => harness.routeNativeElement?.querySelectorAll('.kid-tile').length === 4, 'kid tiles');
    harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('.kid-tile')[1].click();
    await waitFor(
      () => router.url.includes(`/stories/${storyA.id}/read?from=kid`),
      'story reader url',
    );
    await waitFor(
      () => harness.routeNativeElement?.querySelector('dialog.show-dialog'),
      'story reader dialog',
    );
    harness.routeNativeElement!.querySelector('dialog.show-dialog')!.dispatchEvent(
      new Event('cancel', { cancelable: true }),
    );
    await waitFor(() => router.url === '/kid', 'return from story reader to /kid');

    // 3. Open talk kid mode and exit -> returns to /kid.
    await waitFor(() => harness.routeNativeElement?.querySelectorAll('.kid-tile').length === 4, 'kid tiles');
    harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('.kid-tile')[2].click();
    await waitFor(() => router.url.includes(`/talk/${talk.id}/show?from=kid`), 'talk show url');
    await waitFor(
      () => harness.routeNativeElement?.querySelector('dialog.show-dialog'),
      'talk show dialog',
    );
    expect(harness.routeNativeElement!.querySelector('input')).toBeNull();
    harness.routeNativeElement!.querySelector('dialog.show-dialog')!.dispatchEvent(
      new Event('cancel', { cancelable: true }),
    );
    await waitFor(() => router.url === '/kid', 'return from talk show to /kid');

    // 4. Open timer tile -> auto-starts 3 min timer with no setup form, preserves saved timer duration, exits to /kid.
    const unlockSpy = vi.spyOn(ShowSoundService.prototype, 'unlock').mockImplementation(() => undefined);
    await waitFor(() => harness.routeNativeElement?.querySelectorAll('.kid-tile').length === 4, 'kid tiles');
    harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('.kid-tile')[3].click();
    await waitFor(() => router.url.includes('/timer?from=kid&duration=180'), 'timer kid url');
    await waitFor(
      () => harness.routeNativeElement?.querySelector('app-timer-run [role="timer"]'),
      'running timer',
    );
    expect(harness.routeNativeElement!.querySelector('form.setup')).toBeNull();
    expect(
      harness.routeNativeElement!.querySelector('[role="timer"]')?.getAttribute('aria-label'),
    ).toContain('3 хвилини');
    expect(JSON.parse(localStorage.getItem(TIMER_STORAGE_KEY)!).durationSec).toBe(600);
    expect(unlockSpy).toHaveBeenCalled();

    harness.routeNativeElement!.querySelector('dialog.show-dialog')!.dispatchEvent(
      new Event('cancel', { cancelable: true }),
    );
    await waitFor(() => router.url === '/kid', 'return from timer to /kid');

    // 5. Double-tap and Escape on /kid no longer exit; adult exit gate requires Enter/hold + math answer.
    await waitFor(
      () => harness.routeNativeElement?.querySelector<HTMLButtonElement>('.kid-exit-btn'),
      'kid exit button',
    );
    const exitBtn = harness.routeNativeElement!.querySelector<HTMLButtonElement>('.kid-exit-btn')!;
    exitBtn.click();
    exitBtn.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    harness.detectChanges();
    expect(router.url).toBe('/kid');

    // Keyboard Enter opens the «Вихід для дорослого» dialog.
    exitBtn.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    harness.detectChanges();
    const gateDialog = harness.routeNativeElement!.querySelector<HTMLDialogElement>(
      'dialog.adult-gate-dialog',
    )!;
    expect(gateDialog.open).toBe(true);

    // Wrong answer keeps the dialog open and stays on /kid.
    const answerInput = gateDialog.querySelector<HTMLInputElement>('input')!;
    const gateForm = gateDialog.querySelector<HTMLFormElement>('form')!;
    answerInput.value = '99';
    answerInput.dispatchEvent(new Event('input'));
    gateForm.dispatchEvent(new Event('submit', { cancelable: true }));
    harness.detectChanges();
    expect(gateDialog.open).toBe(true);
    expect(router.url).toBe('/kid');

    // Escape closes the dialog only and stays on /kid.
    gateDialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    harness.detectChanges();
    expect(gateDialog.open).toBe(false);
    expect(router.url).toBe('/kid');
    expect(TestBed.inject(KidSession).active()).toBe(true);

    // Reopen and provide the correct answer -> ends session and returns to /kid/setup.
    exitBtn.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    harness.detectChanges();
    answerInput.value = '12';
    answerInput.dispatchEvent(new Event('input'));
    gateForm.dispatchEvent(new Event('submit', { cancelable: true }));
    await waitFor(() => router.url === '/kid/setup', 'adult exit to /kid/setup');
    expect(TestBed.inject(KidSession).active()).toBe(false);
  });

  it('opens the adult exit gate after a 2-second press-and-hold and cancels if released early', async () => {
    vi.useFakeTimers();
    try {
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/kid', KidScreenPage);
      harness.detectChanges();

      const root = harness.routeNativeElement as HTMLElement;
      const exitBtn = root.querySelector<HTMLButtonElement>('.kid-exit-btn')!;
      const gateDialog = root.querySelector<HTMLDialogElement>('dialog.adult-gate-dialog')!;

      // Release early (1.5s) -> dialog must NOT open.
      exitBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      vi.advanceTimersByTime(ADULT_EXIT_HOLD_MS - 500);
      exitBtn.dispatchEvent(new Event('pointerup', { bubbles: true }));
      vi.advanceTimersByTime(1000);
      harness.detectChanges();
      expect(gateDialog.open).toBe(false);

      // Hold for full 2s -> dialog opens.
      exitBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      vi.advanceTimersByTime(ADULT_EXIT_HOLD_MS);
      harness.detectChanges();
      expect(gateDialog.open).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a warning in setup and keeps fresh tiles on /kid when localStorage.setItem fails', async () => {
    const { boardA } = await seedData();
    // Stale config already sitting in localStorage before storage becomes read-only/full.
    saveKidHomeConfig({ tiles: [createBoardTile(boardA.id)] });

    const router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/kid/setup', KidSetupPage);
    const root = harness.routeNativeElement as HTMLElement;

    await waitFor(() => root.textContent?.includes('Я мию руки'), 'picker items loaded');
    harness.detectChanges();

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    // Replace the board with the story while localStorage writes fail.
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Прибрати «Ранковий план»"]')!
      .click();
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Додати історію «Я мию руки»"]')!
      .click();
    harness.detectChanges();

    expect(root.querySelector('.save-warning')?.textContent).toContain(
      'Не вдалося зберегти налаштування',
    );

    // Launching /kid uses the shared in-memory store, NOT the stale localStorage board.
    root.querySelector<HTMLButtonElement>('.launch-btn')!.click();
    await waitFor(() => router.url === '/kid', 'navigated to /kid');
    await waitFor(
      () => harness.routeNativeElement?.querySelectorAll('.kid-tile').length === 1,
      '1 fresh tile rendered',
    );
    harness.detectChanges();

    const labels = Array.from(
      harness.routeNativeElement!.querySelectorAll('.kid-tile__label'),
    ).map((el) => el.textContent?.trim());
    expect(labels).toEqual(['Я мию руки']);
  });

  it('preserves unresolved references when one IndexedDB source fails to load', async () => {
    const { boardA, storyA, talk } = await seedData();
    saveKidHomeConfig({
      tiles: [createStoryTile(storyA.id), createBoardTile(boardA.id)],
    });

    const storyRepo = TestBed.inject(StoryRepository);
    vi.spyOn(storyRepo, 'stories', 'get').mockReturnValue(
      throwError(
        () => new Error('IndexedDB stories unavailable'),
      ) as unknown as StoryRepository['stories'],
    );

    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/kid/setup', KidSetupPage);
    const root = harness.routeNativeElement as HTMLElement;

    await waitFor(
      () =>
        root.textContent?.includes('Ранковий план') &&
        root.querySelector('.load-error') !== null,
      'partial load finished with error',
    );
    harness.detectChanges();

    // Add a talk board while stories failed to load: the saved story reference must be preserved!
    root
      .querySelector<HTMLButtonElement>('button[aria-label="Додати дошку спілкування «Урок»"]')!
      .click();
    harness.detectChanges();

    const store = TestBed.inject(KidHomeStore);
    expect(store.tiles().map((t) => t.id)).toEqual([
      `story:${storyA.id}`,
      `board:${boardA.id}`,
      `talk:${talk.id}`,
    ]);
    expect(loadKidHomeConfig().tiles.map((t) => t.id)).toEqual([
      `story:${storyA.id}`,
      `board:${boardA.id}`,
      `talk:${talk.id}`,
    ]);
  });

  it('shows a calm empty state with no editor links when /kid has no tiles', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/kid', KidScreenPage);
    const root = harness.routeNativeElement as HTMLElement;

    await waitFor(
      () => root.textContent?.includes('Дитячий екран ще не налаштовано'),
      'empty state heading',
    );
    expect(root.querySelectorAll('a')).toHaveLength(0);
    // Avoid unused import warning for SymbolLibraryService if needed by referencing injector.
    expect(TestBed.inject(SymbolLibraryService)).toBeTruthy();
  });
});
