import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import type { AppDb } from '../../core/db';
import type { Board, BoardItem, BoardType, SymbolRecord } from '../../core/models';
import { BoardRepository } from '../../core/services/board-repository';
import { DictionaryAudioService } from '../../core/services/dictionary-audio.service';
import { RecordingRepository } from '../../core/services/recording-repository';
import { setupTestDb } from '../../core/services/test-db';
import { type SpeechRequest, UkSpeechService } from '../../core/services/uk-speech.service';
import {
  type RecordedClip,
  VoiceRecorderService,
} from '../../core/services/voice-recorder.service';
import { assertIntegrity } from '../../core/testing/integrity';
import { audioBlob, PICTOGRAM_ID, pictogramRecord } from '../../core/testing/seed';
import { FRAGMENT_QUESTION, VoiceRecorder } from '../recording/voice-recorder';
import { SymbolPicker } from '../symbols/symbol-picker';
import { BoardEditorPage } from './board-editor-page';

/** The teacher's own voice on board cards: recorded in the editor, heard by the child in Show. */
describe('board voice', () => {
  let db: AppDb;
  let boards: BoardRepository;
  let harness: RouterTestingHarness;
  let clip: RecordedClip | undefined;
  const record = vi.fn(async () => clip);
  const speak = vi.fn<(request: string | SpeechRequest) => void>();
  const stop = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    db = setupTestDb();
    clip = { blob: audioBlob(1500, 1), durationMs: 2000 };
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    vi.spyOn(VoiceRecorderService.prototype, 'record').mockImplementation(record);
    vi.spyOn(UkSpeechService.prototype, 'speak').mockImplementation(speak);
    vi.spyOn(UkSpeechService.prototype, 'stop').mockImplementation(stop);
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      if (!this.open) return;
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    boards = TestBed.inject(BoardRepository);
    await db.symbols.bulkPut([
      pictogramRecord(),
      { ...pictogramRecord(), id: 'arasaac:2', sourceId: '2', labelUk: 'куртка' },
      { ...pictogramRecord(), id: 'arasaac:3', sourceId: '3', labelUk: 'М’яч' },
    ]);
    harness = await RouterTestingHarness.create();
  });

  afterEach(async () => {
    await harness.navigateByUrl('/');
    vi.restoreAllMocks();
    await assertIntegrity(db);
    await db.delete();
  });

  const root = () => harness.routeNativeElement!;
  const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
    root().querySelector<T>(selector)!;
  const button = (text: string, within: ParentNode = root()) =>
    [...within.querySelectorAll('button')].find((item) => item.textContent.includes(text))!;
  const settle = async () => {
    await harness.fixture.whenStable();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  };
  const press = async (text: string, within?: ParentNode) => {
    button(text, within).click();
    await settle();
  };
  const add = () => TestBed.inject(RecordingRepository).add(audioBlob(1500, 9), 1000);
  const card = (label?: string, recordingId?: string): BoardItem => ({
    symbolId: PICTOGRAM_ID,
    done: false,
    ...(label ? { label } : {}),
    ...(recordingId ? { recordingId } : {}),
  });
  const make = (type: BoardType, items: BoardItem[], style: Partial<Board['style']> = {}) =>
    boards.create(type, {}, (board) => ({
      ...board,
      items,
      style: { ...board.style, ...style },
    }));
  const stored = async (board: Board) => (await db.boards.get(board.id))!;
  const saved = async (page: BoardEditorPage) => {
    await vi.waitFor(() => expect(page.session.status()).toBe('saved'), 3000);
    await settle();
  };
  const tools = () => el<HTMLDialogElement>('dialog[aria-labelledby="edit-card"]');

  async function edit(board: Board, index = 0): Promise<BoardEditorPage> {
    const page = await harness.navigateByUrl(`/board/${board.id}/edit`, BoardEditorPage);
    await vi.waitFor(async () => {
      await settle();
      expect(el('.card-action')).not.toBeNull();
    });
    root().querySelectorAll<HTMLButtonElement>('.card-action')[index].click();
    await settle();
    return page;
  }

  function pick(symbol: SymbolRecord): void {
    const picker: SymbolPicker = harness.routeDebugElement!.query(
      By.directive(SymbolPicker),
    ).componentInstance;
    picker.picked.emit(symbol);
  }

  describe('editor', () => {
    const steps = () => make('schedule', [card('Одягаємо синю куртку'), card(), card()]);

    it('records on a card, names it, marks it in the list and saves at once', async () => {
      const board = await steps();
      const page = await edit(board);
      expect(tools().textContent).toContain('в показі або в грі «Що спочатку?»');
      const start = button('Записати голос', tools());
      expect(start.getAttribute('aria-label')).toBe('Записати голос: Одягаємо синю куртку');
      start.click();
      await settle();
      await saved(page);
      const { recordingId } = (await stored(board)).items[0];
      expect(await db.recordings.count()).toBe(1);
      expect(await db.recordings.get(recordingId!)).toBeDefined();
      expect(button('Прослухати', tools())).toBeDefined();
      expect(tools().querySelector('[role=status]')!.textContent).toContain(
        'До картки 1 додано запис голосу.',
      );
      const [first, second] = root().querySelectorAll('.card-action');
      expect(first.textContent).toContain('є запис голосу');
      expect(second.textContent).not.toContain('є запис голосу');
    });

    it('typing keeps the recording; removing it can be undone', async () => {
      const id = await add();
      const board = await make('schedule', [card('А', id), card(), card()]);
      const page = await edit(board);
      const input = el<HTMLInputElement>('#card-label');
      input.value = 'Одягаємо куртку';
      input.dispatchEvent(new Event('input'));
      await saved(page);
      expect((await stored(board)).items[0]).toMatchObject({
        label: 'Одягаємо куртку',
        recordingId: id,
      });
      await press('Видалити запис', tools());
      await saved(page);
      expect((await stored(board)).items[0].recordingId).toBeUndefined();
      expect(await db.recordings.count()).toBe(0);
      await press('Готово', tools());
      el('.undo').click();
      await saved(page);
      expect((await stored(board)).items[0].recordingId).toBe(id);
      expect(await db.recordings.count()).toBe(1);
    });

    it('another word drops the recording and says so; Undo brings both back', async () => {
      const id = await add();
      const board = await make('schedule', [card(undefined, id), card(), card()]);
      const page = await edit(board);
      await press('Змінити символ', tools());
      pick((await db.symbols.get('arasaac:2'))!);
      await saved(page);
      expect((await stored(board)).items[0]).toMatchObject({ symbolId: 'arasaac:2' });
      expect((await stored(board)).items[0].recordingId).toBeUndefined();
      expect(root().textContent).toContain('тому запис голосу прибрано');
      el('.undo').click();
      await saved(page);
      expect(root().textContent).not.toContain('тому запис голосу прибрано');
      expect((await stored(board)).items[0]).toMatchObject({
        symbolId: PICTOGRAM_ID,
        recordingId: id,
      });
    });

    it('another picture of the same word keeps the recording', async () => {
      const id = await add();
      const board = await make('schedule', [card(undefined, id), card(), card()]);
      const page = await edit(board);
      await press('Змінити символ', tools());
      pick((await db.symbols.get('arasaac:3'))!);
      await saved(page);
      expect((await stored(board)).items[0]).toMatchObject({
        symbolId: 'arasaac:3',
        recordingId: id,
      });
      expect(root().textContent).not.toContain('тому запис голосу прибрано');
    });

    it('clearing a card drops its recording, and moving a card carries it', async () => {
      const id = await add();
      const board = await make('schedule', [card('А', id), card('Б'), card()]);
      const page = await edit(board);
      await press('Пізніше', tools());
      await saved(page);
      expect((await stored(board)).items.map((item) => item.recordingId)).toEqual([
        undefined,
        id,
        undefined,
      ]);
      await press('Очистити', tools());
      await saved(page);
      expect((await stored(board)).items[1]).toMatchObject({ symbolId: null });
      expect(await db.recordings.count()).toBe(0);
    });

    it('keeps the card under the microphone, and asks before an interrupted clip is lost', async () => {
      clip = { ...clip!, interrupted: true };
      const board = await steps();
      await edit(board);
      await press('Записати голос', tools());
      expect(tools().textContent).toContain('Запис перервався');
      for (const name of ['Змінити символ', 'Очистити', 'Пізніше', 'Видалити картку', 'Готово']) {
        expect(button(name, tools()).disabled).toBe(true);
      }
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      tools().dispatchEvent(escape);
      await settle();
      expect(escape.defaultPrevented).toBe(true);
      expect(confirm).toHaveBeenCalledExactlyOnceWith(FRAGMENT_QUESTION);
      expect(tools().open).toBe(true);
      expect(await TestBed.inject(Router).navigateByUrl('/')).toBe(false);
      await press('Використати уривок', tools());
      await vi.waitFor(async () =>
        expect((await stored(board)).items[0].recordingId).toBeDefined(),
      );
      confirm.mockClear();
      await settle();
      await press('Готово', tools());
      expect(tools().open).toBe(false);
      expect(el('app-voice-recorder')).toBeNull();
      expect(confirm).not.toHaveBeenCalled();
    });

    it('leaving waits for a clip that was stopped while an earlier change was being saved', async () => {
      const board = await steps();
      let stopRecording!: (clip: RecordedClip | undefined) => void;
      record.mockReturnValueOnce(new Promise((resolve) => (stopRecording = resolve)));
      const page = await edit(board);
      let finishSave!: () => void;
      const slow = new Promise<void>((resolve) => (finishSave = resolve));
      const save = boards.save.bind(boards);
      vi.spyOn(boards, 'save').mockImplementationOnce(async (...args) => {
        await slow;
        return save(...args);
      });
      const input = el<HTMLInputElement>('#card-label');
      input.value = 'Одягаємо куртку';
      input.dispatchEvent(new Event('input'));
      button('Записати голос', tools()).click();
      harness.detectChanges();
      const recorder = harness.routeDebugElement!.query(By.directive(VoiceRecorder))
        .componentInstance as VoiceRecorder;
      const storing = vi.spyOn(recorder, 'pendingStore').mockReturnValue(undefined);

      const left = page.canLeave();
      await Promise.resolve();
      // «Зупинити запис» while the caption is still on its way to the disk. The clip takes a while.
      storing.mockRestore();
      finishSave();
      await vi.waitFor(async () =>
        expect((await stored(board)).items[0].label).toBe('Одягаємо куртку'),
      );
      let answer: boolean | undefined;
      void left.then((value) => (answer = value));
      await new Promise((resolve) => setTimeout(resolve, 50));
      const early = answer;
      stopRecording(clip);
      expect(early).toBeUndefined();
      expect(await left).toBe(true);
      expect((await stored(board)).items[0].recordingId).toBeDefined();
    });

    it('a microphone that is refused changes nothing', async () => {
      clip = undefined;
      const board = await steps();
      await edit(board);
      await press('Записати голос', tools());
      expect(button('Записати голос', tools()).disabled).toBe(false);
      expect((await stored(board)).updatedAt).toBe(board.updatedAt);
    });

    it('offers no recording for a reward or a card without a picture', async () => {
      const board = await make('token', [
        { symbolId: null, done: false },
        { symbolId: null, done: false },
        { symbolId: null, done: false },
      ]);
      await db.boards.update(board.id, { reward: card() });
      await edit(board);
      expect(el('#card-label')).not.toBeNull();
      expect(el('app-voice-recorder')).toBeNull();
      const empty = await make('choice', [{ symbolId: null, done: false }, card()]);
      await edit(empty);
      expect(el('app-voice-recorder')).toBeNull();
    });
  });

  describe('show', () => {
    const show = async (board: Board) => {
      await harness.navigateByUrl(`/board/${board.id}/show`);
      await vi.waitFor(async () => {
        await settle();
        expect(el('app-board-view')).not.toBeNull();
      });
      stop.mockClear();
    };
    const cards = () => root().querySelectorAll<HTMLButtonElement>('button.symbol-card');
    const spoken = () =>
      speak.mock.calls.map(([request]) => (typeof request === 'string' ? request : request.text));
    const listen = () => root().querySelector<HTMLButtonElement>('button[aria-label^=Прослухати]');

    it('plays only the recorded card, only on a tap, and starts no second sound', async () => {
      const board = await make('schedule', [card('Синя куртка', await add()), card('Б'), card()]);
      await show(board);
      expect(speak).not.toHaveBeenCalled();
      cards()[0].click();
      await settle();
      expect(spoken()).toEqual(['Синя куртка']);
      const request = speak.mock.calls[0][0] as SpeechRequest;
      expect(await request.recording).toBeInstanceOf(Blob);
      // A silent card ends the one before it.
      cards()[1].click();
      await settle();
      expect(spoken()).toEqual(['Синя куртка']);
      expect(stop).toHaveBeenCalled();
      expect((await stored(board)).items[0].recordingId).toBeDefined();
    });

    it('a board without recordings is as silent as before and loads no voice files', async () => {
      const load = vi.spyOn(DictionaryAudioService.prototype, 'load');
      await show(await make('schedule', [card('А'), card('Б'), card()]));
      cards()[0].click();
      await settle();
      expect(speak).not.toHaveBeenCalled();
      expect(load).not.toHaveBeenCalled();
      expect(el('.corner-btn--sound')?.textContent).not.toContain('голос');
    });

    it('speaks a choice when it is chosen and is quiet when it is taken back', async () => {
      const board = await make('choice', [card('Сік', await add()), card('Вода', await add())]);
      await show(board);
      cards()[1].click();
      await settle();
      expect(spoken()).toEqual(['Вода']);
      stop.mockClear();
      cards()[1].click();
      await settle();
      expect(spoken()).toEqual(['Вода']);
      expect(stop).toHaveBeenCalled();
    });

    it.each(['step', 'nowNext'] as const)(
      'in «%s» the child listens with a button, and moving on stops the voice',
      async (showMode) => {
        const board = await make(
          'schedule',
          [card('А', await add()), card('Б'), card('В', await add())],
          { showMode },
        );
        await show(board);
        expect(speak).not.toHaveBeenCalled();
        expect(listen()!.getAttribute('aria-label')).toBe('Прослухати: А');
        listen()!.click();
        await settle();
        expect(spoken()).toEqual(['А']);
        expect((await stored(board)).items[0].done).toBe(false);
        stop.mockClear();
        (showMode === 'step' ? button('Готово, далі') : cards()[0]).click();
        await settle();
        expect(stop).toHaveBeenCalled();
        expect(spoken()).toEqual(['А']);
        // The next step has no recording: no button that would do nothing.
        expect(listen()).toBeNull();
      },
    );

    it('stops on reset and on leaving', async () => {
      const board = await make('firstThen', [card('А', await add()), card('Б')]);
      await show(board);
      cards()[0].click();
      await settle();
      const reset = el('.corner-btn--reset');
      reset.click();
      reset.click();
      await settle();
      expect(stop).toHaveBeenCalled();
      stop.mockClear();
      await harness.navigateByUrl('/');
      expect(stop).toHaveBeenCalled();
    });

    it('the tokens and the reward of a token board stay silent', async () => {
      const board = await make('token', [card('А', await add()), card(), card()]);
      await show(board);
      el('.token-slot').click();
      await settle();
      expect(speak).not.toHaveBeenCalled();
    });
  });
});
