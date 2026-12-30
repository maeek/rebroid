import type { RestoreMachines } from '../../restore-machines/contracts/restore-machines.port';
import type { RestoreStagingResult } from './restore-stager.port';

export interface RestoredMachine {
  kind: RestoreMachines['kind'];
  id: string;
  name: string;
}

/**
 * The restored machines that keep files, but have none in the backup and none
 * in the volumes of this server, so that they start empty. A device counts
 * when it has no volume of any profile.
 */
export const machinesStartingEmpty = (
  {
    manifest,
    orchestrator,
  }: Pick<RestoreStagingResult, 'manifest' | 'orchestrator'>,
  volumeNames: ReadonlySet<string>,
): RestoredMachine[] => {
  const withData = new Set(
    manifest.volumes.map(({ applicationId }) => applicationId),
  );
  return [
    ...orchestrator.devices
      .filter(
        ({ id, volumes }) =>
          volumes.length > 0 &&
          !withData.has(id) &&
          !volumes.some(({ volumeName }) => volumeNames.has(volumeName)),
      )
      .map(({ id, name }) => ({ kind: 'android' as const, id, name })),
    ...orchestrator.workspaces
      .filter(
        ({ homeVolume }) => homeVolume !== null && !volumeNames.has(homeVolume),
      )
      .map(({ id, name }) => ({
        kind: 'container-workspace' as const,
        id,
        name,
      })),
  ];
};
