import { describe, it, expect } from 'vitest';
import {
  EgressLeftoverRoutesError,
  leftoverRestore,
  parseCidr,
  parseMainRoutes,
  planRouteSplit,
  routeSpec,
  type MainRoute,
} from './egress-route-split';

const def1 = (gateway = '10.7.7.1', dev = 'tun0'): MainRoute[] => [
  { dst: '0.0.0.0/1', gateway, dev },
  { dst: '128.0.0.0/1', gateway, dev },
];

describe('CIDR arithmetic', () => {
  it('normalises CIDRs and refuses malformed ones', () => {
    expect(parseCidr('172.23.5.9/16')).toEqual(parseCidr('172.23.0.0/16'));
    expect(parseCidr('10.7.7.1')).toEqual(parseCidr('10.7.7.1/32'));
    for (const bad of [
      '172.23.0.0/33',
      '256.0.0.0/8',
      '1.2.3/8',
      '1.2.3.4/',
      'x',
      '1.2.3.4/8/1',
    ])
      expect(() => parseCidr(bad)).toThrow();
  });
});

describe('route split plan', () => {
  it('keeps metric, scope and source on the split routes and the spec', () => {
    const plan = planRouteSplit(
      [
        {
          dst: '0.0.0.0/1',
          gateway: '10.8.0.1',
          dev: 'wg0',
          metric: 50,
          scope: 'global',
          prefsrc: '10.8.0.2',
          protocol: 'static',
        },
      ],
      '10.200.0.0/24',
    );
    expect(routeSpec(plan.covering[0])).toBe(
      '0.0.0.0/1 via 10.8.0.1 dev wg0 proto static scope global metric 50 src 10.8.0.2',
    );
    expect(plan.split[0]).toMatchObject({
      metric: 50,
      scope: 'global',
      prefsrc: '10.8.0.2',
      protocol: '211',
    });
  });

  it('refuses when the first split range already has a route of its own', () => {
    expect(() =>
      planRouteSplit(
        [...def1(), { dst: '192.0.0.0/2', dev: 'eth3' }],
        '172.23.0.0/16',
      ),
    ).toThrow('192.0.0.0/2');
  });

  it('refuses nested covering routes', () => {
    expect(() =>
      planRouteSplit(
        [...def1(), { dst: '172.16.0.0/12', dev: 'eth1' }],
        '172.23.0.0/16',
      ),
    ).toThrow('More than one route covers 172.23.0.0/16');
  });
});

describe('route attributes', () => {
  const parse = (routes: unknown[]) => parseMainRoutes(JSON.stringify(routes));

  it('keeps route types and onlink, also on the split routes and when rebuilding a leftover', () => {
    const [blackhole, onlink] = parse([
      { type: 'blackhole', dst: '128.0.0.0/1', metric: 5, flags: [] },
      {
        dst: '0.0.0.0/1',
        gateway: '10.7.7.1',
        dev: 'tun0',
        flags: ['onlink', 'linkdown'],
      },
    ]);
    expect(blackhole).toEqual({
      type: 'blackhole',
      dst: '128.0.0.0/1',
      metric: 5,
    });
    expect(routeSpec(onlink)).toBe('0.0.0.0/1 via 10.7.7.1 dev tun0 onlink');

    const plan = planRouteSplit([blackhole, onlink], '172.23.0.0/16');
    expect(routeSpec(plan.split[0])).toBe(
      'blackhole 192.0.0.0/2 proto 211 metric 5',
    );
    expect(leftoverRestore([onlink, ...plan.split])?.restore).toEqual([
      blackhole,
    ]);
    const other = planRouteSplit([blackhole, onlink], '10.20.0.0/16');
    expect(other.split.every(({ onlink: flag }) => flag)).toBe(true);
  });

  it('refuses to take out a covering route it could not put back exactly', () => {
    for (const covering of [
      {
        dst: '128.0.0.0/1',
        nexthops: [
          { gateway: '10.7.7.1', dev: 'tun0', weight: 1 },
          { gateway: '10.8.8.1', dev: 'tun1', weight: 1 },
        ],
      },
      {
        dst: '128.0.0.0/1',
        gateway: '10.7.7.1',
        dev: 'tun0',
        metrics: [{ mtu: 1400 }],
      },
      { type: 'nat', dst: '128.0.0.0/1' },
      { dst: '128.0.0.0/1', dev: 'tun0', flags: ['pervasive'] },
      { dst: '128.0.0.0/1', dev: 'tun 0' },
    ]) {
      const routes = parse([covering]);
      expect(routes[0].unsupported?.length).toBeGreaterThan(0);
      expect(() => planRouteSplit(routes, '172.23.0.0/16')).toThrow(
        'cannot put back exactly',
      );
    }
  });
});

describe('leftovers of an interrupted run', () => {
  const plan = planRouteSplit(def1(), '172.23.0.0/16');

  it('rebuilds it when only the first split routes were added before the run stopped', () => {
    const added = plan.split.slice(0, 4);
    expect(leftoverRestore([...def1(), ...added])).toEqual({
      restore: [],
      leftovers: added,
    });
  });

  it('refuses to guess when the split routes do not split one route', () => {
    // A split route is missing and nothing else routes its range.
    const gap = plan.split.filter((_, index) => index !== 5);
    expect(() => leftoverRestore([def1()[0], ...gap])).toThrow(
      EgressLeftoverRoutesError,
    );
    // Two next hops.
    expect(() =>
      leftoverRestore([
        def1()[0],
        ...plan.split.slice(0, 3),
        { ...plan.split[3], gateway: '10.9.9.1' },
      ]),
    ).toThrow(EgressLeftoverRoutesError);
  });
});

describe('parseMainRoutes', () => {
  it('reads ip -j route output and skips the default route and unusable values', () => {
    expect(
      parseMainRoutes(
        JSON.stringify([
          { dst: 'default', gateway: '172.18.0.1', dev: 'eth0' },
          { dst: '0.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0', flags: [] },
          {
            dst: '10.7.7.1',
            dev: 'tun0',
            protocol: 'kernel',
            scope: 'link',
            metric: 5,
          },
          { dst: '172.23.0.0/16', dev: 'eth1; rm -rf /', protocol: 211 },
          { dst: 'not-a-route' },
          'junk',
        ]),
      ),
    ).toEqual([
      { dst: '0.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0' },
      {
        dst: '10.7.7.1/32',
        dev: 'tun0',
        protocol: 'kernel',
        scope: 'link',
        metric: 5,
      },
      { dst: '172.23.0.0/16', protocol: '211', unsupported: ['dev'] },
    ]);
    expect(() => parseMainRoutes('{')).toThrow('unreadable');
  });
});
