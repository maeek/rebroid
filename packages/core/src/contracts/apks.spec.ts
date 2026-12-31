import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import {
  apkChoicesQuerySchema,
  apkLookupQuerySchema,
  apkOwnerQuerySchema,
} from "./apks";

const sha256 = "ab".repeat(32);

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(schema.safeParse(value).success, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

test("an owner is named only by text that is not blank", () => {
  accepts(apkOwnerQuerySchema, [{}, { ownerUserId: "admin" }]);
  accepts(apkChoicesQuerySchema, [{ ownerUserId: "admin" }]);
  refuses(apkChoicesQuerySchema, [{}]);
  for (const schema of [apkOwnerQuerySchema, apkChoicesQuerySchema])
    refuses(schema, [
      { ownerUserId: "" },
      { ownerUserId: " " },
      { ownerUserId: ["admin", "other"] },
      { ownerUserId: "admin", isShared: "true" },
    ]);
});

test("a lookup takes a hash of 64 hexadecimal digits", () => {
  accepts(apkLookupQuerySchema, [
    { sha256 },
    { sha256: sha256.toUpperCase(), ownerUserId: "admin" },
  ]);
  refuses(apkLookupQuerySchema, [
    {},
    { sha256: "" },
    { sha256: sha256.slice(1) },
    { sha256: `${sha256}a` },
    { sha256: ` ${sha256}` },
    { sha256: "g".repeat(64) },
    { sha256, ownerUserId: "" },
  ]);
});
