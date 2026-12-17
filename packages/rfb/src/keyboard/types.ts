/** One key press: a `KeyboardEvent.code` with the modifiers held while it is pressed. */
export interface KeyStroke {
  /** A `KeyboardEvent.code` such as `KeyQ`, `Digit3` or `IntlBackslash`. */
  readonly code: string;
  readonly shift: boolean;
  /** AltGr, the right Alt key (xkb's third level). */
  readonly altGr: boolean;
}

/**
 * What a generated layout file holds. `chars` maps a character to the key
 * strokes that type it: one stroke, or a dead key and then the key it
 * combines with. A stroke is a code with `+Shift` and `+AltGr` suffixes
 * (`Digit3+AltGr`); strokes are separated by a space.
 */
export interface KeyboardLayoutData {
  readonly id: string;
  readonly chars: Readonly<Record<string, string>>;
}
