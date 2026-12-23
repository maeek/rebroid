import type {
  DockerMutation,
  DockerMutationOptions,
} from '../../contracts/docker-operation-options';
import { dockerOperationScope } from './docker-operation-scope';

/**
 * Admits Docker mutations by the resources they touch.
 *
 * Mutations that name resources run alongside mutations on other resources.
 * Mutations on a shared resource keep their submission order. A mutation that
 * names no resources is exclusive: it waits for every active mutation and
 * blocks later ones until it settles, which suits prune and other host-wide
 * changes. A waiting exclusive mutation is never overtaken.
 *
 * A mutation whose answer takes long can free its place. It then only holds
 * back exclusive mutations, which others may overtake meanwhile, and mutations
 * that share a lasting resource with it.
 */
export class DockerMutationQueue {
  private active = 0;
  private unanswered = 0;
  private exclusiveActive = false;
  private readonly activeKeys = new Map<string, number>();
  private readonly pending: PendingMutation[] = [];

  constructor(private readonly maxConcurrent = 8) {
    if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent < 1) {
      throw new RangeError(
        'Docker mutation concurrency must be a positive integer.',
      );
    }
  }

  run<T>(
    resources: readonly string[] | undefined,
    operation: DockerMutation<T>,
    options?: Omit<DockerMutationOptions, 'resources'>,
  ): Promise<T> {
    const keys = resources?.length ? [...new Set(resources)] : null;
    const lastingKeys = [...new Set(options?.lastingResources)];
    return new Promise<T>((resolve, reject) => {
      const scope = dockerOperationScope(options);
      const cleanup = () => {
        scope.signal.removeEventListener('abort', abort);
        scope.dispose();
      };
      const abort = () => {
        const index = this.pending.indexOf(entry);
        if (index !== -1) this.pending.splice(index, 1);
        cleanup();
        reject(scope.signal.reason);
        this.drain();
      };
      const entry: PendingMutation = {
        keys,
        lastingKeys,
        start: () => {
          cleanup();
          this.acquire(keys);
          this.hold(lastingKeys);
          let placeFreed = false;
          const freePlace = () => {
            if (placeFreed) return;
            placeFreed = true;
            this.unanswered += 1;
            this.release(keys);
            this.drain();
          };
          void Promise.resolve()
            .then(() => {
              options?.signal?.throwIfAborted();
              options?.deadline?.throwIfExpired();
              return operation(freePlace);
            })
            .then(resolve, reject)
            .finally(() => {
              if (placeFreed) this.unanswered -= 1;
              else this.release(keys);
              this.letGo(lastingKeys);
              this.drain();
            });
        },
      };
      if (scope.signal.aborted) {
        cleanup();
        reject(scope.signal.reason);
        return;
      }
      this.pending.push(entry);
      scope.signal.addEventListener('abort', abort, { once: true });
      this.drain();
    });
  }

  private drain() {
    // Keys held by earlier waiters, so later mutations cannot overtake them.
    const waitingKeys = new Set<string>();
    let index = 0;
    while (index < this.pending.length) {
      if (this.exclusiveActive) return;
      const entry = this.pending[index];
      if (entry.keys === null) {
        if (this.active > 0) return;
        if (this.unanswered > 0) {
          index += 1;
          continue;
        }
        this.pending.splice(index, 1);
        entry.start();
        return;
      }
      if (this.active >= this.maxConcurrent) return;
      const isTaken = (key: string) =>
        this.activeKeys.has(key) || waitingKeys.has(key);
      if (entry.lastingKeys.some(isTaken)) {
        // The wait can be long, so others may use its other keys meanwhile.
        for (const key of entry.lastingKeys) waitingKeys.add(key);
        index += 1;
        continue;
      }
      if (entry.keys.some(isTaken)) {
        for (const key of [...entry.keys, ...entry.lastingKeys])
          waitingKeys.add(key);
        index += 1;
        continue;
      }
      this.pending.splice(index, 1);
      entry.start();
    }
  }

  private acquire(keys: readonly string[] | null) {
    this.active += 1;
    if (keys === null) {
      this.exclusiveActive = true;
      return;
    }
    this.hold(keys);
  }

  private release(keys: readonly string[] | null) {
    this.active -= 1;
    if (keys === null) {
      this.exclusiveActive = false;
      return;
    }
    this.letGo(keys);
  }

  private hold(keys: readonly string[]) {
    for (const key of keys) {
      this.activeKeys.set(key, (this.activeKeys.get(key) ?? 0) + 1);
    }
  }

  private letGo(keys: readonly string[]) {
    for (const key of keys) {
      const count = (this.activeKeys.get(key) ?? 1) - 1;
      if (count === 0) this.activeKeys.delete(key);
      else this.activeKeys.set(key, count);
    }
  }
}

interface PendingMutation {
  keys: readonly string[] | null;
  lastingKeys: readonly string[];
  start: () => void;
}

/** Lock keys for Docker objects. Callers name every object a mutation changes. */
export const dockerResource = {
  container: (idOrName: string) => `container:${idOrName}`,
  containerSwitch: (id: string) => `container-switch:${id}`,
  network: (idOrName: string) => `network:${idOrName}`,
  volume: (name: string) => `volume:${name}`,
  image: (reference: string) => `image:${reference}`,
};
