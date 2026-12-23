/** What a key combination may hold down, by name and `KeyboardEvent.code`. */
const modifierCodes: Readonly<Record<string, string>> = {
  ctrl: "ControlLeft",
  control: "ControlLeft",
  alt: "AltLeft",
  altgr: "AltRight",
  shift: "ShiftLeft",
  win: "MetaLeft",
  meta: "MetaLeft",
  super: "MetaLeft",
};

const functionKeys = Array.from({ length: 12 }, (_, index) => `F${index + 1}`);
const digits = Array.from({ length: 10 }, (_, digit) => String(digit));

/** Keys that are at the same place on every layout, by name and `KeyboardEvent.code`. */
const keyCodes: Readonly<Record<string, string>> = {
  ...modifierCodes,
  enter: "Enter",
  return: "Enter",
  esc: "Escape",
  escape: "Escape",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  insert: "Insert",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  printscreen: "PrintScreen",
  menu: "ContextMenu",
  ...Object.fromEntries(functionKeys.map((key) => [key.toLowerCase(), key])),
  ...Object.fromEntries(digits.map((digit) => [digit, `Digit${digit}`])),
};

export interface KeyCombination {
  /** The `KeyboardEvent.code` of each key held while the last one is pressed. */
  modifiers: string[];
  /** The key pressed last. Which key a character is on depends on the layout of the machine. */
  key: { code: string } | { character: string };
}

/** The longest combination: every modifier and a key. */
export const keyCombinationMaxLength = 60;

const keyOf = (name: string): KeyCombination["key"] | undefined => {
  const known = name.toLowerCase();
  if (Object.hasOwn(keyCodes, known)) return { code: keyCodes[known] };
  if (known === "plus") return { character: "+" };
  // A capital letter names its key, as in "Ctrl+C": it does not add Shift.
  return /^[!-~]$/.test(name) ? { character: known } : undefined;
};

/**
 * Reads a combination such as `Ctrl+Alt+Delete`, `Win` or `F5`: key names with
 * a plus sign between them, in any case. All but the last are held keys.
 * Returns nothing for anything else.
 */
export const parseKeyCombination = (
  text: string,
): KeyCombination | undefined => {
  const names = text.split("+").map((name) => name.trim());
  const last = names.pop();
  const key = last ? keyOf(last) : undefined;
  if (!key) return undefined;
  const modifiers = names.map((name) => name.toLowerCase());
  if (!modifiers.every((name) => Object.hasOwn(modifierCodes, name)))
    return undefined;
  const codes = modifiers.map((name) => modifierCodes[name]);
  // Some layouts have the digits on Shift. With a held key, a digit names its key.
  if (last && codes.length === 0 && /^\d$/.test(last))
    return { modifiers: [], key: { character: last } };
  const pressed = "code" in key ? [...codes, key.code] : codes;
  return new Set(pressed).size === pressed.length
    ? { modifiers: codes, key }
    : undefined;
};

/** The `KeyboardEvent.code` of every key that has a name. */
export const namedKeyCodes: readonly string[] = [
  ...new Set(Object.values(keyCodes)),
];
