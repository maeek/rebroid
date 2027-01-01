import type { WorkflowDataLoss } from "../contracts/automations";
import {
  visitAutomationSteps,
  type AutomationActionStep,
  type AutomationDefinition,
  type AutomationMachinesStep,
} from "./definition";
import { machineTypeTargets } from "./machine-types";
import { isManagementStep, type ManagedRef } from "./management/action";
import { managementAction } from "./management/find-action";
import type { WorkflowTargetKind } from "./target-capabilities";
import { machineTypeOf } from "./workflow-inputs";
import { workflowRunUses } from "./workflow-run-step";

/** What a step acts on, as far as the definition says it. */
type Acted = Omit<WorkflowDataLoss, "uses">;

/** Only the run finds it. */
const later: Acted = {};

const nameOf = (ref: ManagedRef): Acted => {
  if (ref.label) return { object: ref.label };
  if ("name" in ref) return { object: ref.name };
  return { object: "uuid" in ref ? ref.uuid : ref.id };
};

/** An object that is written in a step. A value that the run fills in has a key such as `$ref` instead. */
const isWritten = (value: unknown): value is ManagedRef =>
  typeof value === "object" &&
  value !== null &&
  !Object.keys(value).some((key) => key.startsWith("$"));

const writtenIn = (value: unknown): Acted[] =>
  (Array.isArray(value) ? value : [value]).map((entry: unknown) =>
    isWritten(entry) ? nameOf(entry) : later,
  );

const ofManagementStep = (step: AutomationActionStep): Acted[] => {
  const action = managementAction(step.uses);
  if (!action?.losesData) return [];
  const objects = Object.entries(action.fields)
    .filter(([key, { type }]) => type === "resource" && key in step.with)
    .flatMap(([key]) => writtenIn(step.with[key]));
  return objects.length > 0 ? objects : [later];
};

const machinesOf = (block: AutomationMachinesStep | undefined): Acted[] => {
  if (!block) return [{ machine: true }];
  return Array.isArray(block.on) ? block.on.map(nameOf) : [later];
};

/**
 * The steps of a workflow whose changes can be gone for good, and on what, each once. What another workflow does that
 * it runs counts too, when `workflowOf` knows that one.
 */
export const workflowDataLoss = (
  definition: AutomationDefinition,
  losesDataOn: (uses: string, kind: WorkflowTargetKind) => boolean,
  workflowOf: (id: string) => AutomationDefinition | undefined,
  seen: readonly AutomationDefinition[] = [],
): WorkflowDataLoss[] => {
  const found = new Map<string, WorkflowDataLoss>();
  const add = (loss: WorkflowDataLoss) =>
    found.set(JSON.stringify([loss.uses, loss.object, loss.machine]), loss);
  const ownType = machineTypeOf(definition);

  visitAutomationSteps(definition.spec.steps, (step, block) => {
    if (!("uses" in step)) return;
    const { uses } = step;
    if (isManagementStep(uses)) {
      for (const acted of ofManagementStep(step)) add({ uses, ...acted });
      return;
    }
    if (uses === workflowRunUses) {
      const { workflow, machine } = step.with;
      const id =
        isWritten(workflow) && "id" in workflow ? workflow.id : undefined;
      const child = id === undefined ? undefined : workflowOf(id);
      if (!child || child === definition || seen.includes(child)) return;
      const [machineOfChild] = writtenIn(machine);
      for (const { machine: onMachine, ...loss } of workflowDataLoss(
        child,
        losesDataOn,
        workflowOf,
        [...seen, definition],
      ))
        add({ ...loss, ...(onMachine && machineOfChild) });
      return;
    }
    const type = block?.machineType ?? ownType;
    if (type && losesDataOn(uses, machineTypeTargets[type]))
      for (const acted of machinesOf(block)) add({ uses, ...acted });
  });
  return [...found.values()];
};
