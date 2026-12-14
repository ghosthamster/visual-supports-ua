import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { UkSpeechService } from '../../core/services/uk-speech.service';
import { enter } from '../library/test-controls';
import { SYLLABLES_KEY, SyllablesPage, tokenize } from './syllables-page';
import { splitText } from './syllables';

describe('SyllablesPage', () => {
  const speak = vi.fn();
  const stop = vi.fn();
  let fixture: ComponentFixture<SyllablesPage>;
  let root: HTMLElement;

  async function create() {
    fixture = TestBed.createComponent(SyllablesPage);
    root = fixture.nativeElement;
    await fixture.whenStable();
  }

  const syllableButtons = () =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button.syllable'));
  const texts = () => syllableButtons().map((b) => b.textContent.trim());
  const choose = async (name: string) => {
    const button = Array.from(root.querySelectorAll('button')).find(
      (b) => b.textContent.trim() === name,
    )!;
    button.click();
    await fixture.whenStable();
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.overrideComponent(SyllablesPage, {
      set: {
        providers: [
          {
            provide: UkSpeechService,
            useValue: {
              speak,
              stop,
              usingDevice: () => false,
              unavailable: () => false,
              searching: () => false,
            },
          },
        ],
      },
    });
    speak.mockClear();
    stop.mockClear();
  });

  it('shows the default text as one button per syllable and keeps the line break', async () => {
    await create();
    expect(texts()).toEqual(['Ма', 'ма', 'ми', 'ла', 'ра', 'му', 'Сон', 'це', 'сві', 'тить']);
    expect(root.querySelector('.reading')?.textContent).toContain('.\n');
    expect(root.querySelectorAll('.word').length).toBe(5);
  });

  it('says a syllable in lower case, and the whole word from the speaker button', async () => {
    localStorage.setItem(SYLLABLES_KEY, JSON.stringify({ text: 'Мама. Мишко. Я' }));
    await create();
    expect(texts()).toEqual(['Ма', 'ма', 'Ми', 'шко', 'Я']);
    syllableButtons()[0].click();
    expect(speak).toHaveBeenLastCalledWith('ма');
    root.querySelector<HTMLButtonElement>('[aria-label="Прочитати слово «Мишко»"]')!.click();
    expect(speak).toHaveBeenLastCalledWith('мишко');
    await fixture.whenStable();
    expect(root.querySelectorAll('.syllable.active').length).toBe(2);
    // One-syllable words need no speaker button: the syllable itself reads the word.
    expect(root.querySelectorAll('button.speak').length).toBe(2);
  });

  it('keeps hyphens out of the syllable names', async () => {
    await create();
    await choose('Дефіси');
    expect(root.querySelector('.reading')?.getAttribute('data-style')).toBe('hyphens');
    // ма-ма, ми-ла, ра-му, сон-це, сві-тить: one hyphen inside each two-syllable word.
    expect(root.querySelectorAll('.hyphen').length).toBe(5);
    expect(root.querySelectorAll('.hyphen[aria-hidden="true"]').length).toBe(5);
    expect(texts()).toContain('ма');
    expect(texts().some((text) => text.includes('-'))).toBe(false);
  });

  it('saves the text and every option, and restores them', async () => {
    await create();
    enter(root, 'textarea', 'Зайчик біжить');
    await fixture.whenStable();
    await choose('Дуги');
    await choose('Дуже великий');
    root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await fixture.whenStable();
    expect(JSON.parse(localStorage.getItem(SYLLABLES_KEY)!)).toEqual({
      text: 'Зайчик біжить',
      style: 'arcs',
      size: 'xl',
      upper: true,
    });
    expect(stop).toHaveBeenCalled();
    expect(root.querySelector('.reading')?.classList.contains('upper')).toBe(true);

    fixture.destroy();
    await create();
    expect(root.querySelector('textarea')!.value).toBe('Зайчик біжить');
    expect(root.querySelector('.reading')?.getAttribute('data-size')).toBe('xl');
    expect(root.querySelector('.reading')?.getAttribute('data-style')).toBe('arcs');
    expect(
      root.querySelector('button[aria-pressed="true"][class*="vs-btn"]')?.textContent?.trim(),
    ).toBe('Дуги');
  });

  it('falls back to the defaults when storage is damaged', async () => {
    localStorage.setItem(SYLLABLES_KEY, '{"style":"zigzag","size":3,"text":7');
    await create();
    expect(root.querySelector('.reading')?.getAttribute('data-style')).toBe('colours');
    expect(root.querySelector('.reading')?.getAttribute('data-size')).toBe('lg');
    expect(texts()[0]).toBe('Ма');
  });

  it('invites to type when the text is empty', async () => {
    await create();
    enter(root, 'textarea', '');
    await fixture.whenStable();
    expect(syllableButtons().length).toBe(0);
    expect(root.querySelector('.empty')?.textContent).toContain('Введіть текст');
  });

  it('prints through window.print and stops the voice first', async () => {
    await create();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await choose('Друкувати');
    expect(stop).toHaveBeenCalled();
    expect(print).toHaveBeenCalled();
    print.mockRestore();
  });
});

describe('tokenize', () => {
  it('glues punctuation to its word and keeps everything else verbatim', () => {
    const tokens = tokenize(splitText('«Мама», — сказав він. 5 яблук (так)'));
    const words = tokens.flatMap((t) => (t.kind === 'word' ? [[t.before, t.word, t.after]] : []));
    expect(words).toEqual([
      ['«', 'Мама', '»,'],
      ['', 'сказав', ''],
      ['', 'він', '.'],
      ['', 'яблук', ''],
      ['(', 'так', ')'],
    ]);
    const rebuilt = tokens
      .map((t) => (t.kind === 'word' ? t.before + t.word + t.after : t.text))
      .join('');
    expect(rebuilt).toBe('«Мама», — сказав він. 5 яблук (так)');
  });

  it('keeps adjacent opening punctuation with the next word', () => {
    expect(tokenize(splitText('«Мама»,«тато»'))).toEqual([
      { kind: 'word', word: 'Мама', syllables: ['Ма', 'ма'], before: '«', after: '»,' },
      { kind: 'word', word: 'тато', syllables: ['та', 'то'], before: '«', after: '»' },
    ]);
  });
});
