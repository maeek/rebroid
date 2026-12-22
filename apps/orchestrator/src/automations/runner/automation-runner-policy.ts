import { BadRequestException } from '@nestjs/common';
import {
  stepUsesAi,
  visitAutomationSteps,
  type AutomationDefinition,
} from '@rebroid/core/automation/definition';
import { AutomationStartPolicy } from '../entities/automation-trigger.entity';
import { AutomationRunStartPolicy } from './automation-runner-options';

export const toAutomationRunStartPolicy = (
  policy: AutomationStartPolicy,
): AutomationRunStartPolicy =>
  policy === AutomationStartPolicy.StartIfNeeded
    ? AutomationRunStartPolicy.StartIfNeeded
    : AutomationRunStartPolicy.RequireRunning;

export function assertUnattendedWorkflow(definition: AutomationDefinition) {
  visitAutomationSteps(definition.spec.steps, (step) => {
    if (
      'uses' in step &&
      step.uses === 'ai.run' &&
      step.with.rawShellPolicy === 'allowlisted'
    )
      throw new BadRequestException(
        'Raw AI shell access requires an interactive run.',
      );
  });
}

/** True when a run would need the AI feature. */
export function workflowUsesAi(definition: AutomationDefinition) {
  let usesAi = false;
  visitAutomationSteps(definition.spec.steps, (step) => {
    if (stepUsesAi(step)) usesAi = true;
  });
  return usesAi;
}
