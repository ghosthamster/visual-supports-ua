import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { ARASAAC_ATTRIBUTION, type AppSettings } from '../../core/models';
import { BackupService, RecordingExportError } from '../../core/services/backup.service';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SettingsService } from '../../core/services/settings.service';
import { VoiceDownloadService } from '../../core/services/voice-download.service';
import { button, enter, setupDialogs } from '../library/test-controls';
import { Settings } from './settings';
import { DOWNLOAD_URL_LIFETIME_MS, fileStamp } from './backup-panel';

describe('Settings', () => {
  /** The offline-voice section has its own spec; here it must not touch the network. */
  const voiceDownload = {
    phase: signal('idle'),
    total: signal(0),
    megabytes: signal(23),
    saved: signal(0),
    failed: signal(0),
    complete: signal(false),
    outdated: signal(false),
    controlled: signal(false),
    saveData: signal(false),
    manifestFailed: signal(false),
    prepare: () => Promise.resolve(),
    forgetDownload: vi.fn(),
  };
  let fixture: ComponentFixture<Settings>;
  let root: HTMLElement;
  const settings = { load: vi.fn(), save: vi.fn() };
  const defaults: AppSettings = {
    id: 'app',
    fontFamily: 'Nunito',
    labelPosition: 'below',
    letterCase: 'asTyped',
    pageMarginMm: 10,
    attributionText: ARASAAC_ATTRIBUTION,
  };
  const profile = { id: 'p', displayName: 'Лев', boardColor: '#abcdef', preferredSymbolSize: 'S' };
  const profiles = { profiles: of([profile]), create: vi.fn(), update: vi.fn(), delete: vi.fn() };
  const backup = {
    exportBackup: vi.fn(),
    recordingExportInfo: vi.fn(),
    inspectBackup: vi.fn(),
    localCounts: vi.fn(),
    importBackup: vi.fn(),
    clearAll: vi.fn(),
  };
  const file = new File(['{}'], 'copy.json');

  async function click(name: string, parent = root) {
    button(parent, name).click();
    await fixture.whenStable();
  }

  function dialog() {
    return root.querySelector<HTMLDialogElement>('dialog[open]')!;
  }

  async function pickFile() {
    const input = root.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    settings.load.mockImplementation(async () => ({ ...defaults }));
    backup.inspectBackup.mockResolvedValue({
      boards: 3,
      stories: 4,
      talkBoards: 5,
      scales: 6,
      profiles: 2,
      symbols: 45,
      recordings: 0,
      passports: 2,
      keyringSets: 4,
      worksheets: 0,
      recordingsOmitted: 0,
      kidTiles: 0,
      merge: { fresh: 0, differing: [] },
    });
    backup.importBackup.mockResolvedValue({
      kidHome: 'none',
      merged: { added: 0, replaced: [], kept: 0, copies: 0 },
    });
    backup.localCounts.mockResolvedValue({
      boards: 7,
      stories: 8,
      talkBoards: 9,
      scales: 10,
      profiles: 1,
      symbols: 12,
      recordings: 0,
      passports: 3,
      keyringSets: 5,
      worksheets: 0,
    });
    backup.recordingExportInfo.mockResolvedValue({ count: 0, bytes: 0, fits: true });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SettingsService, useValue: settings },
        { provide: ChildProfileRepository, useValue: profiles },
        { provide: BackupService, useValue: backup },
        { provide: VoiceDownloadService, useValue: voiceDownload },
      ],
    });
    fixture = TestBed.createComponent(Settings);
    root = fixture.nativeElement;
    await fixture.whenStable();
    setupDialogs(root);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('has shortcuts that move to the backup and the other sections', async () => {
    const backupHeading = root.querySelector<HTMLElement>('#backup')!;
    const scroll = vi.fn();
    backupHeading.scrollIntoView = scroll;
    await click('Резервна копія', root.querySelector<HTMLElement>('.jump')!);
    expect(scroll).toHaveBeenCalled();
    // One shortcut for every panel below the form, including the offline voice panel.
    for (const title of ['Нові дошки', 'Профілі дітей', 'Голос', 'Голос без інтернету']) {
      expect(button(root.querySelector<HTMLElement>('.jump')!, title)).toBeTruthy();
    }
  });

  it('saves typography and pictogram settings with the read-only credit and a valid margin', async () => {
    // The credit text lives on the about page; settings only link to it.
    expect(root.textContent).not.toContain(ARASAAC_ATTRIBUTION);
    expect(
      root.querySelector<HTMLAnchorElement>('a[href="/about#about-attribution"]'),
    ).not.toBeNull();
    enter(root, '[name=font]', 'Andika');
    enter(root, '[name=letterCase]', 'upper');
    enter(root, '[name=labelPosition]', 'none');
    enter(root, '[name=skin]', 'aztec');
    enter(root, '[name=hair]', 'red');
    enter(root, '[name=margin]', '-1');
    await fixture.whenStable();
    expect(button(root, 'Зберегти налаштування').disabled).toBe(true);
    enter(root, '[name=margin]', '15');
    await fixture.whenStable();
    await click('Зберегти налаштування');
    expect(settings.save).toHaveBeenCalledWith({
      ...defaults,
      fontFamily: 'Andika',
      letterCase: 'upper',
      labelPosition: 'none',
      skin: 'aztec',
      hair: 'red',
      pageMarginMm: 15,
    });
  });

  it('adds, edits and confirms deletion of profiles without mutating the live profile', async () => {
    await click('Додати профіль');
    expect(button(dialog(), 'Зберегти').disabled).toBe(true);
    enter(dialog(), '[name=displayName]', 'Кіт');
    enter(dialog(), '[name=color]', '#ccddff');
    enter(dialog(), '[name=size]', 'XL');
    await fixture.whenStable();
    await click('Зберегти');
    expect(profiles.create).toHaveBeenCalledWith({
      displayName: 'Кіт',
      boardColor: '#ccddff',
      preferredSymbolSize: 'XL',
    });
    await click('Редагувати');
    enter(dialog(), '[name=displayName]', 'Рись');
    await click('Зберегти');
    expect(profiles.update).toHaveBeenCalledWith(
      'p',
      expect.objectContaining({ displayName: 'Рись' }),
    );
    expect(profile.displayName).toBe('Лев');
    await click('Видалити');
    expect(profiles.delete).not.toHaveBeenCalled();
    await click('Видалити', dialog());
    expect(profiles.delete).toHaveBeenCalledWith('p');
  });

  describe('voice recordings in a backup that is too large', () => {
    const info = { count: 3, bytes: 45_000_000, fits: false };

    beforeEach(() => {
      backup.recordingExportInfo.mockResolvedValue(info);
      backup.exportBackup.mockResolvedValue(new Blob(['data']));
      vi.stubGlobal(
        'URL',
        class extends URL {
          static override createObjectURL = vi.fn().mockReturnValue('blob:download');
          static override revokeObjectURL = vi.fn();
        },
      );
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    });

    it('asks first, with the count and size, and exports nothing until the user chooses', async () => {
      await click('Зберегти резервну копію');
      expect(backup.exportBackup).not.toHaveBeenCalled();
      const text = dialog().textContent!;
      expect(text).toContain('Записів голосу — 3');
      expect(text).toContain('45');
      expect(text).toContain('МБ');
      expect(text).toContain('Зберегти копію без записів голосу');
      expect(text).toContain('Скасувати');
    });

    it('keeps the new voice choice when the previous close arrives late', async () => {
      await click('Зберегти резервну копію');
      const choice = dialog();
      choice.open = false;
      backup.recordingExportInfo.mockResolvedValue({ ...info, count: 5 });
      await click('Зберегти резервну копію');
      choice.dispatchEvent(new Event('close'));
      await fixture.whenStable();
      expect(dialog().textContent).toContain('Записів голосу — 5');
      await click('Зберегти копію без записів голосу', dialog());
      expect(backup.exportBackup).toHaveBeenCalledWith(
        expect.objectContaining({ recordings: 'omit' }),
      );
      expect(root.textContent).toContain('без записів голосу (пропущено: 5)');
    });

    it('cancelling exports nothing', async () => {
      await click('Зберегти резервну копію');
      await click('Скасувати', dialog());
      expect(backup.exportBackup).not.toHaveBeenCalled();
    });

    it('exports without recordings on request and says so', async () => {
      await click('Зберегти резервну копію');
      await click('Зберегти копію без записів голосу', dialog());
      expect(backup.exportBackup).toHaveBeenCalledWith(
        expect.objectContaining({ recordings: 'omit' }),
      );
      expect(root.textContent).toContain('без записів голосу (пропущено: 3)');
    });

    it('offers omission when only the final serialized file exceeds the limit', async () => {
      const info = { count: 1, bytes: 2000, fits: true };
      backup.recordingExportInfo.mockResolvedValue(info);
      backup.exportBackup.mockRejectedValueOnce(
        new RecordingExportError(info, 'Файл перевищує 250 МБ.'),
      );
      await click('Зберегти резервну копію');
      expect(dialog().textContent).toContain('Файл перевищує 250 МБ.');
      await click('Зберегти копію без записів голосу', dialog());
      expect(backup.exportBackup).toHaveBeenLastCalledWith(
        expect.objectContaining({ recordings: 'omit' }),
      );
    });

    it('a backup that fits is exported with the recordings, and the panel says so', async () => {
      backup.recordingExportInfo.mockResolvedValue({ count: 2, bytes: 5000, fits: true });
      await click('Зберегти резервну копію');
      expect(backup.exportBackup).toHaveBeenCalledWith(
        expect.objectContaining({ recordings: 'include' }),
      );
      expect(root.textContent).toContain('разом із записами голосу (2)');
      expect(root.textContent).toContain('записи вашого голосу');
    });
  });

  it('downloads a dated JSON file from a local object URL', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const revoke = vi.fn();
    const blob = new Blob(['data']);
    backup.exportBackup.mockResolvedValue(blob);
    const createObjectURL = vi.fn().mockReturnValue('blob:download');
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = createObjectURL;
        static override revokeObjectURL = revoke;
      },
    );
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    button(root, 'Зберегти резервну копію').click();
    await vi.advanceTimersByTimeAsync(1000);
    const link = download.mock.contexts[0] as HTMLAnchorElement;
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(link?.href).toBe('blob:download');
    // A large file can take the browser a while to read: the link outlives the first seconds.
    expect(revoke).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(DOWNLOAD_URL_LIFETIME_MS);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith('blob:download');
    expect(link?.download).toMatch(/^vizualni-pidtrymky-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  });

  it('shows validated counts before merging and keeps local defaults', async () => {
    await pickFile();
    expect(backup.inspectBackup).toHaveBeenCalledWith(file);
    expect(dialog().textContent).toMatch(/дошок — 3, символів — 45, профілів —\s*2/);
    expect(dialog().textContent).toMatch(
      /соціальних історій —\s*4, дошок спілкування —\s*5, шкал —\s*6, паспортів дітей —\s*2, наборів на брелок —\s*4/,
    );
    expect(dialog().textContent).toContain('нічого не видалить на цьому пристрої');
    expect(dialog().textContent!.replace(/\s+/g, ' ')).toContain(
      'Профілі дітей, яких тут немає, додамо. Ваші налаштування, наявні профілі й назви картинок не зміняться.',
    );
    expect(backup.importBackup).not.toHaveBeenCalled();
    await click('Об’єднати');
    expect(backup.importBackup).toHaveBeenCalledWith(file, 'merge', 'newer');
    expect(settings.load).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it('says what became of the child screen', async () => {
    expect(root.textContent).toContain('плитки дитячого екрана');
    backup.importBackup.mockResolvedValueOnce({
      kidHome: 'kept',
      merged: { added: 0, replaced: [], kept: 0, copies: 0 },
    });
    await pickFile();
    await click('Об’єднати');
    expect(root.textContent).toContain(
      'Дані об’єднано. Додано нових: 0. Плитки дитячого екрана лишилися ті, що були на цьому пристрої.',
    );
  });

  describe('when some items differ', () => {
    const differing = [
      { kind: 'boards', title: 'Ранок', newer: 'file' },
      { kind: 'passports', title: 'Марійка', newer: 'here' },
    ];
    beforeEach(async () => {
      const counts = await backup.inspectBackup();
      backup.inspectBackup.mockResolvedValue({ ...counts, merge: { fresh: 2, differing } });
      await pickFile();
    });
    const words = (element: Element) => element.textContent!.replace(/\s+/g, ' ');

    it('names them, says which is newer and asks once for all of them', () => {
      expect(words(dialog())).toContain('Нових у копії: 2. Відрізняються від ваших: 2.');
      expect([...dialog().querySelectorAll('li')].map((li) => words(li).trim())).toEqual([
        '«Ранок», дошка: новіше в копії',
        '«Марійка», паспорт: новіше тут',
      ]);
      const radios = [...dialog().querySelectorAll<HTMLInputElement>('input[type=radio]')];
      expect(radios.map(({ checked }) => checked)).toEqual([true, false, false]);
      expect(words(dialog())).toContain('Ваших старіших версій буде замінено: 1');
      expect(words(dialog())).not.toContain('нічого не видалить');
    });

    it('passes the choice on, and starts with the newer ones for the next file', async () => {
      const [, , both] = dialog().querySelectorAll<HTMLInputElement>('input[type=radio]');
      both.click();
      await fixture.whenStable();
      await click('Об’єднати');
      expect(backup.importBackup).toHaveBeenCalledWith(file, 'merge', 'both');
      await pickFile();
      expect(dialog().querySelector<HTMLInputElement>('input[type=radio]')!.checked).toBe(true);
    });

    it('says how many were added, replaced and kept', async () => {
      backup.importBackup.mockResolvedValueOnce({
        kidHome: 'none',
        merged: { added: 2, replaced: ['Ранок'], kept: 1, copies: 0 },
      });
      await click('Об’єднати');
      expect(root.textContent).toContain(
        'Додано нових: 2. Замінено новішими з копії: 1 («Ранок»). Залишено ваших, що відрізнялися: 1.',
      );
    });
  });

  it('keeps the dialog open and busy, and warns on closing the tab, until the work is done', async () => {
    let finish!: (value: object) => void;
    backup.importBackup.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await pickFile();
    expect(closing()).toBe(false);
    button(root, 'Об’єднати').click();
    fixture.detectChanges();
    const review = dialog();
    expect(review.getAttribute('aria-busy')).toBe('true');
    expect(review.querySelector('[role=status]')!.textContent).toContain('Обробляємо дані');
    expect([...review.querySelectorAll('button')].every(({ disabled }) => disabled)).toBe(true);
    const escape = new Event('cancel', { cancelable: true });
    review.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(closing()).toBe(true);
    finish({ kidHome: 'none' });
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await fixture.whenStable();
    expect(closing()).toBe(false);
    expect(root.textContent).toContain('Дані відновлено.');
  });

  it('names the file by date and time, so two copies of a day differ', () => {
    expect(fileStamp(new Date(2026, 11, 4, 9, 5))).toBe('2026-12-04-0905');
  });

  it('ignores a late close event from a previous review once the dialog is open again', async () => {
    await pickFile();
    const review = dialog();
    // Browsers queue `close`: the dialog is closed and reopened before the event arrives.
    review.open = false;
    await pickFile();
    review.dispatchEvent(new Event('close'));
    await fixture.whenStable();
    expect(dialog()).toBe(review);
    expect(review.textContent).toMatch(/дошок — 3, символів — 45/);
    await click('Об’єднати');
    expect(backup.importBackup).toHaveBeenCalledWith(file, 'merge', 'newer');
  });

  it('allows cancellation and requires a separate confirmation for replacement', async () => {
    await pickFile();
    await click('Замінити все');
    await click('Скасувати');
    await pickFile();
    await click('Замінити все');
    expect(dialog().textContent).toMatch(/дошок — 7, символів —\s*12, профілів — 1/);
    expect(dialog().textContent).toMatch(
      /соціальних історій —\s*8, дошок спілкування —\s*9, шкал —\s*10, паспортів дітей —\s*3, наборів на брелок\s*—\s*5/,
    );
    expect(button(dialog(), 'Підтвердити заміну').disabled).toBe(true);
    expect(backup.importBackup).not.toHaveBeenCalled();
    enter(dialog(), 'input', ' заміниТи ');
    await fixture.whenStable();
    settings.load.mockResolvedValueOnce({ ...defaults, fontFamily: 'Andika' });
    await click('Підтвердити заміну');
    expect(backup.importBackup).toHaveBeenCalledWith(file, 'replace', 'newer');
    expect(root.querySelector<HTMLSelectElement>('[name=font]')?.value).toBe('Andika');
  });

  it('shows Ukrainian errors for validation and failed imports', async () => {
    backup.inspectBackup.mockRejectedValueOnce(new Error('Файл пошкоджено.'));
    await pickFile();
    expect(dialog()).toBeNull();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Файл пошкоджено.');
    await pickFile();
    backup.importBackup.mockRejectedValueOnce(new Error('Не вдалося відновити файл.'));
    await click('Об’єднати');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Не вдалося відновити файл.');
  });

  it('only clears all data after typed confirmation and reloads defaults', async () => {
    await click('Видалити всі дані');
    expect(dialog().textContent).toContain('набори карток на брелок');
    expect(dialog().textContent).toContain('соціальні історії, дошки спілкування');
    enter(dialog(), 'input', 'видали');
    await fixture.whenStable();
    expect(button(dialog(), 'Видалити всі дані').disabled).toBe(true);
    expect(backup.clearAll).not.toHaveBeenCalled();
    enter(dialog(), 'input', 'видалити');
    await fixture.whenStable();
    await click('Видалити всі дані', dialog());
    expect(backup.clearAll).toHaveBeenCalledOnce();
    expect(settings.load).toHaveBeenCalledTimes(2);
    expect(dialog()).toBeNull();
  });

  it('scrolls to and focuses the #backup heading only after the async settings form renders', async () => {
    let resolveLoad!: (value: AppSettings) => void;
    const deferred = new Promise<AppSettings>((resolve) => {
      resolveLoad = resolve;
    });
    const fragment$ = new BehaviorSubject<string | null>('backup');
    const scrollIntoView = vi.fn();

    TestBed.resetTestingModule();
    settings.load.mockReturnValueOnce(deferred);
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { fragment: fragment$.asObservable() } },
        { provide: SettingsService, useValue: settings },
        { provide: ChildProfileRepository, useValue: profiles },
        { provide: BackupService, useValue: backup },
        { provide: VoiceDownloadService, useValue: voiceDownload },
      ],
    });

    const anchorFixture = TestBed.createComponent(Settings);
    const el = anchorFixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      anchorFixture.detectChanges();
      const heading = el.querySelector<HTMLHeadingElement>('#backup')!;
      expect(heading).not.toBeNull();
      expect(heading.getAttribute('tabindex')).toBe('-1');
      heading.scrollIntoView = scrollIntoView;

      // Before settings.load() resolves, the form is not rendered yet so we wait.
      await Promise.resolve();
      anchorFixture.detectChanges();
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(document.activeElement).not.toBe(heading);

      // Once settings.load() resolves and the form renders, scroll and focus the target heading.
      resolveLoad({ ...defaults });
      await deferred;
      await anchorFixture.whenStable();

      expect(el.querySelector('form')).not.toBeNull();
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
      expect(document.activeElement).toBe(heading);
    } finally {
      anchorFixture.destroy();
      el.remove();
    }
  });
});
