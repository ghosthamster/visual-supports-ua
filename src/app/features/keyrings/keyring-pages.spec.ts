import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app.routes';
import type { AppDb } from '../../core/db';
import type { KeyringSet } from '../../core/keyring';
import { ARASAAC_ATTRIBUTION, type SymbolRecord } from '../../core/models';
import { KeyringRepository } from '../../core/services/keyring-repository';
import { setupTestDb } from '../../core/services/test-db';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { SymbolPicker } from '../symbols/symbol-picker';
import { KeyringEditorPage } from './keyring-editor-page';
import { KeyringPrint } from './keyring-print';
import { KeyringPrintPage } from './keyring-print-page';
import { KeyringShowPage } from './keyring-show-page';
import { KEYRING_PRESETS } from './keyring-presets';
import { KeyringsListPage } from './keyrings-list-page';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function picture(id: string, labelUk = 'пити'): SymbolRecord {
  return {
    id,
    source: 'arasaac',
    sourceId: id.split(':')[1],
    labelUk,
    keywords: [labelUk],
    attribution: ARASAAC_ATTRIBUTION,
    imageUrl: `https://static.arasaac.org/pictograms/${id.split(':')[1]}/x_500.png`,
  };
}

describe('keyring pages', () => {
  let db: AppDb;
  let repo: KeyringRepository;

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    db = setupTestDb();
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    repo = TestBed.inject(KeyringRepository);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete();
  });

  async function settle(harness: RouterTestingHarness, ms = 0) {
    // In steps: on a busy machine one long timer is due before the database has had its turns.
    const step = Math.max(2, ms / 20);
    for (let waited = 0; waited < ms; waited += step) await sleep(step);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    await harness.fixture.whenStable();
    harness.detectChanges();
    await sleep(10);
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  async function open<T extends object>(url: string, component: new () => T) {
    const harness = await RouterTestingHarness.create();
    const instance = await harness.navigateByUrl(url, component);
    await settle(harness, 60);
    return { harness, instance, root: harness.routeNativeElement! };
  }

  describe('list', () => {
    it('offers the three presets, with their sizes', async () => {
      const { harness, root } = await open('/keyrings', KeyringsListPage);
      await settle(harness, 100);
      expect(root.querySelector('h1')?.textContent).toContain('Картки на брелок');
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.preset-card'));
      expect(buttons.map((b) => b.querySelector('.preset-title')?.textContent?.trim())).toEqual([
        'Мої прохання',
        'Емоції',
        'Правила класу',
      ]);
      expect(buttons.map((b) => b.querySelector('.preset-meta')?.textContent?.trim())).toEqual([
        '10 карток',
        '8 карток',
        '6 карток',
      ]);
      expect(root.querySelector('.empty-note')?.textContent).toContain('з’являться');
    });

    it('creates a set from a preset, with pictures, and opens the editor', async () => {
      const { harness, root } = await open('/keyrings', KeyringsListPage);
      root.querySelectorAll<HTMLButtonElement>('.preset-card')[0].click();
      await settle(harness, 250);
      const [set] = await repo.list();
      expect(set.title).toBe('Мої прохання');
      expect(set.cards).toHaveLength(KEYRING_PRESETS[0].cards.length);
      expect(set.cards[0]).toMatchObject({ label: 'Мені потрібна перерва' });
      expect(await db.symbols.count()).toBe(10);
      expect(TestBed.inject(KeyringRepository)).toBe(repo);
      expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain(
        'Мої прохання',
      );
    });

    it('takes label, case and font defaults from the app settings', async () => {
      await db.settings.put({
        id: 'app',
        fontFamily: "'Andika', sans-serif",
        letterCase: 'upper',
        labelPosition: 'above',
        pageMarginMm: 10,
        attributionText: ARASAAC_ATTRIBUTION,
      });
      const { harness, root } = await open('/keyrings', KeyringsListPage);
      root.querySelector<HTMLButtonElement>('.vs-btn')!.click();
      await settle(harness, 50);
      const [set] = await repo.list();
      expect(set).toMatchObject({
        labelPosition: 'above',
        letterCase: 'upper',
        fontFamily: 'Andika',
      });
    });

    it('lists saved sets and deletes one after confirmation', async () => {
      const set = await repo.create({
        title: 'Мій набір',
        cards: [{ symbolId: null, label: 'Так' }],
      });
      const { harness, root } = await open('/keyrings', KeyringsListPage);
      expect(root.querySelector('.saved-title')?.textContent).toContain('Мій набір');
      expect(root.querySelector('.saved-meta')?.textContent).toContain('1 картка');
      expect(root.querySelector('.saved-meta')?.textContent).toContain('M · 6×8 см');

      const dialog = root.querySelector<HTMLDialogElement>('dialog.confirm-dialog')!;
      const buttonIn = (parent: ParentNode, name: string) =>
        Array.from(parent.querySelectorAll('button')).find((b) => b.textContent?.trim() === name)!;
      // Cancelling the styled dialog keeps the set.
      buttonIn(root.querySelector('.saved-actions')!, 'Видалити').click();
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain('Видалити набір «Мій набір»?');
      buttonIn(dialog, 'Скасувати').click();
      await settle(harness);
      expect(dialog.open).toBe(false);
      expect(await repo.get(set.id)).toBeDefined();

      buttonIn(root.querySelector('.saved-actions')!, 'Видалити').click();
      buttonIn(dialog, 'Видалити').click();
      await settle(harness, 20);
      expect(await repo.get(set.id)).toBeUndefined();
    });
  });

  describe('editor', () => {
    async function openEditor(set?: KeyringSet) {
      const created =
        set ??
        (await repo.create({
          title: 'Прохання',
          cards: [
            { symbolId: 'arasaac:1', label: 'Пити' },
            { symbolId: 'arasaac:2', label: 'Стоп' },
            { symbolId: null, label: 'Так' },
          ],
          pictures: [picture('arasaac:1'), picture('arasaac:2', 'стоп')],
        }));
      const opened = await open(`/keyrings/${created.id}`, KeyringEditorPage);
      return { ...opened, created };
    }

    const labels = (root: HTMLElement) =>
      Array.from(root.querySelectorAll<HTMLInputElement>('.card-row input')).map((i) => i.value);

    it('tells beside the card that its label is too long for the card size', async () => {
      const { harness, root } = await openEditor();
      const input = root.querySelector<HTMLInputElement>('#card-label-0')!;
      expect(root.querySelector('.label-long')).toBeNull();
      input.value = 'ЕЛЕКТРОЕНЦЕФАЛОГРАФІСТКАМИ-ЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩЩ'.replace('-', '');
      input.dispatchEvent(new Event('input'));
      await settle(harness);
      const notes = root.querySelectorAll('.label-long');
      expect(notes).toHaveLength(1);
      expect(notes[0].textContent).toBe(
        'Підпис задовгий для картки цього розміру: скоротіть його або оберіть більшу картку.',
      );
      expect(input.getAttribute('aria-describedby')).toBe(notes[0].id);
      expect(input.getAttribute('aria-invalid')).toBeNull();
      expect(root.querySelector('.sr-only[role="status"]')!.textContent).toContain('Картка 1:');
      input.value = 'Пити';
      input.dispatchEvent(new Event('input'));
      await settle(harness, 350);
      expect(root.querySelector('.label-long')).toBeNull();
      expect(input.getAttribute('aria-describedby')).toBeNull();
    });

    it('shows the cards with editable labels and saves an edit', async () => {
      const { harness, root, created } = await openEditor();
      expect(labels(root)).toEqual(['Пити', 'Стоп', 'Так']);
      const input = root.querySelectorAll<HTMLInputElement>('.card-row input')[1];
      input.value = 'Стоп, зупиніться';
      input.dispatchEvent(new Event('input'));
      await settle(harness, 350);
      expect((await repo.get(created.id))?.cards[1].label).toBe('Стоп, зупиніться');
      expect(root.querySelector('.save-status')?.textContent).toContain('Збережено');
    });

    it('trims a label when the field loses focus, not while typing', async () => {
      const { harness, root, created } = await openEditor();
      const input = root.querySelectorAll<HTMLInputElement>('.card-row input')[0];
      input.value = 'Хочу пити ';
      input.dispatchEvent(new Event('input'));
      await settle(harness, 350);
      expect(input.value).toBe('Хочу пити ');
      input.value = 'Хочу пити   ';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      await settle(harness, 50);
      expect(input.value).toBe('Хочу пити');
      expect((await repo.get(created.id))?.cards[0].label).toBe('Хочу пити');
    });

    it('reorders and removes cards, announcing each change, and keeps the order', async () => {
      const { harness, root, created } = await openEditor();
      const button = (name: string) =>
        root.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
      expect(button('Перемістити картку 1 раніше').disabled).toBe(true);
      expect(button('Перемістити картку 3 пізніше').disabled).toBe(true);

      button('Перемістити картку 1 пізніше').click();
      await settle(harness, 30);
      expect(labels(root)).toEqual(['Стоп', 'Пити', 'Так']);
      expect(root.querySelector('p.sr-only')?.textContent).toContain(
        '«Пити» переміщено на місце 2',
      );
      expect((await repo.get(created.id))?.cards.map((c) => c.label)).toEqual([
        'Стоп',
        'Пити',
        'Так',
      ]);

      button('Видалити картку 1: Стоп').click();
      await settle(harness, 30);
      expect(labels(root)).toEqual(['Пити', 'Так']);
      expect(root.querySelector('p.sr-only')?.textContent).toContain('«Стоп» прибрано');
      expect((await repo.get(created.id))?.cards.map((c) => c.label)).toEqual(['Пити', 'Так']);
    });

    it('saves every print option', async () => {
      const { harness, root, created } = await openEditor();
      const select = (label: string) =>
        Array.from(root.querySelectorAll('label.field'))
          .find((l) => l.querySelector('span')?.textContent?.trim().startsWith(label))!
          .querySelector('select')!;
      const choose = async (label: string, value: string) => {
        const el = select(label);
        el.value = value;
        el.dispatchEvent(new Event('change'));
        await settle(harness, 30);
      };
      await choose('Розмір картки', 'L');
      await choose('Підпис', 'above');
      await choose('Великі чи малі літери', 'upper');
      await choose('Шрифт', 'Andika');
      await choose('Отвір для кільця', 'br');
      await choose('Двобічний друк / складання', 'duplex');
      const box = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      box.checked = false;
      box.dispatchEvent(new Event('change'));
      await settle(harness, 30);

      expect(await repo.get(created.id)).toMatchObject({
        size: 'L',
        labelPosition: 'above',
        letterCase: 'upper',
        fontFamily: 'Andika',
        holeCorner: 'br',
        sides: 'duplex',
        rounded: false,
      });
      // L cards: four per sheet, so 3 cards are one front and one back page.
      expect(root.querySelector('.hint')?.textContent).toContain('4 на аркуші A4');
      expect(root.querySelector('.hint')?.textContent).toContain('друкованих сторінок: 2');
    });

    it('offers all five hole corners, three sizes and three print modes', async () => {
      const { root } = await openEditor();
      const options = (label: string) =>
        Array.from(
          Array.from(root.querySelectorAll('label.field'))
            .find((l) => l.querySelector('span')?.textContent?.trim().startsWith(label))!
            .querySelectorAll('option'),
        ).map((o) => o.textContent?.trim());
      expect(options('Розмір картки')).toEqual(['S · 5×5 см', 'M · 6×8 см', 'L · 7×10 см']);
      expect(options('Отвір для кільця')).toEqual([
        'Вгорі ліворуч',
        'Вгорі праворуч',
        'Внизу ліворуч',
        'Внизу праворуч',
        'Без отвору',
      ]);
      expect(options('Двобічний друк / складання')).toHaveLength(3);
    });

    it('adds a card from the symbol picker, using its label', async () => {
      const { harness, root, fixture, created } = await (async () => {
        const opened = await openEditor();
        return { ...opened, fixture: opened.harness.fixture };
      })();
      void fixture;
      const picker = harness.fixture.debugElement.query(By.directive(SymbolPicker));
      expect(picker).toBeTruthy();
      root.querySelector<HTMLButtonElement>('.cards-head button')!.click();
      await db.symbols.add(picture('arasaac:3', 'вода'));
      (picker.componentInstance as SymbolPicker).picked.emit(picture('arasaac:3', 'вода'));
      await settle(harness, 30);
      expect(labels(root)).toEqual(['Пити', 'Стоп', 'Так', 'вода']);
      const saved = await repo.get(created.id);
      expect(saved?.cards.at(-1)).toMatchObject({ symbolId: 'arasaac:3', label: 'вода' });
    });

    it('replaces the picture of an existing card', async () => {
      const { harness, root, created } = await openEditor();
      root
        .querySelector<HTMLButtonElement>('button[aria-label="Обрати малюнок картки 3"]')!
        .click();
      await db.symbols.add(picture('arasaac:9', 'так'));
      harness.fixture.debugElement
        .query(By.directive(SymbolPicker))
        .componentInstance.picked.emit(picture('arasaac:9', 'так'));
      await settle(harness, 30);
      expect((await repo.get(created.id))?.cards[2]).toMatchObject({
        symbolId: 'arasaac:9',
        label: 'Так',
      });
    });

    it('does not save without a title or a label, and says why', async () => {
      const { harness, root, created } = await openEditor();
      const title = root.querySelector<HTMLInputElement>('input[type="text"]')!;
      title.value = '';
      title.dispatchEvent(new Event('input'));
      await settle(harness, 350);
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Введіть назву набору');
      expect((await repo.get(created.id))?.title).toBe('Прохання');

      title.value = 'Інша назва';
      title.dispatchEvent(new Event('input'));
      const label = root.querySelectorAll<HTMLInputElement>('.card-row input')[0];
      label.value = '';
      label.dispatchEvent(new Event('input'));
      await settle(harness, 350);
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('підпис для картки 1');
    });

    describe('with an empty field', () => {
      const cardInputs = (root: HTMLElement) =>
        Array.from(root.querySelectorAll<HTMLInputElement>('.card-row input'));
      const type = (input: HTMLInputElement, value: string) => {
        input.value = value;
        input.dispatchEvent(new Event('input'));
      };
      const button = (root: HTMLElement, name: string) =>
        root.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
      const storedLabels = async (id: string) =>
        (await repo.get(id))?.cards.map((card) => card.label);

      it('saves every other edit and keeps the last label of the empty one', async () => {
        const { harness, root, created } = await openEditor();
        type(cardInputs(root)[2], '');
        type(cardInputs(root)[0], 'Хочу пити');
        type(cardInputs(root)[1], 'Зупинись');
        await settle(harness, 350);
        expect(await storedLabels(created.id)).toEqual(['Хочу пити', 'Зупинись', 'Так']);
        // The draft on screen is what the teacher left there.
        expect(labels(root)).toEqual(['Хочу пити', 'Зупинись', '']);

        // The title is held back in the same way, and later options still go through.
        type(root.querySelector<HTMLInputElement>('input[type="text"]')!, ' ');
        const size = root.querySelector('select')!;
        size.value = 'L';
        size.dispatchEvent(new Event('change'));
        await settle(harness, 350);
        expect(await repo.get(created.id)).toMatchObject({ title: 'Прохання', size: 'L' });

        type(cardInputs(root)[2], 'Авжеж');
        await settle(harness, 350);
        expect(await storedLabels(created.id)).toEqual(['Хочу пити', 'Зупинись', 'Авжеж']);
      });

      it('saves at once when the page is hidden', async () => {
        const { root } = await openEditor();
        const save = vi.spyOn(repo, 'save');
        type(cardInputs(root)[0], 'Хочу пити');
        window.dispatchEvent(new Event('pagehide'));
        expect(save).toHaveBeenCalledOnce();
        expect(save.mock.calls[0][0].cards[0].label).toBe('Хочу пити');
      });

      it('never says that all is saved, and explains it beside the field', async () => {
        const { harness, root, instance } = await openEditor();
        const input = cardInputs(root)[1];
        expect(input.getAttribute('aria-invalid')).toBeNull();
        type(input, '');
        await settle(harness, 350);
        expect(root.querySelector('.save-status')?.textContent?.trim()).toBe('Збережено не все');
        expect(input.getAttribute('aria-invalid')).toBe('true');
        const note = root.querySelector('#' + input.getAttribute('aria-describedby'));
        expect(note?.textContent).toContain('«Стоп»');

        const bar = root.querySelector('app-save-problem')!;
        expect(bar.textContent).toContain('картки 2');
        bar.querySelector('button')!.click();
        expect(document.activeElement).toBe(input);

        const unload = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(unload);
        expect(unload.defaultPrevented).toBe(true);
        const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
        expect(await instance.canLeave()).toBe(false);
        expect(ask).toHaveBeenCalledOnce();

        type(input, 'Стоп!');
        await settle(harness, 350);
        expect(root.querySelector('app-save-problem')).toBeNull();
        expect(input.getAttribute('aria-describedby')).toBeNull();
        expect(root.querySelector('.save-status')?.textContent).toContain('✓ Збережено');
        expect(await instance.canLeave()).toBe(true);
        expect(ask).toHaveBeenCalledOnce();
      });

      it('leaves out a new card that never had a label until it gets one', async () => {
        const { harness, root, created } = await openEditor();
        await db.symbols.add(picture('arasaac:3', ''));
        root.querySelector<HTMLButtonElement>('.cards-head button')!.click();
        harness.fixture.debugElement
          .query(By.directive(SymbolPicker))
          .componentInstance.picked.emit(picture('arasaac:3', ''));
        await settle(harness, 30);
        button(root, 'Перемістити картку 4 раніше').click();
        await settle(harness, 30);
        type(cardInputs(root)[0], 'Хочу пити');
        await settle(harness, 350);
        expect(await storedLabels(created.id)).toEqual(['Хочу пити', 'Стоп', 'Так']);
        expect(root.querySelector('.field-error')?.textContent).toContain('картку не збережено');
        // The missing-picture check must not mix up the cards after the one left out.
        expect(root.textContent).not.toContain('Піктограму не знайдено');

        type(cardInputs(root)[2], 'вода');
        await settle(harness, 350);
        expect((await repo.get(created.id))?.cards[2]).toMatchObject({
          symbolId: 'arasaac:3',
          label: 'вода',
        });
        expect(await storedLabels(created.id)).toEqual(['Хочу пити', 'Стоп', 'вода', 'Так']);
      });

      it('follows the card when it is moved, and lets it be deleted and put back', async () => {
        const { harness, root, created } = await openEditor();
        type(cardInputs(root)[0], '');
        await settle(harness, 350);
        button(root, 'Перемістити картку 1 пізніше').click();
        await settle(harness, 30);
        expect(await storedLabels(created.id)).toEqual(['Стоп', 'Пити', 'Так']);
        expect(labels(root)).toEqual(['Стоп', '', 'Так']);

        root.querySelectorAll<HTMLButtonElement>('.card-row .vs-btn--danger')[1].click();
        await settle(harness, 400);
        expect(await storedLabels(created.id)).toEqual(['Стоп', 'Так']);
        expect(root.querySelector('app-save-problem')).toBeNull();

        root.querySelector<HTMLButtonElement>('.undo-row button')!.click();
        await settle(harness, 30);
        expect(labels(root)).toEqual(['Стоп', '', 'Так']);
        expect(await storedLabels(created.id)).toEqual(['Стоп', 'Пити', 'Так']);
      });
    });

    it('reports a set that does not exist', async () => {
      const { root } = await open('/keyrings/missing', KeyringEditorPage);
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Набір не знайдено');
    });

    it('lets the teacher go without a prompt once everything is saved', async () => {
      const { instance } = await openEditor();
      expect(await instance.canLeave()).toBe(true);
    });
  });

  describe('print sheets', () => {
    function render(set: Partial<KeyringSet>, cardCount = 4) {
      const fixture = TestBed.createComponent(KeyringPrint);
      const full: KeyringSet = {
        id: 's',
        title: 'Мої прохання',
        cards: Array.from({ length: cardCount }, (_, i) => ({
          id: `c${i}`,
          symbolId: i % 2 ? null : 'arasaac:1',
          label: `Картка ${i + 1}`,
        })),
        size: 'M',
        labelPosition: 'below',
        letterCase: 'asTyped',
        fontFamily: 'Nunito',
        holeCorner: 'tl',
        rounded: true,
        sides: 'single',
        createdAt: 1,
        updatedAt: 1,
        ...set,
      };
      fixture.componentRef.setInput('set', full);
      fixture.componentRef.setInput('images', new Map([['arasaac:1', 'blob:picture']]));
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    const cardsOn = (sheet: Element) => Array.from(sheet.querySelectorAll<HTMLElement>('.card'));
    const sheets = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('.sheet'));

    it('prints every card at its exact size in millimetres', async () => {
      for (const [size, w, h] of [
        ['S', 50, 50],
        ['M', 60, 80],
        ['L', 70, 100],
      ] as const) {
        const root = render({ size }, 2);
        for (const card of cardsOn(sheets(root)[0])) {
          expect(card.style.width).toBe(`${w}mm`);
          expect(card.style.height).toBe(`${h}mm`);
        }
      }
    });

    it('tiles the cards on A4 and breaks them into sheets', () => {
      const root = render({ size: 'M' }, 11);
      expect(sheets(root).map((s) => cardsOn(s).length)).toEqual([9, 2]);
      expect(cardsOn(sheets(root)[0])[4].style.left).toBe('75mm');
      expect(cardsOn(sheets(root)[0])[4].style.top).toBe('90mm');
      expect(sheets(root)[0].getAttribute('aria-label')).toBe('Аркуш 1 із 2');
    });

    it('draws a cut line on every card edge, extending past the cards as crop marks', () => {
      const sheet = sheets(render({ size: 'M' }, 9))[0];
      expect(sheet.querySelectorAll('.cut--vertical')).toHaveLength(4);
      expect(sheet.querySelectorAll('.cut--horizontal')).toHaveLength(4);
      const first = sheet.querySelector<HTMLElement>('.cut--vertical')!;
      expect(first.style.left).toBe('15mm');
      expect(first.style.top).toBe('6mm');
      expect(first.style.height).toBe('248mm');
      expect(sheet.querySelectorAll('.fold')).toHaveLength(0);
    });

    it('marks the hole in the chosen corner on every card, or not at all', () => {
      for (const [corner, left, top] of [
        ['tl', '3mm', '3mm'],
        ['tr', '51mm', '3mm'],
        ['bl', '3mm', '71mm'],
        ['br', '51mm', '71mm'],
      ] as const) {
        const sheet = sheets(render({ holeCorner: corner }, 3))[0];
        const holes = Array.from(sheet.querySelectorAll<HTMLElement>('.hole'));
        expect(holes).toHaveLength(3);
        for (const hole of holes) {
          expect([hole.style.left, hole.style.top]).toEqual([left, top]);
          expect([hole.style.width, hole.style.height]).toEqual(['6mm', '6mm']);
        }
      }
      expect(render({ holeCorner: 'none' }, 3).querySelectorAll('.hole')).toHaveLength(0);
    });

    it('rounds the corners only when asked', () => {
      expect(render({ rounded: true }, 1).querySelector('.card')?.classList).toContain(
        'is-rounded',
      );
      expect(render({ rounded: false }, 1).querySelector('.card')?.classList).not.toContain(
        'is-rounded',
      );
    });

    it('applies the label position, letter case and font', () => {
      const below = render({ labelPosition: 'below', letterCase: 'upper' }, 1);
      const parts = Array.from(below.querySelectorAll('.panel-content > *')).map(
        (e) => e.className,
      );
      expect(parts).toEqual(['picture', 'label']);
      expect(below.querySelector('img')?.alt).toBe('');
      expect(below.querySelector('.label')?.textContent).toBe('КАРТКА 1');
      const above = render({ labelPosition: 'above', letterCase: 'lower' }, 1);
      expect(
        Array.from(above.querySelectorAll('.panel-content > *')).map((e) => e.className),
      ).toEqual(['label', 'picture']);
      expect(above.querySelector('.label')?.textContent).toBe('картка 1');
      const none = render({ labelPosition: 'none' }, 1);
      expect(none.querySelector('.label')).toBeNull();
      expect(none.querySelector('img')?.alt).toBe('Картка 1');
      expect(
        render({ fontFamily: 'Andika' }, 1).querySelector<HTMLElement>('.keyring-sheets')!.style
          .fontFamily,
      ).toContain('Andika');
    });

    it('prints a card without a picture as a large label, even without a label position', () => {
      const root = render({ labelPosition: 'none' }, 2);
      const second = cardsOn(sheets(root)[0])[1];
      expect(second.querySelector('img')).toBeNull();
      expect(second.querySelector('.label--big')?.textContent).toBe('Картка 2');
    });

    it('prints a mirrored back page with the label large, and the hole mirrored', () => {
      const root = render({ sides: 'duplex', holeCorner: 'tl' }, 4);
      const [front, back] = sheets(root);
      expect(sheets(root)).toHaveLength(2);
      expect(front.dataset['side']).toBe('front');
      expect(back.dataset['side']).toBe('back');
      expect(front.getAttribute('aria-label')).toBe('Аркуш 1 із 1, лицьовий бік');
      expect(back.getAttribute('aria-label')).toBe('Аркуш 1 із 1, зворотний бік');
      // Fronts show the picture, backs only the big label.
      expect(front.querySelector('.card img')).toBeTruthy();
      expect(back.querySelector('.card img')).toBeNull();
      expect(back.querySelectorAll('.label--big')).toHaveLength(4);
      // Card 1 sits in the left column on the front and the right column on the back.
      expect(cardsOn(front)[0].style.left).toBe('15mm');
      expect(cardsOn(back)[0].style.left).toBe('135mm');
      expect(cardsOn(back)[0].style.top).toBe(cardsOn(front)[0].style.top);
      // The hole moves to the mirrored corner, so it lands on the same spot.
      expect(front.querySelector<HTMLElement>('.hole')!.style.left).toBe('3mm');
      expect(back.querySelector<HTMLElement>('.hole')!.style.left).toBe('51mm');
    });

    it('prints folded cards twice as tall with an upside-down back and a fold line', () => {
      const root = render({ sides: 'fold', holeCorner: 'tl', size: 'M' }, 3);
      const [sheet] = sheets(root);
      expect(sheets(root)).toHaveLength(1);
      const [card] = cardsOn(sheet);
      expect(card.style.width).toBe('60mm');
      expect(card.style.height).toBe('160mm');
      const panels = Array.from(card.querySelectorAll<HTMLElement>('.panel'));
      expect(panels.map((p) => p.dataset['role'])).toEqual(['back', 'front']);
      expect(panels.map((p) => p.style.height)).toEqual(['80mm', '80mm']);
      expect(panels[0].querySelector('.panel-content')?.classList).toContain('is-rotated');
      expect(panels[1].querySelector('.panel-content')?.classList).not.toContain('is-rotated');
      // The hole on the front's top-left corner goes through the back's bottom-left corner.
      expect(panels[1].querySelector<HTMLElement>('.hole')!.style.top).toBe('3mm');
      expect(panels[0].querySelector<HTMLElement>('.hole')!.style.top).toBe('71mm');
      expect(sheet.querySelectorAll('.fold')).toHaveLength(1);
      expect(sheet.querySelector<HTMLElement>('.fold')!.style.top).toBe('90mm');
    });

    it('credits the pictograms on every sheet', () => {
      const fixture = TestBed.createComponent(KeyringPrint);
      fixture.componentRef.setInput('set', {
        id: 's',
        title: 'Т',
        cards: [{ id: 'a', symbolId: null, label: 'Так' }],
        size: 'S',
        labelPosition: 'below',
        letterCase: 'asTyped',
        fontFamily: 'Nunito',
        holeCorner: 'tl',
        rounded: true,
        sides: 'single',
        createdAt: 1,
        updatedAt: 1,
      } satisfies KeyringSet);
      fixture.componentRef.setInput('images', new Map());
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.sheet-foot-note').textContent).toContain(
        'ARASAAC',
      );
    });
  });

  describe('print page', () => {
    it('shows the sheets and prints on request', async () => {
      const set = await repo.create({
        title: 'Прохання',
        cards: [{ symbolId: null, label: 'Так' }],
        defaults: { sides: 'duplex' } as never,
      });
      await repo.save({ ...set, sides: 'duplex' });
      const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
      const { harness, root } = await open(`/keyrings/${set.id}/print`, KeyringPrintPage);
      expect(root.querySelectorAll('.sheet')).toHaveLength(2);
      expect(root.textContent).toContain('перегортання за довгим краєм');
      root.querySelector<HTMLButtonElement>('.print-tools button')!.click();
      await settle(harness, 20);
      expect(print).toHaveBeenCalledTimes(1);
    });

    it('lets the teacher review a failed decode and print the fallback on the next click', async () => {
      const set = await repo.create({
        title: 'Прохання',
        cards: [
          { symbolId: 'arasaac:1', label: 'Пити' },
          { symbolId: 'arasaac:2', label: 'Стоп' },
        ],
        pictures: [picture('arasaac:1'), picture('arasaac:2', 'стоп')],
        defaults: { labelPosition: 'none' },
      });
      const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
      const { harness, root } = await open(`/keyrings/${set.id}/print`, KeyringPrintPage);
      const button = root.querySelector<HTMLButtonElement>('.print-tools button')!;
      const [first, second] = root.querySelectorAll<HTMLImageElement>('.card img');
      first.decode = vi.fn().mockRejectedValue(new Error('offline'));
      second.decode = vi.fn().mockResolvedValue(undefined);
      button.click();
      await settle(harness);
      expect(print).not.toHaveBeenCalled();
      expect(root.textContent).toContain('Не всі малюнки завантажилися');
      expect(root.querySelector('.label--big')?.textContent).toBe('Пити');
      expect(root.querySelector('.card img')).toBe(second);
      button.click();
      await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
    });

    it('explains folding for folded cards', async () => {
      const set = await repo.create({
        title: 'Прохання',
        cards: [{ symbolId: null, label: 'Так' }],
      });
      await repo.save({ ...set, sides: 'fold' });
      const { root } = await open(`/keyrings/${set.id}/print`, KeyringPrintPage);
      expect(root.textContent).toContain('зігніть кожну картку');
      expect(root.querySelectorAll('.sheet')).toHaveLength(1);
    });

    it('does not print an empty set', async () => {
      const set = await repo.create({ title: 'Порожній' });
      const { root } = await open(`/keyrings/${set.id}/print`, KeyringPrintPage);
      expect(root.querySelector<HTMLButtonElement>('.print-tools button')!.disabled).toBe(true);
      expect(root.querySelectorAll('.sheet')).toHaveLength(0);
      expect(root.textContent).toContain('ще немає карток');
    });

    it('reports a missing set', async () => {
      const { root } = await open('/keyrings/missing/print', KeyringPrintPage);
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Набір не знайдено');
    });
  });

  describe('show mode', () => {
    it('reads a card label aloud when it is tapped', async () => {
      const speak = vi
        .spyOn(UkSpeechService.prototype, 'speak')
        .mockImplementation(() => undefined);
      const set = await repo.create({
        title: 'Прохання',
        cards: [
          { symbolId: null, label: 'Мені потрібна перерва' },
          { symbolId: null, label: 'Допоможіть' },
        ],
        defaults: { letterCase: 'upper' },
      });
      const { harness, root } = await open(`/keyrings/${set.id}/show`, KeyringShowPage);
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.card'));
      expect(buttons.map((b) => b.textContent?.trim())).toEqual([
        'МЕНІ ПОТРІБНА ПЕРЕРВА',
        'ДОПОМОЖІТЬ',
      ]);
      buttons[1].click();
      await settle(harness);
      // The label is spoken as written, not shouted in capitals.
      expect(speak).toHaveBeenCalledWith('Допоможіть');
    });

    it('reports a missing set', async () => {
      const { harness, root } = await open('/keyrings/missing/show', KeyringShowPage);
      await settle(harness, 100);
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Набір не знайдено');
    });
  });
});
