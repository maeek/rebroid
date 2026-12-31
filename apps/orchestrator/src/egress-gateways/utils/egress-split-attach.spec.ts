import { describe, it, expect, vi } from 'vitest';
import {
  cidrContains,
  EGRESS_SPLIT_ROUTE_PROTO,
  sameRouteSlot,
  type MainRoute,
} from './egress-route-split';
import {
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
