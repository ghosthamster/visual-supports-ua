import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import type { AppDb } from '../../core/db';
import type { Board } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { setupTestDb } from '../../core/services/test-db';
import { BoardShowPage } from '../editor/board-show-page';
import type { BoardSession } from '../editor/board-session';
import { KidSession } from '../kid-home/kid-session';
import { BoardTemplateService } from './board-template.service';
import type { BoardTemplate } from './board-templates';
import { BOARD_TEMPLATES } from './board-templates.gallery';

// Dexie captures the Blob constructor at module load (see symbol-library.service.spec).
await vi.hoisted(async () => {
  vi.stubGlobal('Blob', (await new Response().blob()).constructor);
});

const WAIT_MS = 5_000;

describe('ReadyBoardShowPage', { timeout: 4 * WAIT_MS }, () => {
  let db: AppDb;
  let harness: RouterTestingHarness;
  const show = HTMLDialogElement.prototype.showModal;

  beforeEach(async () => {
    HTMLDialogElement.prototype.showModal ??= () => undefined;
    db = setupTestDb();
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    harness = await RouterTestingHarness.create();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = show;
    await db.delete();
  });

  async function open(id: string): Promise<BoardSession> {
    await harness.navigateByUrl(`/templates/${id}/show`);
    const page = harness.fixture.debugElement.query(By.directive(BoardShowPage));
    const { session } = page.componentInstance as BoardShowPage;
    await vi.waitFor(() => expect(session.board()?.id).toBe(id), WAIT_MS);
    harness.detectChanges();
    return session;
  }

  const stored = async () =>
    Object.fromEntries(
      await Promise.all(db.tables.map(async (table) => [table.name, await table.count()])),
    );
  const done = (session: BoardSession) => session.board()!.items.map((item) => item.done);
  const settled = async (session: BoardSession) => {
    expect(await session.canLeave()).toBe(true);
    expect(session.status()).toBe('saved');
  };

  /** What the child sees: the words instead of the ids of the pictures, no dates. */
  const look = ({ items, reward, ...board }: Board, labels: Record<string, string>) => {
    const word = ({ symbolId, ...item }: Board['items'][number]) => ({
      ...item,
      word: labels[symbolId ?? ''],
    });
    const { title, type, header, days, style } = board;
    return {
      title,
      type,
      header,
      days,
      style,
      items: items.map(word),
      reward: reward && word(reward),
    };
  };

  const byType = new Map<string, BoardTemplate>();
  for (const template of BOARD_TEMPLATES) byType.set(template.type, template);

  for (const [type, template] of byType) {
    it(`shows a ${type} board as a copy would look and stores no tap`, async () => {
      await TestBed.inject(SettingsService).save({
        ...(await TestBed.inject(SettingsService).load()),
        letterCase: 'upper',
        skin: 'black',
      });
      const before = await stored();
      const session = await open(template.id);
      const shown = look(session.board()!, session.labels());
      for (const url of Object.values(session.images())) {
        expect(url).toMatch(/^https:\/\/(static|api)\.arasaac\.org\//);
      }
      expect(Object.values(session.images()).join()).toContain('skin=black');

      if (type === 'choice') session.selectChoice(1);
      else session.toggle(1);
      await settled(session);
      expect(done(session).indexOf(true)).toBe(1);
      session.resetDone();
      await settled(session);
      // A week starts today's column anew, so the tick of another day may stay.
      if (type !== 'week') expect(done(session)).not.toContain(true);
      expect(await stored()).toEqual(before);

      vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
      const copy = await TestBed.inject(BoardTemplateService).create(template);
      vi.unstubAllGlobals();
      const records = await db.symbols.toArray();
      const labels = Object.fromEntries(records.map(({ id, labelUk }) => [id, labelUk]));
      expect(shown).toEqual(look(copy, labels));
    });
  }

  it('keeps every tick, also of quick taps, and the way of showing until it is left', async () => {
    const session = await open('wash-hands');
    session.toggle(0);
    session.toggle(1);
    session.setShowMode('step');
    await settled(session);
    await session.checkForChanges();
    expect(done(session).slice(0, 3)).toEqual([true, true, false]);
    expect(session.board()!.style.showMode).toBe('step');
    expect(session.rearranged()).toBe(0);

    await harness.navigateByUrl('/templates/wash-hands');
    expect(done(await open('wash-hands'))).not.toContain(true);
  });

  it('goes back in the history to the page it was opened from, else replaces itself with it', async () => {
    const session = await open('wash-hands');
    const location = TestBed.inject(Location);
    const back = vi.spyOn(location, 'back').mockImplementation(() => undefined);
    const state = vi.spyOn(location, 'getState');
    state.mockReturnValue({ fromReadyPage: true });
    session.goBack();
    expect(back).toHaveBeenCalledOnce();
    state.mockReturnValue(null);
    session.goBack();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/templates/wash-hands'));
    expect(back).toHaveBeenCalledOnce();
  });

  it('leads a wrong address to the page that says so', async () => {
    await harness.navigateByUrl('/templates/no-such-board/show');
    expect(TestBed.inject(Router).url).toBe('/templates/no-such-board');
    expect(harness.routeNativeElement?.textContent).toContain('Сторінку не знайдено');
  });

  it('is closed to a child session, like the show mode of a ready scale', async () => {
    const kid = TestBed.inject(KidSession);
    kid.start();
    try {
      for (const url of ['/templates/wash-hands/show', '/scales/ready/voice/show']) {
        await harness.navigateByUrl(`${url}?from=kid`);
        expect(TestBed.inject(Router).url).toBe('/kid');
      }
    } finally {
      kid.end();
    }
  });
});
