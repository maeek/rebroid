import { test } from "vitest";
import assert from "node:assert/strict";
import { accountIdSchema } from "./accounts";

test("an account's id has up to 200 characters and no spaces around it", () => {
  for (const id of ["a", "a b", "x".repeat(200)])
    assert.ok(accountIdSchema.safeParse(id).success, id);
  for (const id of ["", " ", " a", "a ", "a\n", "x".repeat(201), null])
    assert.ok(!accountIdSchema.safeParse(id).success, String(id));
});
