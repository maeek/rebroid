import { vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { containerHostColumn } from '@rebroid/core/automation/stored-target';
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
  vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  vi.spyOn(Logger.prototype, 'error').mockReturnValue();
  const activity = vi.fn<(...args: [ContainerActivity]) => void>();
  const onHost = vi.fn((_hostId: string) => world.port);
  new ContainerWorkflowTargetProvider(
    targets,
    {
      on: onHost,
      list: async () => ({ containers: [], failure: null }),
    },
    features as FeatureFlagsService,
    { report: activity } as never,
  );
  return { ...world, activity, onHost };
};

/** A run on the container with this name, as a request names it. */
export const onContainer = (name: string, id?: string, hostId?: string) => ({
  targetKind: 'container' as const,
  targetHostId: containerHostColumn(hostId),
  targetDeviceId: name,
  ...(id && { targetAttachmentId: id }),
});
