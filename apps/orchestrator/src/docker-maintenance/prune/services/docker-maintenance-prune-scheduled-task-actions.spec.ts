import type {
  ScheduledTaskActionContribution,
  ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { DockerMaintenanceVolumesScheduledTaskActions } from '../../volumes/services/docker-maintenance-volumes-scheduled-task-actions';
import { DockerMaintenancePruneScheduledTaskActions } from './docker-maintenance-prune-scheduled-task-actions';

const pruneImages = jest.fn();
const registered: ScheduledTaskActionContribution[] = [];
const registry: ScheduledTaskActionRegistryPort = {
  register: (action) => registered.push(action),
};
new DockerMaintenancePruneScheduledTaskActions(registry, {
  pruneImages,
} as never);

const imagesAction = registered.find((item) => item.type === 'prune_images')!;

it('keeps the stored action types and predefined keys', () => {
  expect(
    registered.map(({ type, predefined }) => [
      type,
      predefined?.map((task) => task.key),
    ]),
  ).toEqual([
    ['prune_images', ['prune-docker-images']],
    ['prune_containers', ['prune-stopped-containers']],
    ['prune_networks', ['prune-unused-networks']],
    ['prune_volumes', ['prune-unused-volumes']],
    ['prune_all', ['full-docker-cleanup']],
  ]);
});

it('belongs to the Docker feature, like the volume measurement', () => {
  const all = [...registered];
  new DockerMaintenanceVolumesScheduledTaskActions(
    { register: (action) => all.push(action) },
    {} as never,
  );
  expect(all).toHaveLength(6);
  expect(new Set(all.map(({ featureFlag }) => featureFlag))).toEqual(
    new Set(['feature.docker']),
  );
  expect(new Set(all.map(({ capability }) => capability))).toEqual(
    new Set(['feature.docker']),
  );
  // Reading every file is a choice of the administrator's.
  expect(all.at(-1)?.predefined).toEqual([
    expect.objectContaining({
      key: 'measure-docker-volume-sizes',
      enabled: false,
    }),
  ]);
});

it('rejects an invalid stored image prune flag before running the adapter', async () => {
  await expect(async () =>
    imagesAction.run({ danglingOnly: 0 }, { taskName: 'T' }),
  ).rejects.toThrow('danglingOnly must be a boolean');
  expect(pruneImages).not.toHaveBeenCalled();
});

it('prunes only dangling images unless the payload says otherwise', async () => {
  await imagesAction.run(null, { taskName: 'T' });
  await imagesAction.run({ danglingOnly: false }, { taskName: 'T' });
  expect(pruneImages.mock.calls).toEqual([[true], [false]]);
});
