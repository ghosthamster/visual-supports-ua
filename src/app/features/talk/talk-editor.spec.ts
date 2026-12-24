import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import { RecordingRepository } from '../../core/services/recording-repository';
import { TalkBoardRepository } from '../../core/services/talk-board-repository';
import { VoiceRecorderService } from '../../core/services/voice-recorder.service';
import { VoicePrefetch } from '../../core/services/voice-prefetch.service';
import type { SymbolRecord } from '../../core/models';
import type { TalkBoard } from '../../core/talk-board';
import { button } from '../library/test-controls';
import { VoiceRecorder } from '../recording/voice-recorder';
import { SymbolPicker } from '../symbols/symbol-picker';
import { TalkEditor } from './talk-editor';

const picture = (id: string, labelUk: string): SymbolRecord => ({
  id,
  source: 'arasaac',
  sourceId: id.split(':')[1],
  labelUk,
  keywords: [labelUk],
  imageUrl: 'https://static.arasaac.org/pictograms/400/400_300.png',
  attribution: 'ARASAAC',
});

const board: TalkBoard = {
  id: 'talk-1',
  title: 'Урок',
  size: '2×2',
  cells: [
    { symbolId: 'arasaac:400', label: 'читати' },
    { symbolId: 'arasaac:401', label: 'малювати' },
    null,
    null,
  ],
  sound: false,
  sentence: false,
  createdAt: 1,
  updatedAt: 100,
};

