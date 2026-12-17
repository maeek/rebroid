import {
  keyboardLayout,
  type KeyboardLayout,
  type KeyboardLayoutId,
} from "./registry";
import type { KeyStroke } from "./types";

/** A stroke of a plan, and where in the text it came from. */
export interface PlannedStroke extends KeyStroke {
  /** UTF-16 offset in `TextPlan.text` of the character this stroke types (the first stroke of a dead-key sequence points at the character, too). */
  readonly offset: number;
}

/** A run of consecutive characters no key of the layout produces. */
export interface UnmappedRun {
  readonly text: string;
  /** UTF-16 offset in `TextPlan.text`. */
  readonly offset: number;
}

export interface TextPlan {
  /** The input in Unicode normalization form C, with line breaks as `\n`. Offsets refer to it. */
  readonly text: string;
  readonly strokes: readonly PlannedStroke[];
  readonly unmapped: readonly UnmappedRun[];
}

/**
 * The key strokes that type `text` on a guest set to `layout`, and the runs
 * the layout has no key for. Mapped characters keep their order; an unmapped
 * run sits in the text at its `offset`, between the strokes whose offsets
 * surround it.
 *
 * The text is normalized to form C first (an `e` and a combining acute are
 * one `é` key) and `\r\n` and `\r` become one Enter.
 */
export const planText = (
  text: string,
  layout: KeyboardLayout | KeyboardLayoutId,
): TextPlan => {
  const table = typeof layout === "string" ? keyboardLayout(layout) : layout;
  const normalized = text.normalize("NFC").replace(/\r\n?/g, "\n");
  const strokes: PlannedStroke[] = [];
  const unmapped: { text: string; offset: number }[] = [];
  let offset = 0;
  let open: { text: string; offset: number } | null = null;
  for (const char of normalized) {
    const found = table.strokesFor(char);
    if (found) {
      open = null;
      for (const stroke of found) strokes.push({ ...stroke, offset });
    } else if (open) {
      open.text += char;
    } else {
      open = { text: char, offset };
      unmapped.push(open);
    }
    offset += char.length;
  }
  return { text: normalized, strokes, unmapped };
};
