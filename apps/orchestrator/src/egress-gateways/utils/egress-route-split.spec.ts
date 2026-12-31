import { describe, it, expect } from 'vitest';
import {
  cidrComplement,
  cidrContains,
  EGRESS_SPLIT_ROUTE_PROTO,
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

/** Every address of the CIDR list, counted, to check coverage without gaps or overlap. */
const size = (cidrs: string[]) =>
  cidrs.reduce((total, cidr) => total + 2 ** (32 - parseCidr(cidr).length), 0);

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

  it('tells whether one CIDR contains another', () => {
    expect(cidrContains('128.0.0.0/1', '172.23.0.0/16')).toBe(true);
    expect(cidrContains('0.0.0.0/1', '172.23.0.0/16')).toBe(false);
    expect(cidrContains('0.0.0.0/0', '10.0.0.0/8')).toBe(true);
    expect(cidrContains('172.23.0.0/16', '172.23.0.0/16')).toBe(true);
    expect(cidrContains('172.23.0.0/24', '172.23.0.0/16')).toBe(false);
  });

  it("splits OpenVPN's 128.0.0.0/1 around a /16 egress subnet", () => {
    const rest = cidrComplement('128.0.0.0/1', '172.23.0.0/16');
    expect(rest).toEqual([
      '192.0.0.0/2',
      '128.0.0.0/3',
      '176.0.0.0/4',
      '160.0.0.0/5',
      '168.0.0.0/6',
      '174.0.0.0/7',
      '173.0.0.0/8',
      '172.128.0.0/9',
      '172.64.0.0/10',
      '172.32.0.0/11',
      '172.0.0.0/12',
      '172.24.0.0/13',
      '172.16.0.0/14',
      '172.20.0.0/15',
      '172.22.0.0/16',
    ]);
    expect(rest).toHaveLength(15);
    expect(rest.every((cidr) => cidrContains('128.0.0.0/1', cidr))).toBe(true);
    expect(rest.some((cidr) => cidrContains(cidr, '172.23.0.0/16'))).toBe(
      false,
    );
    expect(rest.some((cidr) => cidrContains('172.23.0.0/16', cidr))).toBe(
      false,
    );
    // Together with the subnet they cover the /1 exactly once.
    expect(size(rest) + 2 ** 16).toBe(2 ** 31);
    expect(rest.every((cidr) => cidrContains('128.0.0.0/1', cidr))).toBe(true);
  });

  it('covers every split width without gaps or overlap', () => {
    for (const [outer, inner] of [
      ['0.0.0.0/0', '10.0.0.0/8'],
      ['0.0.0.0/1', '10.20.30.0/24'],
      ['128.0.0.0/1', '255.255.255.255/32'],
      ['128.0.0.0/1', '128.0.0.0/32'],
      ['10.0.0.0/8', '10.0.0.0/8'],
    ]) {
      const rest = cidrComplement(outer, inner);
      expect(rest).toHaveLength(
        parseCidr(inner).length - parseCidr(outer).length,
      );
      expect(size(rest) + 2 ** (32 - parseCidr(inner).length)).toBe(
        2 ** (32 - parseCidr(outer).length),
      );
      expect(rest.every((cidr) => cidrContains(outer, cidr))).toBe(true);
    }
    expect(() => cidrComplement('0.0.0.0/1', '172.23.0.0/16')).toThrow(
      'does not contain',
    );
  });
});

describe('route split plan', () => {
  const routes: MainRoute[] = [
    ...def1(),
    {
      dst: '10.7.7.0/24',
      dev: 'tun0',
      protocol: 'kernel',
      scope: 'link',
      prefsrc: '10.7.7.2',
    },
    {
      dst: '172.18.0.0/16',
      dev: 'eth0',
      protocol: 'kernel',
      scope: 'link',
      prefsrc: '172.18.0.5',
    },
  ];

  it('takes out only the routes that cover the egress subnet and splits them with the same next hop', () => {
    const plan = planRouteSplit(routes, '172.23.0.0/16');

    expect(plan.covering).toEqual([
      { dst: '128.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0' },
    ]);
    expect(plan.split).toHaveLength(15);
    expect(
      plan.split.every(
        (route) =>
          route.gateway === '10.7.7.1' &&
          route.dev === 'tun0' &&
          route.protocol === String(EGRESS_SPLIT_ROUTE_PROTO),
      ),
    ).toBe(true);
    expect(routeSpec(plan.split[0])).toBe(
      '192.0.0.0/2 via 10.7.7.1 dev tun0 proto 211',
    );
  });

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

  it('leaves out a split range that already has a route, such as an adjacent Docker network', () => {
    const plan = planRouteSplit(routes, '172.19.0.0/16');

    expect(plan.split.map(({ dst }) => dst)).not.toContain('172.18.0.0/16');
    // The rest of 128.0.0.0/1 is still covered: split routes, the network's own route and the egress subnet.
    expect(
      size([
        ...plan.split.map(({ dst }) => dst),
        '172.18.0.0/16',
        '172.19.0.0/16',
      ]),
    ).toBe(2 ** 31);
  });

  it('refuses when the first split range already has a route of its own', () => {
    expect(() =>
      planRouteSplit(
        [...def1(), { dst: '192.0.0.0/2', dev: 'eth3' }],
        '172.23.0.0/16',
      ),
    ).toThrow('192.0.0.0/2');
  });

  it('has nothing to do when no route covers the subnet', () => {
    expect(planRouteSplit(routes.slice(2), '172.23.0.0/16')).toEqual({
      covering: [],
      split: [],
    });
  });

  it('refuses nested covering routes', () => {
    expect(() =>
      planRouteSplit(
        [...def1(), { dst: '172.16.0.0/12', dev: 'eth1' }],
        '172.23.0.0/16',
      ),
    ).toThrow('More than one route covers 172.23.0.0/16');
  });

  it('ignores split routes a previous run left', () => {
    const plan = planRouteSplit(routes, '172.23.0.0/16');
    expect(
      planRouteSplit([...routes, ...plan.split], '172.23.0.0/16').covering,
    ).toEqual(plan.covering);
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

  it('is nothing when no split route is left', () => {
    expect(leftoverRestore(def1())).toBeNull();
  });

  it('only removes the split routes when the covering route is back', () => {
    expect(leftoverRestore([...def1(), ...plan.split])).toEqual({
      restore: [],
      leftovers: plan.split,
    });
  });

  it('rebuilds the covering route from the split routes when the run removed it', () => {
    const routes = [def1()[0], ...plan.split];
    expect(leftoverRestore(routes)).toEqual({
      restore: [{ dst: '128.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0' }],
      leftovers: plan.split,
    });
  });

  it('rebuilds it when the plan left out a range that has a route of its own', () => {
    const lan: MainRoute = { dst: '172.18.0.0/16', dev: 'eth0', scope: 'link' };
    const split = planRouteSplit([...def1(), lan], '172.19.0.0/16').split;
    expect(leftoverRestore([def1()[0], lan, ...split])).toEqual({
      restore: [{ dst: '128.0.0.0/1', gateway: '10.7.7.1', dev: 'tun0' }],
      leftovers: split,
    });
  });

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
