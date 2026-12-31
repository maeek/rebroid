const letterKeys = (letters: string) =>
  [...letters].map((letter) => `Key${letter}`);

/** The keys that a row of a layout file names characters for, in its order. */
export const mainKeys: readonly string[] = [
  "Backquote",
  ...[..."1234567890"].map((digit) => `Digit${digit}`),
  "Minus",
  "Equal",
  ...letterKeys("QWERTYUIOP"),
  "BracketLeft",
  "BracketRight",
  ...letterKeys("ASDFGHJKL"),
  "Semicolon",
  "Quote",
  "Backslash",
  "IntlBackslash",
  ...letterKeys("ZXCVBNM"),
  "Comma",
  "Period",
  "Slash",
];

/** What is held for each row of a layout file. */
export const rowModifiers = ["", "+Shift", "+AltGr", "+Shift+AltGr"] as const;
