const inlineImage = /^data:image\/[a-z0-9.+-]+;base64,/i;
const base64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Longest text of one output that the run history keeps. */
export const maxStoredTextLength = 256 * 1024;
/** Longest screenshot that a step result keeps, as a data URL. */
export const maxStoredImageLength = 8 * 1024 * 1024;

const storedText = (value: string) => {
  if (inlineImage.test(value))
    return value.length > maxStoredImageLength
      ? '[image omitted; it is too large for the run history]'
      : value;
  if (value.length <= maxStoredTextLength) return value;
  // Half of an encoded file is of no use to anyone.
  if (base64.test(value.slice(0, 4_096)))
    return `[${value.length} characters of encoded data omitted; only the steps of this run could use them]`;
  return `${value.slice(0, maxStoredTextLength)}\n[${value.length - maxStoredTextLength} more characters not saved]`;
};

const mapText = (value: unknown, change: (text: string) => string): unknown => {
  if (typeof value === 'string') return change(value);
  if (Array.isArray(value)) return value.map((item) => mapText(item, change));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, mapText(item, change)]),
    );
  }
  return value;
};

/**
 * What the run history keeps of an output. Later steps of the run use the full
 * output, which stays in memory.
 */
export const storedStepOutput = (output: Record<string, unknown>) =>
  mapText(output, storedText) as Record<string, unknown>;

/**
 * The step result keeps screenshots. Its event carries the same output without
 * them, so live delivery and replay stay small.
 */
export const withoutInlineImages = (value: unknown) =>
  mapText(value, (text) =>
    inlineImage.test(text) ? '[image omitted; see the step result]' : text,
  );
