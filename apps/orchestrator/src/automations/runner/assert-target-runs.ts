import { BadRequestException } from '@nestjs/common';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import {
  machineTypeIssue,
  machineTypePurpose,
  targetNouns,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import { unsupportedSteps } from '@rebroid/core/automation/target-capabilities';
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs';
import type {
  WorkflowTarget,
  WorkflowTargetProvider,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { namedSteps } from '../definition/named-steps';

const targetIssue = (
  type: WorkflowMachineType | null,
  kind: WorkflowTarget['kind'],
) => {
  if (kind !== 'none') return machineTypeIssue(type, kind);
  return type === null
    ? null
    : `${machineTypePurpose(type)} and needs a machine.`;
};

/** Refuses a workflow for another type of machine, or with steps that this kind of target cannot run. */
export const assertTargetRuns = (
  target: Pick<WorkflowTargetProvider, 'kind'>,
  definition: AutomationDefinition,
  commands: Pick<AutomationCommandRegistryService, 'needsOf'>,
) => {
  const type = machineTypeOf(definition);
  const refusal = targetIssue(type, target.kind);
  if (refusal) throw new BadRequestException(refusal);
  // A saved workflow was checked, but what a kind offers can change with a release.
  const steps = unsupportedSteps(
    definition,
    commands.needsOf,
    target.kind === 'none' ? null : target.kind,
  );
  if (steps.length === 0) return;
  throw new BadRequestException(
    `This workflow cannot run ${target.kind === 'none' ? 'without a machine' : `on ${targetNouns[target.kind]}`} because of its steps ${namedSteps(steps)}.`,
  );
};
