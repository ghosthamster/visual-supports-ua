import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board } from '../../core/models';
import { BoardShareService, type ShareLink } from '../../core/services/board-share.service';
import { ShareError } from '../../core/share/board-share';
import { setupTestDb } from '../../core/services/test-db';
import { ShareDialog } from './share-dialog';

@Component({
  imports: [ShareDialog],
  template: '<app-share-dialog [board]="board" />',
})
class Host {
  board: Board = {
    id: 'b',
    type: 'firstThen',
    title: 'Для спільного',
    items: [
      { symbolId: 'arasaac:2248', done: false },
      { symbolId: 'photo:p1', done: false },
    ],
    style: {
      symbolSize: 'M',
      labelPosition: 'below',
      letterCase: 'upper',
      fontFamily: 'Nunito',
      boardColor: '#ffffff',
      highContrast: false,
    },
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('ShareDialog', () => {
  let fixture: ComponentFixture<Host>;
  let root: HTMLElement;
  let service: BoardShareService;

  const open = async () => {
    const dialog = fixture.debugElement.children[0].componentInstance as ShareDialog;
    dialog.open();
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('input[readonly]')).not.toBeNull();
    });
  };
  const click = (name: string) =>
    Array.from(root.querySelectorAll('button'))
      .find((button) => button.textContent.trim() === name)!
      .click();

  beforeEach(async () => {
    const db = setupTestDb();
    await db.symbols.bulkAdd([
      {
        id: 'arasaac:2248',
        source: 'arasaac',
        sourceId: '2248',
        labelUk: 'мити руки',
        keywords: [],
        attribution: '',
      },
      {
        id: 'photo:p1',
        source: 'photo',
        sourceId: '',
        labelUk: 'Мама',
        keywords: [],
        attribution: '',
        imageBlob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
      },
    ]);
    // jsdom has no modal dialog yet.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    fixture = TestBed.createComponent(Host);
    root = fixture.nativeElement;
    service = TestBed.inject(BoardShareService);
    fixture.detectChanges();
    return () => void db.delete();
  });
  afterEach(() => vi.restoreAllMocks());

