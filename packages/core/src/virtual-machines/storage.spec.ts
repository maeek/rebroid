import { test } from "vitest";
import assert from "node:assert/strict";
import {
  diskVolumeBaseNameMaxLength,
  isHostFilePath,
  isHostPath,
  isHostWritePath,
} from "./limits";
import {
  createDiskVolumeSchema,
  createStoragePoolSchema,
  setStoragePoolAutostartSchema,
} from "./storage";
import { accepted } from "./testing/bodies";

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
