import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { BUILTIN_SEQUENCES } from '../src/app/features/activities/sequences';
import {
  DEFAULT_CONFIG,
  STORAGE_KEY as GAMES_STORAGE_KEY,
} from '../src/app/features/games/game-config';
import { GAME_TOPICS } from '../src/app/features/games/game-topics';
import { mockMedia } from './fake-media';
import { expect, test } from './fixtures';
import { seedChildren } from './children-helpers';
import { setStyle, storeSchedule } from './own-schedule';
import { storeTalkBoards, talkBoard } from './talk-helpers';

const THEME_STORAGE_KEY = 'vs-ua-theme';
const THEMES = ['day', 'night'] as const;

async function expectNoSeriousViolations(page: Page, skip: string[] = []): Promise<void> {
  const builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
    'best-practice',
  ]);
  for (const selector of skip) builder.exclude(selector);
  const { violations } = await builder.analyze();
  const blocking = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(
    blocking.map(({ id, impact, help, nodes }) => ({
      id,
      impact,
      help,
      targets: nodes.map(({ target }) => target.join(' ')).slice(0, 5),
    })),
  ).toEqual([]);
}

async function openEditorWithCards(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /Спочатку → Потім/ }).click();
  await page.waitForURL(/\/board\/[^/]+\/edit$/);
  await expect(page.getByLabel('Назва дошки')).toBeVisible();
  await expect(page.getByText('✓ Збережено')).toBeVisible();
}

