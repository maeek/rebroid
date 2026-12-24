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
  const networks = jest.fn(async () => [network('first')]);
  const source = {
    containers: jest.fn(async () => []),
    managedContainers: jest.fn(async () => []),
    images: jest.fn(async () => []),
    volumes: jest.fn(async () => []),
    networks,
    revision: () => state.revision,
    version: jest.fn((_topics: readonly EngineTopic[]) => state.version),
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
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('serves an unchanged list from memory for 30 seconds', async () => {
    const { source, inventory } = fakeSource();
    await inventory.listNetworks();
    await jest.advanceTimersByTimeAsync(29_999);
    await inventory.listNetworks();
    expect(source.networks).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await inventory.listNetworks();
    expect(source.networks).toHaveBeenCalledTimes(2);
  });

  it('takes a version that changes during a read as a change of its result', async () => {
    const { source, state, holdNetworks, inventory } = fakeSource();
    const answer = holdNetworks();
    const read = inventory.listNetworks();
    state.version = '2';
    answer('old');
    await expect(names(read)).resolves.toEqual(['old']);

    // Served for the second in which a burst of changes is batched, then reread.
    await jest.advanceTimersByTimeAsync(999);
    await expect(names(inventory.listNetworks())).resolves.toEqual(['old']);
    expect(source.networks).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await expect(names(inventory.listNetworks())).resolves.toEqual(['first']);
    expect(source.networks).toHaveBeenCalledTimes(2);
  });

  it('trusts a list for 5 seconds while nothing reports changes', async () => {
    const { source, state, inventory } = fakeSource();
    state.version = null;
    await inventory.listNetworks();
    await jest.advanceTimersByTimeAsync(4_999);
    await inventory.listNetworks();
    expect(source.networks).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await inventory.listNetworks();
    expect(source.networks).toHaveBeenCalledTimes(2);
  });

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
    await jest.advanceTimersByTimeAsync(10);
    state.version = '2';
    await inventory.listNetworks();
    answer('old');
    await early;
    await expect(names(inventory.listNetworks())).resolves.toEqual(['first']);
  });

  it('asks for the changes that can alter each list', async () => {
    const { source, inventory } = fakeSource();
    const topicsOf = async (list: () => Promise<unknown>) => {
      source.version.mockClear();
      await list();
      return source.version.mock.calls[0][0];
    };
    await expect(
      topicsOf(() => inventory.listManagedContainers()),
    ).resolves.toEqual(['container']);
    await expect(topicsOf(() => inventory.listContainers())).resolves.toEqual([
      'container',
    ]);
    await expect(topicsOf(() => inventory.listImages())).resolves.toEqual([
      'image',
      'container',
    ]);
    await expect(topicsOf(() => inventory.listVolumes())).resolves.toEqual([
      'volume',
      'container',
    ]);
    await expect(topicsOf(() => inventory.listNetworks())).resolves.toEqual([
      'network',
    ]);
  });
});
