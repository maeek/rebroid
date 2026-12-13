import type Dockerode from 'dockerode';
import type { PlatformVolume, PlatformVolumeContainer } from '../docker.types';

/** Labels the short-lived, read-only container that measures volume sizes. */
export const volumeSizeHelperComponent = 'volume-size-worker';

/** A volume as Docker lists it, before size estimates and device checks. */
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
      container.Labels?.['com.rebroid.component'] === volumeSizeHelperComponent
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
    const managed = labels['com.rebroid.managed'] === 'true';
    return {
      name: volume.Name,
      driver: volume.Driver,
      scope: volume.Scope,
      createdAt: volume.CreatedAt || null,
      labels,
      managed,
      applicationId: labels['com.rebroid.application-id'] || null,
      profile: labels['com.rebroid.profile'] || null,
      containers: mounts.get(volume.Name) ?? [],
    };
  });
};
