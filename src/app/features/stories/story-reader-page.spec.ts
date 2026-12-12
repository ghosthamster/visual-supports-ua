import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Story, SymbolRecord } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { StoryRepository } from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { StoryReaderPage } from './story-reader-page';

const water: SymbolRecord = {
  id: 'arasaac:2248',
  labelUk: 'вода',
  source: 'arasaac',
  sourceId: '2248',
  keywords: ['вода'],
  attribution: '',
  imageBlob: new Blob(['png']),
};

describe('StoryReaderPage', () => {
  let harness: RouterTestingHarness;

  const story: Story = {
    id: 'story-read',
    title: 'Я мию руки',
    createdAt: 1,
    updatedAt: 1,
    pages: [
      { symbolIds: [water.id], text: 'Я відкриваю теплу воду.' },
      { symbolIds: [water.id], text: 'Я мию руки з милом.' },
      { symbolIds: [], text: 'Мої руки чисті!' },
    ],
    style: {
      fontSize: 'XL',
      letterCase: 'asTyped',
      fontFamily: 'Nunito',
    },
  };

  const emptyStory: Story = {
    ...story,
    id: 'story-empty',
    pages: [],
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: StoryRepository,
          useValue: {
            stories: of([story, emptyStory]),
            get: vi.fn(async (id: string) => {
              if (id === story.id) return story;
              if (id === emptyStory.id) return emptyStory;
              return undefined;
            }),
          },
        },
        {
          provide: SymbolLibraryService,
          useValue: {
            get: vi.fn(async (id: string) => (id === water.id ? water : undefined)),
            acquireObjectUrl: vi.fn(() => 'blob:water'),
            releaseObjectUrl: vi.fn(),
          },
        },
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  it('navigates pages via buttons, page dots, arrow keys, and shows the calm end screen', async () => {
    await harness.navigateByUrl('/stories/story-read/read', StoryReaderPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    const prevBtn = () => root.querySelector<HTMLButtonElement>('.nav-btn--prev')!;
    const nextBtn = () => root.querySelector<HTMLButtonElement>('.nav-btn--next')!;

    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe(
      'Я відкриваю теплу воду.',
    );
    expect(prevBtn().disabled).toBe(true);
    expect(root.querySelectorAll('.dot-btn')).toHaveLength(3);
    expect(root.querySelector('.dot-btn.is-active')?.getAttribute('aria-current')).toBe('step');

    // Click «Далі» -> page 2.
    nextBtn().click();
    harness.detectChanges();
    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe('Я мию руки з милом.');
    expect(prevBtn().disabled).toBe(false);

    // ArrowRight -> page 3.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    harness.detectChanges();
    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe('Мої руки чисті!');

    // ArrowRight on last page -> calm end screen.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    harness.detectChanges();
    expect(root.querySelector('.end-title')?.textContent?.trim()).toBe('Історію прочитано!');

    // ArrowLeft from end screen returns to last page.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    harness.detectChanges();
    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe('Мої руки чисті!');

    // Clicking dot 1 jumps directly to page 1.
    root.querySelector<HTMLButtonElement>('button[aria-label="Сторінка 1 з 3"]')?.click();
    harness.detectChanges();
    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe(
      'Я відкриваю теплу воду.',
    );

    // Clicking «Читати ще раз» from end screen restarts from page 1.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    harness.detectChanges();
    expect(root.querySelector('.end-title')).not.toBeNull();
    nextBtn().click();
    harness.detectChanges();
    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe(
      'Я відкриваю теплу воду.',
    );
  });

  it('supports horizontal swipe gestures to advance and go back', async () => {
    await harness.navigateByUrl('/stories/story-read/read', StoryReaderPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    const stage = root.querySelector<HTMLElement>('.reader-stage')!;

    // Swipe left -> page 2.
    stage.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 1, clientX: 300, clientY: 200, bubbles: true }),
    );
    stage.dispatchEvent(
      new PointerEvent('pointerup', { pointerId: 1, clientX: 180, clientY: 205, bubbles: true }),
    );
    harness.detectChanges();
    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe('Я мию руки з милом.');

    // Swipe right -> page 1.
    stage.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 2, clientX: 150, clientY: 200, bubbles: true }),
    );
    stage.dispatchEvent(
      new PointerEvent('pointerup', { pointerId: 2, clientX: 280, clientY: 200, bubbles: true }),
    );
    harness.detectChanges();
    expect(root.querySelector('.page-sentence')?.textContent?.trim()).toBe(
      'Я відкриваю теплу воду.',
    );
  });

  it('moves focus to the completion heading when the last «Далі» button unmounts', async () => {
    await harness.navigateByUrl('/stories/story-read/read', StoryReaderPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    const nextBtn = () => root.querySelector<HTMLButtonElement>('.nav-btn--next')!;

    nextBtn().click();
    harness.detectChanges();
    nextBtn().click();
    harness.detectChanges();
    nextBtn().focus();
    nextBtn().click();
    harness.detectChanges();
    await harness.fixture.whenStable();

    const heading = root.querySelector<HTMLElement>('#story-done-title');
    expect(heading).not.toBeNull();
    expect(document.activeElement).toBe(heading);
  });

  it('shows a recoverable empty state with a link to the editor when a story has no pages', async () => {
    await harness.navigateByUrl('/stories/story-empty/read', StoryReaderPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    expect(root.querySelector('#story-empty-title')?.textContent).toContain('немає сторінок');
    expect(root.querySelector('#story-done-title')).toBeNull();
    const link = root.querySelector<HTMLAnchorElement>('.empty-story a');
    expect(link?.getAttribute('href')).toBe('/stories/story-empty/edit');
  });
});