/** Lets the dialog's queued `close` event (a macrotask) run. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('TalkEditor cell dialog', () => {
  afterEach(() => vi.restoreAllMocks());

  async function setup(opened: TalkBoard = board, pictures: SymbolRecord[] = []) {
    const keep = vi.fn<(texts: readonly string[]) => void>();
    const discarded: string[] = [];
    const recordings = {
      add: vi.fn(),
      delete: vi.fn().mockResolvedValue(undefined),
      deleteUnreferenced: vi.fn(async (ids: Iterable<string>) => {
        discarded.push(...ids);
      }),
    };
    const save = vi.fn(async (saved: TalkBoard) => saved);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: RecordingRepository, useValue: recordings },
        { provide: VoicePrefetch, useValue: { keep } },
        {
          provide: TalkBoardRepository,
          useValue: {
            get: vi.fn(async () => opened),
            pictures: vi.fn(async () => new Map(pictures.map((item) => [item.id, item]))),
            missingPictures: vi.fn(async () => new Set()),
            save,
          },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    const editor = await harness.navigateByUrl('/talk/talk-1', TalkEditor);
    await harness.fixture.whenStable();
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    const dialog = root.querySelector<HTMLDialogElement>('dialog[aria-labelledby="cell-title"]')!;
    const cells = () => root.querySelectorAll<HTMLButtonElement>('.cell app-symbol-card button');
    const label = () => dialog.querySelector<HTMLInputElement>('input.vs-control');
    const cancel = () => button(dialog, 'Скасувати');

    const settle = async () => {
      harness.detectChanges();
      await harness.fixture.whenStable();
      harness.detectChanges();
    };

    cells()[0].click();
    await settle();
    const recorder = () =>
      harness.fixture.debugElement.query(By.directive(VoiceRecorder))
        .componentInstance as VoiceRecorder;
    const pick = async (symbol: SymbolRecord) => {
      const picker: SymbolPicker = harness.fixture.debugElement.query(
        By.directive(SymbolPicker),
      ).componentInstance;
      picker.picked.emit(symbol);
      await settle();
    };
    return {
      keep,
      pick,
      dialog,
      cells,
      label,
      cancel,
      settle,
      recorder,
      recordings,
      discarded,
      save,
      editor,
      root,
    };
  }

  it('discards a recording that finishes saving after Escape and a quick reopen', async () => {
    const { dialog, cells, settle, recordings } = await setup();
    vi.spyOn(VoiceRecorderService.prototype, 'record').mockResolvedValue({
      blob: new Blob(['voice']),
      durationMs: 500,
    });
    let finish!: (id: string) => void;
    recordings.add.mockReturnValue(new Promise<string>((resolve) => (finish = resolve)));
    button(dialog, 'Записати голос').click();
    await settle();
    expect(recordings.add).toHaveBeenCalledOnce();

    // Escape closes the native dialog before its queued close event arrives.
    dialog.open = false;
    cells()[1].click();
    finish('late');
    await settle();
    dialog.dispatchEvent(new Event('close'));
    await settle();
    expect(recordings.delete).toHaveBeenCalledWith('late');
    expect(dialog.textContent).not.toContain('Прослухати');
    expect(button(dialog, 'Зберегти').disabled).toBe(false);
  });

  it('discards only unused clips on quick reopen, even during a save', async () => {
    const { dialog, cells, cancel, settle, recorder, discarded, save, root } = await setup();
    let finish!: (saved: TalkBoard) => void;
    save.mockReturnValueOnce(new Promise<TalkBoard>((resolve) => (finish = resolve)));
    recorder().recorded.emit('kept');
    await settle();
    button(dialog, 'Зберегти').click();
    cells()[0].click();
    await settle();
    expect(save.mock.calls[0][0].cells[0]?.recordingId).toBe('kept');
    recorder().recorded.emit('cancelled');
    cancel().click();
    await settle();
    const confirm = root.querySelector<HTMLDialogElement>('dialog.confirm-dialog')!;
    button(confirm, 'Закрити без запису').click();
    await vi.waitFor(() => expect(dialog.open).toBe(false));
    cells()[1].click();
    await settle();
    recorder().recorded.emit('cleared');
    button(dialog, 'Очистити клітинку').click();
    cells()[0].click();
    await nextTask();
    await settle();
    expect(discarded).toEqual(['cancelled', 'cleared']);
    expect(dialog.textContent).toContain('Прослухати');
    finish(save.mock.calls[0][0]);
    await settle();
  });

  it('asks before «Скасувати», Escape or leaving drops a new recording', async () => {
    const { dialog, cancel, settle, recorder, discarded, editor, root } = await setup();
    const confirm = root.querySelector<HTMLDialogElement>('dialog.confirm-dialog')!;
    const escape = () => {
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      dialog.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(escape()).toBe(false);
    recorder().recorded.emit('new');
    await settle();
    cancel().click();
    await settle();
    expect(confirm.open).toBe(true);
    button(confirm, 'Залишитись').click();
    await nextTask();
    expect(dialog.open).toBe(true);

    expect(escape()).toBe(true);
    await settle();
    button(confirm, 'Залишитись').click();
    await nextTask();
    expect(dialog.open).toBe(true);
    expect(discarded).toEqual([]);

    const leaving = editor.canLeave();
    await nextTask();
    await settle();
    button(confirm, 'Закрити без запису').click();
    expect(await leaving).toBe(true);
  });

  it('ignores the queued close event of a previous session once the dialog is reopened', async () => {
    const { dialog, cells, label, cancel, settle } = await setup();
    expect(dialog.open).toBe(true);
    expect(label()?.value).toBe('читати');

    // Cancel, then open another cell before the browser has delivered the first `close` event.
    cancel().click();
    cells()[1].click();
    await settle();
    expect(dialog.open).toBe(true);

    await nextTask();
    await settle();

    expect(dialog.open).toBe(true);
    expect(label()?.value).toBe('малювати');
    expect(dialog.querySelector('h2')?.textContent).toContain('Клітинка 2');

    // A genuine close still discards the draft.
    cancel().click();
    await nextTask();
    await settle();
    expect(label()).toBeNull();
  });

  describe('another picture and the recording', () => {
    const water = picture('arasaac:1', 'вода');
    const recorded = (label = 'вода'): TalkBoard => ({
      ...board,
      cells: [{ symbolId: water.id, label, recordingId: 'rec' }, null, null, null],
    });
    const note = (dialog: HTMLElement) =>
      dialog.querySelector('.voice-note[role=status]')!.textContent!.trim();

    it('drops the recording of the old word, says so, and stores the cell without it', async () => {
      const { dialog, pick, save, discarded, settle } = await setup(recorded(), [water]);
      expect(note(dialog)).toBe('');
      await pick(picture('arasaac:2', 'яблуко'));
      expect(note(dialog)).toContain('Слово змінилося, тому запис голосу прибрано');
      expect(note(dialog)).toContain('натисніть «Скасувати»');
      expect(dialog.textContent).not.toContain('Прослухати');
      // The board still uses the clip: only saving without it may delete it.
      expect(discarded).toEqual([]);
      button(dialog, 'Зберегти').click();
      await settle();
      expect(save.mock.calls[0][0].cells[0]).toEqual({ symbolId: 'arasaac:2', label: 'яблуко' });
    });

    it('«Скасувати» brings the word and its recording back', async () => {
      const { dialog, pick, cancel, cells, label, save, discarded, settle } = await setup(
        recorded(),
        [water],
      );
      await pick(picture('arasaac:2', 'яблуко'));
      cancel().click();
      await nextTask();
      await settle();
      cells()[0].click();
      await settle();
      expect(label()?.value).toBe('вода');
      expect(dialog.textContent).toContain('Прослухати');
      expect(note(dialog)).toBe('');
      expect(save).not.toHaveBeenCalled();
      expect(discarded).toEqual([]);
    });

    it('keeps the recording with the teacher’s own caption, and for the same word', async () => {
      const own = await setup(recorded('хочу води'), [water]);
      await own.pick(picture('arasaac:2', 'яблуко'));
      expect(own.label()?.value).toBe('хочу води');
      expect(own.dialog.textContent).toContain('Прослухати');
      expect(note(own.dialog)).toBe('');

      TestBed.resetTestingModule();
      const same = await setup(recorded(), [water]);
      await same.pick(picture('arasaac:3', 'Вода'));
      expect(same.dialog.textContent).toContain('Прослухати');
      expect(note(same.dialog)).toBe('');
    });

    it('typing a caption keeps the recording', async () => {
      const { dialog, label, save, settle } = await setup(recorded(), [water]);
      label()!.value = 'водичка';
      label()!.dispatchEvent(new Event('input'));
      await settle();
      button(dialog, 'Зберегти').click();
      await settle();
      expect(save.mock.calls[0][0].cells[0]).toMatchObject({
        label: 'водичка',
        recordingId: 'rec',
      });
    });

    it('throws away a clip made in this dialog, and the note goes with a new one', async () => {
      const { dialog, pick, recorder, discarded, settle } = await setup(recorded(), [water]);
      recorder().recorded.emit('new');
      await settle();
      await pick(picture('arasaac:2', 'яблуко'));
      expect(discarded).toEqual(['new']);
      expect(note(dialog)).toContain('новий запис голосу прибрано');
      recorder().recorded.emit('newer');
      await settle();
      expect(note(dialog)).toBe('');
      expect(dialog.textContent).toContain('Прослухати');
    });

    it('no other picture while a recording is being made: it would get the old word', async () => {
      const { dialog, recorder, settle } = await setup(recorded(), [water]);
      const change = button(dialog, 'Змінити символ');
      expect(change.disabled).toBe(false);
      recorder().working.set(true);
      await settle();
      expect(change.disabled).toBe(true);
    });
  });

  it('fetches the ready voices of the board when it is opened and saved, if it speaks', async () => {
    const words: TalkBoard = {
      ...board,
      sound: true,
      cells: [
        { symbolId: 'arasaac:1', label: 'вода' },
        { symbolId: 'arasaac:2', label: 'сік', recordingId: 'rec' },
        null,
        null,
        // Hidden by the small grid.
        { symbolId: 'arasaac:3', label: 'чай' },
      ],
    };
    const { keep, dialog, label, settle } = await setup(words);
    expect(keep.mock.calls).toEqual([[['вода']]]);
    label()!.value = 'молоко';
    label()!.dispatchEvent(new Event('input'));
    await settle();
    button(dialog, 'Зберегти').click();
    await settle();
    await vi.waitFor(() => expect(keep.mock.lastCall).toEqual([['молоко']]));

    TestBed.resetTestingModule();
    expect((await setup()).keep).not.toHaveBeenCalled();
  });

  describe('the title', () => {
    const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    async function titleSetup() {
      const opened = await setup();
      const input = opened.root.querySelector<HTMLInputElement>('label.title input')!;
      const type = (value: string) => {
        input.value = value;
        input.dispatchEvent(new Event('input'));
      };
      const status = () => opened.root.querySelector('[role=status]')?.textContent?.trim();
      return { ...opened, input, type, status };
    }

    it('is unsaved from the first keystroke and saves without leaving the field', async () => {
      const { save, input, type, status, settle } = await titleSetup();
      type('Наш клас ');
      await settle();
      expect(status()).toBe('Зберігаємо…');
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 3000 });
      await settle();
      expect(save.mock.calls[0][0].title).toBe('Наш клас');
      expect(status()).toBe('✓ Збережено');
      // The space before the next word is still there.
      expect(input.value).toBe('Наш клас ');
    });

    it('is stored before the editor is left with the keyboard still in the field', async () => {
      const { editor, save, type } = await titleSetup();
      type('Наш клас');
      expect(await editor.canLeave()).toBe(true);
      expect(save.mock.calls.at(-1)![0].title).toBe('Наш клас');
    });

    it('is not called saved when another edit is stored first', async () => {
      const { editor, save, type, status, settle } = await titleSetup();
      type('Наш клас');
      (editor as unknown as { update(change: object): void }).update({ sound: true });
      await nextTask();
      await settle();
      expect(save).toHaveBeenCalledOnce();
      expect(status()).toBe('Зберігаємо…');
      await later(700);
      await settle();
      expect(save.mock.calls.at(-1)![0]).toMatchObject({ title: 'Наш клас', sound: true });
      expect(status()).toBe('✓ Збережено');
    });

    it('is stored at once when the page is hidden', async () => {
      const { save, type } = await titleSetup();
      type('Наш клас');
      window.dispatchEvent(new Event('pagehide'));
      expect(save).toHaveBeenCalledOnce();
      expect(save.mock.calls[0][0].title).toBe('Наш клас');
    });

    it('goes back to the title from before when it is left empty', async () => {
      const { save, input, type, settle } = await titleSetup();
      type('У');
      await later(700);
      type('');
      await later(700);
      await settle();
      expect(input.value).toBe('');
      input.dispatchEvent(new Event('change'));
      await settle();
      expect(input.value).toBe('Урок');
      expect(save.mock.calls.at(-1)![0].title).toBe('Урок');
    });
  });

  describe('leaving', () => {
    const closingWarns = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('warns about unsaved changes in the open cell dialog, and only about changes', async () => {
      const { dialog, label, cancel, settle, cells } = await setup();
      expect(closingWarns()).toBe(false);
      label()!.value = 'читаю';
      label()!.dispatchEvent(new Event('input'));
      await settle();
      expect(closingWarns()).toBe(true);
      cancel().click();
      await nextTask();
      await settle();
      expect(closingWarns()).toBe(false);

      cells()[0].click();
      await settle();
      const group = dialog.querySelector('select')!;
      group.selectedIndex = 1;
      group.dispatchEvent(new Event('change'));
      await settle();
      expect(closingWarns()).toBe(true);
      button(dialog, 'Зберегти').click();
      await nextTask();
      await settle();
      expect(closingWarns()).toBe(false);
    });

    it('waits for a recording that is still being stored before it lets the editor go', async () => {
      const { editor, recorder, settle } = await setup();
      let stored!: () => void;
      const pending = new Promise<void>((resolve) => (stored = resolve));
      vi.spyOn(recorder(), 'pendingStore').mockReturnValue(pending);
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);

      let answer: boolean | undefined;
      void editor.canLeave().then((leave: boolean) => (answer = leave));
      await nextTask();
      expect(answer).toBeUndefined();
      stored();
      await settle();
      await nextTask();
      expect(answer).toBe(true);
    });

    it('asks before a fragment of an interrupted recording is lost', async () => {
      const { editor, root, recorder, settle } = await setup();
      recorder().fragment.set({ blob: new Blob(['a']), durationMs: 900, interrupted: true });
      await settle();
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);

      let answer: boolean | undefined;
      void editor.canLeave().then((leave: boolean) => (answer = leave));
      await nextTask();
      await settle();
      const confirm = root.querySelector<HTMLDialogElement>('dialog.confirm-dialog')!;
      expect(confirm.textContent).toContain('Вийти без уривка?');
      button(confirm, 'Залишитись').click();
      await nextTask();
      expect(answer).toBe(false);
    });

    it('asks in the styled dialog when changes are unsaved, and honours both answers', async () => {
      const { editor, root, save, settle } = await setup();
      save.mockRejectedValue(new Error('disk full'));
      const title = root.querySelector<HTMLInputElement>('label.title input')!;
      title.value = 'Нова назва';
      title.dispatchEvent(new Event('change'));
      await settle();
      await nextTask();
      const confirm = root.querySelector<HTMLDialogElement>('dialog.confirm-dialog')!;

      let answer: boolean | undefined;
      void editor.canLeave().then((leave: boolean) => (answer = leave));
      await nextTask();
      await settle();
      expect(confirm.open).toBe(true);
      expect(confirm.textContent).toContain('Вийти без збереження?');
      button(confirm, 'Залишитись').click();
      await nextTask();
      expect(answer).toBe(false);
      expect(confirm.open).toBe(false);

      answer = undefined;
      void editor.canLeave().then((leave: boolean) => (answer = leave));
      await nextTask();
      await settle();
      button(confirm, 'Вийти').click();
      await nextTask();
      expect(answer).toBe(true);
    });

    it('does not reopen print preview or navigate back after leaving mid-load', async () => {
      let resolveBoard!: (value: TalkBoard) => void;
      TestBed.configureTestingModule({
        providers: [
          provideRouter(routes),
          {
            provide: TalkBoardRepository,
            useValue: {
              get: vi.fn(() => new Promise<TalkBoard>((resolve) => (resolveBoard = resolve))),
              pictures: vi.fn(async () => new Map()),
            },
          },
        ],
      });
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/talk/talk-1?print=1', TalkEditor);
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate');

      await harness.navigateByUrl('/stories');
      resolveBoard(board);
      await nextTask();
      await harness.fixture.whenStable();

      expect(navigate).not.toHaveBeenCalled();
      expect(router.url).toBe('/stories');
    });
  });
});
