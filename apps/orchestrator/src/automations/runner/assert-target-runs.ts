import { BadRequestException } from '@nestjs/common';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { machineTypeIssue } from '@rebroid/core/automation/machine-types';
import {
  targetCapabilities,
  unsupportedSteps,
} from '@rebroid/core/automation/target-capabilities';
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs';
import type { WorkflowTargetProvider } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { namedSteps } from '../definition/named-steps';

/** Refuses a workflow for another type of machine, or with steps that this kind of target cannot run. */
export const assertTargetRuns = (
  target: Pick<WorkflowTargetProvider, 'kind' | 'noun'>,
  definition: AutomationDefinition,
  commands: Pick<AutomationCommandRegistryService, 'needsOf'>,
) => {
  const issue = machineTypeIssue(machineTypeOf(definition), target);
  if (issue) throw new BadRequestException(issue);
  // A saved workflow was checked, but what a kind offers can change with a release.
  const steps = unsupportedSteps(
    definition,
    (uses) => commands.needsOf(uses),
    targetCapabilities[target.kind],
  );
  if (steps.length === 0) return;
  throw new BadRequestException(
    `This workflow cannot run on ${target.noun} because of its steps ${namedSteps(steps)}.`,
  );
};
