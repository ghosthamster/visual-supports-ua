import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ReadyStoriesLink } from './ready-stories-link';

describe('ReadyStoriesLink', () => {
  it('keeps a search that names a child out of the address, but takes it along', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ReadyStoriesLink);
    const link = async (query: string, childNames: string[]) => {
      fixture.componentRef.setInput('query', query);
      fixture.componentRef.setInput('childNames', childNames);
      return vi.waitFor(async () => {
        await fixture.whenStable();
        const found = fixture.nativeElement.querySelector('a') as HTMLAnchorElement | null;
        expect(found).not.toBeNull();
        return found!;
      });
    };
    expect(new URL((await link('перукаря', ['Соня'])).href).searchParams.get('q')).toBe('перукаря');

    // A name that is also a word of a story.
    fixture.componentRef.setInput('query', '');
    await fixture.whenStable();
    const named = await link('перукар', ['Перукар']);
    expect(named.getAttribute('href')).toBe('/stories');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    named.click();
    expect(navigate.mock.lastCall![1]).toMatchObject({
      state: { listFilters: { query: 'перукар' } },
    });
  });
});
