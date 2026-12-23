import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  deviceBusy,
  featureOffSkip,
  machineUnavailable,
  scheduleSkipReason,
} from "./schedule-skips";

describe("schedule skips", () => {
  it("names every reason, with and without the feature prefix", () => {
    for (const [reason, message] of Object.entries(machineUnavailable)) {
      assert.equal(scheduleSkipReason(message), reason);
      assert.equal(scheduleSkipReason(featureOffSkip(message)), reason);
    }
  });

  it("names a workflow for another type of machine", () => {
    for (const message of [
      "This workflow is for virtual machines and cannot run on a device.",
      "This workflow is for Android and cannot run on a virtual machine.",
      "This workflow is for Android and cannot run on a container.",
    ])
      assert.equal(scheduleSkipReason(message), "wrongType");
  });

  it("names a device that is gone or busy", () => {
    assert.equal(scheduleSkipReason(deviceBusy("phone")), "deviceBusy");
    for (const message of [
      'Android application "phone" was not found.',
      'Device "phone" was not found.',
      "Target device was not found.",
      "External device not found.",
    ])
      assert.equal(scheduleSkipReason(message), "deviceLost");
  });

  it("leaves other failures alone", () => {
    assert.equal(scheduleSkipReason("Something else failed."), null);
    assert.equal(
      scheduleSkipReason("The virtual machine was not found."),
      null,
    );
  });
});
