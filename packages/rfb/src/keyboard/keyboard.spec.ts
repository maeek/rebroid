import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultKeyboardLayoutId,
  isKeyboardLayoutId,
  keyboardLayout,
  keyboardLayoutIds,
  planText,
  type KeyboardLayoutId,
  type KeyStroke,
} from "./index";

/** `Digit3+AltGr`, `KeyQ`, `BracketLeft KeyE`: strokes as the tables spell them. */
const spell = (strokes: readonly KeyStroke[] | undefined): string =>
  (strokes ?? [])
    .map(
      ({ code, shift, altGr }) =>
        `${code}${shift ? "+Shift" : ""}${altGr ? "+AltGr" : ""}`,
    )
    .join(" ");

const typed = (layout: KeyboardLayoutId, char: string) =>
  spell(keyboardLayout(layout).strokesFor(char));

const lowercase = [..."abcdefghijklmnopqrstuvwxyz"];
const digits = [..."0123456789"];

/** The code of an unshifted letter or digit on the US base layout. */
const usCode = (char: string): string =>
  /\d/.test(char) ? `Digit${char}` : `Key${char.toUpperCase()}`;

describe("the layout list", () => {
  it("offers the nine layouts, us first", () => {
    assert.deepEqual(
      [...keyboardLayoutIds],
      ["us", "gb", "de", "fr", "es", "it", "pl", "se", "ch-de"],
    );
    assert.equal(defaultKeyboardLayoutId, "us");
  });

  it("validates ids without being fooled by object properties", () => {
    assert.equal(isKeyboardLayoutId("fr"), true);
    assert.equal(isKeyboardLayoutId("ch-de"), true);
    assert.equal(isKeyboardLayoutId("xx"), false);
    assert.equal(isKeyboardLayoutId("toString"), false);
    assert.equal(isKeyboardLayoutId(undefined), false);
  });

  it("uses only keys of the main block, with one or two strokes per character", () => {
    const codes = new Set([
      "Backquote",
      ...digits.map((digit) => `Digit${digit}`),
      "Minus",
      "Equal",
      ...lowercase.map((letter) => `Key${letter.toUpperCase()}`),
      "BracketLeft",
      "BracketRight",
      "Semicolon",
      "Quote",
      "Backslash",
      "IntlBackslash",
      "Comma",
      "Period",
      "Slash",
      "Space",
      "Enter",
      "Tab",
    ]);
    for (const id of keyboardLayoutIds) {
      const table = keyboardLayout(id);
      const sample = new Set<string>();
      for (const code of planText(" ", id).strokes) sample.add(code.code);
      for (const char of "abcdefghijklmnopqrstuvwxyz0123456789 \n\t!@#$%^&*()") {
        for (const stroke of table.strokesFor(char) ?? [])
          sample.add(stroke.code);
      }
      for (const code of sample) assert.ok(codes.has(code), `${id}: ${code}`);
    }
  });

  it("gives every layout Space, Enter and Tab on the keys with those names", () => {
    for (const id of keyboardLayoutIds) {
      assert.equal(typed(id, " "), "Space", id);
      assert.equal(typed(id, "\n"), "Enter", id);
      assert.equal(typed(id, "\t"), "Tab", id);
    }
  });
});

describe("unshifted letters and digits against the US base", () => {
  const same: KeyboardLayoutId[] = ["us", "gb", "es", "it", "pl", "se"];

  for (const id of same) {
    it(`${id} types them on the US keys`, () => {
      for (const char of [...lowercase, ...digits]) {
        assert.equal(typed(id, char), usCode(char), `${id}: ${char}`);
      }
    });
  }

  for (const id of ["de", "ch-de"] as const) {
    it(`${id} differs from the US keys by y and z, which swap`, () => {
      for (const char of [...lowercase, ...digits]) {
        const swapped = { y: "KeyZ", z: "KeyY" }[char];
        assert.equal(
          typed(id, char),
          swapped ?? usCode(char),
          `${id}: ${char}`,
        );
      }
    });
  }

  it("fr swaps a and q, z and w, moves m next to l and needs Shift for digits", () => {
    const moved: Record<string, string> = {
      a: "KeyQ",
      q: "KeyA",
      z: "KeyW",
      w: "KeyZ",
      m: "Semicolon",
    };
    for (const char of lowercase) {
      assert.equal(typed("fr", char), moved[char] ?? usCode(char), char);
    }
    for (const char of digits) {
      assert.equal(typed("fr", char), `${usCode(char)}+Shift`, char);
    }
  });

  it("shifts the letters on the same key as the unshifted ones", () => {
    for (const id of keyboardLayoutIds) {
      for (const char of lowercase) {
        assert.equal(
          typed(id, char.toUpperCase()),
          `${typed(id, char)}+Shift`,
          `${id}: ${char}`,
        );
      }
    }
  });
});

