import { test } from "vitest";
import assert from "node:assert/strict";
import {
  backupLabelField,
  backupLabelOf,
  isBackupFileName,
  isTooShortBackupPassphrase,
} from "./backup-files";

test("a passphrase has at least 12 characters, or there is none", () => {
  for (const passphrase of ["", "twelve chars", "🔑".repeat(12)])
    assert.ok(!isTooShortBackupPassphrase(passphrase), passphrase);
  for (const passphrase of ["a", "eleven char", "🔑".repeat(11)])
    assert.ok(isTooShortBackupPassphrase(passphrase), passphrase);
});

test("the label of a backup is read from its name, and never taken for the number after it", () => {
  const made = "rebroid-backup-20261213T100000Z";
  for (const [name, label] of [
    [`${made}.zip`, null],
    [`${made}-2.zip`, null],
    [`${made}-nightly.zip`, "nightly"],
    [`${made}-nightly-2.zip`, "nightly"],
    [`${made}-before-v2-12.zip`, "before-v2"],
  ] as const) {
    assert.ok(isBackupFileName(name), name);
    assert.equal(backupLabelOf(name), label, name);
  }
  for (const label of ["..", "a/b", "a.zip", "-a", "a-", "a--b", "A", "é"]) {
    assert.ok(!isBackupFileName(`${made}-${label}.zip`), label);
    assert.ok(!backupLabelField.safeParse(label).success, label);
  }
  // It would be read as the number of a second backup.
  for (const label of ["2", "nightly-2", "", "a".repeat(33)])
    assert.ok(!backupLabelField.safeParse(label).success, label);
});
