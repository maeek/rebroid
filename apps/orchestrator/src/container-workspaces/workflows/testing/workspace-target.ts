import type { WorkflowTargetsPort } from '../../../workflow-targets/contracts/workflow-targets.port';
import type { StreamWorld } from '../../streams/testing/stream-world';
import { ContainerWorkspaceWorkflowTargetProvider } from '../container-workspace-workflow-target.provider';

/** Lets workflows use the workspaces of a world. */
export const registerWorkspaceTarget = (
  targets: WorkflowTargetsPort,
  { workspaces, targets: streamTargets, holds, screens }: StreamWorld,
) =>
  new ContainerWorkspaceWorkflowTargetProvider(
    targets,
    workspaces.features,
    workspaces.workspaces,
    workspaces.status,
    workspaces.changes,
    streamTargets,
    holds,
    screens,
  );
