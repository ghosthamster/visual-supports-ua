import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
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

    const templateBtn = fixture.nativeElement.querySelector(
      '.template-tile',
    ) as HTMLButtonElement;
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

    const templateBtn = fixture.nativeElement.querySelector(
      '.template-tile',
    ) as HTMLButtonElement;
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
});
