import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  apkChoicesQuerySchema,
  apkLibraryEntrySchema,
  apkLibraryMutationResultSchema,
  apkLibraryMutationSchema,
  apkLookupQuerySchema,
  apkOwnerQuerySchema,
  uploadedApkChoiceSchema,
  uploadedApkSchema,
} from "./apks";

const at = "2026-12-01T10:00:00.000Z";
const sha256 = "ab".repeat(32);

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(schema.safeParse(value).success, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

const choice = {
  id: "6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10",
  displayName: null,
  originalName: "calendar.apk",
  packageName: null,
  sha256,
  sizeBytes: 74_311_257,
  isShared: false,
};
const upload = {
  ...choice,
  ownerUserId: null,
  extractedIconDataUrl: null,
  googlePlayServices: {
    verdict: "required",
    evidence: ["manifest_gms_version"],
    analysisVersion: 1,
  },
  createdAt: at,
  updatedAt: at,
};
const entry = {
  ...choice,
  id: `sha256:${sha256}`,
  ownerUserIds: ["admin"],
  uploads: 1,
  apps: [{ id: "app", name: "Warehouse QA" }],
  googlePlayServices: "not_detected",
  inspectionEvidence: [],
  rules: [{ scope: "package", value: "com.example.app", reason: "Outdated" }],
};
const mutation = { action: "delete", ids: [entry.id] };

test("a library change names 1 to 100 entries by ids of 1 to 300 characters", () => {
  const withIds = (count: number, length = 5) => ({
    ...mutation,
    ids: Array(count).fill("a".repeat(length)),
  });
  accepts(apkLibraryMutationSchema, [
    withIds(1),
    withIds(100),
    withIds(1, 1),
    withIds(1, 300),
    { ...mutation, ids: ["package:com.example.app"] },
  ]);
  refuses(apkLibraryMutationSchema, [
    withIds(0),
    withIds(101),
    withIds(1, 0),
    withIds(1, 301),
    { action: "delete" },
  ]);
});

test("a library change trims its reason and limits it to 500 characters", () => {
  const block = { action: "block", ids: [entry.id], scope: "sha256" };
  assert.deepEqual(
    apkLibraryMutationSchema.parse({ ...block, reason: "  Outdated " }),
    { ...block, reason: "Outdated" },
  );
  accepts(apkLibraryMutationSchema, [
    { ...block, reason: ` ${"a".repeat(500)} ` },
  ]);
  refuses(apkLibraryMutationSchema, [{ ...block, reason: "a".repeat(501) }]);
});

test("a library change refuses null, unknown values and unknown fields", () => {
  refuses(apkLibraryMutationSchema, [
    { ...mutation, action: "publish" },
    { ...mutation, scope: "owner" },
    { ...mutation, scope: null },
    { ...mutation, reason: null },
    { ...mutation, force: true },
  ]);
});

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

test("the answers keep every field they are built with", () => {
  assert.deepEqual(uploadedApkSchema.parse(upload), upload);
  assert.deepEqual(uploadedApkChoiceSchema.parse(choice), choice);
  assert.deepEqual(apkLibraryEntrySchema.parse(entry), entry);
  const result = {
    changed: [entry.id],
    skipped: [{ id: "package:gone", reason: "File already removed." }],
    bytesFreed: 120,
  };
  assert.deepEqual(apkLibraryMutationResultSchema.parse(result), result);
});

test("a block rule without a file is a library entry", () => {
  accepts(apkLibraryEntrySchema, [
    {
      ...entry,
      id: "package:com.example.app",
      sha256: null,
      sizeBytes: null,
      ownerUserIds: [],
      uploads: 0,
      apps: [],
      googlePlayServices: null,
    },
  ]);
});

test("nested answers are checked", () => {
  refuses(uploadedApkSchema, [
    { ...upload, googlePlayServices: { verdict: "required" } },
    { ...upload, createdAt: new Date(at) },
  ]);
  refuses(apkLibraryEntrySchema, [
    { ...entry, apps: [{ id: "app" }] },
    { ...entry, rules: [{ scope: "package", value: "com.example.app" }] },
  ]);
  refuses(apkLibraryMutationResultSchema, [
    { changed: [], skipped: [{ id: "package:gone" }], bytesFreed: 0 },
  ]);
});
