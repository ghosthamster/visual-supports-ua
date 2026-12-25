import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { OWN_COPY } from '../../core/own-copy-focus';
import { ScaleRepository } from '../../core/services/scale-repository';
import { VocabularyService } from '../../core/services/vocabulary.service';
import { ReadyScalePage } from '../scales/ready-scale-page';
import { SCALE_TEMPLATES } from '../scales/scale-templates';
import { ReadyPreview } from './ready-preview';

describe('ReadyPreview', () => {
  let fixture: ComponentFixture<ReadyPreview>;
  const root = () => fixture.nativeElement as HTMLElement;
  const button = () => root().querySelector('button')!;
  const show = (heading: string, src: string) => {
    fixture.componentRef.setInput('heading', heading);
    fixture.componentRef.setInput('cards', [{ src, label: heading }]);
    fixture.detectChanges();
  };
  const make = vi.fn<() => Promise<string[]>>();

  beforeEach(() => {
    make.mockReset();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(ReadyPreview);
    for (const [name, value] of Object.entries({
      back: { path: '/', title: 'Усі' },
      found: true,
      othersTitle: 'Інші',
      others: [],
      make,
    }))
      fixture.componentRef.setInput(name, value);
    show('Перша', 'data:,one');
  });

  it('shows the pictures of the next item after one failed to load', () => {
    const img = () => root().querySelector('img')!;
    img().dispatchEvent(new Event('error'));
    expect(img().style.visibility).toBe('hidden');
    show('Друга', 'data:,two');
    expect(img().style.visibility).toBe('');
  });

  it('makes one copy on a double tap and opens it', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    make.mockResolvedValue(['/talk', 'new']);
    button().click();
    button().click();
    await fixture.whenStable();
    expect(make).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/talk', 'new'], { info: OWN_COPY });
  });

  it('says when a copy could not be stored, lets try again, and forgets it on the next item', async () => {
    make.mockRejectedValue(new Error('no'));
    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root().querySelector('[role=alert]')!.textContent).toContain('Не вдалося');
    expect(button().getAttribute('aria-disabled')).toBe('false');
    show('Друга', 'data:,two');
    expect(root().querySelector('[role=alert]')).toBeNull();
  });
});

describe('ReadyScalePage', () => {
  it('copies the scale whose button was pressed, also when another one is opened meanwhile', async () => {
    let loaded!: () => void;
    const load = () => new Promise<void>((resolve) => (loaded = resolve));
    const create = vi.fn().mockResolvedValue({ id: 'new' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'scales/ready/:id', component: ReadyScalePage }]),
        { provide: ScaleRepository, useValue: { create } },
        { provide: VocabularyService, useValue: { load } },
      ],
    });
    const [first, second] = SCALE_TEMPLATES;
    const harness = await RouterTestingHarness.create(`/scales/ready/${first.id}`);
    harness.routeNativeElement!.querySelector('button')!.click();
    await harness.navigateByUrl(`/scales/ready/${second.id}`);
    loaded();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][0].title).toBe(first.title);
    expect(TestBed.inject(Router).url).toBe(`/scales/ready/${second.id}`);
  });
});
