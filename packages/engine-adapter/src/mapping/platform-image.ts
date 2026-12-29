import type Dockerode from 'dockerode';
import type { PlatformImage } from '../contracts/platform';
import { resourceLabels } from '../contracts/resource-labels';
import { isManagedImageTag, shortDockerId } from './docker-names';

/** Some builds state no date. It counts as 1970, like that of a reproducible build. */
const createdAtOf = (created: string | number | null | undefined) => {
  const date = new Date(created ?? 0);
  return new Date(Number.isNaN(date.getTime()) ? 0 : date).toISOString();
};

export const platformImageFromSummary = (
  image: Dockerode.ImageInfo,
): PlatformImage => ({
  id: image.Id,
  shortId: shortDockerId(image.Id),
  repoTags:
    image.RepoTags?.filter(
      (tag) => tag !== '<none>:<none>' && !isManagedImageTag(tag),
    ) ?? [],
  repoDigests: image.RepoDigests ?? [],
  sizeBytes: image.Size ?? 0,
  sharedSizeBytes: image.SharedSize ?? 0,
  virtualSizeBytes: image.VirtualSize ?? image.Size ?? 0,
  createdAt: createdAtOf((image.Created ?? 0) * 1000),
  labels: image.Labels ?? {},
  managed:
    image.Labels?.[resourceLabels.managed] === 'true' ||
    image.RepoTags?.some(isManagedImageTag) === true,
  containers: image.Containers ?? 0,
});

export const platformImageFromInspect = (
  inspect: Dockerode.ImageInspectInfo,
): PlatformImage => {
  const sharedSize =
    'SharedSize' in inspect && typeof inspect.SharedSize === 'number'
      ? inspect.SharedSize
      : 0;

  return {
    id: inspect.Id,
    shortId: shortDockerId(inspect.Id),
    repoTags:
      inspect.RepoTags?.filter(
        (tag) => tag !== '<none>:<none>' && !isManagedImageTag(tag),
      ) ?? [],
    repoDigests: inspect.RepoDigests ?? [],
    sizeBytes: inspect.Size ?? 0,
    sharedSizeBytes: sharedSize,
    virtualSizeBytes: inspect.VirtualSize ?? inspect.Size ?? 0,
    createdAt: createdAtOf(inspect.Created),
    labels: inspect.Config?.Labels ?? {},
    managed:
      inspect.Config?.Labels?.[resourceLabels.managed] === 'true' ||
      inspect.RepoTags?.some(isManagedImageTag) === true,
    containers: -1,
  };
};