  it('is closed until opened, then offers a file and a link', async () => {
    expect(root.querySelector('dialog')?.hasAttribute('open')).toBe(false);
    expect(root.querySelector('h2')).toBeNull();
    await open();
    expect(root.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(root.querySelector('h2')?.textContent).toBe('Поділитися дошкою');
    expect(root.textContent).toContain('Завантажити файл');
    expect(root.textContent).toContain('Скопіювати посилання');
    const link = root.querySelector<HTMLInputElement>('input[readonly]')!;
    expect(link.value).toContain('/import?b=');
    expect(link.labels?.[0].textContent).toContain('Посилання на дошку');
  });

  it('tells the sender that recordings stay here, only when the board has any', async () => {
    await open();
    expect(root.textContent).not.toContain('записи голосу');
    fixture = TestBed.createComponent(Host);
    root = fixture.nativeElement;
    for (const item of fixture.componentInstance.board.items) item.recordingId = 'clip';
    fixture.detectChanges();
    await open();
    expect(root.textContent).toContain('Ваші записи голосу на картках не передаються.');
  });

  it('ignores a late close event from a previous session after the dialog was reopened', async () => {
    await open();
    const dialog = root.querySelector('dialog')!;
    // Browsers queue `close`, so it can arrive after the dialog was opened again.
    dialog.open = false;
    await open();
    dialog.dispatchEvent(new Event('close'));
    fixture.detectChanges();
    expect(dialog.open).toBe(true);
    expect(root.querySelector('h2')?.textContent).toBe('Поділитися дошкою');
    expect(root.querySelector('input[readonly]')).not.toBeNull();
  });

  it.each(['success', 'failure'])(
    'ignores a late link %s after a different board revision is shared',
    async (result) => {
      let finish!: () => void;
      vi.spyOn(service, 'buildLink').mockReturnValueOnce(
        new Promise<ShareLink>((resolve, reject) => {
          finish = () =>
            result === 'success'
              ? resolve({ url: 'old', length: 3, tooLong: false, photoSlots: 0 })
              : reject(new Error('old request failed'));
        }),
      );
      const share = fixture.debugElement.children[0].componentInstance as ShareDialog;
      share.open();
      fixture.detectChanges();
      root.querySelector('dialog')!.open = false;
      fixture.componentInstance.board = { ...fixture.componentInstance.board, title: 'Нова назва' };
      fixture.detectChanges();
      await open();
      const link = () => root.querySelector<HTMLInputElement>('input[readonly]')?.value;
      const current = link();
      finish();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(link()).toBe(current);
      expect(root.querySelector('[role="alert"]')).toBeNull();
    },
  );

  it('warns about children’s photos, keeps them out by default and tells about the link', async () => {
    await open();
    expect(root.textContent).toContain('Не діліться фото дітей');
    const checkbox = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(false);
    expect(checkbox.parentElement?.textContent).toContain('Додати мої фото (файл буде більшим)');
    expect(root.textContent).toContain('Фото у посилання не додаються: картки з фото (1)');

    const build = vi.spyOn(service, 'buildFile');
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    // jsdom cannot follow a download link.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    click('Завантажити файл');
    await vi.waitFor(() => expect(build).toHaveBeenCalledWith(expect.anything(), false));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('збережено');
    });
    checkbox.click();
    fixture.detectChanges();
    click('Завантажити файл');
    await vi.waitFor(() => expect(build).toHaveBeenLastCalledWith(expect.anything(), true));
  });

  it('says when a photo that was asked for could not be added to the file', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:file');
    const file = { blob: new Blob(), fileName: 'Дошка.vsboard.json' };
    const build = vi.spyOn(service, 'buildFile').mockResolvedValue({ ...file, photoSlots: 1 });
    await open();
    const status = () => root.querySelector('[role=status]')?.textContent ?? '';
    const download = async () => {
      click('Завантажити файл');
      await fixture.whenStable();
      fixture.detectChanges();
      expect(status()).toContain('збережено');
    };
    await download();
    expect(status()).not.toContain('не вдалося додати');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('input[type=checkbox]')).not.toBeNull();
    });
    root.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    await download();
    expect(build).toHaveBeenLastCalledWith(expect.anything(), true);
    expect(status()).toContain('на їхніх місцях (1) будуть лише підписи');
  });

  it('says why a file is too large and suggests dropping the photos only when they are in it', async () => {
    await open();
    const build = vi.spyOn(service, 'buildFile').mockRejectedValue(new ShareError('too-large'));
    click('Завантажити файл');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain(
        'Дошка завелика для файлу',
      );
    });
    expect(root.textContent).not.toContain('без фото');
    root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    fixture.detectChanges();
    click('Завантажити файл');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Спробуйте поділитися без фото');
    });
    expect(build).toHaveBeenLastCalledWith(expect.anything(), true);
    build.mockRejectedValue(new Error('boom'));
    click('Завантажити файл');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Не вдалося створити файл');
    });
  });

  it('copies the link and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await open();
    click('Скопіювати посилання');
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0]).toContain('/import?b=');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[role="status"]:not(:empty)')?.textContent).toContain(
        'Посилання скопійовано',
      );
    });
    // The button says it too, under the same accessible name, so it is announced once.
    const button = root.querySelector('button[aria-label="Скопіювати посилання"]');
    expect(button?.textContent?.trim()).toBe('Скопійовано ✓');
    expect(button?.closest('[role="status"], [aria-live]')).toBeNull();
  });

  it('lets them copy by hand when the browser refuses', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    await open();
    click('Скопіювати посилання');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Не вдалося скопіювати автоматично');
    });
  });

  it('suggests the file when the link is too long, and offers no copy button', async () => {
    vi.spyOn(service, 'buildLink').mockResolvedValue({
      url: 'https://x.test/import#b=z',
      length: 9000,
      tooLong: true,
      photoSlots: 0,
    });
    const dialog = fixture.debugElement.children[0].componentInstance as ShareDialog;
    dialog.open();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[role="alert"]')).not.toBeNull();
    });
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Краще надішліть файл');
    expect(root.textContent).not.toContain('Скопіювати посилання');
  });

  it('shows the system share button only where the browser has one', async () => {
    await open();
    const has = typeof navigator.share === 'function';
    expect(root.textContent?.includes('Надіслати…')).toBe(has);
  });

  it('closes with the button', async () => {
    await open();
    click('Закрити');
    fixture.detectChanges();
    expect(root.querySelector('dialog')?.hasAttribute('open')).toBe(false);
  });
});
