import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import { runtimeFileNameField, runtimeFilePathField } from "./android-runtime";

const text = (length: number) => "x".repeat(length);

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.deepEqual(schema.parse(value), value, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

test("a path is the data volume or inside it", () => {
  accepts(runtimeFilePathField, [
    "/data",
    "/data/",
    "/data/media/0/Zdjęcia z wakacji/photo 1.png",
    "/data/line\nbreak",
    `/data/${text(4_090)}`,
  ]);
  refuses(runtimeFilePathField, [
    "",
    "data",
    "/",
    "/database",
    "/sdcard/Download",
    " /data",
    "/data/a\0b",
    "/data\0",
    `/data/${text(4_091)}`,
    undefined,
  ]);
});

test("a name is one entry of a directory", () => {
  accepts(runtimeFileNameField, [
    "a",
    ".nomedia",
    "...",
    "..report",
    "raport końcowy.pdf",
    text(255),
  ]);
  refuses(runtimeFileNameField, [
    "",
    ".",
    "..",
    "a/b",
    "/",
    "a\0",
    text(256),
    1,
  ]);
});