for (const theme of THEMES) {
  test.describe(`axe, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [THEME_STORAGE_KEY, theme],
      );
    });

    const pages: [string, string, string][] = [
      ['library', '/', 'Мої дошки'],
      ['talk boards', '/talk', 'Дошки спілкування'],
      ['scales', '/scales', 'Шкали'],
      ['shelter: first visit', '/shelter', 'Укриття'],
      ['child passports', '/passports', 'Паспорт дитини'],
      ['games', '/games', 'Ігри'],
      ['activities', '/activities', 'Завдання'],
      ['ready boards', '/templates', 'Готові дошки'],
      ['keyring cards', '/keyrings', 'Картки на брелок'],
      ['writing paper', '/paper', 'Папір для письма'],
      ['reading by syllables', '/syllables', 'Читання по складах'],
      ['card sets', '/sets', 'Набори карток'],
      ['card set «Прохання»', '/sets/requests', 'Прохання'],
      ['who is here today', '/sets/who-is-here', 'Хто сьогодні в класі'],
      ['check the schedule', '/sets/check-schedule', 'Перевір розклад'],
      ['social stories', '/stories', 'Соціальні історії'],
      ['a ready story', '/stories/ready/haircut', 'Я йду до перукаря'],
      ['a ready story, read without a copy', '/stories/ready/haircut/read', 'Я йду до перукаря'],
      ['the guide for a start', '/start', 'Візуальний розклад: як почати'],
      ['a ready board', '/templates/lesson-break', 'Спочатку — потім: урок → перерва'],
      ['a ready scale', '/scales/ready/emotions', 'Термометр емоцій'],
      ['a ready scale, shown without a copy', '/scales/ready/emotions/show', 'Термометр емоцій'],
      ['a ready topic', '/talk/ready/canteen', 'Їдальня'],
      ['themes', '/themes', 'Порівняння тем оформлення'],
      ['timer', '/timer', 'Таймер'],
      ['kid home setup', '/kid/setup', 'Дитячий екран'],
      ['settings', '/settings', 'Налаштування'],
      ['about', '/about', 'Про проєкт'],
      ['import: pick a file', '/import', 'Відкрити надіслане'],
    ];
    for (const [name, url, heading] of pages) {
      test(name, async ({ page }) => {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectNoSeriousViolations(page);
      });
    }

    test('a ready board, shown without a copy', async ({ page }) => {
      await page.goto('/templates/lesson-break/show');
      await expect(page.getByRole('dialog', { name: /урок → перерва/ })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    for (const title of [
      'Знайди пару',
      'Що зайве?',
      'Розклади по групах',
      'Покажи…',
      'Що спочатку?',
    ]) {
      test(`games: ${title}`, async ({ page }) => {
        await page.goto('/games');
        await page.getByRole('button', { name: title, exact: true }).click();
        await page.getByRole('button', { name: 'Почати гру' }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expectNoSeriousViolations(page);
      });
    }

    test('games: Що спочатку? setup, a chosen card, a wrong place and the check', async ({
      page,
    }) => {
      await page.goto('/games');
      await page.getByRole('button', { name: 'Що спочатку?', exact: true }).click();
      await page.getByLabel('Усі по черзі').uncheck();
      await expectNoSeriousViolations(page);
      await page.getByLabel('Без помилок', { exact: false }).uncheck();
      await expectNoSeriousViolations(page);
      await page.getByRole('button', { name: 'Почати гру' }).click();
      const board = page.getByRole('dialog');
      await expect(board.locator('.slot').first()).toBeVisible();
      await board.locator('.movable').first().click();
      await expectNoSeriousViolations(page);
      const count = await board.locator('.slot').count();
      for (let i = 0; i < count; i++) {
        if (i) await board.locator('.movable:not(.gone)').first().click();
        await board.locator('.slot').nth(i).click();
        await expect(board.locator('.slot.filled')).toHaveCount(i + 1);
      }
      await board.getByRole('button', { name: 'Перевірити' }).click();
      await expect(board.locator('.slot.look').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('board voice: the card dialog, the marked card and the views to listen', async ({
      page,
    }) => {
      await mockMedia(page);
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
      await storeSchedule(page, 'walk', 'Прогулянка', [
        { label: 'Одягаємо куртку', photo: true },
        { label: 'Взуваємо чоботи', photo: true },
        { label: 'Йдемо гуляти', photo: true },
      ]);
      await page.goto('/board/walk/edit');
      await page.getByRole('button', { name: /^Картка 1\b/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Картка 1' });
      await expectNoSeriousViolations(page);
      await dialog.getByRole('button', { name: /^Записати голос/ }).click();
      await expectNoSeriousViolations(page);
      await dialog.getByRole('button', { name: 'Зупинити запис' }).click();
      await expect(dialog.getByRole('button', { name: 'Прослухати' })).toBeVisible();
      await expectNoSeriousViolations(page);
      await dialog.getByRole('button', { name: 'Готово' }).click();
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.getByRole('link', { name: 'Показати дитині' }).click();
      await expect(page.locator('app-board-view button.symbol-card')).toHaveCount(3);
      await expectNoSeriousViolations(page);
      for (const view of ['Зараз і далі', 'По одному кроку']) {
        await page.locator('app-schedule-view-switch .trigger').click();
        await page
          .getByRole('group', { name: 'Вигляд розкладу' })
          .getByRole('button', { name: view })
          .click();
        await expect(page.getByRole('button', { name: /^Прослухати/ })).toBeVisible();
        await expectNoSeriousViolations(page);
      }
    });

    test('games: Що спочатку? with a teacher’s schedule', async ({ page }) => {
      await page.goto('/games');
      await page.getByRole('button', { name: 'Що спочатку?', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Створити розклад' })).toBeVisible();
      await expectNoSeriousViolations(page);
      await storeSchedule(page, 'dishes', 'Мию посуд', [
        { label: 'Беру губку', photo: true },
        { label: 'Мию тарілку', photo: true },
        { label: 'Витираю' },
      ]);
      await page.reload();
      await page.getByRole('group', { name: 'Мої розклади' }).getByRole('checkbox').check();
      await expectNoSeriousViolations(page);
      await page.getByRole('button', { name: 'Почати гру' }).click();
      const board = page.getByRole('dialog');
      await board.getByRole('button', { name: 'Витираю', exact: true }).click();
      await board.locator('.slot').nth(2).click();
      await expect(board.locator('.slot.filled')).toHaveCount(1);
      await expectNoSeriousViolations(page);
    });

    test('an editor with an empty field', async ({ page }) => {
      for (const [path, card, field] of [
        ['/keyrings', '.preset-card', 'Підпис картки 1'],
        ['/scales', '.template-card', 'Підпис рівня 1'],
      ]) {
        await page.goto(path);
        await page.locator(card).first().click();
        await page.getByLabel(field, { exact: true }).fill('');
        await expect(page.locator('app-save-problem')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectNoSeriousViolations(page);
      }
    });

    test('a board and a story with an empty title', async ({ page }) => {
      await openEditorWithCards(page);
      await page.getByLabel('Назва дошки').fill('');
      await expect(page.getByText('Порожню назву не збережено.')).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.goto('/stories');
      await page.getByRole('button', { name: '+ Нова історія' }).click();
      await page.waitForURL(/\/stories\/[^/]+\/edit$/);
      await page.getByLabel('Назва історії').fill('');
      await expect(page.getByText('Порожню назву не збережено.')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('story search: matches, an empty category, nothing found, a board search', async ({
      page,
    }) => {
      for (const [url, text] of [
        ['/stories?q=лікар&category=health', 'Знайдено:'],
        ['/stories?q=ліфт&category=feelings', 'У цьому розділі збігів немає.'],
        ['/stories?q=qwertyuiop', 'Спробуйте інше слово'],
      ]) {
        await page.goto(url);
        await expect(page.getByText(text)).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectNoSeriousViolations(page);
      }
      await page.goto('/templates');
      await page.getByRole('searchbox').fill('перукаря');
      await expect(page.getByRole('link', { name: /готову історію/ })).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.goto('/');
      await page.getByRole('searchbox').fill('лікаря');
      for (const name of [/готову дошку/, /готов.* істор/]) {
        await expect(page.getByRole('link', { name })).toBeVisible();
      }
      await expectNoSeriousViolations(page);
    });

    test('an interrupted recording', async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }) },
        });
        Object.defineProperty(window, 'MediaRecorder', {
          value: class {
            state = 'inactive';
            mimeType = 'audio/wav';
            ondataavailable?: (event: { data: Blob }) => void;
            onstop?: () => void;
            start() {
              this.state = 'recording';
              setTimeout(() => {
                this.state = 'inactive';
                this.ondataavailable?.({ data: new Blob(['voice']) });
                this.onstop?.();
              }, 200);
            }
          },
        });
      });
      await page.goto('/scales');
      await page.locator('.template-card').first().click();
      await page
        .getByRole('button', { name: /^Записати голос/ })
        .first()
        .click();
      await expect(page.getByRole('button', { name: 'Прослухати уривок' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('scale child view, before and after a choice, upright and on its side', async ({
      page,
    }) => {
      await page.goto('/scales');
      await page.getByRole('button', { name: /^Термометр емоцій/ }).click();
      await page.getByRole('link', { name: 'Показати дитині' }).click();
      const show = page.getByRole('dialog', { name: /Термометр емоцій/ });
      await expect(show.getByRole('status').getByText('Вибери свій рівень')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const [width, height] of [
        [390, 844],
        [844, 390],
        [1180, 820],
      ]) {
        await page.setViewportSize({ width, height });
        await expectNoSeriousViolations(page);
      }
      await show.getByRole('button', { name: /Хвилювання/ }).click();
      await expect(show.getByRole('status').getByText(/^Повільно дихаю/)).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await expectNoSeriousViolations(page);
    });

    test('talk editor, cell dialog, child view and print preview', async ({ page }) => {
      await page.goto('/talk');
      await page.getByRole('button', { name: 'Урок' }).click();
      await expect(page.getByLabel('Назва дошки')).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.getByRole('button', { name: /^Клітинка 1,/ }).click();
      await expectNoSeriousViolations(page);
      await page.keyboard.press('Escape');
      await page.getByLabel('Складати речення').check();
      await page.getByRole('button', { name: 'Показати дитині' }).click();
      const show = page.getByRole('dialog');
      await show.getByRole('button', { name: 'читати' }).click();
      await expectNoSeriousViolations(page);
      // A sentence longer than its bar, then an erased one.
      for (const word of await show.locator('.grid button').all()) await word.press('Enter');
      await expectNoSeriousViolations(page);
      await show.getByRole('button', { name: 'Стерти', exact: true }).click();
      await expect(show.getByRole('button', { name: 'Повернути' })).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Друк на A4' }).click();
      await expectNoSeriousViolations(page);
    });

    test('the way from one communication board to another', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1, name: 'Мої дошки' })).toBeVisible();
      await storeTalkBoards(
        page,
        talkBoard('core', 'Базові слова', ['я хочу', 'ще'], { createdAt: 1 }),
        talkBoard('food', 'Їжа', ['яблуко', 'суп'], { createdAt: 2 }),
      );
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 1180, height: 820 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto('/talk/core/show');
        const opener = page.getByRole('button', { name: 'Інші дошки' });
        await expect(opener).toBeVisible();
        await expectNoSeriousViolations(page);
        await opener.click();
        const picker = page.getByRole('dialog', { name: 'Дошки', exact: true });
        await expect(picker).toBeVisible();
        await expectNoSeriousViolations(page);
        await picker.getByRole('button', { name: 'Їжа' }).click();
        await expect(picker).toBeHidden();
        await expectNoSeriousViolations(page);
      }
    });

    test('talk editor on a phone: folded and open settings, cell dialog', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto('/talk');
      await page.getByRole('button', { name: 'Урок' }).click();
      const settings = page.getByText('Налаштування дошки');
      await expect(settings).toBeVisible();
      await expectNoSeriousViolations(page);
      await settings.click();
      await expect(page.getByLabel('Назва дошки')).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.getByRole('button', { name: /^Клітинка 1,/ }).click();
      await expectNoSeriousViolations(page);
    });

    for (const [name, button] of [
      ['colouring pages', 'Розмальовка'],
      ['sorting worksheet', 'Сортування'],
      ['tracing worksheet', 'Пиши по пунктиру'],
      ['sequencing worksheet', 'Послідовність'],
      ['connect worksheet', 'З’єднай лінією'],
      ['work system', 'Моя робота'],
    ]) {
      test(`activities: ${name}`, async ({ page }) => {
        await page.goto('/activities');
        await page.getByRole('button', { name: button, exact: true }).click();
        await expect(page.getByRole('button', { name: button, exact: true })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await expect(page.locator('.print-sheet').first()).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expectNoSeriousViolations(page);
      });
    }

    test('activities: sequencing custom steps and answer key', async ({ page }) => {
      await page.goto('/activities');
      await page.getByRole('button', { name: 'Послідовність', exact: true }).click();
      await page.getByLabel('Номери на картках').check();
      await page.getByLabel('Аркуш із відповідями').check();
      await page.getByRole('button', { name: 'Редагувати як власну' }).click();
      await expect(page.locator('.print-sheet')).toHaveCount(2);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('activities: a cleared list and the ways back', async ({ page }) => {
      await page.goto('/activities');
      await page.getByRole('button', { name: 'Лото', exact: true }).click();
      await page.getByRole('button', { name: 'Очистити', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Повернути', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Взяти малюнки з/ })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('card set changed by the teacher', async ({ page }) => {
      await page.goto('/sets/requests');
      await page.locator('.card-tile').first().click();
      await expect(page.getByRole('button', { name: 'Повернути початковий набір' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('activities: message about missing pictures', async ({ page }) => {
      await page.route('https://*.arasaac.org/**', (route) => route.abort());
      await page.goto('/activities');
      await page.getByRole('button', { name: 'Сортування', exact: true }).click();
      await expect(page.locator('.hint.missing')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('activities: saved worksheets, an opened one, and its undo', async ({ page }) => {
      await page.goto('/activities');
      await page.getByRole('button', { name: 'Зберегти завдання' }).click();
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
      await page.getByRole('link', { name: 'До всіх завдань' }).click();
      await page.getByRole('button', { name: /^Дублювати завдання/ }).click();
      await expect(page.locator('.saved-card')).toHaveCount(2);
      await expectNoSeriousViolations(page);
      await page
        .getByRole('button', { name: /^Видалити завдання/ })
        .first()
        .click();
      const dialog = page.getByRole('dialog', { name: /^Видалити завдання/ });
      await expectNoSeriousViolations(page);
      await dialog.getByRole('button', { name: 'Видалити', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Повернути завдання' })).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('activities: connect with the answer key', async ({ page }) => {
      await page.goto('/activities');
      await page.getByRole('button', { name: 'З’єднай лінією', exact: true }).click();
      await page.getByLabel('Аркуш із відповідями').check();
      await expect(page.locator('.print-sheet')).toHaveCount(2);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('board editor', async ({ page }) => {
      await openEditorWithCards(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    });

    test('share dialog and the received board', async ({ page }) => {
      await openEditorWithCards(page);
      await page.getByRole('button', { name: 'Поділитися' }).click();
      const dialog = page.getByRole('dialog', { name: 'Поділитися дошкою' });
      const link = await dialog.getByLabel('Посилання на дошку').inputValue();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
      await dialog.getByRole('button', { name: 'Закрити' }).click();

      await page.goto(link);
      await expect(page.getByRole('button', { name: 'Зберегти собі' })).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('share dialog and the received story', async ({ page }) => {
      await page.goto('/stories');
      await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
      await page.waitForURL(/\/stories\/[^/]+\/edit$/);
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.goto('/stories');
      await page.getByRole('button', { name: /^Інші дії для/ }).click();
      await page.getByRole('button', { name: 'Поділитися' }).click();
      const link = await page.getByLabel('Посилання на історію').inputValue();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
      await page.goto(link);
      await expect(page.locator('.story-page').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('share dialog and the received communication board', async ({ page }) => {
      await page.goto('/talk');
      await page.getByRole('button', { name: 'Урок' }).click();
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.goto('/talk');
      await page.getByRole('button', { name: 'Поділитися дошкою «Урок»' }).click();
      const link = await page.getByLabel('Посилання на дошку').inputValue();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
      await page.goto(link);
      await expect(page.locator('.talk-cells li').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('share dialog and the received scale', async ({ page }) => {
      await page.goto('/scales');
      await page.locator('.template-card').first().click();
      await page.waitForURL(/\/scales\/[^/]+$/);
      await page.goto('/scales');
      await page.getByRole('button', { name: /^Поділитися шкалою/ }).click();
      const link = await page.getByLabel('Посилання на шкалу').inputValue();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
      await page.goto(link);
      await expect(page.locator('.scale-levels li').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('share dialog and the received keyring cards', async ({ page }) => {
      await page.goto('/keyrings');
      await page.locator('.preset-card').first().click();
      await page.waitForURL(/\/keyrings\/[^/]+$/);
      await page.goto('/keyrings');
      await page.getByRole('button', { name: /^Поділитися набором/ }).click();
      const link = await page.getByLabel('Посилання на набір').inputValue();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
      await page.goto(link);
      await expect(page.locator('.talk-cells li').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('share dialog and the received worksheet', async ({ page }) => {
      await page.goto('/activities');
      await page.getByRole('button', { name: 'Зберегти завдання' }).click();
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.getByRole('button', { name: 'Поділитися' }).press('Enter');
      const link = await page.getByLabel('Посилання на завдання').inputValue();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
      await page.goto(link);
      await expect(page.locator('app-worksheet-preview .pair').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('import: unreadable link', async ({ page }) => {
      await page.goto('/import#b=zне-посилання');
      await expect(page.getByRole('alert')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('print preview on A5 paper', async ({ page }) => {
      await openEditorWithCards(page);
      await page.goto(new URL(page.url()).pathname.replace('/edit', '/print'));
      await page.getByRole('combobox', { name: 'Розмір паперу' }).selectOption('a5');
      await expect(page.locator('app-print-sheet')).toHaveAttribute('data-paper', 'a5');
      await expectNoSeriousViolations(page);
    });

    test('print preview of a long schedule on one sheet', async ({ page }) => {
      await page.goto('/templates');
      await page.locator('.template-tile').filter({ hasText: 'Ранкова рутина' }).click();
      await page.waitForURL(/\/board\/[^/]+\/edit$/);
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await page.goto(new URL(page.url()).pathname.replace('/edit', '/print'));
      await page.getByRole('checkbox', { name: 'Усі кроки на одному аркуші' }).check();
      await expect(page.locator('app-print-sheet')).toHaveCount(1);
      await expectNoSeriousViolations(page);
    });

    test('symbol picker with search results', async ({ page }) => {
      await openEditorWithCards(page);
      await page.getByRole('button', { name: /^Картка 1\b/ }).click();
      const picker = page.getByRole('dialog', { name: 'Вибір символу' });
      await picker.getByRole('searchbox', { name: 'Що шукати' }).fill('пити');
      await expect(picker.locator('[data-tile^="search:"]').first()).toBeVisible();
      await expectNoSeriousViolations(page);
      await picker.getByText('Вигляд людей').click();
      await expect(picker.getByLabel('Колір шкіри')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('running visual timer', async ({ page }) => {
      await page.goto('/timer');
      await page.getByRole('button', { name: 'обід', exact: true }).click();
      await page.getByRole('button', { name: 'Запустити таймер' }).click();
      const dialog = page.getByRole('dialog', { name: /Таймер/ });
      await expect(dialog.getByRole('timer')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('countdown without a clock: choices, paper strips, start and end', async ({ page }) => {
      await page.goto('/timer');
      await page.getByRole('button', { name: 'Відлік без хвилин' }).click();
      await page.getByRole('button', { name: '3', exact: true }).click();
      await page.getByRole('button', { name: 'обід', exact: true }).click();
      await expect(page.locator('app-print-sheet')).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.getByRole('button', { name: 'Почати відлік' }).click();
      const take = page.getByRole('button', { name: /^Забрати один/ });
      await take.focus();
      for (const left of [2, 1, 0]) {
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await expect(page.locator('.piece:not(.is-taken)')).toHaveCount(left);
        if (left === 2) await expectNoSeriousViolations(page);
        await page.waitForTimeout(1050);
      }
      await expect(page.locator('.done')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('the sheet «Скільки днів до…»', async ({ page }) => {
      await page.goto('/timer');
      await page.getByRole('button', { name: 'Скільки днів до…' }).click();
      await expect(page.locator('app-days-until app-print-sheet')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('social story editor, reader, and print', async ({ page }) => {
      await page.goto('/stories');
      await page.getByRole('button', { name: 'Створити копію історії «Я мию руки»' }).click();
      await page.waitForURL(/\/stories\/[^/]+\/edit$/);
      await expect(page.getByText('✓ Збережено')).toBeVisible();
      await expectNoSeriousViolations(page);

      await page.getByRole('link', { name: 'Читати' }).click();
      await page.waitForURL(/\/stories\/[^/]+\/read$/);
      await expect(page.getByRole('dialog', { name: /Я мию руки/ })).toBeVisible();
      await expectNoSeriousViolations(page);

      await page.keyboard.press('Escape');
      await page.waitForURL(/\/stories\/[^/]+\/edit$/);
      await page.getByRole('link', { name: 'Друк' }).click();
      await page.waitForURL(/\/stories\/[^/]+\/print$/);
      await expect(page.locator('.print-sheet').first()).toBeVisible();
      await expectNoSeriousViolations(page);
    });
  });
}

for (const theme of [...THEMES, 'contrast']) {
  test(`axe, ${theme} theme: the sheets of a schedule to fill in by hand, black on white`, async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await page.goto('/templates');
    await page.locator('.template-tile').filter({ hasText: 'Ранкова рутина' }).click();
    await page.waitForURL(/\/board\/[^/]+\/edit$/);
    await expect(page.getByText('✓ Збережено')).toBeVisible();
    await page.goto(new URL(page.url()).pathname.replace('/edit', '/print'));
    await page.getByRole('combobox', { name: 'Що друкувати' }).selectOption('observation');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Five equal headers would not tell the days apart for a screen reader.
    await expect(page.getByRole('columnheader', { name: 'Дата, день 5', exact: true })).toHaveCount(
      1,
    );
    await expectNoSeriousViolations(page);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('app-observation-sheet .print-sheet')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(page.locator('app-observation-sheet .word').first()).toHaveCSS(
      'color',
      'rgb(0, 0, 0)',
    );
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('combobox', { name: 'Що друкувати' }).selectOption('myDay');
    await expect(page.getByRole('heading', { name: 'Мені сподобалось' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}

for (const theme of [...THEMES, 'contrast']) {
  test(`axe, ${theme} theme: shelter hub, its pickers and the child-screen checklist`, async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await page.goto('/shelter');
    await page.getByRole('button', { name: 'Створити набір' }).click();
    await expect(page.getByRole('link', { name: /^Шкала / })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Укриття' })).toBeFocused();
    await expect(page.getByTestId('readiness')).not.toBeEmpty();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectNoSeriousViolations(page);
    await page.locator('details.more summary').click();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Вибрати іншу: Шкала' }).click();
    await expect(page.getByRole('dialog', { name: 'Вибрати наявну: Шкала' })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Додати на дитячий екран' }).click();
    await expect(page.getByRole('dialog', { name: 'Додати на дитячий екран' })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Надрукувати весь набір' }).click();
    await expect(page.locator('.print-sheet').first()).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.goto('/kid/setup');
    await page.getByRole('button', { name: 'Додати укриття' }).click();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Відкрити дитячий екран' }).click();
    await expect(page).toHaveURL(/\/kid$/);
    await page.locator('.kid-tile').click();
    await expect(page.locator('.kid-tile')).toHaveCount(5);
    await expectNoSeriousViolations(page);
  });
}

test('axe, contrast theme: reading by syllables', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'contrast'), THEME_STORAGE_KEY);
  await page.goto('/syllables');
  await expect(page.getByRole('heading', { level: 1, name: 'Читання по складах' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
  await expectNoSeriousViolations(page);
});

for (const theme of [...THEMES, 'contrast']) {
  test(`axe, ${theme} theme: number shapes worksheet, play, cut-outs and settings`, async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await page.goto('/number-shapes');
    await expect(page.locator('.worksheet').first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectNoSeriousViolations(page);
    await page.getByLabel('Тип завдання').selectOption('compare');
    await page.getByRole('button', { name: 'Грати на екрані' }).click();
    await expect(page.getByRole('group', { name: 'Вибери відповідь' })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Фігури для вирізання' }).click();
    await expect(page.locator('.cutouts').first()).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('link', { name: 'Набір числових фігур' }).click();
    await expect(page.getByRole('button', { name: 'Зберегти набір' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}

for (const theme of [...THEMES, 'calm', 'contrast']) {
  test.describe(`axe, ${theme} theme: right and wrong marks in the games`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [THEME_STORAGE_KEY, theme],
      );
    });

    test('show game: a wrong card, then the right one', async ({ page }) => {
      await page.goto('/games');
      await page.getByRole('button', { name: 'Покажи…', exact: true }).click();
      await page.getByRole('button', { name: 'Почати гру' }).click();
      const board = page.getByRole('dialog');
      const word = (await board.getByRole('heading').innerText()).replace('Покажи, де ', '');
      const cards = board.locator('.card');
      const labels = await cards.evaluateAll((els) =>
        els.map((el) => el.getAttribute('aria-label')),
      );
      const answer = labels.indexOf(word);
      await cards.nth(answer === 0 ? 1 : 0).click();
      await expect(board.locator('.card.missed .badge--try')).toBeVisible();
      await expectNoSeriousViolations(page);
      await cards.nth(answer).click();
      await expect(board.locator('.card.found .badge--right')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('sorting: a wrong bin, then the right one', async ({ page }) => {
      await page.goto('/games');
      await page.getByRole('button', { name: 'Розклади по групах', exact: true }).click();
      await page.getByRole('button', { name: 'Почати гру' }).click();
      const board = page.getByRole('dialog');
      const card = board.locator('.movable');
      const label = await card.getAttribute('aria-label');
      const home = DEFAULT_CONFIG.groups.findIndex((group) =>
        GAME_TOPICS.find((topic) => topic.id === group.source)!.labels.includes(label!),
      );
      expect(home).toBeGreaterThanOrEqual(0);
      await card.click();
      await board
        .locator('.bin')
        .nth(home === 0 ? 1 : 0)
        .click();
      await expect(board.locator('.bin.missed .badge--try')).toBeVisible();
      await expectNoSeriousViolations(page);
      await board.locator('.bin').nth(home).click();
      await expect(board.locator('.bin.right .badge--right')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('Що спочатку?: a wrong place, then a right one', async ({ page }) => {
      const wash = BUILTIN_SEQUENCES.find((sequence) => sequence.id === 'wash-hands')!;
      const config = {
        ...DEFAULT_CONFIG,
        game: 'sequence',
        sequence: { all: false, ids: [wash.id], errorless: true },
      };
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [GAMES_STORAGE_KEY, JSON.stringify(config)],
      );
      await page.goto('/games');
      await page.getByRole('button', { name: 'Почати гру' }).click();
      const board = page.getByRole('dialog');
      await board.getByRole('button', { name: wash.steps[1].label, exact: true }).click();
      await board.locator('.slot').first().click();
      await expect(board.locator('.slot.missed .badge--try')).toBeVisible();
      await expectNoSeriousViolations(page);
      await board.getByRole('button', { name: wash.steps[0].label, exact: true }).click();
      await board.locator('.slot').first().click();
      await expect(board.locator('.slot.right .badge--right')).toBeVisible();
      await expectNoSeriousViolations(page);
    });

    test('number shapes: a wrong and a right answer', async ({ page }) => {
      await page.goto('/number-shapes');
      await page.getByLabel('Тип завдання').selectOption('number');
      await page.getByRole('button', { name: 'Грати на екрані' }).click();
      const group = page.getByRole('group', { name: 'Вибери відповідь' });
      const answer = await page
        .locator('app-number-shape-problem svg')
        .first()
        .evaluate((el) => el.querySelectorAll('circle').length);
      await group.getByRole('button', { name: String((answer + 1) % 21), exact: true }).click();
      await expect(group.locator('.missed .badge--try')).toBeVisible();
      await expectNoSeriousViolations(page);
      await group.getByRole('button', { name: String(answer), exact: true }).click();
      await expect(group.locator('.right .badge--right')).toBeVisible();
      await expectNoSeriousViolations(page);
    });
  });
}

for (const theme of ['day', 'night', 'contrast']) {
  test(`axe, ${theme} theme: a copy for another child, the child field and a search`, async ({
    page,
  }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await seedChildren(page, {
      children: { m: 'Максим', s: 'Соня', t: 'Тимко' },
      boards: Array.from({ length: 10 }, (_, i) => ({
        id: `b${i}`,
        title: `Дошка ${i}`,
        child: 'm',
        words: ['м’яч'],
        type: i ? 'schedule' : 'choice',
      })),
    });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('searchbox').fill('мяч');
    await expect(page.getByText('Знайдено дошок: 10')).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Інші дії для «Дошка 1 — Максим»' }).click();
    await page.getByRole('button', { name: 'Дублювати' }).click();
    await expect(page.getByRole('dialog', { name: 'Для кого копія?' })).toBeVisible();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'Кільком дітям одразу' }).click();
    await page.getByRole('checkbox', { name: 'Соня' }).check();
    await expectNoSeriousViolations(page);
    await page.goto('/board/b1/edit');
    await expect(page.getByLabel('Профіль дитини')).toHaveValue('m');
    await expectNoSeriousViolations(page);
  });
}

for (const theme of [...THEMES, 'contrast']) {
  test(`axe, ${theme} theme: the reminder of a backup copy`, async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await seedChildren(page, {
      boards: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, title: `Дошка ${id}` })),
    });
    await expect(page.getByRole('link', { name: 'Зберегти копію' })).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}

for (const theme of [...THEMES, 'contrast']) {
  test(`axe, ${theme} theme: choosing several boards, and their print page`, async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await seedChildren(page, {
      pictures: { p1: 'чистити зуби' },
      boards: [
        { id: 'a', title: 'Ранок', symbols: ['p1'] },
        { id: 'b', title: 'Вечір', symbols: ['p1'] },
        { id: 'c', title: 'Порожня' },
      ],
    });
    await page.getByRole('button', { name: 'Надрукувати кілька' }).click();
    await expectNoSeriousViolations(page);
    for (const box of await page.locator('app-board-card').getByRole('checkbox').all())
      await box.check();
    await expectNoSeriousViolations(page);
    await page.getByRole('button', { name: 'До друку' }).click();
    await expect(page.locator('app-print-sheet')).toHaveCount(2);
    await expect(page.getByText('Ще немає карток')).toBeVisible();
    await expectNoSeriousViolations(page);
  });
}

for (const theme of [...THEMES, 'contrast']) {
  test(`axe, ${theme} theme: the child’s screen with ticked steps`, async ({ page }) => {
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_STORAGE_KEY, theme],
    );
    await page.goto('/');
    await page.getByRole('heading', { name: 'Мої дошки' }).waitFor();
    await storeSchedule(page, 'day', 'Ранок', [
      { label: 'вмитися', photo: true, done: true, heading: 'Спочатку', color: '#dc2626' },
      {
        label: 'снідати',
        photo: true,
        done: true,
        recorded: true,
        heading: 'Далі',
        color: '#facc15',
      },
      { label: 'одягнутися', photo: true, done: true },
      { label: 'іти до школи', photo: true },
      { label: 'малювати', photo: true },
    ]);
    const views: [Parameters<typeof setStyle>[2], string][] = [
      [{ orientation: 'vertical', showDoneColumn: true, showMode: 'all' }, '.is-done-step'],
      [{ orientation: 'horizontal', showMode: 'all' }, '.is-done-step'],
      [{ showMode: 'nowNext' }, '.strip-dot.is-done'],
      [{ showMode: 'step' }, '.step-dot.is-done'],
    ];
    for (const [style, ticked] of views) {
      await setStyle(page, 'day', style);
      await page.goto('/board/day/show');
      await expect(page.locator(ticked)).toHaveCount(3);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectNoSeriousViolations(page);
    }
    // One step at a time: back to a ticked one.
    await page.getByRole('button', { name: /Назад/ }).last().click();
    await expect(page.locator('.symbol-card.is-done')).toBeVisible();
    await expectNoSeriousViolations(page);

    const pair = [
      { label: 'урок', photo: true, done: true, heading: 'Спочатку', color: '#dc2626' },
      { label: 'перерва', photo: true, heading: 'Потім', color: '#16a34a' },
    ];
    await storeSchedule(page, 'pair', 'Урок', pair, 'firstThen');
    await page.goto('/board/pair/show');
    await expect(page.locator('.is-step-done')).toHaveCount(1);
    await expectNoSeriousViolations(page);

    // The same boards before they print, with their ticks and as new.
    for (const url of ['/board/day/print', '/board/print?id=day&id=pair']) {
      await page.goto(url);
      await expect(page.locator('.symbol-card.is-done').first()).toBeVisible();
      await expectNoSeriousViolations(page);
      await page.getByRole('checkbox', { name: 'Позначки виконаного' }).uncheck();
      await expect(page.locator('.symbol-card.is-done')).toHaveCount(0);
      await expectNoSeriousViolations(page);
    }
  });
}

test('axe, contrast theme: a cleared worksheet and a changed card set', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'contrast'), THEME_STORAGE_KEY);
  await page.goto('/activities');
  await page.getByRole('button', { name: 'Очистити', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Взяти малюнки з/ })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast');
  await expectNoSeriousViolations(page);
  await page.goto('/sets/requests');
  await page.locator('.card-tile').first().click();
  await expect(page.getByRole('button', { name: 'Повернути початковий набір' })).toBeVisible();
  await expectNoSeriousViolations(page);
});

test('axe, every theme: the message about a page that did not load', async ({ page }) => {
  await page.goto('/about');
  await page.waitForLoadState('networkidle');
  await page.route('**/*.js', (route) => route.abort());
  await page.locator('.main-nav a[href="/talk"]').click();
  await expect(page.locator('.page-failure')).toBeVisible();
  for (const theme of ['day', 'night', 'calm', 'contrast']) {
    // The colours change over a moment; axe would measure one on the way.
    await page.evaluate(async (name) => {
      document.documentElement.setAttribute('data-theme', name);
      await new Promise(requestAnimationFrame);
      await Promise.allSettled(document.getAnimations().map(({ finished }) => finished));
    }, theme);
    await expectNoSeriousViolations(page);
  }
});
