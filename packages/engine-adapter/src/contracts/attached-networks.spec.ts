import { describe, it, expect } from 'vitest';
import { namesNetwork } from './attached-networks';

const network = { id: 'a1b2c3', name: 'media' };
const inspect = (Networks: Record<string, { NetworkID?: string } | null>) => ({
  NetworkSettings: { Networks },
});

describe('namesNetwork', () => {
  it.each([
    ['the id, as Docker does', { media: { NetworkID: 'a1b2c3' } }],
    ['the name, as Podman does', { media: { NetworkID: 'media' } }],
    ['no id, before the first start', { media: { NetworkID: '' } }],
    ['nothing about it', { media: null }],
  ])('finds a network when the engine gives %s', (_, networks) => {
    expect(namesNetwork(inspect(networks), network)).toBe(true);
  });

  it('knows a removed network of the same name from the one there is now', () => {
    expect(
      namesNetwork(inspect({ media: { NetworkID: 'old' } }), network),
    ).toBe(false);
  });

  it('finds nothing in a container without networks', () => {
    expect(namesNetwork({ NetworkSettings: null }, network)).toBe(false);
    expect(namesNetwork(inspect({ lab: { NetworkID: 'lab' } }), network)).toBe(
      false,
    );
  });
});
