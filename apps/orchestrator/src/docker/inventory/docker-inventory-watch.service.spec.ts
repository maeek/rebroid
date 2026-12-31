import { describe, it, expect, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import type { DockerEngineService } from '../engine/services/docker-engine.service';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { DockerInventoryService } from './docker-inventory.service';
import { DockerInventoryWatchService } from './docker-inventory-watch.service';

function setup(installed: boolean) {
  const signals: AbortSignal[] = [];
  const getEvents = vi.fn(({ abortSignal }: { abortSignal: AbortSignal }) => {
    signals.push(abortSignal);
    return Promise.resolve(new PassThrough());
  });
  const state = { installed };
  const subscribers = new Set<() => void>();
  const service = new DockerInventoryWatchService(
    {
      isInstalled: () => state.installed,
      // The Docker pages are off throughout.
      isEnabled: () => false,
      subscribe: (listener: () => void) => {
        subscribers.add(listener);
        return () => subscribers.delete(listener);
      },
    } as unknown as FeatureFlagsService,
    new DockerInventoryService({
      streamDocker: { getEvents },
    } as unknown as DockerEngineService),
  );
  const change = (next: boolean) => {
    state.installed = next;
    for (const listener of subscribers) listener();
  };
  const openStreams = () => signals.filter(({ aborted }) => !aborted).length;
  return { service, change, getEvents, openStreams };
}

describe(DockerInventoryWatchService.name, () => {
  it('opens nothing without an engine and one stream once there is one', () => {
    const { service, change, getEvents, openStreams } = setup(false);
    service.onApplicationBootstrap();
    change(false);
    expect(getEvents).not.toHaveBeenCalled();

    change(true);
    change(true);
    expect(getEvents).toHaveBeenCalledTimes(1);
    expect(openStreams()).toBe(1);
    service.onModuleDestroy();
    expect(openStreams()).toBe(0);
  });

  it('follows the engine and not the Docker feature', () => {
    const { service, change, openStreams } = setup(true);
    service.onApplicationBootstrap();
    change(true);
    expect(openStreams()).toBe(1);
    service.onModuleDestroy();
  });

  it('ends in the last state after quick changes', () => {
    const { service, change, openStreams } = setup(true);
    service.onApplicationBootstrap();
    for (const next of [false, true, false]) change(next);
    expect(openStreams()).toBe(0);
    for (const next of [true, false, true]) change(next);
    expect(openStreams()).toBe(1);
    service.onModuleDestroy();
    change(true);
    expect(openStreams()).toBe(0);
  });
});
