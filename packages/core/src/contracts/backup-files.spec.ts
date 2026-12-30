import assert from "node:assert/strict";
import { test } from "node:test";
import {
  backupFileSchema,
  isBackupFileName,
  isTooShortBackupPassphrase,
} from "./backup-files";

const options = {
  includeDeviceData: true,
  skipUserFiles: true,
  profiles: "active",
  deviceIds: ["device-a"],
  runningDevices: "stop",
  includeApks: true,
  includeExternalAdbKey: false,
};
const file = {
  fileName: "rebroid-backup-20261213T100000Z.zip",
  sizeBytes: 4_096,
  modifiedAt: "2026-12-13T10:05:00.000Z",
  newerVersion: null,
  manifest: {
    rebroidVersion: "v0.8.0",
    createdAt: "2026-12-13T10:00:00.000Z",
    options,
    deviceCount: 1,
    volumeCount: 2,
    apkCount: 0,
    buildFileCount: 0,
    definitionCount: 2,
    definitionGapCount: 1,
    skippedDevices: [
      {
        applicationId: "device-b",
        name: "Warehouse QA",
        reason: "volume_missing",
        message: "The data volume is missing.",
      },
    ],
    passphraseProtected: true,
    encrypted: true,
  },
};

test("a backup is named after its UTC time, with a number when that was taken", () => {
  for (const name of [
    "rebroid-backup-20261213T040506Z.zip",
    "rebroid-backup-20261213T040506Z-2.zip",
    "rebroid-backup-20261213T040506Z-12.zip",
  ])
    assert.ok(isBackupFileName(name), name);
  for (const name of [
    "",
    "backup.zip",
    "rebroid-backup-2026-12-13.zip",
    "rebroid-backup-20261213T040506.zip",
    "rebroid-backup-20261213T040506Z",
    "rebroid-backup-20261213T040506Z-.zip",
    "rebroid-backup-20261213T040506Z.zip.partial",
    "rebroid-backup-20261213T040506Z.zip\n",
    "../rebroid-backup-20261213T040506Z.zip",
    "/rebroid-backup-20261213T040506Z.zip",
  ])
    assert.ok(!isBackupFileName(name), JSON.stringify(name));
});

test("a passphrase has at least 12 characters, or there is none", () => {
  for (const passphrase of ["", "twelve chars", "🔑".repeat(12)])
    assert.ok(!isTooShortBackupPassphrase(passphrase), passphrase);
  for (const passphrase of ["a", "eleven char", "🔑".repeat(11)])
    assert.ok(isTooShortBackupPassphrase(passphrase), passphrase);
});

test("a file keeps every field it is answered with", () => {
  assert.deepEqual(backupFileSchema.parse(file), file);
  const unreadable = { ...file, manifest: null };
  assert.deepEqual(backupFileSchema.parse(unreadable), unreadable);
});

test("a file with another name or half a manifest is refused", () => {
  for (const value of [
    { ...file, fileName: "../web.sqlite" },
    { ...file, manifest: undefined },
    { ...file, manifest: { ...file.manifest, skippedDevices: undefined } },
    {
      ...file,
      manifest: {
        ...file.manifest,
        options: { ...options, includeApks: undefined },
      },
    },
  ])
    assert.ok(!backupFileSchema.safeParse(value).success);
});
