import type { DockerCleanUpPreview, DockerCleanUpRun, RunDockerCleanUp } from '@rebroid/core/contracts/docker-clean-up'

/** Images may share layers, so together they free at most this much. */
export const imageBytes = ({ images }: DockerCleanUpPreview) =>
  images.reduce((sum, { sizeBytes }) => sum + (sizeBytes ?? 0), 0)

/** Everything that the page shows, by its id. */
export const choiceOf = ({
  containers,
  networks,
  images,
  volumes,
  buildCache
}: DockerCleanUpPreview): RunDockerCleanUp => {
  const ids = (items: { id: string }[]) => items.map(({ id }) => id)
  return {
    containers: ids(containers),
    networks: ids(networks),
    images: ids(images),
    volumes: ids(volumes),
    buildCache: Boolean(buildCache?.count)
  }
}

export const countOf = ({ containers, networks, images, volumes, buildCache }: RunDockerCleanUp) =>
  containers.length + networks.length + images.length + volumes.length + Number(buildCache)

export const removedCount = ({ removed }: DockerCleanUpRun) =>
  removed.containers + removed.networks + removed.images + removed.volumes + Number(removed.buildCacheBytes !== null)
