import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  keysymForCode,
  qemuKeycode,
  xtScancode,
  xtScancodes,
} from "./key-codes";

describe("key codes", () => {
  it("maps plain keys to their XT scancodes", () => {
    assert.equal(xtScancode("KeyA"), 0x1e);
    assert.equal(xtScancode("Escape"), 0x01);
    assert.equal(xtScancode("Enter"), 0x1c);
    assert.equal(xtScancode("F12"), 0x58);
    assert.equal(xtScancode("ShiftLeft"), 0x2a);
  });

  it("keeps the 0xE0 prefix in the scancode and folds it into bit 7 for QEMU", () => {
    assert.equal(xtScancode("ArrowUp"), 0xe048);
    assert.equal(qemuKeycode("ArrowUp"), 0xc8);
    assert.equal(qemuKeycode("ControlRight"), 0x9d);
    assert.equal(qemuKeycode("NumpadEnter"), 0x9c);
    assert.equal(qemuKeycode("KeyA"), 0x1e);
  });

  it("returns undefined for unknown codes, including inherited object keys", () => {
    assert.equal(xtScancode("NoSuchKey"), undefined);
    assert.equal(qemuKeycode("toString"), undefined);
    assert.equal(keysymForCode("constructor"), undefined);
  });

  it("gives keysyms for letters, digits, function and navigation keys", () => {
    assert.equal(keysymForCode("KeyZ"), 0x7a);
    assert.equal(keysymForCode("Digit5"), 0x35);
    assert.equal(keysymForCode("F1"), 0xffbe);
    assert.equal(keysymForCode("F12"), 0xffc9);
    assert.equal(keysymForCode("Enter"), 0xff0d);
    assert.equal(keysymForCode("Delete"), 0xffff);
    assert.equal(keysymForCode("Numpad0"), 0xffb0);
  });

  it("gives every known key a QEMU keycode that fits one byte", () => {
    for (const code of Object.keys(xtScancodes)) {
      const keycode = qemuKeycode(code);
      assert.ok(keycode !== undefined && keycode > 0 && keycode <= 0xff, code);
    }
  });
});
