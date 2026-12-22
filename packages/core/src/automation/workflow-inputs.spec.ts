import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type { WorkflowInputDeclaration } from "./definition";
import { machineInputs, machineTypeOf, valueInputs } from "./workflow-inputs";

const machine = {
  key: "machine",
  type: "virtual-machine",
  required: true,
} as const;
const values: WorkflowInputDeclaration[] = [
  { key: "title", type: "text", default: "beta" },
  { key: "token", type: "secret", required: true },
];

describe("workflow inputs", () => {
  it("tells the machine from the values, wherever it is in the list", () => {
    const inputs = [values[0], machine, values[1]];
    assert.deepEqual(valueInputs(inputs), values);
    assert.deepEqual(machineInputs(inputs), [machine]);
    assert.equal(machineTypeOf({ spec: { inputs, steps: [] } }), machine.type);
    assert.deepEqual(
      [valueInputs(undefined), machineInputs(undefined)],
      [[], []],
    );
  });
});
