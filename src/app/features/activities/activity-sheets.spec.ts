import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { STARTER, vocabularyPicture, Options } from './activity-config';
import { ActivitySheets } from './activity-sheets';
import { Sheet } from './worksheets';

const options: Options = { title: 'З’єднай лінією', count: 4, labels: false, seed: 1 };
const pictures = STARTER.slice(0, 4).map((key) => vocabularyPicture(key)!);
// Right column (top to bottom): picture 2, 0, 3, 1.
const words = [pictures[2], pictures[0], pictures[3], pictures[1]].map((p) =>
  p.labelUk.toLocaleUpperCase('uk-UA'),
);
const answers = [1, 3, 0, 2];

function connect(key: boolean): Sheet {
  return { kind: 'connect', pictures, words, answers, key };
}

describe('ActivitySheets · connect', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [ActivitySheets] }));

  function render(pages: Sheet[]) {
    const fixture = TestBed.createComponent(ActivitySheets);
    fixture.componentRef.setInput('pages', pages);
    fixture.componentRef.setInput('options', options);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the pictures, the shuffled words and a dot at both ends of every row', () => {
    const el = render([connect(false)]);
    expect(el.querySelector('.worksheet h2')?.textContent).toBe('З’єднай лінією');
    expect(el.querySelector('.worksheet p')?.textContent).toContain('З’єднай лінією кожен малюнок');
    expect(el.querySelectorAll('.connect-picture')).toHaveLength(4);
    expect([...el.querySelectorAll('.connect-word')].map((w) => w.textContent)).toEqual(words);
    expect(el.querySelectorAll('.connect-lines .dot')).toHaveLength(8);
    // The blank sheet has no lines, and its decorative drawing is hidden from assistive tech.
    expect(el.querySelectorAll('.connect-lines .answer')).toHaveLength(0);
    const svg = el.querySelector('.connect-lines')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.hasAttribute('role')).toBe(false);
  });

  it('draws the correct lines on the answer page and describes them', () => {
    const el = render([connect(false), connect(true)]);
    const [blank, key] = [...el.querySelectorAll('.connect')];
    expect(blank.querySelectorAll('.answer')).toHaveLength(0);
    const lines = [...key.querySelectorAll('.connect-lines .answer')];
    expect(lines).toHaveLength(4);
    // Rows are 51 mm apart on the 204 mm line area: a line ends where the answer row is.
    expect(lines.map((line) => line.getAttribute('y1'))).toEqual([
      '25.5',
      '76.5',
      '127.5',
      '178.5',
    ]);
    expect(lines.map((line) => line.getAttribute('y2'))).toEqual(
      answers.map((row) => String((row + 0.5) * 51)),
    );
    const svg = key.querySelector('.connect-lines')!;
    expect(svg.getAttribute('role')).toBe('img');
    answers.forEach((target, index) => {
      expect(svg.getAttribute('aria-label')).toContain(
        `малюнок ${index + 1} «${pictures[index].labelUk}» — слово ${target + 1} «${words[target]}»`,
      );
    });
    expect(el.querySelectorAll('.worksheet p')[1].textContent).toContain('Відповіді');
  });
});
