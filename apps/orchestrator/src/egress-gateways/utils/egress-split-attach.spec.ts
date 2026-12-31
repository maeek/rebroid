import { describe, it, expect, vi } from 'vitest';
import {
  cidrContains,
  EGRESS_SPLIT_ROUTE_PROTO,
  sameRouteSlot,
  type MainRoute,
} from './egress-route-split';
import {
  EgressRouteRestoreError,
  EgressRouteSplitError,
  splitAttach,
  type RouteChange,
} from './egress-split-attach';

const input = {
  containerName: 'surfshark',
  networkName: 'rebroid-egress-0809559347ac',
  egressSubnet: '172.23.0.0/16',
};

const def1: MainRoute[] = [
  { dst: '0.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0' },
  { dst: '128.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0' },
  { dst: '10.7.7.0/24', dev: 'tun0', protocol: 'kernel', scope: 'link' },
];

/** A main table the steps change, with a Docker that refuses while a route covers the subnet. */
const fakeNamespace = (
  initial: MainRoute[] = def1,
  subnet = input.egressSubnet,
) => {
  let routes = [...initial];
  const log: string[] = [];
  const failures = { apply: [] as number[], connect: false };
  let applies = 0;
  const steps = {
    readRoutes: vi.fn(async () => [...routes]),
    applyRoutes: vi.fn(async (change: RouteChange) => {
      applies += 1;
      log.push(
        `apply +${change.add.map(({ dst }) => dst).join(',')} -${change.remove.map(({ dst }) => dst).join(',')}`,
      );
      if (failures.apply.includes(applies))
        throw new Error('RTNETLINK answers: Operation not permitted');
      // Like `ip route add`: a taken destination and metric is refused.
      for (const route of change.add) {
        if (routes.some((current) => sameRouteSlot(current, route)))
          throw new Error('RTNETLINK answers: File exists');
        routes = [...routes, route];
      }
      routes = routes.filter(
        (route) =>
          !change.remove.some(
            (removed) =>
              sameRouteSlot(removed, route) &&
              removed.protocol === route.protocol,
          ),
      );
    }),
    connect: vi.fn(async () => {
      log.push('connect');
      if (failures.connect)
        throw new Error('(HTTP code 500) server error - no such network');
      if (
        routes.some(
          ({ dst, protocol }) =>
            protocol !== String(EGRESS_SPLIT_ROUTE_PROTO) &&
            cidrContains(dst, subnet),
        )
      )
        throw new Error('conflicts with existing route');
    }),
  };
  return { steps, log, failures, routes: () => routes };
};

