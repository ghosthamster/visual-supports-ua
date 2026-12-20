import type { Location } from '@angular/common';
import type { Router } from '@angular/router';
import { leaveShelterShow } from './shelter-show-navigation';

describe('leaveShelterShow', () => {
  const setup = (state: unknown) => {
    const location = { getState: vi.fn(() => state), back: vi.fn() };
    const router = { navigate: vi.fn(async () => true) };
    leaveShelterShow(location as unknown as Location, router as unknown as Router);
    return { location, router };
  };

  it('goes back when the hub opened the view, so no extra hub entry is pushed', () => {
    const { location, router } = setup({ fromShelter: true, navigationId: 3 });
    expect(location.back).toHaveBeenCalledOnce();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it.each([null, undefined, {}, { fromShelter: false }, { navigationId: 1 }])(
    'replaces the view with the hub when there is no hub entry behind it (%j)',
    (state) => {
      const { location, router } = setup(state);
      expect(location.back).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(['/shelter'], { replaceUrl: true });
    },
  );
});
