import { TestBed } from '@angular/core/testing';
import { SymbolLibraryService } from '../../core/services/symbol-library.service';
import { PreviewSymbol } from './preview-symbol';

describe('PreviewSymbol', () => {
  const observer = { observe: vi.fn(), unobserve: vi.fn() };
  let report: (entries: { target: Element; isIntersecting: boolean }[]) => void;
  const library = {
    get: vi.fn(async (id: string) => ({ id, imageBlob: new Blob() })),
    acquireObjectUrl: vi.fn(() => 'blob:a'),
    releaseObjectUrl: vi.fn(),
  };

  // One observer serves the whole app, so it is made only once.
  beforeAll(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      vi.fn(function (callback: typeof report) {
        report = callback;
        return observer;
      }),
    );
  });
  afterAll(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [{ provide: SymbolLibraryService, useValue: library }],
    });
  });

  async function create() {
    const fixture = TestBed.createComponent(PreviewSymbol);
    fixture.componentRef.setInput('id', 'a');
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const move = async (isIntersecting: boolean) => {
      report([{ target: host, isIntersecting }]);
      await fixture.whenStable();
    };
    return { fixture, host, move };
  }

  it('reads its picture only when it comes near the screen, and once', async () => {
    const { fixture, host, move } = await create();
    await move(false);
    expect(library.get).not.toHaveBeenCalled();
    expect(host.querySelector('img')).toBeNull();

    await move(true);
    await vi.waitFor(() => expect(host.querySelector('img')?.src).toBe('blob:a'));
    expect(observer.unobserve).toHaveBeenCalledWith(host);
    await move(false);
    expect(host.querySelector('img')).not.toBeNull();
    expect(library.get).toHaveBeenCalledTimes(1);

    fixture.destroy();
    expect(library.releaseObjectUrl).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('that was never near the screen reads nothing and stops being watched', async () => {
    const { fixture, host } = await create();
    fixture.destroy();
    expect(observer.unobserve).toHaveBeenCalledWith(host);
    expect(library.get).not.toHaveBeenCalled();
    expect(library.releaseObjectUrl).not.toHaveBeenCalled();
  });
});