describe('splitAttach', () => {
  it('splits the covering route before removing it, connects, and puts it back exactly', async () => {
    const { steps, log, routes } = fakeNamespace();

    await expect(splitAttach(steps, input)).resolves.toEqual({
      splitRoutes: ['128.0.0.0/1 via 10.7.7.1 dev tun0'],
      leftoversRemoved: 0,
    });

    expect(log[0]).toMatch(
      /^apply \+192\.0\.0\.0\/2,.*,172\.22\.0\.0\/16 -128\.0\.0\.0\/1$/,
    );
    expect(log[1]).toBe('connect');
    expect(log[2]).toMatch(
      /^apply \+128\.0\.0\.0\/1 -192\.0\.0\.0\/2,.*,172\.22\.0\.0\/16$/,
    );
    expect(log).toHaveLength(3);
    expect(routes()).toEqual(expect.arrayContaining(def1));
    expect(routes()).toHaveLength(def1.length);
  });

  it("never replaces or removes the VPN's own network route next to the egress subnet", async () => {
    // Docker gives adjacent subnets: the VPN's Compose network 172.18.0.0/16
    // and the egress network 172.19.0.0/16, whose split pieces include 172.18.0.0/16.
    const lan: MainRoute = {
      dst: '172.18.0.0/16',
      dev: 'eth0',
      protocol: 'kernel',
      scope: 'link',
      prefsrc: '172.18.0.2',
    };
    const initial = [...def1.slice(0, 2), lan];
    const { steps, routes } = fakeNamespace(initial);

    await splitAttach(steps, { ...input, egressSubnet: '172.19.0.0/16' });

    const added = steps.applyRoutes.mock.calls.flatMap(([change]) =>
      change.add.map(({ dst }) => dst),
    );
    expect(added).not.toContain('172.18.0.0/16');
    const removed = steps.applyRoutes.mock.calls.flatMap(
      ([change]) => change.remove,
    );
    expect(
      removed.filter(
        ({ protocol, dst }) =>
          dst !== '128.0.0.0/1' &&
          protocol !== String(EGRESS_SPLIT_ROUTE_PROTO),
      ),
    ).toEqual([]);
    expect(routes()).toEqual(expect.arrayContaining(initial));
    expect(routes()).toHaveLength(initial.length);
  });

  it('puts the routes back when Docker still refuses and says the attach did not work', async () => {
    const { steps, log, failures, routes } = fakeNamespace();
    failures.connect = true;

    const error = await splitAttach(steps, input).catch(
      (failure: unknown) => failure,
    );
    expect(error).toBeInstanceOf(EgressRouteSplitError);
    expect((error as Error).message).toBe(
      'Docker still refused network rebroid-egress-0809559347ac.',
    );
    expect(log.at(-1)).toMatch(/^apply \+128\.0\.0\.0\/1 -/);
    expect(routes()).toHaveLength(def1.length);
  });

  it('puts everything back when the split cannot be applied', async () => {
    const { steps, failures, routes } = fakeNamespace();
    failures.apply = [1];

    await expect(splitAttach(steps, input)).rejects.toBeInstanceOf(
      EgressRouteSplitError,
    );
    expect(steps.connect).not.toHaveBeenCalled();
    expect(routes()).toHaveLength(def1.length);
  });

  it('retries the restore once, then reports the routes that are missing', async () => {
    const { steps, failures } = fakeNamespace();
    failures.apply = [2];
    await expect(splitAttach(steps, input)).resolves.toBeDefined();

    const second = fakeNamespace();
    second.failures.apply = [2, 3];
    const error = await splitAttach(second.steps, input).catch(
      (failure: unknown) => failure,
    );
    expect(error).toBeInstanceOf(EgressRouteRestoreError);
    expect((error as Error).message).toMatch(
      /^Rebroid could not put back the tunnel's route 128\.0\.0\.0\/1 in surfshark.*Restart surfshark to restore its routes/,
    );
  });

  it('cleans up split routes an interrupted run left before it starts', async () => {
    // Interrupted after the split: covering route gone, split routes in.
    const interrupted = fakeNamespace(def1);
    interrupted.failures.connect = true;
    interrupted.failures.apply = [2, 3];
    await splitAttach(interrupted.steps, input).catch(() => undefined);
    expect(interrupted.routes().some(({ dst }) => dst === '128.0.0.0/1')).toBe(
      false,
    );

    const again = fakeNamespace(interrupted.routes());
    await expect(splitAttach(again.steps, input)).resolves.toMatchObject({
      leftoversRemoved: 15,
    });
    expect(again.routes()).toEqual(expect.arrayContaining(def1));
    expect(again.routes()).toHaveLength(def1.length);
  });

  it('puts back the route an interrupted run split even when the egress subnet changed since', async () => {
    const interrupted = fakeNamespace(def1);
    interrupted.failures.connect = true;
    interrupted.failures.apply = [2, 3];
    await splitAttach(interrupted.steps, input).catch(() => undefined);

    // The gateway's network was recreated with a subnet in the other half.
    const again = fakeNamespace(interrupted.routes(), '10.200.0.0/24');
    await splitAttach(again.steps, {
      ...input,
      egressSubnet: '10.200.0.0/24',
    });

    expect(again.steps.applyRoutes.mock.calls[0][0].add).toEqual([
      { dst: '128.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0' },
    ]);
    expect(again.routes()).toEqual(expect.arrayContaining(def1));
    expect(again.routes()).toHaveLength(def1.length);
  });

  it('leaves leftovers it cannot match to a route alone and reports the tunnel as incomplete', async () => {
    const interrupted = fakeNamespace(def1);
    interrupted.failures.connect = true;
    interrupted.failures.apply = [2, 3];
    await splitAttach(interrupted.steps, input).catch(() => undefined);
    const left = interrupted
      .routes()
      .filter(({ dst }) => dst !== '160.0.0.0/5');

    const again = fakeNamespace(left);
    const error = await splitAttach(again.steps, input).catch(
      (failure: unknown) => failure,
    );

    expect(error).toBeInstanceOf(EgressRouteRestoreError);
    expect((error as Error).message).toMatch(
      /cannot tell which tunnel route they replaced.*Restart surfshark/,
    );
    expect(again.steps.applyRoutes).not.toHaveBeenCalled();
    expect(again.steps.connect).not.toHaveBeenCalled();
  });

  it('only connects when no route covers the subnet', async () => {
    const { steps, log } = fakeNamespace(def1.slice(2));
    await expect(splitAttach(steps, input)).resolves.toEqual({
      splitRoutes: [],
      leftoversRemoved: 0,
    });
    expect(log).toEqual(['connect']);
  });

  it('refuses nested covering routes without touching anything', async () => {
    const { steps, log } = fakeNamespace([
      ...def1,
      { dst: '172.16.0.0/12', dev: 'eth9' },
    ]);
    await expect(splitAttach(steps, input)).rejects.toBeInstanceOf(
      EgressRouteSplitError,
    );
    expect(log).toEqual([]);
  });
});
