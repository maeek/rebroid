import { PassThrough } from 'node:stream';
import {
  StreamRelayError,
  type StreamRelayErrorCode,
} from '../stream-relay/contracts/stream-relay.port';
import { RelayGuestSockets } from './relay-guest-sockets';

describe('RelayGuestSockets', () => {
  const failingWith = (error: unknown) =>
    new RelayGuestSockets({ openRdp: () => Promise.reject(error) });

  it('opens the address through the relay, with the caller’s signal', async () => {
    const stream = new PassThrough();
    const openRdp = jest.fn().mockResolvedValue(stream);
    const { signal } = new AbortController();

    const opened = await new RelayGuestSockets({ openRdp }).open(
      '192.0.2.10',
      3389,
      signal,
    );

    expect(opened).toBe(stream);
    expect(openRdp).toHaveBeenCalledWith('192.0.2.10', signal);
  });

  it.each<StreamRelayErrorCode>([
    'target_refused',
    'target_unreachable',
    'timeout',
    'upstream_refused',
  ])('lets the guest’s next address be tried after %s', async (code) => {
    await expect(
      failingWith(new StreamRelayError(code)).open('192.0.2.10', 3389),
    ).rejects.toMatchObject({
      kind: 'ConnectionLost',
      reason: 'guest_rdp_unreachable',
    });
  });

  it.each<StreamRelayErrorCode>(['busy', 'unavailable', 'not_installed'])(
    'ends the search after %s, without the address in the error',
    async (code) => {
      const failure: unknown = await failingWith(new StreamRelayError(code))
        .open('192.0.2.10', 3389)
        .catch((error: unknown) => error);

      expect(failure).toMatchObject({ kind: 'Failed' });
      expect(failure).not.toMatchObject({ reason: 'guest_rdp_unreachable' });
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
