import {
  ConnectGetAllDomainStatsFlags,
  type LibvirtClient,
  type NonnullDomain,
  type TypedParam,
} from '@rebroid/libvirt-rpc';
import {
  MachineStatsSampler,
  STATS_BATCH_WINDOW_MS,
  STATS_SAMPLE_TTL_MS,
} from './machine-stats-sampler';
import { parseUuid } from './uuid';

const A = parseUuid('e3a8c4d9-5b27-4f10-a6c3-9d8e7f6a5b40') as Uint8Array;
const B = parseUuid('00000000-0000-4000-8000-00000000dead') as Uint8Array;
const GONE = parseUuid('11111111-2222-4333-8444-555555555555') as Uint8Array;

const cpuTime = (value: bigint): TypedParam => ({
  field: 'cpu.time',
  value: { type: 4, value },
});

const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

const setup = () => {
  let now = 0;
  let cpu = 0n;
  const calls: { doms: NonnullDomain[]; flags: number }[] = [];
  let fail: Error | null = null;
  const client = {
    connectGetAllDomainStats: jest.fn(
      async (args: { doms: NonnullDomain[]; flags: number }) => {
        calls.push(args);
        if (fail) throw fail;
        cpu += 1n;
        return {
          // Like libvirt: a domain it does not know is left out, a stopped one has no figures.
          retStats: args.doms
            .filter((dom) => !same(dom.uuid, GONE))
            .map((dom) => ({
              dom,
              params: same(dom.uuid, B) ? [] : [cpuTime(cpu)],
            })),
        };
      },
    ),
  } as unknown as LibvirtClient;
  const sampler = new MachineStatsSampler(
    (_hostId, read) => read(client, new AbortController().signal),
    () => now,
  );
  return {
    sampler,
    calls,
    advance: async (ms: number) => {
      now += ms;
      await jest.advanceTimersByTimeAsync(ms);
    },
    failWith: (error: Error | null) => (fail = error),
  };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('MachineStatsSampler', () => {
  it('samples every machine asked for within the window with one call and no lookup', async () => {
    const { sampler, calls, advance } = setup();

    const reads = [
      sampler.read('h1', A),
      sampler.read('h1', A),
      sampler.read('h1', B),
    ];
    expect(calls).toHaveLength(0);
    await advance(STATS_BATCH_WINDOW_MS);
    const [first, second, stopped] = await Promise.all(reads);

    expect(calls).toHaveLength(1);
    expect(calls[0].doms.map((dom) => dom.uuid)).toEqual([A, B]);
    expect(calls[0].flags).toBe(ConnectGetAllDomainStatsFlags.NOWAIT);
    expect(first).toMatchObject({ cpuTimeNs: 1 });
    expect(second).toBe(first);
    expect(stopped).toBeNull();
  });

  it('answers from a sample until it is too old, then samples again', async () => {
    const { sampler, calls, advance } = setup();

    const first = sampler.read('h1', A);
    await advance(STATS_BATCH_WINDOW_MS);
    await first;
    await advance(STATS_SAMPLE_TTL_MS - STATS_BATCH_WINDOW_MS - 1);
    expect(await sampler.read('h1', A)).toBe(await first);
    expect(calls).toHaveLength(1);

    await advance(1 + STATS_BATCH_WINDOW_MS);
    const later = sampler.read('h1', A);
    await advance(STATS_BATCH_WINDOW_MS);
    expect(await later).toMatchObject({ cpuTimeNs: 2 });
    expect(calls).toHaveLength(2);
  });

  it('keeps hosts apart', async () => {
    const { sampler, calls, advance } = setup();

    const reads = [sampler.read('h1', A), sampler.read('h2', A)];
    await advance(STATS_BATCH_WINDOW_MS);
    await Promise.all(reads);

    expect(calls).toHaveLength(2);
  });

  it('answers NotFound for a machine libvirt does not know', async () => {
    const { sampler, advance } = setup();

    const known = sampler.read('h1', A);
    const gone = sampler.read('h1', GONE);
    const outcome = gone.catch((error: unknown) => error);
    await advance(STATS_BATCH_WINDOW_MS);

    expect(await outcome).toMatchObject({ kind: 'NotFound' });
    expect(await known).not.toBeNull();
  });

  it('fails every reader of a failed call and keeps nothing of it', async () => {
    const { sampler, calls, advance, failWith } = setup();
    failWith(new Error('down'));

    const failed = [sampler.read('h1', A), sampler.read('h1', B)].map((read) =>
      read.catch((error: unknown) => error),
    );
    await advance(STATS_BATCH_WINDOW_MS);
    expect(await Promise.all(failed)).toEqual([
      expect.objectContaining({ message: 'down' }),
      expect.objectContaining({ message: 'down' }),
    ]);

    failWith(null);
    const again = sampler.read('h1', A);
    await advance(STATS_BATCH_WINDOW_MS);
    expect(await again).not.toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("ends only the aborted reader's wait", async () => {
    const { sampler, advance } = setup();
    const controller = new AbortController();

    const stopped = sampler
      .read('h1', A, controller.signal)
      .catch((error: unknown) => error);
    const waiting = sampler.read('h1', A);
    controller.abort(new DOMException('stopped', 'AbortError'));
    await advance(STATS_BATCH_WINDOW_MS);

    expect(await stopped).toMatchObject({ name: 'AbortError' });
    expect(await waiting).not.toBeNull();
  });
});
