import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  commandExitMessage,
  commandOutputWithheld,
  commandTimeoutMessage,
  containerChangeUnanswered,
  containerChangeUncertain,
  containerFailure,
  containerFailures,
} from "./container-failures";

describe("containerFailure", () => {
  it("names every text that a run keeps", () => {
    for (const [reason, text] of Object.entries(containerFailures))
      assert.deepEqual(containerFailure(text), { reason, value: 0 });
  });

  it("reads the numbers of a command", () => {
    assert.deepEqual(containerFailure(commandExitMessage(137)), {
      reason: "exitCode",
      value: 137,
    });
    assert.deepEqual(containerFailure(commandOutputWithheld(0)), {
      reason: "withheld",
      value: 0,
    });
    assert.deepEqual(containerFailure(commandTimeoutMessage(1_500)), {
      reason: "timeout",
      value: 1.5,
    });
  });

  it("knows a change whose answer was lost, whatever the change was", () => {
    assert.deepEqual(containerFailure(containerChangeUncertain("The start")), {
      reason: "uncertain",
      value: 0,
    });
  });

  it("knows a change that its step did not wait for", () => {
    assert.deepEqual(
      containerFailure(containerChangeUnanswered("The shutdown", 30_000)),
      { reason: "unanswered", value: 30 },
    );
  });

  it("leaves other failures alone", () => {
    assert.equal(containerFailure("The virtual machine is off."), null);
  });
});
