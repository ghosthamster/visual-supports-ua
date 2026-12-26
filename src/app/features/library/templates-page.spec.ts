import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { ChildProfileRepository } from '../../core/services/child-profile-repository';
import { BoardTemplateService } from './board-template.service';
import { TEMPLATE_GROUPS } from './board-templates';
import { BOARD_TEMPLATES } from './board-templates.gallery';
import { TemplatesPage } from './templates-page';

describe('TemplatesPage', () => {
  let fixture: ComponentFixture<TemplatesPage>;
  let root: HTMLElement;
  const service = { create: vi.fn() };

  const tiles = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.template-tile'));
  const chip = (text: string) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('.chip')).find((c) =>
      c.textContent!.trim().startsWith(text),
    )!;
  const type = (value: string) => {
    const input = root.querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
  };

  beforeEach(() => {
    service.create.mockReset();
    service.create.mockResolvedValue({ id: 'new-board' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BoardTemplateService, useValue: service },
        {
          provide: ChildProfileRepository,
          useValue: { profiles: of([{ id: 'p', displayName: 'Логопед' }]) },
        },
      ],
    });
    fixture = TestBed.createComponent(TemplatesPage);
    fixture.detectChanges();
    root = fixture.nativeElement;
  });

  it('has a level-one heading and lists every ready board under its group', () => {
    expect(root.querySelector('h1')!.textContent).toBe('Готові дошки');
    expect(tiles()).toHaveLength(BOARD_TEMPLATES.length);
    const headings = Array.from(root.querySelectorAll('h2')).map((h) => h.textContent);
    expect(headings).toEqual(TEMPLATE_GROUPS.map((g) => g.title));
    expect(root.querySelector('.found')!.textContent).toContain(
      `Показано дошок: ${BOARD_TEMPLATES.length} із ${BOARD_TEMPLATES.length}`,
    );
  });

  it('keeps a child’s name out of the address of the ready stories', async () => {
    const stories = async (query: string) => {
      type(query);
      return vi.waitFor(async () => {
        await fixture.whenStable();
        const link = root.querySelector('app-ready-stories-link a');
        expect(link).not.toBeNull();
        return link!.getAttribute('href');
      });
    };
    expect(decodeURIComponent((await stories('логопед'))!)).toBe('/stories');
    type('');
    expect(decodeURIComponent((await stories('мовлення'))!)).toBe('/stories?q=мовлення');
  });

  it('draws dictionary pictures with crossorigin and shows the type and step count', () => {
    const wash = tiles().find((t) => t.textContent!.includes('Мити руки крок за кроком'))!;
    expect(wash.querySelector('.badge')!.textContent).toBe('Розклад');
    expect(wash.querySelector('.steps')!.textContent).toBe('7 кроків');
    const pictures = wash.querySelectorAll('img');
    expect(pictures).toHaveLength(4);
    pictures.forEach((img) => {
      expect(img.getAttribute('crossorigin')).toBe('anonymous');
      expect(img.src).toMatch(/^https:\/\/static\.arasaac\.org\/pictograms\/\d+\/\d+_300\.png$/);
    });
    for (const tile of tiles()) {
      expect(tile.querySelectorAll('img').length, tile.textContent!).toBeGreaterThanOrEqual(2);
    }
  });

  it('filters by group with chips, marking the chosen one', () => {
    expect(chip('Усі').getAttribute('aria-pressed')).toBe('true');
    chip('Гігієна').click();
    fixture.detectChanges();
    expect(chip('Гігієна').getAttribute('aria-pressed')).toBe('true');
    expect(chip('Усі').getAttribute('aria-pressed')).toBe('false');
    const expected = BOARD_TEMPLATES.filter((t) => t.group === 'hygiene').length;
    expect(tiles()).toHaveLength(expected);
    expect(root.querySelectorAll('h2')).toHaveLength(1);
    expect(root.querySelector('h2')!.textContent).toBe('Гігієна крок за кроком');
    expect(chip('Гігієна').textContent).toContain(String(expected));
  });

  it('filters by text and says so when nothing matches, and resets', () => {
    type('планшет');
    expect(tiles().length).toBeGreaterThan(0);
    expect(tiles().length).toBeLessThan(BOARD_TEMPLATES.length);
    expect(tiles().every((t) => t.textContent!.length > 0)).toBe(true);

    type('qwertyuiop');
    expect(tiles()).toHaveLength(0);
    expect(root.querySelector('.found')!.textContent).toContain('Нічого не знайдено');
    root.querySelector<HTMLButtonElement>('.empty button')!.click();
    fixture.detectChanges();
    expect(tiles()).toHaveLength(BOARD_TEMPLATES.length);
    expect(root.querySelector<HTMLInputElement>('input[type=search]')!.value).toBe('');
  });

  it('points to the ready stories when only they match', async () => {
    type('перукаря');
    expect(tiles()).toHaveLength(0);
    await vi.waitFor(() => {
      fixture.detectChanges();
      const link = root.querySelector<HTMLAnchorElement>('app-ready-stories-link a')!;
      expect(link.textContent).toBe('Знайдено 1 готову історію');
      expect(new URL(link.href).pathname).toBe('/stories');
      expect(new URL(link.href).searchParams.get('q')).toBe('перукаря');
    });
    type('мити');
    expect(root.querySelector('app-ready-stories-link')).toBeNull();
  });

  it('creates the board from the template and opens the editor', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    chip('Гігієна').click();
    fixture.detectChanges();
    tiles()[0].click();
    await fixture.whenStable();
    expect(service.create).toHaveBeenCalledWith(BOARD_TEMPLATES.find((t) => t.group === 'hygiene'));
    expect(navigate).toHaveBeenCalledWith(['/board', 'new-board', 'edit']);
  });

  it('shows an error and stays when the board cannot be created', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    service.create.mockRejectedValue(new Error('full'));
    tiles()[0].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')!.textContent).toContain('Не вдалося створити');
    expect(navigate).not.toHaveBeenCalled();
    expect(tiles().every((t) => !t.disabled)).toBe(true);
  });
});
