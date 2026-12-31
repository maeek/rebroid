import { test } from "vitest";
import assert from "node:assert/strict";
import {
  machineFileQuerySchema,
  machineFolderQuerySchema,
} from "./machine-files";

test("a path stays below the folder that a machine shares", () => {
  for (const path of ["a", "a/b c/d.txt", "..a", "a..", "ż/%2e%2e"])
    assert.equal(
      machineFileQuerySchema.safeParse({ path }).success,
      true,
      path,
    );
  for (const path of [
    "..",
    "a/../b",
    "./a",
    "/a",
    "a/",
    "a//b",
    "a\nb",
    "a".repeat(4_097),
  ])
    assert.equal(
      machineFileQuerySchema.safeParse({ path }).success,
      false,
      path,
    );
  assert.equal(machineFolderQuerySchema.safeParse({ path: "" }).success, true);
  assert.equal(machineFileQuerySchema.safeParse({ path: "" }).success, false);
});
