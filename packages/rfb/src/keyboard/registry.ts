import { chDeLayout } from "./layouts/ch-de";
import { deLayout } from "./layouts/de";
import { esLayout } from "./layouts/es";
import { frLayout } from "./layouts/fr";
import { gbLayout } from "./layouts/gb";
import { itLayout } from "./layouts/it";
import { plLayout } from "./layouts/pl";
import { seLayout } from "./layouts/se";
import { usLayout } from "./layouts/us";
import { mainKeys, rowModifiers } from "./main-keys";
import type { KeyboardLayoutData, KeyStroke } from "./types";

const layoutData = {
  us: usLayout,
  gb: gbLayout,
  de: deLayout,
  fr: frLayout,
  es: esLayout,
  it: itLayout,
  pl: plLayout,
  se: seLayout,
  "ch-de": chDeLayout,
} as const satisfies Record<string, KeyboardLayoutData>;

/** The layouts a guest's keyboard can be set to, in the order they are offered. */
export const keyboardLayoutIds = Object.keys(
  layoutData,
) as readonly KeyboardLayoutId[];

export type KeyboardLayoutId = keyof typeof layoutData;

/** The layout of a machine that has no setting. */
export const defaultKeyboardLayoutId: KeyboardLayoutId = "us";

export const isKeyboardLayoutId = (value: unknown): value is KeyboardLayoutId =>
  typeof value === "string" && Object.hasOwn(layoutData, value);

/** A layout ready to look characters up in. */
export interface KeyboardLayout {
  readonly id: KeyboardLayoutId;
  /** The strokes that type `char`, or undefined when no key produces it. */
  strokesFor(char: string): readonly KeyStroke[] | undefined;
}

const parseStroke = (text: string): KeyStroke => {
  const [code = "", ...modifiers] = text.split("+");
  return {
    code,
    shift: modifiers.includes("Shift"),
    altGr: modifiers.includes("AltGr"),
  };
};

/** Each character of a layout with its strokes. */
const strokesByChar = ({ rows, dead, other }: KeyboardLayoutData) => {
  const strokes = new Map(Object.entries(other));
  for (const [row, modifiers] of rowModifiers.entries()) {
    for (const [key, char] of [...(rows[row] ?? "")].entries()) {
      if (char !== " ") strokes.set(char, `${mainKeys[key]}${modifiers}`);
    }
  }
  for (const [deadStroke, pairs] of Object.entries(dead)) {
    const chars = [...pairs];
    for (let index = 0; index < chars.length; index += 2) {
      strokes.set(
        chars[index + 1],
        `${deadStroke} ${strokes.get(chars[index])}`,
      );
    }
  }
  return strokes;
};

const parsed = new Map<KeyboardLayoutId, KeyboardLayout>();

/** The layout with this id. */
export const keyboardLayout = (id: KeyboardLayoutId): KeyboardLayout => {
  const known = parsed.get(id);
  if (known) return known;
  const chars = new Map<string, readonly KeyStroke[]>();
  for (const [char, strokes] of strokesByChar(layoutData[id])) {
    chars.set(char, strokes.split(" ").map(parseStroke));
  }
  const layout: KeyboardLayout = {
    id,
    strokesFor: (char) => chars.get(char),
  };
  parsed.set(id, layout);
  return layout;
};
