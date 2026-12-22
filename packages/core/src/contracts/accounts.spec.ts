import assert from "node:assert/strict";
import { test } from "node:test";
import { accountIdSchema, accountIdsSchema } from "./accounts";

test("an account's id has up to 200 characters and no spaces around it", () => {
  for (const id of ["a", "a b", "x".repeat(200)])
    assert.ok(accountIdSchema.safeParse(id).success, id);
  for (const id of ["", " ", " a", "a ", "a\n", "x".repeat(201), null])
    assert.ok(!accountIdSchema.safeParse(id).success, String(id));
});

test("a request names 1 to 256 accounts", () => {
  const accepts = (count: number) =>
    accountIdsSchema.safeParse(Array(count).fill("alice")).success;
  assert.deepEqual([0, 1, 256, 257].map(accepts), [false, true, true, false]);
});
