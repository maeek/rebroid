/**
 * Volumes that Rebroid's short-lived helpers mount. A helper takes its
 * volumes' mutation locks only to create and start, so a long transfer does
 * not hold up other Docker changes; Docker itself refuses to remove or prune a
 * volume a container uses. Rebroid's own volume removals wait here instead of
 * failing with that conflict.
 */
export class DockerVolumeHolds {
  private readonly holds = new Map<string, Set<Promise<void>>>();

  /** Marks the volumes as mounted until `running` settles. */
  hold(volumeNames: readonly string[], running: Promise<unknown>) {
    const settled = running.then(
      () => undefined,
      () => undefined,
    );
    for (const name of new Set(volumeNames)) {
      const holds = this.holds.get(name) ?? new Set();
      holds.add(settled);
      this.holds.set(name, holds);
    }
    void settled.then(() => {
      for (const name of new Set(volumeNames)) {
        const holds = this.holds.get(name);
        holds?.delete(settled);
        if (holds?.size === 0) this.holds.delete(name);
      }
    });
  }

  /** Resolves once no helper mounts the volume. Call it holding the volume's lock, so no new helper starts. */
  async released(volumeName: string) {
    while (this.holds.has(volumeName))
      await Promise.all(this.holds.get(volumeName)!);
  }
}
