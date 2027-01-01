import {
  visitAutomationSteps,
  type AutomationDefinition,
  type AutomationDefinitionStep,
} from "./definition";
import { isManagementStep } from "./management/action";
import { machineTypeOf, resourceInputs } from "./workflow-inputs";
import { workflowRunUses } from "./workflow-run-step";

type Definition = Pick<AutomationDefinition, "spec">;

const firstStep = (
  { spec }: Definition,
  nameOf: (step: AutomationDefinitionStep) => string | undefined,
) => {
  let issue: string | null = null;
  visitAutomationSteps(spec.steps, (step) => {
    const name = issue === null && nameOf(step);
    if (name)
      issue = `Rebroid cannot run ${name} yet, which step "${step.id}" uses.`;
  });
  return issue;
};

const newStep = (step: AutomationDefinitionStep) => {
  if ("uses" in step)
    return isManagementStep(step.uses) || step.uses === workflowRunUses
      ? `"${step.uses}"`
      : undefined;
  if (step.type === "always") return '"Always at the end"';
  if (step.type === "machines") return '"On machines"';
  return step.type === "repeat" && step.forEach ? '"For each"' : undefined;
};

/**
 * Why web refuses to save or start a workflow that the engine could run. Web does not check yet what these steps may
 * do, so nobody may have them: remove this once it does.
 */
export const notYetSavable = (definition: Definition): string | null => {
  if (machineTypeOf(definition) === null)
    return "Rebroid cannot run workflows without a machine yet.";
  if (resourceInputs(definition.spec.inputs).length > 0)
    return "Rebroid cannot run workflows with an input that picks an object yet.";
  return firstStep(definition, newStep);
};
