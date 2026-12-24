import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import {
  type VoiceDownloadPhase,
  VoiceDownloadService,
} from '../../core/services/voice-download.service';
import { OfflineVoicePanel } from './offline-voice-panel';

describe('OfflineVoicePanel', () => {
  let fixture: ComponentFixture<OfflineVoicePanel>;
  let root: HTMLElement;
  const service = {
    phase: signal<VoiceDownloadPhase>('idle'),
    total: signal(3596),
    megabytes: signal(23),
    saved: signal(0),
    failed: signal(0),
    complete: signal(false),
    outdated: signal(false),
    controlled: signal(true),
    saveData: signal(false),
    manifestFailed: signal(false),
    prepare: vi.fn(() => Promise.resolve()),
    start: vi.fn(() => Promise.resolve()),
    retryFailed: vi.fn(() => Promise.resolve()),
    stop: vi.fn(),
  };

  const buttons = () => Array.from(root.querySelectorAll('button'));
  const buttonText = () => buttons().map((b) => b.textContent.replace(/\s+/g, ' ').trim());
  const status = () => root.querySelector('[role=status]')!;

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    service.phase.set('idle');
    service.total.set(3596);
    service.megabytes.set(23);
    service.saved.set(0);
    service.failed.set(0);
    service.complete.set(false);
    service.outdated.set(false);
    service.controlled.set(true);
    service.saveData.set(false);
    service.manifestFailed.set(false);
    TestBed.configureTestingModule({
      providers: [{ provide: VoiceDownloadService, useValue: service }],
    });
    fixture = TestBed.createComponent(OfflineVoicePanel);
    root = fixture.nativeElement;
    await render();
  });

  it('reads the manifest when it opens, but downloads nothing by itself', () => {
    expect(service.prepare).toHaveBeenCalledOnce();
    expect(service.start).not.toHaveBeenCalled();
    expect(root.querySelector('h2')!.textContent).toContain('Голос без інтернету');
  });

  it('offers the download with the approximate size and starts it on a click only', async () => {
    expect(buttonText()).toEqual(['Завантажити всі голосові файли (≈23 МБ)']);
    expect(buttons()[0].disabled).toBe(false);
    expect(root.querySelector('progress')).toBeNull();
    buttons()[0].click();
    expect(service.start).toHaveBeenCalledOnce();
  });

  it('is disabled with an explanation when no service worker controls the page', async () => {
    service.controlled.set(false);
    await render();
    const button = buttons()[0];
    expect(button.disabled).toBe(true);
    const hint = root.querySelector('#offline-voice-hint')!;
    expect(hint.textContent).toContain('після того, як ви закриєте й знову відкриєте застосунок');
    expect(button.getAttribute('aria-describedby')).toBe('offline-voice-hint');
  });

  it('warns about save-data mode without blocking the download', async () => {
    service.saveData.set(true);
    await render();
    expect(root.querySelector('.warning')!.textContent).toContain('економію трафіку');
    expect(buttons()[0].disabled).toBe(false);
  });

  it('shows a labelled progress bar and count while running, with a stop button', async () => {
    service.phase.set('running');
    service.saved.set(1234);
    await render();
    const progress = root.querySelector('progress')!;
    expect(progress.getAttribute('aria-label')).toBeTruthy();
    expect(progress.max).toBe(3596);
    expect(progress.value).toBe(1234);
    const count = root.querySelector('.count')!.textContent.replace(/\s/g, ' ');
    expect(count).toBe('1 234 з 3 596');
    expect(progress.getAttribute('aria-valuetext')!.replace(/\s/g, ' ')).toBe('1 234 з 3 596');
    expect(buttonText()).toEqual(['Зупинити']);
    buttons()[0].click();
    expect(service.stop).toHaveBeenCalledOnce();
  });

  it('announces phases in one live region, not every file', async () => {
    expect(status().textContent).toBe('');
    service.phase.set('running');
    await render();
    const live = status().textContent;
    expect(live).toContain('Завантажуємо');
    service.saved.set(500);
    await render();
    expect(status().textContent).toBe(live);
    service.phase.set('stopped');
    await render();
    expect(status().textContent!.replace(/\s/g, ' ')).toContain('зупинено. Збережено 500 з 3 596');
    expect(buttonText()).toEqual(['Продовжити завантаження']);
  });

  it('shows the failures and retries only those', async () => {
    service.phase.set('finished');
    service.saved.set(3590);
    service.failed.set(6);
    await render();
    expect(status().textContent!.replace(/\s/g, ' ')).toBe(
      'Збережено 3 590 з 3 596. Не вдалося завантажити: 6.',
    );
    expect(buttonText()).toEqual(['Спробувати ще раз']);
    buttons()[0].click();
    expect(service.retryFailed).toHaveBeenCalledOnce();
    expect(service.start).not.toHaveBeenCalled();
  });

  it('disables retry if the worker no longer controls the page', async () => {
    service.phase.set('finished');
    service.failed.set(1);
    service.controlled.set(false);
    await render();
    expect(buttonText()).toEqual(['Спробувати ще раз']);
    expect(buttons()[0].disabled).toBe(true);
    expect(buttons()[0].getAttribute('aria-describedby')).toBe('offline-voice-hint');
  });

  it('says so when everything is saved, also on a later visit', async () => {
    service.complete.set(true);
    service.saved.set(3596);
    await render();
    expect(status().textContent).toBe('Усі голосові файли збережено.');
    expect(root.querySelector('progress')).toBeNull();
  });

  it('invites to download again when the dictionary has new voices', async () => {
    service.outdated.set(true);
    await render();
    expect(status().textContent).toContain('Голосові файли оновлено');
    expect(buttonText()[0]).toContain('Завантажити всі голосові файли');
  });

  it('explains a manifest that cannot be read and keeps the button off', async () => {
    service.total.set(0);
    service.megabytes.set(0);
    service.manifestFailed.set(true);
    await render();
    expect(root.querySelector('.manifest-error')!.textContent).toContain('список голосових файлів');
    expect(buttons()[0].disabled).toBe(true);
    expect(buttonText()[0]).toBe('Завантажити всі голосові файли');
  });

  describe('focus', () => {
    beforeEach(() => document.body.append(root));
    afterEach(() => root.remove());

    it('moves to «Зупинити» when the download starts and back to a button when it ends', async () => {
      const start = buttons()[0];
      start.focus();
      service.phase.set('running');
      await render();
      expect(document.activeElement).toBe(buttons()[0]);
      expect(buttons()[0].textContent!.trim()).toBe('Зупинити');

      service.phase.set('finished');
      service.saved.set(3596);
      service.complete.set(true);
      await render();
      expect(document.activeElement).toBe(buttons()[0]);
      expect(buttons()[0].textContent!.trim()).toBe('Перевірити ще раз');
    });

    it('does not take the focus from somewhere else', async () => {
      const other = document.createElement('button');
      document.body.append(other);
      other.focus();
      service.phase.set('running');
      await render();
      expect(document.activeElement).toBe(other);
      other.remove();
    });
  });
});
