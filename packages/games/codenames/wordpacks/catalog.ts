import { FIELD_NOTES } from './field-notes';
import { STANDARD_WORDS } from './standard';

export type WordListMode = 'standard' | 'extended';
export interface WordListSettings { mode: WordListMode }
// Ignore spacing, apostrophes and hyphens when deduplicating a contact.
export const wordKey = (word: string) => word.toUpperCase().replace(/[^A-Z]/g, '');
function uniqueWords(words: readonly string[]): string[] {
  const seen = new Set<string>();
  return words.filter(word => {
    const key = wordKey(word);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
export const EXTENDED_WORDS: readonly string[] = uniqueWords([...STANDARD_WORDS, ...FIELD_NOTES]);
export function validWordListMode(value: unknown): value is WordListMode {
  return value === 'standard' || value === 'extended';
}
/** Normalize saved settings and discard any fields from the retired manual-entry draft. */
export const roomWordList = (room: { wordList?: WordListSettings }): WordListSettings =>
  ({ mode: room.wordList?.mode === 'standard' ? 'standard' : 'extended' });

export function wordPool(settings: WordListSettings): readonly string[] {
  return settings.mode === 'standard' ? STANDARD_WORDS : EXTENDED_WORDS;
}
export const wordListLabel = (settings: WordListSettings) => settings.mode === 'standard' ? 'Standard' : 'Extended (Field Notes)';
