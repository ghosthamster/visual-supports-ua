import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupReminder, copyDate } from '../../core/services/backup-reminder';
import { BackupService } from '../../core/services/backup.service';
import { BackupPanel } from './backup-panel';

const EMPTY = {
  boards: 0,
  stories: 0,
  talkBoards: 0,
  scales: 0,
  passports: 0,
  keyringSets: 0,
  worksheets: 0,
};

describe('BackupPanel: the last copy', () => {
  const backup = {
    exportBackup: vi.fn(),
    recordingExportInfo: vi.fn(),
    importBackup: vi.fn(),
    clearAll: vi.fn(),
  };
  const dialog = { close: vi.fn(), showModal: vi.fn() } as unknown as HTMLDialogElement;
  const today = copyDate({ at: Date.now() });

  interface Panel {
    download(): Promise<void>;
    downloadWithoutRecordings(choice: HTMLDialogElement): Promise<void>;
    clear(dialog: HTMLDialogElement): Promise<void>;
    restore(mode: 'merge' | 'replace', dialog: HTMLDialogElement): Promise<void>;
    pending: { set(value: unknown): void };
    replacing: { set(value: boolean): void };
    typedReplace: { set(value: string): void };
    typed: { set(value: string): void };
    tooLarge: { set(value: unknown): void };
  }

  function render() {
    const fixture = TestBed.createComponent(BackupPanel);
    fixture.detectChanges();
    const line = () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement)
        .querySelector('[data-testid=last-copy]')!
        .textContent!.trim();
    };
    return { panel: fixture.componentInstance as unknown as Panel, line };
  }
  const last = () => TestBed.inject(BackupReminder).lastCopy();

  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    // The test browser has neither.
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: () => 'blob:copy',
        revokeObjectURL: () => undefined,
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    backup.recordingExportInfo.mockResolvedValue({ count: 0, bytes: 0, fits: true });
    backup.exportBackup.mockResolvedValue(new Blob(['{}']));
    backup.importBackup.mockResolvedValue({ kidHome: 'none' });
    TestBed.configureTestingModule({ providers: [{ provide: BackupService, useValue: backup }] });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('says there is none, then the date of the copy just saved, and none again after an erase', async () => {
    const { panel, line } = render();
    expect(line()).toBe('Остання копія: дата з’явиться тут, коли ви збережете копію.');
    await panel.download();
    expect(line()).toBe(`Остання копія: ${today}`);
    panel.typed.set('ВИДАЛИТИ');
    await panel.clear(dialog);
    expect(line()).toBe('Остання копія: дата з’явиться тут, коли ви збережете копію.');
    expect(last()).toBeUndefined();
  });

  it('does not count a copy that failed', async () => {
    backup.exportBackup.mockRejectedValue(new Error('full'));
    const { panel } = render();
    await panel.download();
    expect(last()).toBeUndefined();
  });

  it('counts a copy without recordings and says so', async () => {
    const { panel, line } = render();
    panel.tooLarge.set({ count: 3, bytes: 9, fits: false });
    await panel.downloadWithoutRecordings(dialog);
    expect(line()).toBe(`Остання копія: ${today} (без записів голосу)`);
  });

  it('counts a full restore: the file holds everything this device has', async () => {
    const { panel, line } = render();
    panel.pending.set({ file: new File([], 'a.json'), counts: { merge: {} }, local: EMPTY });
    panel.replacing.set(true);
    panel.typedReplace.set('ЗАМІНИТИ');
    await panel.restore('replace', dialog);
    expect(last()?.restored).toBe(true);
    panel.pending.set(undefined);
    expect(line()).toBe(`${today} дані на цьому пристрої відновлено з копії.`);
  });

  it.each([
    [0, true],
    [1, false],
  ])('a merge into a device with %i boards: counts %s', async (boards, counts) => {
    backup.importBackup.mockResolvedValue({
      kidHome: 'none',
      merged: { added: 2, replaced: [], kept: 0, copies: 0 },
    });
    const { panel } = render();
    panel.pending.set({
      file: new File([], 'a.json'),
      counts: { merge: {} },
      local: { ...EMPTY, boards },
    });
    await panel.restore('merge', dialog);
    expect(!!last()).toBe(counts);
  });
});
