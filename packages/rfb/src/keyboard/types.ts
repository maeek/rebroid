/** One key press: a `KeyboardEvent.code` with the modifiers held while it is pressed. */
export interface KeyStroke {
  /** A `KeyboardEvent.code` such as `KeyQ`, `Digit3` or `IntlBackslash`. */
  readonly code: string;
  readonly shift: boolean;
  /** AltGr, the right Alt key (xkb's third level). */
  readonly altGr: boolean;
}

/**
 * What a generated layout file holds. A stroke is a code with `+Shift` and
 * `+AltGr` suffixes (`Digit3+AltGr`).
 */
export interface KeyboardLayoutData {
  readonly id: string;
  /**
   * The characters of `mainKeys` in order, a row for each of `rowModifiers`. A
   * space is a key that types nothing there, or something listed elsewhere.
   */
  readonly rows: readonly string[];
  /** By the stroke of a dead key: each character it combines with, followed by the result. */
  readonly dead: Readonly<Record<string, string>>;
  /** Every other character, with its strokes separated by a space. */
  readonly other: Readonly<Record<string, string>>;
}
