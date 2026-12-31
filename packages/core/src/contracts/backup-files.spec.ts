import { test } from "vitest";
import assert from "node:assert/strict";
import { isTooShortBackupPassphrase } from "./backup-files";

test("a passphrase has at least 12 characters, or there is none", () => {
  for (const passphrase of ["", "twelve chars", "🔑".repeat(12)])
    assert.ok(!isTooShortBackupPassphrase(passphrase), passphrase);
  for (const passphrase of ["a", "eleven char", "🔑".repeat(11)])
    assert.ok(isTooShortBackupPassphrase(passphrase), passphrase);
});
