import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PlatformNetwork } from '../contracts/platform';
import type { EngineTopic } from './engine-events';
import {
  EngineInventory,
  type EngineInventorySource,
} from './engine-inventory';

const network = (name: string) => ({ name }) as PlatformNetwork;

/** A source whose changes and answers the test decides. */
function fakeSource() {
  const state = { revision: 0, version: '1' as string | null };
  const networks = vi.fn(async () => [network('first')]);
  const source = {
    containers: vi.fn(async () => []),
    managedContainers: vi.fn(async () => []),
    images: vi.fn(async () => []),
    volumes: vi.fn(async () => []),
    networks,
    revision: () => state.revision,
    version: vi.fn((_topics: readonly EngineTopic[]) => state.version),
  } satisfies EngineInventorySource;
  /** Holds the next read of networks until the test answers it. */
  const holdNetworks = () => {
    let answer!: (rows: PlatformNetwork[]) => void;
    networks.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    return (name: string) => answer([network(name)]);
  };
  return {
    source,
    state,
    holdNetworks,
    inventory: new EngineInventory(source),
  };
}

const names = async (rows: Promise<PlatformNetwork[]>) =>
  (await rows).map(({ name }) => name);

describe(EngineInventory.name, () => {
  beforeEach(() => vi.useFakeTimers());

  it('joins a read under way unless this process wrote meanwhile', async () => {
    const { source, state, holdNetworks, inventory } = fakeSource();
    const answer = holdNetworks();
    const early = inventory.listNetworks();
    const joined = inventory.listNetworks();
    state.revision += 1;
    await expect(names(inventory.listNetworks())).resolves.toEqual(['first']);

    // The read from before the write answers its callers and is not kept.
    answer('old');
    await expect(names(early)).resolves.toEqual(['old']);
    await expect(names(joined)).resolves.toEqual(['old']);
    await expect(names(inventory.listNetworks())).resolves.toEqual(['first']);
    expect(source.networks).toHaveBeenCalledTimes(2);
  });

  it('does not let an older read that settles late replace a newer one', async () => {
    const { state, holdNetworks, inventory } = fakeSource();
    const answer = holdNetworks();
    const early = inventory.listNetworks();
    await vi.advanceTimersByTimeAsync(10);
    state.version = '2';
    await inventory.listNetworks();
    answer('old');
    await early;
    await expect(names(inventory.listNetworks())).resolves.toEqual(['first']);
  });
});
