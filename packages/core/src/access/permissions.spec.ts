import { test } from "vitest";
import assert from "node:assert/strict";
import { permissionIds } from "./permissions";

test("names every permission once, as an area and an action", () => {
  assert.equal(new Set(permissionIds).size, permissionIds.length);
  for (const id of permissionIds) assert.match(id, /^[a-z-]+:[a-z-]+$/);
});
