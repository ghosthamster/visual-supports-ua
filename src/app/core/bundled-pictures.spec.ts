import { FEATURED_TEMPLATES } from '../features/library/board-templates';
import { pinnedId } from '../features/library/board-template.service';
import { resolveScaleTemplateSymbol, SCALE_TEMPLATES } from '../features/scales/scale-templates';
import {
  SHELTER_BOARD_TEMPLATE_ID,
  SHELTER_SCALE_TEMPLATE,
  SHELTER_STORY_TEMPLATE_IDS,
  SHELTER_TALK_TOPIC_TITLE,
} from '../features/shelter/shelter-data';
import { STORY_TEMPLATES, storyTemplatePinnedId } from '../features/stories/story-templates';
import { starter, TOPICS } from '../features/talk/topics';
import { pictureInstead, shownAddress } from './bundled-pictures';
import { ArasaacClient } from './services/arasaac-client';

describe('pictures that ship with the app', () => {
  const client = new ArasaacClient();
  const ownAddress = (id: number) => new URL(`/pictograms/${id}.png`, document.baseURI).href;
  const ships = (id: number) => shownAddress(client.imageUrl(id)) === ownAddress(id);
  const scaleWithout = ({ levels }: (typeof SCALE_TEMPLATES)[number]) =>
    levels
      .filter(
        ({ vocabularyKey }) => !ships(Number(resolveScaleTemplateSymbol(vocabularyKey).sourceId)),
      )
      .map(({ label }) => label);

  // A child in distress may open one of these for the first time without a network.
  for (const id of ['voice', 'emotions', 'pain', 'feeling', 'anxiety', 'break-need']) {
    it(`has every picture of the ready scale «${id}»`, () => {
      expect(scaleWithout(SCALE_TEMPLATES.find((template) => template.id === id)!)).toEqual([]);
    });
  }

  it('has every picture of the shelter set', () => {
    const board = FEATURED_TEMPLATES.find(({ id }) => id === SHELTER_BOARD_TEMPLATE_ID)!;
    const topic = TOPICS.find(({ title }) => title === SHELTER_TALK_TOPIC_TITLE)!;
    const stories = SHELTER_STORY_TEMPLATE_IDS.map((id) =>
      STORY_TEMPLATES.find((template) => template.id === id)!,
    );
    const words = stories.flatMap(({ pages }) => pages.flatMap((page) => [...page.words]));
    expect({
      board: board.steps.map(({ word }) => word).filter((word) => !ships(pinnedId(word)!)),
      talk: starter(topic)
        .pictures.filter(({ imageUrl }) => shownAddress(imageUrl!) === imageUrl)
        .map(({ labelUk }) => labelUk),
      scale: scaleWithout(SHELTER_SCALE_TEMPLATE),
      stories: words.filter((word) => !ships(storyTemplatePinnedId(word)!)),
    }).toEqual({ board: [], talk: [], scale: [], stories: [] });
  });

  it('stand in at once only for the same picture', () => {
    const other = client.imageUrl(1);
    const skin = client.imageUrl(2367, { skin: 'black', hair: 'red' });
    const large = client.imageUrl(2367, { resolution: 2500 });
    for (const address of [other, skin, large, '', 'blob:1']) {
      expect(shownAddress(address)).toBe(address);
    }
    expect(shownAddress(client.imageUrl(2367, { resolution: 300 }))).toBe(ownAddress(2367));
  });

  it('stand in for a chosen skin or hair that did not load, never for an outline', () => {
    const own = ownAddress(2367);
    expect(pictureInstead(client.imageUrl(2367))).toBe(own);
    expect(pictureInstead(client.imageUrl(2367, { skin: 'black' }))).toBe(own);
    expect(pictureInstead(client.imageUrl(1, { hair: 'red' }))).toBeUndefined();
    const outline = 'https://api.arasaac.org/v1/pictograms/2367?skin=black&color=false';
    expect(pictureInstead(outline)).toBeUndefined();
    expect(pictureInstead(own)).toBeUndefined();
  });
});
