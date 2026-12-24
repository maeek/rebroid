import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  backupEstimateSchema,
  backupJobSchema,
  backupOptionsRequestSchema,
  createBackupJobSchema,
  requestRestoreSchema,
  restorePreflightSchema,
  restoreResultSchema,
  restoreStatusSchema,
  startRestorePreflightSchema,
} from "./backups";

const at = "2026-12-13T10:00:00.000Z";
const id = "6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10";
const fileName = "rebroid-backup-20261213T100000Z.zip";
const requestedBy = { userId: "admin", label: "Ada" };

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(schema.safeParse(value).success, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

const options = {
  includeDeviceData: false,
  skipUserFiles: true,
  profiles: "all",
  deviceIds: null,
  runningDevices: "skip",
  includeApks: true,
  includeExternalAdbKey: false,
};
const skippedDevices = [
  {
    applicationId: "device-b",
    name: "Warehouse QA",
    reason: "running",
    message: "The device was running.",
  },
];
const job = {
  id,
  status: "queued",
  phase: "awaiting_web_snapshot",
  bytesWritten: 0,
  estimatedBytes: null,
  fileName: null,
  error: null,
  options,
  skippedDevices,
  stoppedDeviceIds: ["device-a"],
  devicesNotRestarted: [
    { deviceId: "device-a", name: "Checkout", message: "Limit reached." },
  ],
  createdAt: at,
  startedAt: null,
  completedAt: null,
  ownerLabel: "Ada",
};
const warnings = {
  apiTokens: 2,
  imagesToRebuild: [
    { deviceId: "device-a", name: "Checkout", image: "redroid/redroid:14" },
  ],
  skippedDevices,
  reattachDevices: [{ deviceId: "phone", name: "Pixel" }],
  egressRoutes: [
    {
      deviceId: "device-a",
      name: "Checkout",
      gatewayName: "Sweden VPN",
      containerName: "gluetun",
    },
  ],
  agentHosts: [{ id: "workshop", name: "Workshop" }],
};
const report = {
  backup: {
    fileName,
    createdAt: at,
    rebroidVersion: "v0.8.0",
    options,
    passphraseProtected: true,
  },
  devices: [{ id: "device-a", name: "Checkout", dataIncluded: true }],
  externalDevices: [{ id: "phone", name: "Pixel" }],
  devicesOnlyHere: [{ id: "device-c", name: "Till", kind: "managed" }],
  runningDevices: [{ id: "device-c", name: "Till", status: "running" }],
  space: {
    stagingBytes: 10,
    backupsFreeBytes: null,
    restoredVolumeBytes: 20,
    currentDeviceDataBytes: null,
    volumesFreeBytes: null,
    apkBytes: 0,
    uploadsFreeBytes: null,
    preRestoreCopyBytes: null,
    fitsKeepingCurrentDeviceData: true,
    fitsDiscardingCurrentDeviceData: true,
  },
  warnings,
};
const result = {
  id,
  status: "succeeded",
  entryPoint: "cli",
  requestedBy: null,
  startedAt: at,
  completedAt: at,
  backup: { fileName, createdAt: at, rebroidVersion: "v0.8.0" },
  preRestoreFolder: null,
  preRestoreVolumes: [],
  deviceDataRollbackAvailable: false,
  warnings: { ...warnings, untrackedVolumes: ["rebroid-device-c"] },
};

test("every backup option can be left out", () => {
  assert.deepEqual(backupOptionsRequestSchema.parse({}), {});
  accepts(backupOptionsRequestSchema, [
    options,
    { deviceIds: [] },
    { deviceIds: Array(10_000).fill("a".repeat(200)) },
  ]);
});

test("backup options refuse unknown options and values, and null except for the devices", () => {
  refuses(backupOptionsRequestSchema, [
    { encryptEverything: true },
    { includeApks: "yes" },
    { includeApks: null },
    { profiles: "some" },
    { runningDevices: null },
    { deviceIds: [""] },
    { deviceIds: ["a".repeat(201)] },
    { deviceIds: Array(10_001).fill("device-a") },
  ]);
});

test("a backup names who asked for it and leaves a short passphrase to the service", () => {
  accepts(createBackupJobSchema, [
    { requestedBy },
    { requestedBy, options: {}, passphrase: "" },
    { requestedBy, passphrase: "eleven char" },
    { requestedBy, passphrase: "a".repeat(1_024) },
    { requestedBy: { userId: "a".repeat(200), label: "a".repeat(320) } },
  ]);
  refuses(createBackupJobSchema, [
    {},
    { requestedBy: null },
    { requestedBy: { userId: "admin" } },
    { requestedBy: { userId: "", label: "Ada" } },
    { requestedBy: { userId: "a".repeat(201), label: "Ada" } },
    { requestedBy: { userId: "admin", label: "a".repeat(321) } },
    { requestedBy: { ...requestedBy, role: "owner" } },
    { requestedBy, options: null },
    { requestedBy, passphrase: null },
    { requestedBy, passphrase: "a".repeat(1_025) },
  ]);
});

test("a refused passphrase is not repeated", () => {
  const passphrase = "correct horse battery staple ".repeat(40);
  for (const schema of [createBackupJobSchema, startRestorePreflightSchema]) {
    const { error } = schema.safeParse({ fileName, requestedBy, passphrase });
    assert.ok(error);
    assert.ok(!JSON.stringify(error.issues).includes("correct horse"));
    assert.ok(!error.message.includes("correct horse"));
  }
});

test("a restore check may come without a passphrase and without a requester", () => {
  accepts(startRestorePreflightSchema, [
    { fileName },
    { fileName, passphrase: "short", requestedBy: null },
    { fileName: "a".repeat(200), requestedBy },
  ]);
  refuses(startRestorePreflightSchema, [
    {},
    { fileName: "" },
    { fileName: "a".repeat(201) },
    { fileName, passphrase: null },
    { fileName, requestedBy: {} },
  ]);
});

test("a restore names a check by its UUID and starts on the console or the setup screen", () => {
  const restore = {
    preflightId: id,
    keepCurrentDeviceData: true,
    entryPoint: "console",
  };
  accepts(requestRestoreSchema, [
    restore,
    { ...restore, entryPoint: "setup", requestedBy },
    { ...restore, requestedBy: null },
  ]);
  refuses(requestRestoreSchema, [
    { ...restore, preflightId: "check-1" },
    { ...restore, preflightId: undefined },
    { ...restore, keepCurrentDeviceData: undefined },
    { ...restore, entryPoint: "cli" },
    { ...restore, force: true },
  ]);
});

test("the answers keep every field they are built with", () => {
  assert.deepEqual(backupJobSchema.parse(job), job);

  const estimate = {
    estimatedBytes: 100,
    freeBytes: null,
    fits: true,
    devices: [
      {
        id: "device-a",
        name: "Checkout",
        status: "stopped",
        included: true,
        sizeBytes: null,
        measuredAt: null,
      },
    ],
  };
  assert.deepEqual(backupEstimateSchema.parse(estimate), estimate);

  const passed = { id, status: "passed", fileName, report, expiresAt: at };
  assert.deepEqual(restorePreflightSchema.parse(passed), passed);

  const blocked = {
    state: "idle",
    blockedBy: {
      deviceId: null,
      name: null,
      message: "Running work could not be drained.",
      devicesNotRestarted: job.devicesNotRestarted,
    },
  };
  assert.deepEqual(restoreStatusSchema.parse(blocked), blocked);

  assert.deepEqual(restoreResultSchema.parse(result), result);
  const failed = {
    ...result,
    status: "rolled_back",
    requestedBy,
    error: "The volume could not be written.",
    dismissedAt: at,
  };
  assert.deepEqual(restoreResultSchema.parse(failed), failed);
});

test("a running check reports its progress and a failed one its error", () => {
  const running = {
    id,
    status: "running",
    fileName,
    progress: { phase: "starting", bytesVerified: 0, totalBytes: null },
  };
  assert.deepEqual(restorePreflightSchema.parse(running), running);
  // The last code is one that a newer orchestrator could send.
  for (const code of ["keyring_mismatch", "backup_newer", "volume_locked"]) {
    const failed = {
      id,
      status: "failed",
      fileName,
      error: { code, message: "Refused.", details: { requiredVersion: "v1" } },
    };
    assert.deepEqual(restorePreflightSchema.parse(failed), failed);
  }
});

test("a result stored by an older version has no gateway routes and no agent hosts", () => {
  const {
    egressRoutes: _routes,
    agentHosts: _hosts,
    ...older
  } = result.warnings;
  accepts(restoreResultSchema, [{ ...result, warnings: older }]);
});

test("nested answers are checked", () => {
  refuses(backupJobSchema, [
    { ...job, phase: "polishing" },
    { ...job, options: {} },
    { ...job, devicesNotRestarted: [{ deviceId: "device-a" }] },
  ]);
  const passed = { id, status: "passed", fileName, expiresAt: at };
  refuses(restorePreflightSchema, [
    { ...passed, report: { ...report, warnings: undefined } },
    { ...passed, report: { ...report, devices: [{ id: "device-a" }] } },
  ]);
  refuses(restoreResultSchema, [{ ...result, warnings }]);
});
