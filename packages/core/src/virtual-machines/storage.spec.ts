import assert from "node:assert/strict";
import { test } from "node:test";
import {
  diskVolumeBaseNameMaxLength,
  isHostFilePath,
  isHostPath,
  isHostWritePath,
} from "./limits";
import {
  beginBackupSchema,
  blockJobSpeedSchema,
  createCheckpointSchema,
  createDiskVolumeSchema,
  createStoragePoolSchema,
  filesystemsSchema,
  resizeDiskSchema,
  setStoragePoolAutostartSchema,
  startBlockJobSchema,
  machineStorageSchema,
  storagePoolListSchema,
  volumeListSchema,
} from "./storage";
import { accepted, changed, type Change } from "./testing/bodies";

const text = (length: number) => "x".repeat(length);
const items = (count: number, item: unknown) =>
  Array.from({ length: count }, () => item);
const disk = { target: "vda", include: true };
const wrongDisks: Change[] = [
  ["disks", null],
  ["disks", items(65, disk)],
  ["disks.0", []],
  ["disks.0.target", "VDA"],
  ["disks.0.target", text(33)],
  ["disks.0.include", undefined],
  ["disks.0.more", 1],
];

test("a host path is absolute, without parent segments or control characters", () => {
  const valid = ["/", "/a..b/c", "/with space/ą", `/${text(4095)}`];
  const wrong = [
    "",
    "a",
    " /a",
    "/..",
    "/a/../b",
    "/a\nb",
    "/a\tb",
    "/a\u007f",
    `/${text(4096)}`,
  ];
  assert.deepEqual([...valid, ...wrong].filter(isHostPath), valid);
  assert.deepEqual(
    [...valid, "//", "/.", "/./", ...wrong].filter(isHostWritePath),
    valid.slice(1),
  );
  assert.deepEqual(
    ["/a", "/a/b", "/a.", "/", "/a/", "/a//", "/a/.", "/a/..", "a"].filter(
      isHostFilePath,
    ),
    ["/a", "/a/b", "/a."],
  );
});

test("a new pool has a safe name and a host path", () => {
  const pool = {
    name: "images",
    type: "dir",
    path: "/var/lib/images",
    autostart: true,
    start: false,
  };
  assert.deepEqual(
    accepted(createStoragePoolSchema, pool, [
      ["name", text(64)],
      ["path", "/"],
      ["name", ""],
      ["name", " a"],
      ["name", "../x"],
      ["name", text(65)],
      ["type", "netfs"],
      ["path", "images"],
      ["path", "/a/../b"],
      ["path", `/${text(4096)}`],
      ["start", "yes"],
      ["start", undefined],
      ["more", 1],
    ]),
    ["name", "path"],
  );
  assert.deepEqual(
    accepted(setStoragePoolAutostartSchema, { enabled: true }, [
      ["enabled", false],
      ["enabled", null],
      ["more", 1],
    ]),
    ["enabled"],
  );
});

test("a new volume is a qcow2 or raw image of up to 512 GiB", () => {
  assert.deepEqual(
    accepted(createDiskVolumeSchema, { name: "disk.qcow2", sizeGiB: 1 }, [
      ["name", "Disk-1.RAW"],
      ["name", `${text(diskVolumeBaseNameMaxLength)}.raw`],
      ["name", `${text(diskVolumeBaseNameMaxLength)}.qcow2`],
      ["sizeGiB", 512],
      ["name", `${text(diskVolumeBaseNameMaxLength + 1)}.raw`],
      ["name", `${text(diskVolumeBaseNameMaxLength + 1)}.qcow2`],
      ["name", "żółw.qcow2"],
      ["name", "a..b.raw"],
      ["name", "disk.img"],
      ["name", "../disk.raw"],
      ["sizeGiB", 0],
      ["sizeGiB", 513],
      ["sizeGiB", 1.5],
      ["more", 1],
    ]),
    ["name", "name", "name", "sizeGiB"],
  );
});

test("a new size is a whole number of bytes", () => {
  assert.deepEqual(
    accepted(resizeDiskSchema, { bytes: 1 }, [
      ["bytes", 2 ** 40],
      ["bytes", 0],
      ["bytes", 1.5],
      ["bytes", "1"],
      ["more", 1],
    ]),
    ["bytes"],
  );
});

test("a block job takes null only for the base", () => {
  const job = {
    kind: "copy",
    bandwidthMiBs: 10,
    base: 1,
    top: 2,
    active: true,
    expectedChainRevision: "a".repeat(64),
    destination: { path: "/images/copy.raw", format: "raw" },
    shallow: true,
    reuseExternal: false,
  };
  const optional = Object.keys(job).filter((field) => field !== "kind");
  assert.deepEqual(
    accepted(startBlockJobSchema, job, [
      ...optional.map((field): Change => [field, undefined]),
      ["bandwidthMiBs", 1_000_000],
      ...optional.map((field): Change => [field, null]),
      ["kind", "backup"],
      ["bandwidthMiBs", 1_000_001],
      ["bandwidthMiBs", -1],
      ["top", 1.5],
      ["expectedChainRevision", "a".repeat(63)],
      ["destination.path", "/"],
      ["destination.path", "images"],
      ["destination.path", "/a\nb"],
      ["destination.path", "/images/"],
      ["destination.format", "vmdk"],
      ["destination.more", 1],
      ["more", 1],
    ]),
    [...optional, "bandwidthMiBs", "base"],
  );
  assert.deepEqual(
    accepted(blockJobSpeedSchema, { bandwidthMiBs: 1 }, [
      ["bandwidthMiBs", 0],
      ["bandwidthMiBs", 1_000_001],
      ["bandwidthMiBs", null],
      ["more", 1],
    ]),
    ["bandwidthMiBs"],
  );
});

