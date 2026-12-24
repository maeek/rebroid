import type Dockerode from 'dockerode';
import { resourceLabels } from '../contracts/resource-labels';
import type { LocalEngine } from '../engine/local-engine';
import { platformContainerFromInfo } from '../mapping/platform-container';
import { platformImageFromSummary } from '../mapping/platform-image';
import { platformNetworkFromSummary } from '../mapping/platform-network';
import { inventoryVolumesFromSummary } from '../mapping/platform-volume';
import { engineTopics, type EngineEvents } from './engine-events';
import type { EngineInventorySource } from './engine-inventory';

/** Opens the events stream that `EngineEvents` follows. */
export const openEngineEvents =
  (engine: Pick<LocalEngine, 'streamDocker'>) => (signal: AbortSignal) =>
    engine.streamDocker.getEvents({
      filters: { type: [...engineTopics] },
      // Dockerode forwards abortSignal but its published options omit it.
      ...{ abortSignal: signal },
    });

/** Reads the lists of an engine this process reaches itself. */
export const localEngineSource = (
  engine: Pick<LocalEngine, 'docker' | 'read' | 'currentInventoryRevision'>,
  events: Pick<EngineEvents, 'version'>,
): EngineInventorySource => ({
  revision: () => engine.currentInventoryRevision,
  version: (topics) => events.version(topics),

  async containers() {
    const rows = await engine.read(
      (signal) =>
        engine.docker.listContainers({ all: true, abortSignal: signal }),
      'List platform containers',
    );
    return rows.map(platformContainerFromInfo);
  },

  async managedContainers() {
    const rows = await engine.read(
      (signal) =>
        engine.docker.listContainers({
          abortSignal: signal,
          all: true,
          filters: { label: [`${resourceLabels.managed}=true`] },
        }),
      'List managed containers',
    );
    return rows.map(({ Id, Names, State, Status }) => ({
      id: Id,
      name: Names[0]?.replace(/^\//, '') ?? Id.slice(0, 12),
      state: State,
      status: Status,
    }));
  },

  async images() {
    const rows = await engine.read(
      (signal) => engine.docker.listImages({ all: true, abortSignal: signal }),
      'List platform images',
    );
    return rows.map((image) => platformImageFromSummary(image));
  },

  async volumes() {
    const [{ Volumes: volumes }, containers] = await Promise.all([
      engine.read(
        (signal) => engine.docker.listVolumes({ abortSignal: signal }),
        'List platform volumes',
      ),
      engine.read(
        (signal) =>
          engine.docker.listContainers({ all: true, abortSignal: signal }),
        'List volume mounts',
      ),
    ]);
    return inventoryVolumesFromSummary(volumes ?? [], containers);
  },

  async networks() {
    const rows = await engine.read(
      (signal) => engine.docker.listNetworks({ abortSignal: signal }),
      'List platform networks',
    );
    return rows.map((network) =>
      platformNetworkFromSummary(network as Dockerode.NetworkInspectInfo),
    );
  },
});
