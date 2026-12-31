import { test } from "vitest";
import assert from "node:assert/strict";
import { machineColorOf, nextHostColor } from "./colors";

test("reads a stored key, and anything else as automatic", () => {
  assert.equal(machineColorOf("teal"), "teal");
  assert.equal(machineColorOf(null), null);
  assert.equal(machineColorOf(undefined), null);
  assert.equal(machineColorOf("dropped-later"), null);
});

test("gives out a colour that a removed host left free", () => {
  assert.equal(nextHostColor(["blue", "violet"]), "orange");
});