describe("Shift and AltGr symbols", () => {
  it("types the US symbols with Shift", () => {
    assert.equal(typed("us", "!"), "Digit1+Shift");
    assert.equal(typed("us", "@"), "Digit2+Shift");
    assert.equal(typed("us", "{"), "BracketLeft+Shift");
    assert.equal(typed("us", '"'), "Quote+Shift");
    assert.equal(typed("us", "|"), "Backslash+Shift");
    assert.equal(typed("us", "~"), "Backquote+Shift");
  });

  it("has no AltGr symbols on us", () => {
    assert.equal(typed("us", "€"), "");
    assert.equal(typed("us", "é"), "");
  });

  it("moves symbols on the other layouts", () => {
    assert.equal(typed("gb", '"'), "Digit2+Shift");
    assert.equal(typed("gb", "@"), "Quote+Shift");
    assert.equal(typed("gb", "£"), "Digit3+Shift");
    assert.equal(typed("gb", "#"), "Backslash");
    assert.equal(typed("de", '"'), "Digit2+Shift");
    assert.equal(typed("de", "-"), "Slash");
    assert.equal(typed("de", "ü"), "BracketLeft");
    assert.equal(typed("pl", "ł"), "KeyL+AltGr");
    assert.equal(typed("es", "ñ"), "Semicolon");
    assert.equal(typed("it", "è"), "BracketLeft");
    assert.equal(typed("se", "ö"), "Semicolon");
    assert.equal(typed("ch-de", "z"), "KeyY");
  });

  it("types AltGr symbols", () => {
    assert.equal(typed("de", "@"), "KeyQ+AltGr");
    assert.equal(typed("de", "€"), "KeyE+AltGr");
    assert.equal(typed("de", "{"), "Digit7+AltGr");
    assert.equal(typed("de", "\\"), "Minus+AltGr");
    assert.equal(typed("fr", "#"), "Digit3+AltGr");
    assert.equal(typed("fr", "@"), "Digit0+AltGr");
    assert.equal(typed("fr", "{"), "Digit4+AltGr");
    assert.equal(typed("es", "@"), "Digit2+AltGr");
    assert.equal(typed("it", "@"), "KeyQ+AltGr");
    assert.equal(typed("se", "€"), "Digit5+AltGr");
    assert.equal(typed("ch-de", "@"), "Digit2+AltGr");
  });

  it("types Shift and AltGr together where xkb has the fourth level", () => {
    assert.equal(typed("pl", "Ł"), "KeyL+Shift+AltGr");
    assert.equal(typed("de", "ẞ"), "KeyS+Shift+AltGr");
  });

  it("picks the key with the fewest modifiers when two produce a character", () => {
    // fr has `~` on Shift+² and on AltGr+2.
    assert.equal(typed("fr", "~"), "Backquote+Shift");
    assert.equal(typed("gb", "|"), "IntlBackslash+Shift");
    assert.equal(typed("gb", "\\"), "IntlBackslash");
  });
});

describe("dead keys", () => {
  it("types fr ê as dead circumflex then e", () => {
    assert.equal(typed("fr", "ê"), "BracketLeft KeyE");
    assert.equal(typed("fr", "Ê"), "BracketLeft KeyE+Shift");
    assert.equal(typed("fr", "î"), "BracketLeft KeyI");
  });

  it("types fr ë with the shifted dead key, which is the diaeresis", () => {
    assert.equal(typed("fr", "ë"), "BracketLeft+Shift KeyE");
  });

  it("types a character on its own key rather than through a dead key", () => {
    assert.equal(typed("fr", "é"), "Digit2");
    assert.equal(typed("fr", "ç"), "Digit9");
    assert.equal(typed("fr", "ù"), "Quote");
  });

  it("types a lone dead-key character with the dead key and Space", () => {
    assert.equal(typed("de", "^"), "Backquote Space");
    // Compose has acute + acute for ´ and acute + space for the apostrophe.
    assert.equal(typed("de", "´"), "Equal Equal");
    assert.equal(typed("ch-de", "~"), "Equal+AltGr Space");
  });

  it("types accented letters on layouts that have the dead key", () => {
    assert.equal(typed("de", "é"), "Equal KeyE");
    assert.equal(typed("de", "ê"), "Backquote KeyE");
    assert.equal(typed("es", "ñ"), "Semicolon");
    assert.equal(typed("es", "â"), "BracketLeft+Shift KeyA");
  });

  it("agrees with Unicode on what a dead key and a letter make", () => {
    let checked = 0;
    for (const id of keyboardLayoutIds) {
      const table = keyboardLayout(id);
      // What each single stroke types, to find the letter a sequence ends with.
      const byStroke = new Map<string, string>();
      const sequences: [string, string][] = [];
      for (const char of plain(id)) {
        const strokes = table.strokesFor(char) ?? [];
        if (strokes.length === 1) byStroke.set(spell(strokes), char);
        if (strokes.length === 2)
          sequences.push([char, spell(strokes.slice(1))]);
      }
      for (const [result, baseStroke] of sequences) {
        const base = byStroke.get(baseStroke);
        const decomposed = result.normalize("NFD");
        if (base === undefined || decomposed === result) continue;
        if (base === " ") continue;
        const [letter, ...rest] = [...decomposed];
        // Compose spells the pinyin tone marks on ü with a V: macron + V is ǖ.
        if (/[ǕǗǙǛǖǘǚǜ]/u.test(result) && /^[Vv]$/.test(base)) continue;
        // Ø has no decomposition, so the stroke dead key and Ó make Ǿ, not O + marks.
        if (/[ØøǾǿ]/u.test(result)) continue;
        assert.equal(letter, base.normalize("NFD")[0], `${id}: ${result}`);
        assert.ok(
          rest.some((mark) => /^\p{M}$/u.test(mark)),
          `${id}: ${result}`,
        );
        checked += 1;
      }
    }
    assert.ok(checked > 500, `only ${checked} sequences were checked`);
  });
});

