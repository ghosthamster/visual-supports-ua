import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import type { TalkBoard } from '../../core/talk-board';
import { TalkShowPage } from './talk-show-page';

function makeBoard(overrides: Partial<TalkBoard> = {}): TalkBoard {
  return {
    id: 'talk-1',
    title: 'Урок',
    size: '2×2',
    cells: [{ symbolId: 'arasaac:400', label: 'читати' }, null, null, null],
    sound: false,
    sentence: false,
    createdAt: 1,
    updatedAt: 100,
    ...overrides,
  };
}

describe('TalkShowPage sound serialization', () => {
  beforeEach(() => {
    sessionStorage.clear();
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('serializes and coalesces concurrent sound toggles so the latest mute wins and revision advances', async () => {
    const initial = makeBoard({ sound: false, updatedAt: 100 });
    const pendingSaves: {
      snapshot: TalkBoard;
      resolve: (saved: TalkBoard) => void;
    }[] = [];

    const repoStub = {
      get: vi.fn(async () => initial),
      pictures: vi.fn(async () => new Map()),
      save: vi.fn(
        (board: TalkBoard) =>
          new Promise<TalkBoard>((resolve) => {
            pendingSaves.push({ snapshot: board, resolve });
          }),
      ),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: TalkBoardRepository, useValue: repoStub },
      ],
    });

    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/talk/talk-1/show', TalkShowPage);
    await harness.fixture.whenStable();
    harness.detectChanges();

    const soundBtn = () =>
      harness.routeNativeElement!.querySelector<HTMLButtonElement>('.corner-btn--sound')!;

    expect(soundBtn().getAttribute('aria-pressed')).toBe('false');

    // Toggle sound ON (starts first save), then toggle OFF (mute) while first save is still in flight.
    soundBtn().click();
    harness.detectChanges();
    expect(repoStub.save).toHaveBeenCalledTimes(1);
    expect(pendingSaves[0].snapshot.sound).toBe(true);
    expect(pendingSaves[0].snapshot.updatedAt).toBe(100);

    // Rapid mute while save #1 is in flight — must NOT start a concurrent save.
    soundBtn().click();
    harness.detectChanges();
    expect(repoStub.save).toHaveBeenCalledTimes(1);
    expect(soundBtn().getAttribute('aria-pressed')).toBe('false');

    // Resolve save #1 with revision 101: must NOT revert sound to true, must flush latest mute with updatedAt 101.
    pendingSaves[0].resolve({ ...pendingSaves[0].snapshot, updatedAt: 101 });
    await Promise.resolve();
    await Promise.resolve();
    harness.detectChanges();

    expect(soundBtn().getAttribute('aria-pressed')).toBe('false');
    expect(repoStub.save).toHaveBeenCalledTimes(2);
    expect(pendingSaves[1].snapshot.sound).toBe(false);
    expect(pendingSaves[1].snapshot.updatedAt).toBe(101);

    // Resolve save #2 with revision 102.
    pendingSaves[1].resolve({ ...pendingSaves[1].snapshot, updatedAt: 102 });
    await Promise.resolve();
    await Promise.resolve();
    harness.detectChanges();

    expect(soundBtn().getAttribute('aria-pressed')).toBe('false');
    expect(repoStub.save).toHaveBeenCalledTimes(2);
    expect(page).toBeTruthy();
  });
});
