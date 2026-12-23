import { Logger } from '@nestjs/common';
import { machineTypeTargets } from '@rebroid/core/automation/machine-types';
import { containerEngineHostId } from '@rebroid/core/automation/target-capabilities';
import type { ContainerActivity } from '../container-activity.service';
import { openWorkloadContainers } from '../../../docker/testing/workload-containers';
import type { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import type { WorkflowTargetsPort } from '../../../workflow-targets/contracts/workflow-targets.port';
import { ContainerWorkflowTargetProvider } from '../container-workflow-target.provider';

/** Registers the real provider over the real port, on an engine that a test scripts. */
export const openContainerTarget = async (
  targets: WorkflowTargetsPort,
  features: Pick<FeatureFlagsService, 'isEnabled'>,
) => {
  const world = await openWorkloadContainers();
  jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
  jest.spyOn(Logger.prototype, 'error').mockReturnValue();
  // Docker is offered as a type once web has its screens.
  jest.replaceProperty(
    machineTypeTargets as { docker: 'container' | null },
    'docker',
    'container',
  );
  const activity = jest.fn<void, [ContainerActivity]>();
  new ContainerWorkflowTargetProvider(
    targets,
    world.port,
    features as FeatureFlagsService,
    { report: activity } as never,
  );
  return { ...world, activity };
};

/** A run on the container with this name, as a request names it. */
export const onContainer = (name: string, id?: string) => ({
  targetKind: 'container' as const,
  targetHostId: containerEngineHostId,
  targetDeviceId: name,
  ...(id && { targetAttachmentId: id }),
});
