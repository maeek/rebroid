import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  androidDeviceCommandResultSchema,
  androidDeviceGalleryRowSchema,
  androidDeviceSchema,
  cloneAndroidDeviceSchema,
  createAndroidDeviceSchema,
  createManagedAndroidDeviceSchema,
  listAndroidDeviceNavigationSchema,
  listAndroidDevicesQuerySchema,
  listAndroidDeviceSummariesQuerySchema,
  removeAndroidDeviceQuerySchema,
  startAndroidDeviceSchema,
  switchAndroidDeviceProfileSchema,
  updateAndroidDeviceApkSchema,
  updateAndroidDeviceEgressRouteSchema,
  updateAndroidDeviceNetworkPolicySchema,
  updateAndroidDeviceSchema,
} from "./android-devices";

const id = "6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11";
const at = "2026-12-01T10:00:00.000Z";
const text = (length: number) => "x".repeat(length);

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.deepEqual(schema.parse(value), value, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

const configuration = {
  containerImage: "redroid/redroid:14.0.0-latest",
  inactivityTimeoutSeconds: 900,
  memoryLimitMb: 2_048,
  cpuLimitCpus: 1.5,
  containerArgs: "sleep infinity",
};

/** Each field with the values just outside its limits. */
const outsideLimits = {
  name: ["x", text(121)],
  containerImage: ["", text(513)],
  inactivityTimeoutSeconds: [-2, 86_401, 1.5, "900"],
  memoryLimitMb: [127, 262_145, 512.5, "2048"],
  cpuLimitCpus: [0.05, 128.1, "2"],
  containerArgs: [text(2_049)],
};
const eachOutside = (base: object) =>
  Object.entries(outsideLimits).flatMap(([field, values]) =>
    values.map((value) => ({ ...base, [field]: value })),
  );

test("a new device needs a name and keeps its limits", () => {
  accepts(createAndroidDeviceSchema, [
    { name: "ab" },
    { name: text(120), ownerUserId: "user-1", ...configuration },
    { name: "Pixel", inactivityTimeoutSeconds: -1 },
    { name: "Pixel", uploadedApkId: id },
    { name: "Pixel", egressGatewayId: null },
    { name: "Pixel", egressGatewayId: "gateway-nl_1" },
    {
      name: "Pixel",
      networkPolicyEnabled: true,
      networkPolicyAllowInternet: false,
      networkPolicyAllowCidrs: ["10.20.0.0/16"],
    },
  ]);
  refuses(createAndroidDeviceSchema, [
    {},
    ...eachOutside({ name: "Pixel" }),
    ...Object.keys({ ...configuration, ownerUserId: 1, uploadedApkId: 1 }).map(
      (field) => ({ name: "Pixel", [field]: null }),
    ),
    { name: "Pixel", uploadedApkId: "apk-1" },
    { name: "Pixel", egressGatewayId: "gateway.nl" },
    { name: "Pixel", networkPolicyAllowCidrs: "10.20.0.0/16" },
    { name: "Pixel", kind: "managed" },
  ]);
});

test("the route that creates a device also needs its kind", () => {
  accepts(createManagedAndroidDeviceSchema, [
    { name: "Pixel", kind: "managed" },
  ]);
  refuses(createManagedAndroidDeviceSchema, [
    { name: "Pixel" },
    { name: "Pixel", kind: "external" },
  ]);
});

test("an update clears only the limits and the arguments with null", () => {
  accepts(updateAndroidDeviceSchema, [
    {},
    { name: "Pixel", ...configuration },
    { memoryLimitMb: null, cpuLimitCpus: null, containerArgs: null },
  ]);
  refuses(updateAndroidDeviceSchema, [
    ...eachOutside({}),
    { name: null },
    { containerImage: null },
    { inactivityTimeoutSeconds: null },
    { ownerUserId: "user-1" },
  ]);
});

test("a clone takes an owner and a name", () => {
  accepts(cloneAndroidDeviceSchema, [
    {},
    { ownerUserId: "user-1", name: text(120) },
  ]);
  refuses(cloneAndroidDeviceSchema, [
    { name: "x" },
    { name: text(121) },
    { name: null },
    { containerImage: "image" },
  ]);
});

test("a start and a profile switch take the same profile choice", () => {
  for (const schema of [
    startAndroidDeviceSchema,
    switchAndroidDeviceProfileSchema,
  ]) {
    accepts(schema, [
      {},
      { profileMode: "persistent", profileName: text(64) },
      { profileMode: "temporary" },
    ]);
    refuses(schema, [
      { profileMode: "shared" },
      { profileMode: null },
      { profileName: "" },
      { profileName: text(65) },
    ]);
  }
});

test("an APK change names an uploaded APK", () => {
  accepts(updateAndroidDeviceApkSchema, [{ uploadedApkId: id }]);
  refuses(updateAndroidDeviceApkSchema, [
    {},
    { uploadedApkId: "apk-1" },
    { uploadedApkId: null },
  ]);
});

test("an egress route names a gateway or null", () => {
  accepts(updateAndroidDeviceEgressRouteSchema, [
    { gatewayId: "gateway-nl" },
    { gatewayId: null },
  ]);
  refuses(updateAndroidDeviceEgressRouteSchema, [
    {},
    { gatewayId: "" },
    { gatewayId: "gateway nl" },
    { gatewayId: "gateway.nl" },
    { gatewayId: text(65) },
  ]);
});

test("a network policy change takes any of its three fields", () => {
  accepts(updateAndroidDeviceNetworkPolicySchema, [
    {},
    { networkPolicyEnabled: false },
    { networkPolicyAllowInternet: true, networkPolicyAllowCidrs: [] },
  ]);
  refuses(updateAndroidDeviceNetworkPolicySchema, [
    { networkPolicyEnabled: null },
    { networkPolicyAllowCidrs: ["not an address"] },
    { blockHost: false },
  ]);
});

test("a removal keeps the data for any value but true", () => {
  for (const [query, removeData] of [
    [{}, true],
    [{ removeData: "true" }, true],
    [{ removeData: true }, true],
    [{ removeData: "false" }, false],
    [{ removeData: false }, false],
    [{ removeData: "" }, false],
    [{ removeData: "TRUE" }, false],
    [{ removeData: ["true", "true"] }, false],
  ] as const)
    assert.deepEqual(
      removeAndroidDeviceQuerySchema.parse(query),
      { removeData },
      JSON.stringify(query),
    );
  refuses(removeAndroidDeviceQuerySchema, [{ remove: "true" }]);
});

test("the navigation request limits its lists", () => {
  const ids = (count: number) => Array<string>(count).fill(id);
  const query = { applicationIds: [], includeRunning: true };
  accepts(listAndroidDeviceNavigationSchema, [
    query,
    {
      applicationIds: ids(5),
      includeRunning: false,
      excludeIds: ids(512),
      runningLimit: 5,
      locale: "pt-BR",
      ownerUserId: "user-1",
    },
  ]);
  refuses(listAndroidDeviceNavigationSchema, [
    {},
    { applicationIds: [] },
    { ...query, applicationIds: ids(6) },
    { ...query, applicationIds: ["device-1"] },
    { ...query, includeRunning: "true" },
    { ...query, excludeIds: ids(513) },
    { ...query, runningLimit: 0 },
    { ...query, runningLimit: 6 },
    { ...query, locale: "en_US" },
    { ...query, locale: null },
  ]);
});

test("the list queries take one id or several", () => {
  assert.deepEqual(
    listAndroidDeviceSummariesQuerySchema.parse({ applicationIds: "one" }),
    { applicationIds: ["one"] },
  );
  accepts(listAndroidDeviceSummariesQuerySchema, [
    {},
    {
      applicationIds: ["1", "2", "3", "4", text(128)],
      includeRunning: "true",
      ownerUserId: "user-1",
    },
  ]);
  refuses(listAndroidDeviceSummariesQuerySchema, [
    { applicationIds: "" },
    { applicationIds: [] },
    { applicationIds: ["1", "2", "3", "4", "5", "6"] },
    { applicationIds: text(129) },
    { includeRunning: "false" },
    { owner: "user-1" },
  ]);
  accepts(listAndroidDevicesQuerySchema, [{}, { ownerUserId: "user-1" }]);
  refuses(listAndroidDevicesQuerySchema, [{ includeRunning: "true" }]);
});

const device = {
  kind: "managed",
  operations: ["configure", "start"],
  id,
  name: "Pixel",
  ownerUserId: null,
  status: {
    currentStatus: "error",
    lifecycleStage: "image_pulling",
    message: "Start failed.",
    detail: {
      code: "stopped_recreate_required",
      title: "Stopped",
      description: null,
      tone: "warning",
    },
    progress: {
      status: "Downloading",
      current: "120.5 MB",
      total: "512 MB",
      layerId: null,
      percent: 23.5,
    },
    recreateRequired: false,
    lastScrcpyActivityAt: null,
    lastStartedAt: at,
    lastStoppedAt: null,
    provisioningStartedAt: at,
    provisioningCompletedAt: null,
  },
  errors: {
    failure: {
      code: "container_exited",
      operation: "start",
      stage: "container_starting",
      retryable: true,
      technical: null,
      exitCode: 137,
      occurredAt: at,
      cause: {
        code: "unknown",
        operation: "stop",
        technical: "exit",
        occurredAt: at,
      },
    },
  },
  runtime: {
    image: "redroid/redroid:14.0.0-latest",
    kind: "redroid",
    containerName: "rebroid-pixel",
    containerId: null,
    appliedRendering: { mode: "software", renderDevice: null },
    containerArgs: null,
    adbPort: 5555,
    scrcpyTransport: "webrtc",
    inactivityTimeoutSeconds: -1,
    resources: { memoryLimitMb: null, cpuLimitCpus: 1.5 },
  },
  storage: {
    volumeName: "rebroid-pixel-default",
    profileMode: "persistent",
    profileName: "default",
    savedProfiles: [{ mode: "persistent", name: "default" }],
  },
  network: {
    networkName: "rebroid-pixel",
    policy: {
      enabled: true,
      allowCidrs: ["10.20.0.0/16"],
      allowInternet: false,
      result: { status: "applied", code: "applied", message: "", hint: null },
      appliedAt: at,
    },
  },
  apk: {
    filePath: null,
    originalName: null,
    packageName: null,
    uploadedApkId: null,
  },
  egressRoute: { gatewayId: "nl", gatewayName: "NL", state: "connected" },
  createdAt: at,
  updatedAt: at,
  detailRevision: "1",
};

test("a device keeps its whole nested answer, also with a value added later", () => {
  accepts(androidDeviceSchema, [
    device,
    { ...device, errors: { failure: null }, egressRoute: null },
    { ...device, operations: ["configure", "record"] },
    { ...device, status: { ...device.status, lifecycleStage: "thawing" } },
  ]);
  const { kind: _, ...withoutKind } = device.runtime;
  refuses(androidDeviceSchema, [
    { ...device, runtime: withoutKind },
    { ...device, runtime: {} },
    { ...device, storage: { ...device.storage, savedProfiles: [{}] } },
    { ...device, status: { ...device.status, detail: {} } },
    { ...device, network: { ...device.network, policy: {} } },
    { ...device, kind: "external" },
  ]);
});

test("a gallery row takes a device that has no screen size or APK", () => {
  const { kind, operations, name, ownerUserId } = device;
  const row = {
    kind,
    operations,
    id,
    name,
    ownerUserId,
    status: "running",
    lifecycleStage: "ready",
    displaySize: null,
    containerImage: device.runtime.image,
    apkPackageName: null,
    apkLabel: null,
    updatedAt: at,
    egressRoute: null,
  };
  accepts(androidDeviceGalleryRowSchema, [
    row,
    { ...row, displaySize: { width: 1080, height: 2340 } },
  ]);
  refuses(androidDeviceGalleryRowSchema, [
    { ...row, displaySize: { width: 1080 } },
    { ...row, containerImage: null },
  ]);
});

test("a command result names the state the device is in", () => {
  const result = {
    id,
    name: "Pixel",
    status: "stopped",
    lifecycleStage: "stopped",
    message: null,
    networkPolicy: {
      enabled: true,
      allowCidrs: [],
      allowInternet: false,
      status: null,
      message: null,
      appliedAt: null,
    },
    profile: { mode: "temporary", name: null },
    apk: { uploadedApkId: id, packageName: null, originalName: "app.apk" },
  };
  accepts(androidDeviceCommandResultSchema, [result]);
  refuses(androidDeviceCommandResultSchema, [
    { ...result, profile: {} },
    { ...result, status: undefined },
  ]);
});
