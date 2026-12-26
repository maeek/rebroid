import assert from "node:assert/strict";
import { test } from "node:test";
import { permissionIds } from "./permissions";

test("names every permission once, as an area and an action", () => {
  assert.equal(new Set(permissionIds).size, permissionIds.length);
  for (const id of permissionIds) assert.match(id, /^[a-z-]+:[a-z-]+$/);
});

test("has what an account may do with container workspaces", () => {
  assert.deepEqual(
    permissionIds.filter((id) => id.startsWith("container-workspaces:")),
    [
      "container-workspaces:view",
      "container-workspaces:create",
      "container-workspaces:operate",
      "container-workspaces:open",
      "container-workspaces:control",
      "container-workspaces:change-idle-limit",
    ],
  );
});
