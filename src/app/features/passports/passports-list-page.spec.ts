import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import type { AppDb } from '../../core/db';
import { ARASAAC_ATTRIBUTION } from '../../core/models';
import { PassportRepository } from '../../core/services/passport-repository';
import { setupTestDb } from '../../core/services/test-db';
import { changedAgo, itemCountLabel, PassportsListPage } from './passports-list-page';
import { PASSPORT_TEMPLATES } from './passport-templates';

describe('PassportsListPage', () => {
  let db: AppDb;
  let repo: PassportRepository;
  let harness: RouterTestingHarness;
  let root: HTMLElement;

  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await harness.fixture.whenStable();
      harness.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  const cards = () => [...root.querySelectorAll<HTMLElement>('.saved-card')];
  const button = (text: string, scope: ParentNode = root) =>
    [...scope.querySelectorAll<HTMLElement>('button, a')].find(
      (el) => el.textContent?.trim() === text,
    );

  beforeEach(async () => {
    db = setupTestDb();
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    repo = TestBed.inject(PassportRepository);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/passports', PassportsListPage);
    root = harness.routeNativeElement!;
    await settle();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  it('introduces the page, lists both examples and says that nothing is saved yet', async () => {
    expect(root.querySelector('h1')?.textContent).toBe('Паспорт дитини');
    expect(root.textContent).toContain('Паспорт зберігається лише на цьому пристрої');
    const examples = [...root.querySelectorAll('.template-card .template-title')].map((el) =>
      el.textContent?.trim(),
    );
    expect(examples).toEqual(PASSPORT_TEMPLATES.map((template) => template.title));
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('.empty-note')?.textContent).toContain('Тут з’являться');
      },
      { timeout: 10_000 },
    );
    expect(cards()).toHaveLength(0);
  });

  it('creates an empty passport and opens its editor', async () => {
    button('+ Новий паспорт')!.click();
    await vi.waitFor(async () => expect(await db.passports.count()).toBe(1), { timeout: 10_000 });
    await settle();
    const [created] = await repo.list();
    expect(created).toMatchObject({ name: '', photoId: null });
    expect(TestBed.inject(Router).url).toBe(`/passports/${created.id}`);
  });

  it.each(PASSPORT_TEMPLATES.map((template, index) => [template.title, index] as const))(
    'creates a passport from the example «%s», with its pictograms in the library',
    async (_title, index) => {
      root.querySelectorAll<HTMLElement>('.template-card')[index].click();
      await vi.waitFor(async () => expect(await db.passports.count()).toBe(1), { timeout: 10_000 });
      await settle();
      const [created] = await repo.list();
      expect(created.name).toBe('');
      expect(created.sections.communication.length).toBeGreaterThan(0);
      const used = [
        ...new Set(
          Object.values(created.sections).flatMap((items) => items.map((i) => i.symbolId)),
        ),
      ].filter((id): id is string => !!id);
      expect(used.length).toBeGreaterThan(3);
      expect(await db.symbols.bulkGet(used)).toSatisfy((records: unknown[]) =>
        records.every((record) => !!record),
      );
      expect(await db.symbols.get(used[0])).toMatchObject({ attribution: ARASAAC_ATTRIBUTION });
      expect(TestBed.inject(Router).url).toBe(`/passports/${created.id}`);
    },
  );

  it('lists saved passports with links to edit, view and print them', async () => {
    const first = await repo.create({
      name: 'Марійка',
      sections: {
        likes: [
          { text: 'Музика', symbolId: null },
          { text: 'Гойдалка', symbolId: null },
        ],
      },
    });
    await repo.create({ name: '' });
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(cards()).toHaveLength(2);
      },
      { timeout: 10_000 },
    );
    const card = cards().find((el) => el.textContent?.includes('Марійка'))!;
    expect(card.textContent).toContain('2 пункти');
    expect(card.textContent).toContain('щойно');
    expect(card.querySelector('.saved-title')?.getAttribute('href')).toBe(`/passports/${first.id}`);
    expect(
      card.querySelector('[aria-label="Переглянути паспорт «Марійка»"]')?.getAttribute('href'),
    ).toBe(`/passports/${first.id}/view`);
    expect(card.querySelector('[aria-label="Друк паспорта «Марійка»"]')?.getAttribute('href')).toBe(
      `/passports/${first.id}/print`,
    );
    expect(cards().some((el) => el.textContent?.includes('Без імені'))).toBe(true);
  });

  it('duplicates a passport and announces it', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(cards()).toHaveLength(1);
      },
      { timeout: 10_000 },
    );
    root.querySelector<HTMLElement>('[aria-label="Дублювати паспорт «Марійка»"]')!.click();
    await vi.waitFor(async () => expect(await db.passports.count()).toBe(2), { timeout: 10_000 });
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(cards()).toHaveLength(2);
      },
      { timeout: 10_000 },
    );
    const names = (await repo.list()).map((passport) => passport.name).sort();
    expect(names).toEqual(['Марійка', 'Марійка (копія)']);
    // The message is set on the frame after it is cleared, so a repeat is announced again.
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('[role="status"].status-note')?.textContent).toContain(
          'Копію паспорта «Марійка» створено.',
        );
      },
      { timeout: 10_000 },
    );
    expect(await repo.get(created.id)).toEqual(created);
  });

  it('deletes only after the confirmation dialog, and cancel keeps the passport', async () => {
    const created = await repo.create({ name: 'Марійка' });
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(cards()).toHaveLength(1);
      },
      { timeout: 10_000 },
    );
    const card = cards()[0];
    const dialog = card.querySelector('dialog')!;
    card.querySelector<HTMLElement>('[aria-label="Видалити паспорт «Марійка»"]')!.click();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.textContent).toContain('Видалити паспорт «Марійка»?');
    button('Скасувати', dialog)!.click();
    await settle();
    expect(await repo.get(created.id)).toBeDefined();

    card.querySelector<HTMLElement>('[aria-label="Видалити паспорт «Марійка»"]')!.click();
    button('Видалити', dialog)!.click();
    await vi.waitFor(async () => expect(await repo.get(created.id)).toBeUndefined(), {
      timeout: 10_000,
    });
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(cards()).toHaveLength(0);
      },
      { timeout: 10_000 },
    );
    // The message is set on the frame after it is cleared, so a repeat is announced again.
    await vi.waitFor(
      () => {
        harness.detectChanges();
        expect(root.querySelector('[role="status"].status-note')?.textContent).toContain(
          'видалено',
        );
      },
      { timeout: 10_000 },
    );
  });
});

describe('list labels', () => {
  it('uses the right Ukrainian plural for the number of items', () => {
    expect(
      [0, 1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 111].map((count) => itemCountLabel(count)),
    ).toEqual([
      '0 пунктів',
      '1 пункт',
      '2 пункти',
      '4 пункти',
      '5 пунктів',
      '11 пунктів',
      '12 пунктів',
      '14 пунктів',
      '21 пункт',
      '22 пункти',
      '25 пунктів',
      '111 пунктів',
    ]);
  });

  it('says how long ago a passport was changed', () => {
    const now = Date.UTC(2026, 11, 13, 12);
    expect(changedAgo(now - 5_000, now)).toBe('щойно');
    expect(changedAgo(now - 5 * 60_000, now)).toBe('5 хвилин тому');
    expect(changedAgo(now - 2 * 86_400_000, now)).toBe('позавчора');
  });
});
