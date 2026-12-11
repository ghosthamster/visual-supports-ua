/**
 * Curated Ukrainian classroom vocabulary. ARASAAC has almost no Ukrainian keywords
 * (see docs/spike-arasaac.md), so this dictionary drives Ukrainian search.
 *
 * - `uk`: the label shown to the child (lower case, as a teacher would write it).
 * - `aliases`: other Ukrainian forms users may type (inflections, synonyms).
 * - `en`: English ARASAAC search terms, best first.
 * - `arasaacId`: pinned pictogram, so the same word always gets the same symbol.
 */
export type VocabularyCategory =
  | 'routine' | 'hygiene' | 'food' | 'school' | 'play' | 'emotions'
  | 'requests' | 'people' | 'places' | 'actions' | 'rewards';

export interface VocabularyEntry {
  uk: string;
  aliases?: string[];
  en: string[];
  arasaacId?: number;
  category: VocabularyCategory;
}

export const VOCABULARY_UK: VocabularyEntry[] = [
  { uk: 'вода', aliases: ['пити воду'], en: ['water'], arasaacId: 2248, category: 'food' },
];
