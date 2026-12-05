import assert from "node:assert/strict";
import test from "node:test";
import { ScrcpyControlCodec } from "./scrcpy-control-codec";

test("keyboard input sends the resolved character as text and leaves clipboard transfer explicit", () => {
  const codec = new ScrcpyControlCodec();
  for (const [key, code, altKey] of [
    ["~", "Backquote", false],
    ["!", "Digit1", false],
    ["z", "KeyY", false],
    ...Array.from(
      "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ🙂",
      (key) => [key, "KeyA", true] as const,
    ),
  ] as const) {
    const event = { eventType: "keydown", key, code, altKey } as const;
    const [payload] = codec.keyboardEventPayloads(event)!;
    assert.equal(payload[0], 1);
    assert.equal(payload.readUInt32BE(1), Buffer.byteLength(key));
    assert.equal(payload.subarray(5).toString(), key);
    assert.equal(
      codec.keyboardEventPayloads({ ...event, eventType: "keyup" }),
      null,
    );
  }
  const shortcut = codec.keyboardEventPayloads({
    eventType: "keydown",
    key: "a",
    code: "KeyA",
    metaKey: true,
  })!;
  assert.equal(shortcut[0].readInt32BE(10), 0x1000);
  assert.equal(codec.clipboardPayload("editor text")[9], 0);
  assert.equal(codec.clipboardPayload("explicit paste", true)[9], 1);
});
