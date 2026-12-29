import type {
  DockerContainer,
  DockerImage,
  DockerImageUpdateState,
  DockerInventoryImage,
  DockerListedContainer,
  DockerVolume,
} from '@rebroid/core/contracts/docker';
import type {
  InventoryVolume,
  PlatformContainer,
  PlatformImage,
} from '@rebroid/engine-adapter/contracts';

// A label of another host names a machine of the Rebroid there. No answer
// passes its id on, or a page would take it for a machine of this one.

export const remoteContainer = (row: PlatformContainer): DockerContainer => {
  const { kind: _, ...container } = row;
  return { ...container, orphaned: false, applicationId: null };
};

/** Only the agent knows what it keeps for itself, and it refuses to change that. */
export const remoteListedContainer = (
  row: PlatformContainer,
): DockerListedContainer => ({ ...remoteContainer(row), ownService: false });

/** What Android an image holds is only looked up on Rebroid's own host. */
export const remoteImage = (image: PlatformImage): DockerImage => ({
  ...image,
  runtimeMetadata: null,
  runtimeMetadataSource: null,
});

/** An image as its host lists it. What a registry said is added afterwards. */
export type ListedInventoryImage = Omit<
  DockerInventoryImage,
  keyof DockerImageUpdateState
>;

export const remoteInventoryImage = (
  image: PlatformImage,
): ListedInventoryImage => ({ ...remoteImage(image), applications: [] });

/** Sizes are only measured on Rebroid's own host. */
export const remoteVolume = (row: InventoryVolume): DockerVolume => {
  const { kind: _, ...volume } = row;
  return {
    ...volume,
    orphaned: false,
    applicationId: null,
    size: {
      volumeName: volume.name,
      bytes: null,
      measuredAt: null,
      state: 'unavailable',
      failure: null,
    },
  };
};
