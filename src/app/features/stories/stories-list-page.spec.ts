import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Story } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { StoriesListPage } from './stories-list-page';
import { StoryTemplateService } from './story-template.service';
import { STORY_TEMPLATES } from './story-templates';

describe('StoriesListPage', () => {
  it('does not hijack navigation if the user leaves before template creation finishes', async () => {
    let resolveStory!: (story: Story) => void;
    const templateService = {
      create: vi.fn(
        () =>
          new Promise<Story>((resolve) => {
            resolveStory = resolve;
          }),
      ),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: StoryRepository, useValue: { stories: of([]), create: vi.fn() } },
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
        { provide: StoryTemplateService, useValue: templateService },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(StoriesListPage);
    fixture.detectChanges();

    const templateBtn = fixture.nativeElement.querySelector('.copy-template') as HTMLButtonElement;
    expect(templateBtn).not.toBeNull();
    templateBtn.click();
    expect(templateService.create).toHaveBeenCalledOnce();

    // User leaves the page before template creation finishes.
    fixture.destroy();

    resolveStory({
      id: 'created-after-leave',
      title: 'Я йду до перукаря',
      pages: [{ symbolIds: [], text: 'Сторінка' }],
      style: { fontSize: 'L', letterCase: 'asTyped' },
      createdAt: 1,
      updatedAt: 1,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('invalidates the pending redirect when NavigationStart fires while the destination route is still loading', async () => {
    let resolveStory!: (story: Story) => void;
    const templateService = {
      create: vi.fn(
        () =>
          new Promise<Story>((resolve) => {
            resolveStory = resolve;
          }),
      ),
    };

    let resolveDestination!: () => void;
    const slowRoutes = [
      {
        path: 'slow-dest',
        loadComponent: () =>
          new Promise<typeof StoriesListPage>((resolve) => {
            resolveDestination = () => resolve(StoriesListPage);
          }),
      },
      ...routes,
    ];

    TestBed.configureTestingModule({
      providers: [
        provideRouter(slowRoutes),
        { provide: StoryRepository, useValue: { stories: of([]), create: vi.fn() } },
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
        { provide: StoryTemplateService, useValue: templateService },
      ],
    });

    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(StoriesListPage);
    fixture.detectChanges();

    const templateBtn = fixture.nativeElement.querySelector('.copy-template') as HTMLButtonElement;
    templateBtn.click();
    expect(templateService.create).toHaveBeenCalledOnce();

    // User initiates navigation to a lazy route whose bundle has not loaded yet; component is still alive.
    const pendingNav = router.navigateByUrl('/slow-dest');
    await vi.waitFor(() => expect(resolveDestination).toBeTypeOf('function'));
    const navigateSpy = vi.spyOn(router, 'navigate');

    resolveStory({
      id: 'created-during-nav',
      title: 'Я йду до перукаря',
      pages: [{ symbolIds: [], text: 'Сторінка' }],
      style: { fontSize: 'L', letterCase: 'asTyped' },
      createdAt: 1,
      updatedAt: 1,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(navigateSpy).not.toHaveBeenCalled();

    resolveDestination();
    await pendingNav;
    expect(router.url).toBe('/slow-dest');
  });

  describe('saved stories first', () => {
    const story: Story = {
      id: 'saved-one',
      title: 'Моя історія',
      pages: [{ symbolIds: [], text: 'Сторінка' }],
      style: { fontSize: 'L', letterCase: 'asTyped' },
      createdAt: 1,
      updatedAt: 1,
    };

    function render(stories: Story[] | Observable<Story[]>) {
      TestBed.configureTestingModule({
        providers: [
          provideRouter(routes),
          {
            provide: StoryRepository,
            useValue: { stories: Array.isArray(stories) ? of(stories) : stories, create: vi.fn() },
          },
          { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
        ],
      });
      const fixture = TestBed.createComponent(StoriesListPage);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('keeps the templates first, all of them, while nothing is saved', () => {
      const root = render([]);
      const headings = [...root.querySelectorAll('section > h2, section > .row > h2')].map((h) =>
        h.textContent?.trim(),
      );
      expect(headings).toEqual(['Готові шаблони', 'Збережені історії']);
      expect(root.querySelectorAll('.template-tile').length).toBeGreaterThan(6);
      expect(root.querySelector('.gallery-link')).toBeNull();
    });

    it('shows every template, with no toggle, while saved stories have not loaded', () => {
      const root = render(NEVER);
      expect(root.querySelectorAll('.template-tile').length).toBeGreaterThan(6);
      expect(root.querySelector('.gallery-link')).toBeNull();
    });

    it('puts saved stories before the templates and shows six of them until «Усі готові»', () => {
      const root = render([story]);
      const headings = [...root.querySelectorAll('section > h2, section > .row > h2')].map((h) =>
        h.textContent?.trim(),
      );
      expect(headings).toEqual(['Збережені історії', 'Готові шаблони']);
      expect(root.querySelectorAll('.template-tile').length).toBe(6);

      const more = root.querySelector<HTMLButtonElement>('.gallery-link')!;
      expect(more.textContent).toMatch(/^\s*Усі готові \(\d+\)\s*$/);
      more.click();
      TestBed.inject(ApplicationRef).tick();
      expect(root.querySelectorAll('.template-tile').length).toBeGreaterThan(6);
    });

    it('tells assistive technology what «Усі готові» opens and whether it is open', () => {
      const root = render([story]);
      const more = root.querySelector<HTMLButtonElement>('.gallery-link')!;
      expect(more.getAttribute('aria-controls')).toBe('story-templates');
      expect(root.querySelector('#story-templates')).not.toBeNull();
      expect(more.getAttribute('aria-expanded')).toBe('false');
      more.click();
      TestBed.inject(ApplicationRef).tick();
      expect(more.getAttribute('aria-expanded')).toBe('true');
      more.click();
      TestBed.inject(ApplicationRef).tick();
      expect(more.getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('search and categories', () => {
    const own = (id: string, title: string, childProfileId?: string): Story => ({
      id,
      title,
      pages: [{ symbolIds: [], text: 'Сторінка' }],
      style: { fontSize: 'L', letterCase: 'asTyped' },
      createdAt: 1,
      updatedAt: 1,
      ...(childProfileId ? { childProfileId } : {}),
    });

    async function open(stories: Story[], url = '/stories') {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([{ path: 'stories', component: StoriesListPage }]),
          { provide: StoryRepository, useValue: { stories: of(stories), create: vi.fn() } },
          {
            provide: ChildProfileRepository,
            useValue: { profiles: of([{ id: 'p', displayName: 'Лев' }]) },
          },
        ],
      });
      const harness = await RouterTestingHarness.create(url);
      const root = harness.routeNativeElement!;
      const settle = () => harness.fixture.whenStable();
      return {
        root,
        settle,
        router: TestBed.inject(Router),
        input: root.querySelector<HTMLInputElement>('input[type=search]')!,
        async type(value: string) {
          const input = root.querySelector<HTMLInputElement>('input[type=search]')!;
          input.value = value;
          input.dispatchEvent(new Event('input'));
          input.dispatchEvent(new Event('change'));
          await settle();
        },
        async press(text: string) {
          [...root.querySelectorAll('button')]
            .find((b) => b.textContent!.trim().startsWith(text))!
            .click();
          await settle();
        },
        titles: () =>
          [...root.querySelectorAll('.template-tile strong')].map((t) => t.textContent!.trim()),
        cards: () => root.querySelectorAll('app-story-card').length,
        found: () =>
          root
            .querySelector('.found')!
            .textContent!.trim()
            .replace(/\u00a0/g, ' '),
        saved: () => root.querySelector('[aria-labelledby=saved-stories]')! as HTMLElement,
        ready: () => root.querySelector('[aria-labelledby=ready-stories]')! as HTMLElement,
      };
    }

    it('finds ready stories when nothing is saved, and does not call it a failed search', async () => {
      const page = await open([]);
      expect(page.found()).toBe('');
      await page.type('ЛІКАР');
      expect(page.titles()[0]).toBe('Я йду до лікаря');
      expect(page.found()).toBe(`Знайдено: ваших історій — 0, готових — ${page.titles().length}`);
      expect(page.saved().textContent).toContain('У вас ще немає збережених історій');
      expect(page.root.querySelector('.empty')).toBeNull();
      // Only sections with a match keep a chip while searching.
      const chips = [...page.root.querySelectorAll('.chip')].map((c) => c.textContent!.trim());
      expect(chips.length).toBeLessThan(5);
      expect(chips.every((chip) => !chip.endsWith(' 0'))).toBe(true);
    });

    it('searches saved and ready stories at once, showing every match', async () => {
      const page = await open([own('a', 'Лікар Оля'), own('b', 'Наш сад')]);
      await page.type('лікаря');
      expect(page.cards()).toBe(1);
      expect(page.found()).toContain('ваших історій — 1');
      await page.type('школа');
      expect(page.cards()).toBe(0);
      expect(page.saved().textContent).toContain('Серед ваших історій збігів немає');
      expect(page.titles().length).toBeGreaterThan(6);
      expect(page.root.querySelector('.gallery-link')).toBeNull();
      await page.type('сад');
      expect(page.cards()).toBe(1);
    });

    it('leads to the ready stories only when a search finds many saved ones above them', async () => {
      const page = await open([
        ...['a', 'b', 'c', 'd'].map((id) => own(id, 'Лікар Оля ' + id)),
        ...['e', 'f', 'g'].map((id) => own(id, 'Наша школа ' + id)),
      ]);
      const jump = () => page.root.querySelector<HTMLButtonElement>('.to-ready');
      expect(jump()).toBeNull();
      await page.type('лікаря');
      jump()!.click();
      expect(document.activeElement?.id).toBe('ready-stories');
      // Three saved stories, then none: the ready ones are close.
      await page.type('школа');
      expect(page.cards()).toBe(3);
      expect(jump()).toBeNull();
      await page.type('перукар');
      expect(page.cards()).toBe(0);
      expect(jump()).toBeNull();
    });

    it('has no button to the ready stories when they come first anyway', async () => {
      const page = await open([]);
      await page.type('лікаря');
      expect(page.root.querySelector('.to-ready')).toBeNull();
    });

    it('says so when neither group matches, and clearing brings all back', async () => {
      const page = await open([own('a', 'Наш сад')]);
      await page.type('qwertyuiop');
      expect(page.found()).toBe('Нічого не знайдено');
      expect(page.root.querySelector('.empty')!.textContent).toContain('ні серед готових');
      expect(page.saved().hidden).toBe(true);
      expect(page.ready().hidden).toBe(true);
      await page.press('Очистити пошук');
      expect(page.found()).toBe('');
      expect(page.input.value).toBe('');
      expect(page.cards()).toBe(1);
      expect(page.saved().hidden).toBe(false);
      expect(page.router.url).toBe('/stories');
    });

    it('narrows the ready stories by category and keeps the saved ones', async () => {
      const page = await open([own('a', 'Наш сад')]);
      await page.press('Безпека');
      const safety = STORY_TEMPLATES.filter((t) => t.categories.includes('safety'));
      expect(page.titles()).toEqual(safety.map((t) => t.title));
      expect(page.cards()).toBe(1);
      expect(page.found()).toBe(`Знайдено: готових у розділі «Безпека» — ${safety.length}`);
      expect(page.root.querySelector('.chip.is-active')!.textContent).toContain('Безпека');
      expect(page.router.url).toBe('/stories?category=safety');
    });

    it('offers the other categories when the chosen one has no match', async () => {
      const page = await open([], '/stories?category=holidays');
      await page.type('ліфт');
      expect(page.titles()).toEqual([]);
      expect(page.ready().textContent).toContain('У цьому розділі збігів немає');
      await page.press('Показати в усіх розділах (1)');
      expect(page.titles()).toEqual(['Я їду в ліфті']);
    });

    it('does not blame the search for a story that is in another profile', async () => {
      const page = await open([own('a', 'Космос'), own('b', 'Наш сад', 'p')]);
      const select = page.root.querySelector('select')!;
      select.value = 'p';
      select.dispatchEvent(new Event('change'));
      await page.type('космос');
      expect(page.saved().hidden).toBe(false);
      expect(page.saved().textContent).toContain('У профілі «Лев» таких історій немає');
      await page.press('Показати всі профілі');
      expect(page.cards()).toBe(1);
    });

    it('opens with the filter of the address, passes it to previews, ignores a bad one', async () => {
      const page = await open([], '/stories?q=лікар&category=health');
      expect(page.input.value).toBe('лікар');
      expect(page.root.querySelector('.chip.is-active')!.textContent).toContain('Здоров’я');
      const link = page.root.querySelector<HTMLAnchorElement>('.template-tile')!;
      expect(new URL(link.href).searchParams.get('q')).toBe('лікар');
      expect(new URL(link.href).searchParams.get('category')).toBe('health');
      await page.router.navigateByUrl('/stories?category=nope');
      await page.settle();
      expect(page.titles()).toHaveLength(STORY_TEMPLATES.length);
    });

    it('finds a story by the name of its child, but keeps the name out of the address', async () => {
      const page = await open([own('a', 'Руки', 'p'), own('b', 'Зуби')]);
      await page.type('ліфт');
      await vi.waitFor(() => expect(page.router.url).toContain('q='));
      for (const query of ['Лев', 'руки Лева']) {
        await page.type(query);
        expect(page.cards(), query).toBe(1);
        await vi.waitFor(() => expect(page.router.url).toBe('/stories'));
        expect(page.input.value).toBe(query);
      }
    });

    it('does not put an older address back over newer typing', async () => {
      const page = await open([]);
      page.input.value = 'лі';
      page.input.dispatchEvent(new Event('input'));
      page.input.dispatchEvent(new Event('change'));
      page.input.value = 'ліфт';
      page.input.dispatchEvent(new Event('input'));
      await page.settle();
      expect(page.input.value).toBe('ліфт');
      expect(page.titles()).toEqual(['Я їду в ліфті']);
      await vi.waitFor(() =>
        expect(page.router.parseUrl(page.router.url).queryParams).toEqual({ q: 'ліфт' }),
      );
    });

    it('still opens the new story when the filter address changes meanwhile', async () => {
      const page = await open([]);
      let done!: (story: Story) => void;
      const service = TestBed.inject(StoryTemplateService);
      vi.spyOn(service, 'create').mockReturnValue(new Promise((resolve) => (done = resolve)));
      page.root.querySelector<HTMLButtonElement>('.copy-template')!.click();
      await page.type('ліфт');
      const navigate = vi.spyOn(page.router, 'navigate').mockResolvedValue(true);
      done(own('new', 'Нова'));
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/stories', 'new', 'edit']));
    });
  });
});
