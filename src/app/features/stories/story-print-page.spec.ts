import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { routes } from '../../app.routes';
import type { Story } from '../../core/models';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { SettingsService } from '../../core/services/settings.service';
import { StoryRepository } from '../../core/services/story-repository';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { StoryPrintPage } from './story-print-page';

describe('StoryPrintPage', () => {
  const normalStory: Story = {
    id: 'story-print',
    title: 'Я мию руки',
    createdAt: 1,
    updatedAt: 1,
    pages: [{ symbolIds: [], text: 'Перша сторінка.' }],
    style: { fontSize: 'L', letterCase: 'asTyped', fontFamily: 'Nunito' },
  };

  const emptyStory: Story = {
    ...normalStory,
    id: 'story-empty',
    pages: [],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: StoryRepository,
          useValue: {
            stories: of([normalStory, emptyStory]),
            get: vi.fn(async (id: string) => {
              if (id === normalStory.id) return normalStory;
              if (id === emptyStory.id) return emptyStory;
              return undefined;
            }),
          },
        },
        {
          provide: SymbolLibraryService,
          useValue: {
            get: vi.fn(async () => undefined),
            acquireObjectUrl: vi.fn(() => ''),
            releaseObjectUrl: vi.fn(),
          },
        },
        { provide: ChildProfileRepository, useValue: { profiles: of([]) } },
        {
          provide: SettingsService,
          useValue: { load: async () => ({ attributionText: 'ARASAAC' }) },
        },
      ],
    });
  });

  it('marks the visually hidden heading as no-print so it cannot produce an extra printed sheet', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/stories/story-print/print', StoryPrintPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    const heading = root.querySelector('h1');
    expect(heading?.classList.contains('sr-only')).toBe(true);
    expect(heading?.classList.contains('no-print')).toBe(true);
  });

  it('shows a recoverable empty state and disables printing when a story has no pages', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/stories/story-empty/print', StoryPrintPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    expect(root.querySelector('.empty-print')?.textContent).toContain('немає сторінок');
    const editorLink = root.querySelector<HTMLAnchorElement>('.empty-print a');
    expect(editorLink?.getAttribute('href')).toBe('/stories/story-empty/edit');
    const printBtn = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Друкувати'),
    );
    expect(printBtn?.disabled).toBe(true);
    expect(root.querySelectorAll('app-print-sheet')).toHaveLength(0);
  });

  it('uses match-print-layout on app-print-sheet and flags text overflowing into cell bottom padding', async () => {
    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/stories/story-print/print', StoryPrintPage);
    await harness.fixture.whenStable();

    const root = harness.routeNativeElement as HTMLElement;
    const sheetHost = root.querySelector('app-print-sheet');
    expect(sheetHost?.classList.contains('match-print-layout')).toBe(true);

    const cell = root.querySelector<HTMLElement>('.booklet-page')!;
    const text = cell.querySelector<HTMLElement>('.booklet-text')!;
    Object.defineProperties(cell, {
      clientWidth: { value: 340, configurable: true },
      clientHeight: { value: 470, configurable: true },
      scrollWidth: { value: 340, configurable: true },
      scrollHeight: { value: 470, configurable: true },
    });
    Object.defineProperties(text, {
      clientWidth: { value: 310, configurable: true },
      clientHeight: { value: 260, configurable: true },
      scrollWidth: { value: 310, configurable: true },
      scrollHeight: { value: 260, configurable: true },
      offsetTop: { value: 220, configurable: true },
      offsetHeight: { value: 260, configurable: true },
    });

    (page as unknown as { checkOverflow(): void }).checkOverflow();
    await harness.fixture.whenStable();

    expect(root.querySelector('.overflow-warning')?.textContent).toContain('сторінці 1');
  });
});
