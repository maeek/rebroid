import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { deviceUserStoragePathIssue } from "./device-storage";

describe("deviceUserStoragePathIssue", () => {
  it("accepts paths in user storage", () => {
    for (const path of [
      "/sdcard",
      "/sdcard/Download/report.txt",
      "//sdcard//Download/",
      "/storage/emulated/0/DCIM/photo.jpg",
    ]) {
      assert.equal(deviceUserStoragePathIssue(path), undefined, path);
    }
  });

  it("rejects system paths, look-alike prefixes and traversal", () => {
    for (const path of [
      "/",
      "/system/bin/input",
      "/data/local/tmp/tool",
      "/proc/sys/kernel/core_pattern",
      "/sdcardx/file",
      "/storage/emulated/10/file",
      "/sdcard/../system/bin/input",
      "/sdcard/./file",
      "sdcard/file",
    ]) {
      assert.notEqual(deviceUserStoragePathIssue(path), undefined, path);
    }
  });
});
