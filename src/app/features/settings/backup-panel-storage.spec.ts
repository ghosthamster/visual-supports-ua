import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupService } from '../../core/services/backup.service';
import { STORAGE_MANAGER } from '../../core/services/storage-health.service';
import { STORAGE_FULL_MESSAGE } from '../../core/storage-errors';
import { BackupPanel, DOWNLOAD_URL_LIFETIME_MS, PROTECT_WAIT_MS } from './backup-panel';

describe('BackupPanel: protection of the data in the browser', () => {
  const backup = {
    exportBackup: vi.fn(),
    recordingExportInfo: vi.fn(),
    inspectBackup: vi.fn(),
    localCounts: vi.fn(),
    importBackup: vi.fn(),
    clearAll: vi.fn(),
  };
  const manager = (persisted: boolean, persist = true) => ({
    persisted: vi.fn().mockResolvedValue(persisted),
    persist: vi.fn().mockResolvedValue(persist),
    estimate: vi.fn().mockResolvedValue({ usage: 12_300_000, quota: 4_000_000_000 }),
  });

  async function render(storage: unknown) {
    TestBed.configureTestingModule({
      providers: [
        { provide: BackupService, useValue: backup },
        { provide: STORAGE_MANAGER, useValue: storage },
      ],
    });
    const fixture = TestBed.createComponent(BackupPanel);
    fixture.detectChanges();
    await fixture.whenStable();
    // The browser answers on its own schedule, outside the framework's view.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    return fixture;
  }
  const text = (root: HTMLElement) => root.querySelector('.storage-note')?.textContent ?? '';

  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.useRealTimers());

  it('says the browser will not delete the data when it is protected', async () => {
    const fixture = await render(manager(true));
    expect(text(fixture.nativeElement)).toContain('не видалятиме дані застосунку автоматично');
    expect(fixture.nativeElement.querySelector('.storage-note button')).toBeNull();
  });

  it('warns when the data is not protected and offers to protect it', async () => {
    const storage = manager(false);
    const fixture = await render(storage);
    const root: HTMLElement = fixture.nativeElement;
    expect(text(root)).toContain('Браузер може видалити дані застосунку');
    expect(text(root)).toContain('7 днів');
    expect(text(root)).not.toContain('IndexedDB');
    root.querySelector<HTMLButtonElement>('.storage-note button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(storage.persist).toHaveBeenCalledOnce();
    expect(text(root)).toContain('не видалятиме дані застосунку автоматично');
  });

  it('says so when the browser turns the request down', async () => {
    const fixture = await render(manager(false, false));
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('.storage-note button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text(root)).toContain('Браузер поки не дав такого дозволу');
  });

  describe('in Firefox, which first puts the question to the teacher', () => {
    async function ask() {
      let answer!: (granted: boolean) => void;
      const storage = {
        ...manager(false),
        persist: vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve))),
      };
      const fixture = await render(storage);
      const root: HTMLElement = fixture.nativeElement;
      document.body.append(root);
      const button = root.querySelector<HTMLButtonElement>('.storage-note button')!;
      const status = root.querySelector<HTMLElement>('.storage-note [role=status]')!;
      expect(status.textContent).toBe('');
      const wait = async (ms: number) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        fixture.detectChanges();
        await fixture.whenStable();
      };
      button.focus();
      button.click();
      await wait(PROTECT_WAIT_MS / 2);
      expect(status.textContent).toBe('');
      await wait(PROTECT_WAIT_MS / 2 + 100);
      expect(status.textContent).toBe('Дайте відповідь на запит браузера біля адресного рядка.');
      return {
        answer: (granted: boolean) => answer(granted),
        button,
        fixture,
        status,
        storage,
        wait,
      };
    }

    it('says where to answer, then that the data is protected', async () => {
      const { answer, button, fixture, status, storage, wait } = await ask();
      button.click();
      await wait(0);
      expect(status.textContent).toContain('Дайте відповідь');
      expect(storage.persist).toHaveBeenCalledOnce();
      answer(true);
      await wait(20);
      expect(status.textContent).toBe('Дані захищено.');
      expect(fixture.nativeElement.querySelector('.storage-note button')).toBeNull();
      expect(document.activeElement).toBe(status);
    });

    it('says where to answer, then that the browser said no', async () => {
      const { answer, button, status, storage, wait } = await ask();
      answer(false);
      await wait(20);
      expect(status.textContent).toContain('Браузер поки не дав такого дозволу');
      button.click();
      await wait(0);
      expect(storage.persist).toHaveBeenCalledTimes(2);
    });

    it('an answer after the page is left changes nothing', async () => {
      const { answer, fixture, status } = await ask();
      fixture.destroy();
      answer(true);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(status.textContent).toContain('Дайте відповідь');
    });
  });

  it('shows the space the data takes', async () => {
    const fixture = await render(manager(true));
    expect(text(fixture.nativeElement).replace(/\s+/g, ' ')).toMatch(
      /займають у браузері 12,3 МБ із доступних 4\s000 МБ/,
    );
  });

  it('shows nothing about it where the browser cannot tell', async () => {
    const fixture = await render(undefined);
    expect(text(fixture.nativeElement).trim()).toBe('');
  });

  it('turns a full disk during a backup action into actionable advice', async () => {
    backup.recordingExportInfo.mockRejectedValue(
      Object.assign(new Error('x'), {
        name: 'AbortError',
        inner: new DOMException('', 'QuotaExceededError'),
      }),
    );
    const fixture = await render(undefined);
    const root: HTMLElement = fixture.nativeElement;
    [...root.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('Зберегти резервну копію'))!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(STORAGE_FULL_MESSAGE);
  });

  it('says which photos and how many recordings could not be saved', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:backup');
    backup.recordingExportInfo.mockResolvedValue({ count: 3, bytes: 1, fits: true });
    backup.exportBackup.mockImplementation(async ({ onUnreadable }) => {
      onUnreadable({ photos: ['Мама', 'Школа'], recordings: 1 });
      return new Blob();
    });
    const fixture = await render(manager(true));
    const root: HTMLElement = fixture.nativeElement;
    Array.from(root.querySelectorAll('button'))
      .find((button) => button.textContent.trim() === 'Зберегти резервну копію')!
      .click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('p[role=status]')?.textContent).toBe(
        'Резервну копію збережено разом із записами голосу (2).' +
          ' Фото, які не вдалося прочитати на цьому пристрої: 2 («Мама», «Школа»).' +
          ' У копії є лише підписи до них. Додайте ці фото знову.' +
          ' Записи голосу, які не вдалося прочитати: 1. У копії їх немає. Запишіть їх знову.',
      );
    });
  });

  it('keeps the download link alive for 30 s even if the panel is destroyed right after clicking', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn().mockReturnValue('blob:keep-alive');
        static override revokeObjectURL = revoke;
      },
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    backup.recordingExportInfo.mockResolvedValue({ count: 0, bytes: 0, fits: true });
    backup.exportBackup.mockResolvedValue(new Blob(['{}']));
    try {
      TestBed.configureTestingModule({
        providers: [
          { provide: BackupService, useValue: backup },
          { provide: STORAGE_MANAGER, useValue: undefined },
        ],
      });
      const fixture = TestBed.createComponent(BackupPanel);
      fixture.detectChanges();
      [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Зберегти резервну копію'))!
        .click();
      await vi.advanceTimersByTimeAsync(100);
      fixture.destroy();
      expect(revoke).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(DOWNLOAD_URL_LIFETIME_MS);
      expect(revoke).toHaveBeenCalledOnce();
      expect(revoke).toHaveBeenCalledWith('blob:keep-alive');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
