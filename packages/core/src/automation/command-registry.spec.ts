import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { isSelectableAiCapability } from "./ai-run";
import {
  acceptsWorkflowInput,
  actionInputBindingType,
  buildCommandEditorMetadata,
  normalizeCommandOutputs,
  summaryOutput,
} from "./command-registry";

describe("automation command registry helpers", () => {
  it("binds a nullable field like its value type", () => {
    const nullableString = {
      anyOf: [{ type: "string", maxLength: 128 }, { type: "null" }],
    };
    assert.equal(
      actionInputBindingType(
        "android.network.setEgressGateway",
        "gateway",
        nullableString,
      ),
      "string",
    );
    assert.equal(
      actionInputBindingType("x", "y", {
        anyOf: [{ type: "string" }, { type: "number" }],
      }),
      undefined,
    );
  });

  it("takes no value from outside for a command in a container", () => {
    for (const field of ["command", "user", "workingDirectory", "timeoutMs"]) {
      for (const type of ["string", "number"])
        assert.equal(
          actionInputBindingType("container.exec", field, { type }),
          undefined,
        );
      assert.equal(
        acceptsWorkflowInput("container.exec", field, "text"),
        false,
      );
      assert.equal(
        acceptsWorkflowInput("container.exec", field, "secret"),
        false,
      );
    }
    assert.equal(isSelectableAiCapability("container.exec"), false);
  });

  it("normalizes outputs and preserves summary precedence", () => {
    const normalized = normalizeCommandOutputs([
      {
        key: "summary",
        label: "Custom summary",
        type: "string",
        description: "Should be deduplicated",
      },
      {
        key: "status",
        label: "Status",
        type: "string",
        description: "Actual step status.",
      },
    ]);

    assert.equal(normalized[0].key, "summary");
    assert.equal(normalized[1].key, "commandOutcome");
    assert.equal(normalized[2].key, "status");
    assert.equal(normalized[0], summaryOutput);
  });

  it("deduplicates outputs after schema extension", () => {
    const normalized = normalizeCommandOutputs([
      summaryOutput,
      { key: "summary", label: "Again", type: "string", description: "x" },
      {
        key: "status",
        label: "Status",
        type: "string",
        description: "Primary status.",
      },
      {
        key: "status",
        label: "Status 2",
        type: "string",
        description: "Secondary status.",
      },
    ]);

    assert.deepEqual(
      normalized.map((output) => output.key),
      ["summary", "commandOutcome", "status"],
    );
  });

  it("builds editor metadata from schema defaults and overrides", () => {
    const metadata = buildCommandEditorMetadata(
      {
        properties: {
          command: { type: "string" },
          timeoutMs: { type: "number", default: 15000 },
        },
        required: ["command"],
      },
      {
        inputFieldOrder: ["timeoutMs", "command"],
        inputDefaults: { command: "default" },
        category: "android",
      },
    );

    assert.equal(metadata.category, "android");
    assert.equal(metadata.yamlSnippetFields[0], "timeoutMs");
    assert.equal(metadata.inputDefaults.timeoutMs, 15000);
  });

  it("uses schema-derived defaults and required fields when no override is given", () => {
    const metadata = buildCommandEditorMetadata({
      properties: {
        command: { type: "string", default: "input", description: "Command" },
        timeoutMs: { type: "number", default: 4000 },
        retries: { type: "number", description: "Retries" },
      },
      required: ["command", "retries"],
    });

    assert.deepEqual(metadata.inputFieldOrder, [
      "command",
      "timeoutMs",
      "retries",
    ]);
    assert.equal(metadata.inputDefaults.command, "input");
    assert.equal(metadata.inputDefaults.timeoutMs, 4000);
    assert.deepEqual(metadata.yamlSnippetFields, [
      "command",
      "timeoutMs",
      "retries",
    ]);
  });
});
