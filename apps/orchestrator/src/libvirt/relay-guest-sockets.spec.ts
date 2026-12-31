import { describe, it, expect, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import {
  StreamRelayError,
  type StreamRelayErrorCode,
} from '../stream-relay/contracts/stream-relay.port';
import { RelayGuestSockets } from './relay-guest-sockets';

describe('RelayGuestSockets', () => {
  const failingWith = (error: unknown) =>
    new RelayGuestSockets({
      openRdp: () => Promise.reject(error),
      openRemote: () => Promise.reject(error),
    });
  const { signal } = new AbortController();

  it('opens the RDP port through the relay, with the caller’s signal', async () => {
    const stream = new PassThrough();
    const openRdp = vi.fn().mockResolvedValue(stream);
    const openRemote = vi.fn();
    const sockets = new RelayGuestSockets({ openRdp, openRemote });

    expect(await sockets.open('192.0.2.10', 3389, signal)).toBe(stream);
    expect(openRdp).toHaveBeenCalledWith('192.0.2.10', signal);
    expect(openRemote).not.toHaveBeenCalled();
  });

  it('opens any other port as one of a remote host', async () => {
    const stream = new PassThrough();
    const openRdp = vi.fn();
    const openRemote = vi.fn().mockResolvedValue(stream);
    const sockets = new RelayGuestSockets({ openRdp, openRemote });

    expect(await sockets.open('192.0.2.10', 5900, signal)).toBe(stream);
    expect(openRemote).toHaveBeenCalledWith('192.0.2.10', 5900, signal);
    expect(openRdp).not.toHaveBeenCalled();
  });

  it.each<StreamRelayErrorCode>([
    'target_refused',
    'target_unreachable',
    'timeout',
    'upstream_refused',
  ])('lets the guest’s next address be tried after %s', async (code) => {
    for (const port of [3389, 22])
      await expect(
        failingWith(new StreamRelayError(code)).open('192.0.2.10', port),
      ).rejects.toMatchObject({
        kind: 'ConnectionLost',
        reason: 'guest_unreachable',
      });
  });

  it.each<StreamRelayErrorCode>(['busy', 'unavailable', 'not_installed'])(
    'ends the search after %s, without the address in the error',
    async (code) => {
      const failure: unknown = await failingWith(new StreamRelayError(code))
        .open('192.0.2.10', 3389)
        .catch((error: unknown) => error);

      expect(failure).toMatchObject({ kind: 'Failed' });
      expect(failure).not.toMatchObject({ reason: 'guest_unreachable' });
      expect(String(failure)).not.toContain('192.0.2.10');
    },
  );

  it('passes on the reason of an aborted signal', async () => {
    const reason = new Error('gone');

    await expect(failingWith(reason).open('192.0.2.10', 3389)).rejects.toBe(
      reason,
    );
  });
});
