import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, Observable, of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Story } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { StoriesListPage } from './stories-list-page';
import { StoryTemplateService } from './story-template.service';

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

    const templateBtn = fixture.nativeElement.querySelector('.template-tile') as HTMLButtonElement;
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

    const templateBtn = fixture.nativeElement.querySelector('.template-tile') as HTMLButtonElement;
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
});
