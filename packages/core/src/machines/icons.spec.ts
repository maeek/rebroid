import assert from "node:assert/strict";
import { test } from "node:test";
import { isMachineIconKey, machineIconKeys } from "./icons";

test("accepts every listed key and nothing else", () => {
  for (const key of machineIconKeys) assert.equal(isMachineIconKey(key), true);
  assert.equal(isMachineIconKey("Linux"), false);
  assert.equal(isMachineIconKey(""), false);
  assert.equal(isMachineIconKey(null), false);
  assert.equal(isMachineIconKey(3), false);
});

test("lists each key once", () => {
  assert.equal(new Set(machineIconKeys).size, machineIconKeys.length);
});
