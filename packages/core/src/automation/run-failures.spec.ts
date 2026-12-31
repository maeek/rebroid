import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import {
  commandExitMessage,
  commandOutputWithheld,
  commandTimeoutMessage,
  containerChangeUnanswered,
  containerChangeUncertain,
  deviceBusy,
  featureOffSkip,
  runFailureOf,
  runFailures,
  stepRefusedMessage,
  virtualMachineNotFound,
} from "./run-failures";

const reasonOf = (text: string) => runFailureOf(text)?.reason;

describe("run failures", () => {
  it("names every fixed text, with and without the prefix of a skipped tick", () => {
    for (const [reason, text] of Object.entries(runFailures)) {
      assert.deepEqual(runFailureOf(text), { reason, value: 0 });
      assert.equal(reasonOf(featureOffSkip(text)), reason);
    }
  });

  it("names a machine that is gone or busy", () => {
    assert.equal(reasonOf(virtualMachineNotFound), "virtualMachineLost");
    assert.equal(reasonOf(deviceBusy("phone")), "deviceBusy");
    for (const text of [
      'Android application "phone" was not found.',
      'Device "phone" was not found.',
      "Target device was not found.",
      "External device not found.",
    ])
      assert.equal(reasonOf(text), "deviceLost");
  });

  it("reads the number that a text holds", () => {
    for (const [text, reason, value] of [
      [commandExitMessage(137), "exitCode", 137],
      [commandOutputWithheld(0), "withheld", 0],
      [commandTimeoutMessage(1_500), "timeout", 1.5],
      [containerChangeUncertain("The start"), "uncertain", 0],
      [containerChangeUnanswered("The shutdown", 30_000), "unanswered", 30],
    ] as const)
      assert.deepEqual(runFailureOf(text), { reason, value });
  });

  it("names the step that the owner may not run, and the permission", () => {
    const refused = stepRefusedMessage({
      uses: "android.deleteFile",
      permission: "applications:manage-files",
    });
    assert.deepEqual(runFailureOf(refused), {
      reason: "permissionMissing",
      value: 0,
      step: "android.deleteFile",
      permission: "applications:manage-files",
    });
    // A permission that no longer exists has no name to show.
    assert.equal(
      runFailureOf(refused.replace("manage-files", "manage-nothing")),
      null,
    );
  });
});
