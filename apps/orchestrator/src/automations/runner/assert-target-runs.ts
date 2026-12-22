import { BadRequestException } from '@nestjs/common';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import {
  targetCapabilities,
  unsupportedSteps,
} from '@rebroid/core/automation/target-capabilities';
import type { WorkflowTargetProvider } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';

const maxNamedSteps = 5;

/** Refuses a workflow with steps that a kind of target cannot run, and names them. */
export const assertTargetRuns = (
  { kind, noun }: Pick<WorkflowTargetProvider, 'kind' | 'noun'>,
  definition: AutomationDefinition,
  commands: Pick<AutomationCommandRegistryService, 'needsOf'>,
) => {
  const steps = unsupportedSteps(
    definition,
    (uses) => commands.needsOf(uses),
    targetCapabilities[kind],
  );
  if (steps.length === 0) return;
  const named = steps
    .slice(0, maxNamedSteps)
    .map(({ id, uses }) => `"${id}" (${uses})`)
    .join(', ');
  const others = steps.length - maxNamedSteps;
  throw new BadRequestException(
    `This workflow cannot run on ${noun} because of its steps ${named}${others > 0 ? ` and ${others} more` : ''}.`,
  );
};
