import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  dockerContainerDetailsSchema,
  dockerContainerLogSchema,
  dockerContainerSchema,
  dockerContainerSummarySchema,
  dockerHostSchema,
  dockerImageDetailsSchema,
  dockerInventoryImageSchema,
  dockerNetworkSchema,
  dockerVolumeSchema,
  measureVolumeSizesSchema,
  renameDockerContainerSchema,
} from "./docker";

const at = "2026-12-01T10:00:00.000Z";

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.deepEqual(schema.parse(value), value, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

const header = {
  id: "a1b2c3d4e5f6a7b8",
  shortId: "a1b2c3d4e5f6",
  names: ["rebroid-app-pixel-9"],
  state: "running",
  managed: true,
  orphaned: false,
  applicationId: "6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10",
  component: "android-app",
  labels: { "com.rebroid.managed": "true" },
};
const port = { privatePort: 5555, publicPort: null, type: "tcp", ip: null };
const container = {
  ...header,
  image: "redroid/redroid:14.0.0-latest",
  imageId: "sha256:abc",
  command: "/init qemu=1",
  createdAt: at,
  status: "Up 5 minutes",
  ports: [port, { ...port, publicPort: 8080, ip: "127.0.0.1" }],
  networks: ["rebroid-app-pixel-9"],
};
const image = {
  id: "sha256:abc",
  shortId: "abc",
  repoTags: ["redroid/redroid:14.0.0-latest"],
  repoDigests: [],
  sizeBytes: 1_024,
  sharedSizeBytes: -1,
  virtualSizeBytes: 1_024,
  createdAt: at,
  labels: {},
  managed: false,
  containers: -1,
  runtimeMetadata: {
    runtimeKind: "redroid",
    androidVersion: "14",
    architecture: null,
    gmsMode: "none",
    signatureSpoofing: "external_required",
  },
  runtimeMetadataSource: "name",
};
const network = {
  id: "f0e1d2c3b4a59687",
  shortId: "f0e1d2c3b4a5",
  name: "bridge",
  driver: "bridge",
  scope: "local",
  createdAt: null,
  internal: false,
  attachable: false,
  ingress: false,
  labels: {},
  managed: false,
  containers: [],
  subnets: ["172.17.0.0/16"],
  gateways: [],
};
const volume = {
  name: "data",
  driver: "local",
  scope: "local",
  createdAt: null,
  labels: {},
  managed: false,
  applicationId: null,
  profile: null,
  orphaned: false,
  containers: [{ id: container.id, name: "database" }],
  size: {
    volumeName: "data",
    bytes: null,
    measuredAt: null,
    state: "failed",
    failure: { reason: "The helper ended.", failedAt: at },
  },
};

test("a host is in one of four states, with all of its engine or none", () => {
  const local = {
    id: "local",
    name: "This host",
    isLocal: true,
    state: "connected",
    reason: null,
    since: null,
    engine: {
      serverVersion: "29.1.0",
      operatingSystem: "Ubuntu 26.04 LTS",
      architecture: null,
    },
  };
  const far = {
    id: "6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10",
    name: "Attic",
    isLocal: false,
    state: "unreachable",
    reason: "The host's agent is not connected.",
    since: at,
    engine: null,
  };
  accepts(dockerHostSchema, [local, far]);
  refuses(dockerHostSchema, [
    { ...far, state: "disabled" },
    { ...far, engine: undefined },
    { ...local, engine: { serverVersion: "29.1.0" } },
  ]);
});

test("a value that only a newer Docker knows does not fail an answer", () => {
  accepts(dockerContainerSchema, [
    container,
    { ...container, state: "hibernating", status: "Hibernating" },
  ]);
  accepts(dockerContainerSummarySchema, [
    { container: { ...header, state: "hibernating" }, startedAt: null },
  ]);
  accepts(dockerNetworkSchema, [
    { ...network, driver: "acme/driver", scope: "region" },
  ]);
  accepts(dockerVolumeSchema, [
    { ...volume, driver: "acme/driver", scope: "region" },
  ]);
});

test("the summary of a container carries its labels", () => {
  refuses(dockerContainerSummarySchema, [
    { container: { ...header, labels: undefined }, startedAt: null },
  ]);
});

test("ports, labels, mounts and log lines are checked", () => {
  refuses(dockerContainerSchema, [
    { ...container, ports: [{ ...port, privatePort: "5555" }] },
    { ...container, ports: [{ privatePort: 5555, type: "tcp", ip: null }] },
    { ...container, labels: { "com.rebroid.managed": true } },
  ]);
  refuses(dockerVolumeSchema, [
    { ...volume, containers: [{ id: container.id }] },
    { ...volume, size: { ...volume.size, state: "guessed" } },
  ]);
  const log = {
    source: "container",
    collectedAt: at,
    entries: [
      { stream: "stdout", timestamp: at, text: "Ready." },
      { stream: "stderr", timestamp: null, text: "" },
    ],
  };
  accepts(dockerContainerLogSchema, [log]);
  refuses(dockerContainerLogSchema, [
    { ...log, entries: [{ stream: "stdout", text: "Ready." }] },
  ]);
});

test("unknown fields are dropped, but not from what Docker answered", () => {
  assert.deepEqual(
    dockerContainerSchema.parse({
      ...container,
      kind: "android",
      ports: [{ ...port, more: 1 }],
    }),
    { ...container, ports: [port] },
  );
  accepts(dockerContainerDetailsSchema, [
    {
      container,
      inspect: { Id: container.id, State: { Running: true, Pid: 1 } },
      relatedImage: image,
      relatedNetworks: [network],
      access: { ownService: false, hostAccess: "privileged" },
    },
    {
      container,
      inspect: {},
      relatedImage: null,
      relatedNetworks: [],
      access: null,
    },
  ]);
  refuses(dockerContainerDetailsSchema, [
    {
      container,
      inspect: [],
      relatedImage: null,
      relatedNetworks: [],
      access: null,
    },
    { container, inspect: {}, relatedImage: null, relatedNetworks: [] },
  ]);
});

test("an image of the inventory names the devices that run it", () => {
  const inventoryImage = {
    ...image,
    applications: [{ id: "device-1", name: "Pixel 9" }],
  };
  accepts(dockerInventoryImageSchema, [
    inventoryImage,
    {
      ...inventoryImage,
      runtimeMetadata: null,
      runtimeMetadataSource: null,
    },
  ]);
  accepts(dockerImageDetailsSchema, [
    {
      image: inventoryImage,
      inspect: {},
      relatedContainers: [{ ...container, ownService: false }],
    },
  ]);
  refuses(dockerInventoryImageSchema, [image]);
});

test("a measurement takes up to 1,000 names or every volume", () => {
  const names = (count: number) =>
    Array.from({ length: count }, (_, index) => `volume-${index}`);
  accepts(measureVolumeSizesSchema, [
    {},
    { volumeNames: ["x"] },
    { volumeNames: ["x".repeat(255)] },
    { volumeNames: names(1_000) },
  ]);
  refuses(measureVolumeSizesSchema, [
    { volumeNames: [] },
    { volumeNames: [""] },
    { volumeNames: ["x".repeat(256)] },
    { volumeNames: names(1_001) },
    { volumeNames: "data" },
    { volumeNames: null },
    { volumes: ["data"] },
  ]);
});

test("a container takes only a name that Docker accepts", () => {
  accepts(renameDockerContainerSchema, [
    { name: "web" },
    { name: "web_1.old-2" },
    { name: "a".repeat(128) },
  ]);
  refuses(renameDockerContainerSchema, [
    {},
    { name: "" },
    { name: "a" },
    { name: "-web" },
    { name: "web/old" },
    { name: "a".repeat(129) },
  ]);
});
