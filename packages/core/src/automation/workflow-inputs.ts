import type {
  AutomationDefinition,
  WorkflowInputDeclaration,
  WorkflowMachineInput,
  WorkflowResourceInput,
  WorkflowValueInput,
} from "./definition";
import {
  isWorkflowMachineType,
  type WorkflowMachineType,
} from "./machine-types";

/** The most inputs a workflow can declare besides its machine. */
export const maxWorkflowInputs = 32;

/** The longest value, default or secret a workflow input accepts. */
export const maxWorkflowInputValueLength = 4096;

/** A workflow input key: a letter, then up to 63 letters, digits or underscores. */
export const workflowInputKeyPattern = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Whether a value is a usable workflow input key, which excludes `Object.prototype` names. */
export const isWorkflowInputKey = (key: unknown): key is string =>
  typeof key === "string" &&
  workflowInputKeyPattern.test(key) &&
  !Object.hasOwn(Object.prototype, key);

type Inputs = readonly WorkflowInputDeclaration[] | undefined;

export const isMachineInput = (
  input: WorkflowInputDeclaration,
): input is WorkflowMachineInput => isWorkflowMachineType(input.type);

export const isResourceInput = (
  input: WorkflowInputDeclaration,
): input is WorkflowResourceInput => input.type === "resource";

/** The inputs that take a text or a secret, without the machine and the picked objects. */
export const valueInputs = (inputs: Inputs = []): WorkflowValueInput[] =>
  inputs.filter(
    (input): input is WorkflowValueInput =>
      !isMachineInput(input) && !isResourceInput(input),
  );

export const resourceInputs = (inputs: Inputs = []): WorkflowResourceInput[] =>
  inputs.filter(isResourceInput);

export const machineInputs = (inputs: Inputs = []): WorkflowMachineInput[] =>
  inputs.filter(isMachineInput);

/** The type of machine a workflow runs on. Null when it runs without one. */
export const machineTypeOf = ({
  spec,
}: Pick<AutomationDefinition, "spec">): WorkflowMachineType | null =>
  machineInputs(spec.inputs).at(0)?.type ?? null;

/** Why these values cannot go with a run: one is under the key of its machine. Null when none is. */
export const machineKeyIssue = (
  inputs: Inputs,
  values: object,
): string | null => {
  const machine = machineInputs(inputs).find(({ key }) =>
    Object.hasOwn(values, key),
  );
  return machine
    ? `"${machine.key}" is the machine of the run. Send it as target or targetDeviceId, not in inputs.`
    : null;
};
