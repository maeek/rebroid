import { test } from "vitest";
import assert from "node:assert/strict";
import { createBackupJobSchema, startRestorePreflightSchema } from "./backups";

const fileName = "rebroid-backup-20261213T100000Z.zip";
const requestedBy = { userId: "admin", label: "Ada" };

test("a refused passphrase is not repeated", () => {
  const passphrase = "correct horse battery staple ".repeat(40);
  for (const schema of [createBackupJobSchema, startRestorePreflightSchema]) {
    const { error } = schema.safeParse({ fileName, requestedBy, passphrase });
    assert.ok(error);
    assert.ok(!JSON.stringify(error.issues).includes("correct horse"));
    assert.ok(!error.message.includes("correct horse"));
  }
});
