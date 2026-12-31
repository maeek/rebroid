import { test } from "vitest";
import assert from "node:assert/strict";
import {
  diskVolumeBaseNameMaxLength,
  isHostFilePath,
  isHostPath,
  isHostWritePath,
} from "./limits";
import {
  blockJobSpeedSchema,
  createDiskVolumeSchema,
  createStoragePoolSchema,
  setStoragePoolAutostartSchema,
  startBlockJobSchema,
} from "./storage";
import { accepted, type Change } from "./testing/bodies";

const text = (length: number) => "x".repeat(length);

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
