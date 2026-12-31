import { describe, it, expect, vi } from 'vitest';
import { DockerVolumeHolds } from './docker-volume-holds';

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('DockerVolumeHolds', () => {
  it('releases a volume once every helper that mounts it has settled', async () => {
    const holds = new DockerVolumeHolds();
    let first!: () => void;
    let second!: (error: Error) => void;
    holds.hold(['a', 'b'], new Promise<void>((resolve) => (first = resolve)));
    holds.hold(['a'], new Promise<void>((_, reject) => (second = reject)));
    const released = vi.fn();
    void holds.released('a').then(released);

    await expect(holds.released('other')).resolves.toBeUndefined();
    first();
    await settle();
    await expect(holds.released('b')).resolves.toBeUndefined();
    expect(released).not.toHaveBeenCalled();

    second(new Error('helper failed'));
    await settle();
    expect(released).toHaveBeenCalled();
  });
});