/** Every character any layout table can type, found by asking for the Basic Latin to Latin Extended blocks. */
const plain = (id: KeyboardLayoutId): string[] => {
  const table = keyboardLayout(id);
  const chars: string[] = [];
  for (let code = 0x09; code <= 0x24f; code += 1) {
    const char = String.fromCodePoint(code);
    if (table.strokesFor(char)) chars.push(char);
  }
  for (let code = 0x1e00; code <= 0x1eff; code += 1) {
    const char = String.fromCodePoint(code);
    if (table.strokesFor(char)) chars.push(char);
  }
  return chars;
};

describe("planText", () => {
  it("returns the strokes in order", () => {
    const plan = planText("Hi!\n", "us");
    assert.deepEqual(
      plan.strokes.map(({ code, shift, altGr }) => ({ code, shift, altGr })),
      [
        { code: "KeyH", shift: true, altGr: false },
        { code: "KeyI", shift: false, altGr: false },
        { code: "Digit1", shift: true, altGr: false },
        { code: "Enter", shift: false, altGr: false },
      ],
    );
    assert.deepEqual(plan.unmapped, []);
  });

  it("plans the layout it is given, by id or by table", () => {
    assert.equal(spell(planText("z", "de").strokes), "KeyY");
    assert.equal(spell(planText("z", keyboardLayout("de")).strokes), "KeyY");
  });

  it("gives a dead-key character two strokes with the same offset", () => {
    const plan = planText("aêb", "fr");
    assert.deepEqual(
      plan.strokes.map(({ code, offset }) => `${code}@${offset}`),
      ["KeyQ@0", "BracketLeft@1", "KeyE@1", "KeyB@2"],
    );
  });

  it("returns the runs no key produces, merged and placed by offset", () => {
    const plan = planText("a日本b😀c", "us");
    assert.deepEqual(plan.unmapped, [
      { text: "日本", offset: 1 },
      { text: "😀", offset: 4 },
    ]);
    assert.deepEqual(
      plan.strokes.map(({ code, offset }) => `${code}@${offset}`),
      ["KeyA@0", "KeyB@3", "KeyC@6"],
    );
  });

  it("reports characters the layout lacks but another has", () => {
    assert.deepEqual(planText("ł", "us").unmapped, [{ text: "ł", offset: 0 }]);
    assert.deepEqual(planText("ł", "pl").unmapped, []);
    assert.deepEqual(planText("ą", "us").unmapped, [{ text: "ą", offset: 0 }]);
    assert.deepEqual(planText("ą", "pl").unmapped, []);
  });

  it("composes a letter and a combining mark into the one key", () => {
    const plan = planText("é", "fr");
    assert.equal(plan.text, "é");
    assert.equal(spell(plan.strokes), "Digit2");
  });

  it("turns line breaks into one Enter each", () => {
    for (const text of ["a\nb", "a\r\nb", "a\rb"]) {
      assert.equal(
        spell(planText(text, "us").strokes),
        "KeyA Enter KeyB",
        text,
      );
    }
  });

  it("leaves other control characters unmapped", () => {
    assert.deepEqual(planText("a\u0007b", "us").unmapped, [
      { text: "\u0007", offset: 1 },
    ]);
  });

  it("plans nothing for an empty text", () => {
    assert.deepEqual(planText("", "us"), {
      text: "",
      strokes: [],
      unmapped: [],
    });
  });

  it("types printable ASCII on every layout except where the layout has no key", () => {
    // Every layout in the list reaches all of printable ASCII.
    const ascii = Array.from({ length: 95 }, (_, i) =>
      String.fromCharCode(32 + i),
    ).join("");
    for (const id of keyboardLayoutIds) {
      assert.deepEqual(planText(ascii, id).unmapped, [], id);
    }
  });
});
