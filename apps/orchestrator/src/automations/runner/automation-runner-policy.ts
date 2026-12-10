import { BadRequestException } from '@nestjs/common';
import {
  visitAutomationSteps,
  type AutomationDefinition,
} from '@rebroid/automation-core/definition';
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

/** True when a run would need the AI feature: an AI step, or a step that asks for an AI vision model. */
export function workflowUsesAi(definition: AutomationDefinition) {
  let usesAi = false;
  visitAutomationSteps(definition.spec.steps, (step) => {
    if (
      'uses' in step &&
      (step.uses === 'ai.run' ||
        Boolean(step.with.visionProviderId) ||
        Boolean(step.with.visionModelId))
    )
      usesAi = true;
  });
  return usesAi;
}
