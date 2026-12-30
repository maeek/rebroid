/** The words as they begin a sentence. */
export const sentenceStart = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1);
