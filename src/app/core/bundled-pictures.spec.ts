import { resolveScaleTemplateSymbol, SCALE_TEMPLATES } from '../features/scales/scale-templates';
import { bundledPicture } from './bundled-pictures';

describe('pictures that ship with the app', () => {
  // A child in distress may open one of these for the first time without a network.
  for (const id of ['voice', 'emotions', 'pain', 'feeling', 'anxiety', 'break-need']) {
    it(`has every picture of the ready scale «${id}»`, () => {
      const { levels } = SCALE_TEMPLATES.find((template) => template.id === id)!;
      const missing = levels.filter(
        ({ vocabularyKey }) => !bundledPicture(resolveScaleTemplateSymbol(vocabularyKey).id),
      );
      expect(missing.map(({ label }) => label)).toEqual([]);
    });
  }

  it('knows only its own pictograms', () => {
    expect(bundledPicture('arasaac:2367')).toBe('/pictograms/2367.png');
    expect(bundledPicture('arasaac:1')).toBeUndefined();
    expect(bundledPicture('photo:2367')).toBeUndefined();
  });
});
