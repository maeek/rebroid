import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import {
  recordViewerActivitySchema,
  runtimeFileNameField,
  runtimeFilePathField,
  scrcpySessionQuerySchema,
  sendViewerControlSchema,
  virtualDisplayQuerySchema,
} from "./android-runtime";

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

test("viewer requests name a known command, runtime and flag", () => {
  accepts(sendViewerControlSchema, [{ command: "home" }]);
  refuses(sendViewerControlSchema, [{ command: "reboot" }, {}]);

  const runtimeKey = "0a".repeat(32);
  accepts(recordViewerActivitySchema, [
    { ownerUserId: "user-1", runtimeKey },
    { ownerUserId: text(200), runtimeKey },
  ]);
  refuses(recordViewerActivitySchema, [
    { ownerUserId: "", runtimeKey },
    { ownerUserId: text(201), runtimeKey },
    { ownerUserId: "user-1", runtimeKey: runtimeKey.toUpperCase() },
    { ownerUserId: "user-1", runtimeKey: `${runtimeKey}a` },
    { ownerUserId: "user-1" },
  ]);

  accepts(virtualDisplayQuerySchema, [
    {},
    { control: "true", clipboard: "false", screenshot: "false" },
  ]);
  refuses(virtualDisplayQuerySchema, [{ control: "yes" }, { audio: "true" }]);
  assert.deepEqual(
    scrcpySessionQuerySchema.parse({ bitrate: "8000000", audio: "true" }),
    { bitrate: 8_000_000, audio: "true" },
  );
  refuses(scrcpySessionQuerySchema, [
    { bitrate: "fast" },
    { bitrate: "1.5" },
    { bitrate: "0" },
    { surface: "main" },
  ]);
});
