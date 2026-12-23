/** Files the engine puts into a container from the container's own folder on the host. */
const engineFiles = new Set([
  '/etc/hostname',
  '/etc/hosts',
  '/etc/resolv.conf',
]);

/**
 * The id of the container this process runs in, from `/proc/self/mountinfo`.
 * Docker keeps those files in `…/containers/<id>/`, Podman in
 * `…/overlay-containers/<id>/userdata/`. Null when nothing names it.
 */
export const ownContainerIdFromMounts = (mountInfo: string): string | null => {
  for (const line of mountInfo.split('\n')) {
    const [, , , root, mountPoint] = line.split(' ');
    if (!root || !engineFiles.has(mountPoint)) continue;
    const id = /containers\/([0-9a-f]{64})\//.exec(root)?.[1];
    if (id) return id;
  }
  return null;
};
