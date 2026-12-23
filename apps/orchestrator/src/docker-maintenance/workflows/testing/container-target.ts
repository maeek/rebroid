import { Logger } from '@nestjs/common';
import { machineTypeTargets } from '@rebroid/core/automation/machine-types';
import { containerEngineHostId } from '@rebroid/core/automation/target-capabilities';
import type { ContainerActivity } from '../container-activity.service';
import { DockerContainerLifecycleService } from '../../../docker/containers/services/docker-container-lifecycle.service';
import {
  DockerRebroidIdentityService,
  ownSurroundings,
} from '../../../docker/containers/services/docker-rebroid-identity.service';
import { DockerWorkloadContainersService } from '../../../docker/containers/services/docker-workload-containers.service';
import { openFakeEngine } from '../../../docker/testing/fake-container-engine';
import type { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import type { WorkflowTargetsPort } from '../../../workflow-targets/contracts/workflow-targets.port';
import { ContainerWorkflowTargetProvider } from '../container-workflow-target.provider';

/** Registers the real provider over the real port, on an engine that a test scripts. */
export const openContainerTarget = async (
  targets: WorkflowTargetsPort,
  features: Pick<FeatureFlagsService, 'isEnabled'>,
) => {
  const engine = await openFakeEngine();
  jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
  jest.spyOn(Logger.prototype, 'error').mockReturnValue();
  jest.spyOn(ownSurroundings, 'inContainer').mockReturnValue(false);
  jest.spyOn(ownSurroundings, 'mountInfo').mockReturnValue('');
  // Docker is offered as a type once web has its screens.
  jest.replaceProperty(
    machineTypeTargets as { docker: 'container' | null },
    'docker',
    'container',
  );
  const lifecycle = new DockerContainerLifecycleService(engine.engine);
  const activity = jest.fn<void, [ContainerActivity]>();
  new ContainerWorkflowTargetProvider(
    targets,
    new DockerWorkloadContainersService(
      engine.engine,
      lifecycle,
      new DockerRebroidIdentityService(engine.engine, lifecycle, engine.config),
    ),
    features as FeatureFlagsService,
    { report: activity } as never,
  );
  return { ...engine, activity };
};

/** A run on the container with this name, as a request names it. */
export const onContainer = (name: string, id?: string) => ({
  targetKind: 'container' as const,
  targetHostId: containerEngineHostId,
  targetDeviceId: name,
  ...(id && { targetAttachmentId: id }),
});
