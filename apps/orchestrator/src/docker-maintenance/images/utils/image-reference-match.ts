import type { PlatformImage } from '../../../docker/docker.types';

const dockerHubPrefixes = ['docker.io/', 'index.docker.io/'];

/**
 * Writes an image reference the way Docker lists it: without the Docker Hub
 * host or `library/` namespace, and with the implied `latest` tag.
 */
export const normalizeImageReference = (reference: string) => {
  let name = reference.trim();
  const hubPrefix = dockerHubPrefixes.find((prefix) => name.startsWith(prefix));
  if (hubPrefix) {
    name = name.slice(hubPrefix.length);
    if (name.startsWith('library/')) name = name.slice('library/'.length);
  }
  if (name.startsWith('sha256:') || name.includes('@')) return name;
  const lastSegment = name.slice(name.lastIndexOf('/') + 1);
  return lastSegment.includes(':') ? name : `${name}:latest`;
};

/** Whether a configured image reference names this local image, by tag, digest or ID. */
export const imageMatchesReference = (
  image: Pick<PlatformImage, 'id' | 'repoTags' | 'repoDigests'>,
  reference: string,
) => {
  const trimmed = reference.trim();
  if (!trimmed) return false;
  if (trimmed === image.id) return true;
  const normalized = normalizeImageReference(trimmed);
  return [...image.repoTags, ...image.repoDigests].some(
    (candidate) => normalizeImageReference(candidate) === normalized,
  );
};
