import {
  visitAutomationSteps,
  type AutomationDefinition,
  type AutomationDefinitionStep,
} from "./definition";
import { isManagementStep } from "./management/action";
import { machineTypeOf, resourceInputs } from "./workflow-inputs";

const blockOf = (step: AutomationDefinitionStep) => {
  if ("uses" in step)
    return isManagementStep(step.uses) ? `"${step.uses}"` : undefined;
  if (step.type === "machines") return '"On machines"';
  if (step.type === "always") return '"Always at the end"';
  return step.type === "repeat" && step.forEach ? '"For each"' : undefined;
};

/**
 * Why Rebroid cannot run a workflow that its format allows. Null when it can.
 * The language comes before its engine: remove this with the last thing it names.
 */
export const notYetRunnable = (
  definition: Pick<AutomationDefinition, "spec">,
): string | null => {
  if (machineTypeOf(definition) === null)
    return "Rebroid cannot run workflows without a machine yet.";
  if (resourceInputs(definition.spec.inputs).length > 0)
    return "Rebroid cannot run workflows with an input that picks an object yet.";
  let issue: string | null = null;
  visitAutomationSteps(definition.spec.steps, (step) => {
    const block = issue === null && blockOf(step);
    if (block)
      issue = `Rebroid cannot run ${block} yet, which step "${step.id}" uses.`;
  });
  return issue;
};
