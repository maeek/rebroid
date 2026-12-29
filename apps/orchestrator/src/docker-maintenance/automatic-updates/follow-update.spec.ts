import type { ContainerUpdate } from '@rebroid/core/contracts/docker';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import { followUpdate } from './follow-update';

const update = (phase: string) => ({ phase }) as ContainerUpdate;
const pace = { pollMs: 1, silenceMs: 30, lastingMs: 10_000 };
const signal = new AbortController().signal;

describe('following an update', () => {
  it('reads on through interruptions until it ends', async () => {
    const read = jest
      .fn<Promise<ContainerUpdate>, []>()
      .mockResolvedValueOnce(update('pulling'))
      .mockRejectedValueOnce(new Error('The host is away.'))
      .mockResolvedValueOnce(update('checking'))
      .mockResolvedValue(update('restored'));
    await expect(followUpdate(read, signal, pace)).resolves.toEqual(
      update('restored'),
    );
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('gives up when the host stays silent, forgot it or takes too long', async () => {
    const silent = () => Promise.reject(new Error('The host is away.'));
    await expect(followUpdate(silent, signal, pace)).resolves.toBeNull();
    const forgot = jest.fn(() =>
      Promise.reject(new RequestRejectedError('not_found', 'Not found.')),
    );
    await expect(followUpdate(forgot, signal, pace)).resolves.toBeNull();
    expect(forgot).toHaveBeenCalledTimes(1);
    await expect(
      followUpdate(async () => update('pulling'), signal, {
        ...pace,
        lastingMs: 20,
      }),
    ).resolves.toBeNull();
  });

  it('stops with Rebroid', async () => {
    const stopping = new AbortController();
    const followed = followUpdate(
      async () => update('pulling'),
      stopping.signal,
      { ...pace, pollMs: 10_000 },
    );
    stopping.abort();
    await expect(followed).rejects.toThrow();
  });
});
