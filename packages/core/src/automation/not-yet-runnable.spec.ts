import { expect, it } from "vitest";
import type {
  AutomationDefinitionStep,
  WorkflowInputDeclaration,
} from "./definition";
import { notYetSavable } from "./not-yet-runnable";

const log = { id: "log", uses: "debug.log", with: {} };
const android = { key: "machine", type: "android", required: true } as const;
const issueOf = (
  steps: AutomationDefinitionStep[],
  inputs: WorkflowInputDeclaration[] = [android],
) => notYetSavable({ spec: { inputs, steps } });

it("lets web save what it checks, and names the first thing it does not", () => {
  expect(issueOf([log])).toBeNull();
  expect(issueOf([log], [])).toContain("without a machine");
  expect(
    issueOf([log], [android, { key: "vm", type: "resource", kind: "host" }]),
  ).toContain("picks an object");
  const loop: AutomationDefinitionStep = {
    id: "loop",
    type: "repeat",
    maxIterations: 1,
    steps: [log],
  };
  expect(issueOf([{ ...loop, count: 1 }])).toBeNull();
  expect(issueOf([{ ...loop, forEach: { items: ["a"] } }])).toContain(
    'which step "loop" uses',
  );
  const end: AutomationDefinitionStep = {
    id: "end",
    type: "always",
    steps: [log],
  };
  expect(issueOf([end])).toContain('which step "end" uses');
  expect(
    issueOf([
      { ...log, onFailure: { steps: [{ ...log, uses: "rebroid.vm.delete" }] } },
    ]),
  ).toContain('"rebroid.vm.delete"');
  const block: AutomationDefinitionStep = {
    id: "all",
    type: "machines",
    machineType: "android",
    on: [],
    steps: [log],
  };
  expect(issueOf([block])).toContain('which step "all" uses');
  expect(issueOf([{ ...log, uses: "workflow.run" }])).toContain(
    '"workflow.run"',
  );
});
