import assert from "node:assert/strict";
import { test } from "node:test";
import { isMachineColorKey, machineColorKeys, machineColorOf } from "./colors";

test("accepts every listed key and nothing else", () => {
  for (const key of machineColorKeys)
    assert.equal(isMachineColorKey(key), true);
  assert.equal(isMachineColorKey("Red"), false);
  assert.equal(isMachineColorKey("#ff0000"), false);
  assert.equal(isMachineColorKey(""), false);
  assert.equal(isMachineColorKey(null), false);
  assert.equal(isMachineColorKey(3), false);
});

test("lists each key once", () => {
  assert.equal(new Set(machineColorKeys).size, machineColorKeys.length);
});

test("reads a stored key, and anything else as automatic", () => {
  assert.equal(machineColorOf("teal"), "teal");
  assert.equal(machineColorOf(null), null);
  assert.equal(machineColorOf(undefined), null);
  assert.equal(machineColorOf("dropped-later"), null);
});
