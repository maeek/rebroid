import type Dockerode from 'dockerode';
import { managedOwnerOf, resourceLabels } from '../contracts/resource-labels';
import type { PlatformVolume, PlatformVolumeContainer } from '../docker.types';

/** Labels the short-lived, read-only container that measures volume sizes. */
export const volumeSizeHelperComponent = 'volume-size-worker';

/** A volume as Docker lists it, before size estimates and owner checks. */
export type InventoryVolume = Omit<PlatformVolume, 'size' | 'orphaned'>;

// Docker lists CreatedAt, but the published types omit it.
type VolumeSummary = Dockerode.VolumeInspectInfo & { CreatedAt?: string };

export const inventoryVolumesFromSummary = (
  volumes: VolumeSummary[],
  containers: Dockerode.ContainerInfo[],
): InventoryVolume[] => {
  const mounts = new Map<string, PlatformVolumeContainer[]>();
  for (const container of containers) {
    // The size helper reads volumes for a moment; it is not a user of their data.
    if (
      container.Labels?.[resourceLabels.component] === volumeSizeHelperComponent
    ) {
      continue;
    }
    const name =
      container.Names[0]?.replace(/^\//, '') ?? container.Id.slice(0, 12);
    for (const mount of container.Mounts ?? []) {
      if (mount.Type !== 'volume' || !mount.Name) continue;
      const users = mounts.get(mount.Name) ?? [];
      users.push({ id: container.Id, name });
      mounts.set(mount.Name, users);
    }
  }

  return volumes.map((volume) => {
    const labels = volume.Labels ?? {};
    return {
      name: volume.Name,
      driver: volume.Driver,
      scope: volume.Scope,
      createdAt: volume.CreatedAt || null,
      labels,
      managed: labels[resourceLabels.managed] === 'true',
      kind: managedOwnerOf(labels)?.kind ?? null,
      applicationId: labels[resourceLabels.reference] || null,
      profile: labels[resourceLabels.profile] || null,
      containers: mounts.get(volume.Name) ?? [],
    };
  });
};
