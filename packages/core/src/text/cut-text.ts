/**
 * The first `maxLength` characters of a text, as `length` counts them. An
 * emoji takes two of those, so one that the cut would split is left out whole:
 * half of it is not valid text and shows as a replacement character.
 */
export const cutText = (text: string, maxLength: number): string =>
  text.length <= maxLength
    ? text
    : text.slice(0, maxLength).replace(/[\uD800-\uDBFF]$/, "");
