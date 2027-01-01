import { BadRequestException } from '@nestjs/common';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import {
  machineTypeIssue,
  targetNouns,
} from '@rebroid/core/automation/machine-types';
import { notYetRunnable } from '@rebroid/core/automation/not-yet-runnable';
import { unsupportedSteps } from '@rebroid/core/automation/target-capabilities';
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs';
import type { WorkflowTargetProvider } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { namedSteps } from '../definition/named-steps';

/** Refuses a workflow for another type of machine, or with steps that this kind of target cannot run. */
export const assertTargetRuns = (
  target: Pick<WorkflowTargetProvider, 'kind'>,
  definition: AutomationDefinition,
  commands: Pick<AutomationCommandRegistryService, 'needsOf'>,
) => {
  const issue = machineTypeIssue(machineTypeOf(definition), target.kind);
  const refusal = issue ?? notYetRunnable(definition);
  if (refusal) throw new BadRequestException(refusal);
  // A saved workflow was checked, but what a kind offers can change with a release.
  const steps = unsupportedSteps(definition, commands.needsOf, target.kind);
  if (steps.length === 0) return;
  throw new BadRequestException(
    `This workflow cannot run on ${targetNouns[target.kind]} because of its steps ${namedSteps(steps)}.`,
  );
};