test("a checkpoint has a safe name and a trimmed description", () => {
  const checkpoint = {
    name: "cp-1",
    description: "before",
    disks: [disk],
    quiesce: true,
  };
  assert.deepEqual(
    accepted(createCheckpointSchema, checkpoint, [
      ["name", text(64)],
      ["description", undefined],
      ["disks", undefined],
      ["disks", []],
      ["quiesce", undefined],
      ["name", text(65)],
      ["name", "-cp"],
      ["description", null],
      ["description", text(1001)],
      ["quiesce", null],
      ...wrongDisks,
      ["more", 1],
    ]),
    ["name", "description", "disks", "disks", "quiesce"],
  );
  assert.deepEqual(
    createCheckpointSchema.parse({
      name: "cp-1",
      description: ` ${text(1000)} `,
    }),
    { name: "cp-1", description: text(1000) },
  );
});

test("a backup names at least one disk and a directory", () => {
  const backup = {
    disks: [disk],
    destinationDir: "/var/backups",
    incrementalFrom: "cp-1",
    checkpointName: "cp-2",
  };
  assert.deepEqual(
    accepted(beginBackupSchema, backup, [
      ["disks", items(64, disk)],
      ["incrementalFrom", undefined],
      ["checkpointName", undefined],
      ["disks", []],
      ...wrongDisks,
      ["destinationDir", "/"],
      ["destinationDir", "/a/.."],
      ["destinationDir", undefined],
      ["incrementalFrom", null],
      ["incrementalFrom", ""],
      ["checkpointName", text(65)],
      ["more", 1],
    ]),
    ["disks", "incrementalFrom", "checkpointName"],
  );
});

test("a freeze may name mount points", () => {
  assert.deepEqual(
    accepted(filesystemsSchema, { mountpoints: ["/", "/home"] }, [
      ["mountpoints", undefined],
      ["mountpoints", items(64, "/")],
      ["mountpoints.0", text(4096)],
      ["mountpoints", null],
      ["mountpoints", items(65, "/")],
      ["mountpoints.0", text(4097)],
      ["mountpoints.0", 1],
      ["more", 1],
    ]),
    ["mountpoints", "mountpoints", "mountpoints.0"],
  );
});

const host = {
  hostId: "a",
  name: "A",
  kind: "local",
  state: "unreachable",
  available: true,
  stale: true,
  refreshedAt: null,
};

test("pools and volumes made elsewhere are read, without what is not known", () => {
  const pools = {
    host,
    pools: [
      {
        hostId: "a",
        uuid: "p",
        name: "made elsewhere/".repeat(10),
        state: "inactive",
        autostart: false,
        capacityBytes: 0,
        allocationBytes: 0,
        availableBytes: 0,
        type: null,
        path: null,
        warning: { code: "xml-unreadable", message: "m" },
      },
    ],
  };
  assert.deepEqual(
    storagePoolListSchema.parse(changed(pools, ["pools.0.more", 1])),
    pools,
  );
  const volumes = {
    host,
    poolUuid: "p",
    volumes: [
      {
        hostId: "a",
        poolUuid: "p",
        name: " a/b ",
        format: null,
        capacityBytes: null,
        allocationBytes: null,
      },
    ],
    guestTools: [" a/b "],
    refreshedAt: null,
  };
  assert.deepEqual(
    volumeListSchema.parse(changed(volumes, ["volumes.0.more", 1])),
    volumes,
  );
});

test("a machine's storage says null for what the host does not report, never nothing", () => {
  const disk = {
    target: "sda",
    device: "cdrom",
    bus: null,
    source: null,
    format: null,
    readonly: true,
    capacityBytes: null,
    allocationBytes: null,
    physicalBytes: null,
    backingChain: [
      { index: null, source: { kind: "network", name: null }, format: null },
    ],
    chainRevision: "r",
    job: null,
  };
  const storage = { disks: [disk], checkpoints: null, job: null, backup: null };
  assert.deepEqual(machineStorageSchema.parse(storage), storage);
  const missing: Change[] = [
    ...Object.keys(disk).map((key): Change => [`disks.0.${key}`, undefined]),
    ["checkpoints", undefined],
    ["job", undefined],
    ["backup", undefined],
  ];
  assert.deepEqual(accepted(machineStorageSchema, storage, missing), []);
});
