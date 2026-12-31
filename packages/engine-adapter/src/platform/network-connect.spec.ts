import { describe, it, expect } from 'vitest';
import { EngineError } from '../contracts/engine-error';
import { resourceLabels } from '../contracts/resource-labels';
import { fakeContainer, fakeNetwork } from '../testing';
import {
  connectFailure,
  connectionRefusal,
  endpointSettingsOf,
  networkConnectRefusal,
} from './network-connect';

const anywhere = { ipv4Address: null, ipv6Address: null, aliases: [] };

const networkWith = (
  fields: object = {},
  labels: Record<string, string> = {},
) => Object.assign(fakeNetwork('shop', labels), fields);

describe(networkConnectRefusal.name, () => {
  const refusal = (network = networkWith(), NetworkMode?: string) => {
    const inspect = fakeContainer({ name: 'web' });
    if (NetworkMode) Object.assign(inspect.HostConfig, { NetworkMode });
    return networkConnectRefusal(network, { name: 'web', inspect });
  };

  it.each(['network', 'egress-network', 'something'])(
    'keeps ordinary containers off a managed network of the component %s',
    (component) => {
      const labels = {
        [resourceLabels.managed]: 'true',
        [resourceLabels.component]: component,
      };
      expect(refusal(networkWith({}, labels))).toMatch(/Rebroid manages/);
    },
  );

  it.each([
    ['the host network', { Name: 'host', Driver: 'host' }, /host network/],
    ['no network', { Name: 'none', Driver: 'null' }, /none network/],
    ['the ingress network', { Ingress: true, Scope: 'swarm' }, /its services/],
    ['a network of services only', { Scope: 'swarm' }, /Only services/],
  ])('refuses %s', (_, fields, message) => {
    expect(refusal(networkWith(fields))).toMatch(message);
  });

  it.each([
    ['host', /network of its host/],
    ['none', /created without a network/],
    ['container:vpn', /network of another container/],
  ])('refuses a container of the mode %s', (mode, message) => {
    expect(refusal(networkWith(), mode)).toMatch(message);
  });

  it('takes the default bridge and a network open to every container', () => {
    expect(refusal(networkWith({ Name: 'bridge' }))).toBeNull();
    expect(refusal(networkWith(), 'default')).toBeNull();
    expect(
      refusal(networkWith({ Scope: 'swarm', Attachable: true }), 'shop'),
    ).toBeNull();
  });
});

describe(connectionRefusal.name, () => {
  const Config = [
    { Subnet: '172.20.0.0/16', Gateway: '172.20.0.1' },
    { Subnet: 'fd00:20::/64' },
  ];

  it.each([
    [{ ipv4Address: '172.21.0.9' }, '172.21.0.9 is outside the subnets of'],
    [{ ipv4Address: '172.20.0.0' }, '172.20.0.0 is reserved in shop'],
    [{ ipv4Address: '172.20.0.1' }, '172.20.0.1 is the gateway of shop.'],
    [{ ipv4Address: '172.20.0' }, '172.20.0 is not an IPv4 address.'],
    [
      { ipv4Address: '172.20.0.9', ipv6Address: 'fd00:21::9' },
      'fd00:21::9 is outside the subnets of shop.',
    ],
  ])('refuses %j', (connection, message) => {
    expect(
      connectionRefusal(networkWith({ IPAM: { Config } }), {
        ...anywhere,
        ...connection,
      }),
    ).toContain(message);
  });

  it('refuses an address where there is no subnet for it', () => {
    expect(
      connectionRefusal(networkWith(), {
        ...anywhere,
        ipv6Address: 'fd00:20::9',
      }),
    ).toMatch(/^shop has no IPv6 subnet/);
  });

  it('takes addresses and names inside the subnets', () => {
    expect(
      connectionRefusal(networkWith({ IPAM: { Config } }), {
        ipv4Address: '172.20.0.9',
        ipv6Address: 'fd00:20::9',
        aliases: ['store'],
      }),
    ).toBeNull();
  });

  it('gives neither addresses nor names on the default bridge', () => {
    const bridge = networkWith({
      Name: 'docker0',
      Options: { 'com.docker.network.bridge.default_bridge': 'true' },
    });
    expect(connectionRefusal(bridge, anywhere)).toBeNull();
    expect(
      connectionRefusal(bridge, { ...anywhere, ipv4Address: '172.20.0.9' }),
    ).toMatch(/Leave the address empty/);
    expect(
      connectionRefusal(bridge, { ...anywhere, aliases: ['store'] }),
    ).toMatch(/Leave the other names empty/);
  });
});

it('asks only for what was chosen', () => {
  expect(endpointSettingsOf(anywhere)).toEqual({});
  expect(
    endpointSettingsOf({ ...anywhere, ipv6Address: 'fd00:20::9' }),
  ).toEqual({ IPAMConfig: { IPv6Address: 'fd00:20::9' } });
});

describe(connectFailure.name, () => {
  const failure = (statusCode: number, message: string) =>
    connectFailure(Object.assign(new Error(message), { statusCode }), {
      container: 'web',
      network: 'shop',
    });

  it.each([
    [
      403,
      'endpoint with name web already exists in network shop',
      /already attached/,
    ],
    [403, 'Address already in use', /address is already in use on shop/],
    [
      500,
      'IPAM error: requested ip address 10.89.0.9 is already allocated to container ID 1',
      /address is already in use on shop/,
    ],
    [
      500,
      'driver failed programming external connectivity: Bind for 0.0.0.0:80 failed: port is already allocated',
      /A port that web publishes/,
    ],
    [
      500,
      'failed to listen on TCP socket: listen tcp4 0.0.0.0:80: bind: address already in use',
      /A port that web publishes/,
    ],
    [
      400,
      'user specified IP address is supported only when connecting to networks with user configured subnets',
      /chose the subnet of shop itself/,
    ],
    [
      400,
      'no configured subnet or ip range contain the IP address 172.20.0.9',
      /does not give out this address/,
    ],
    [
      500,
      'requested static ip 10.89.1.9 not in any subnet on network shop',
      /does not give out this address/,
    ],
  ])('explains %i %s', (statusCode, message, text) => {
    const explained = failure(statusCode, message);
    expect(explained).toBeInstanceOf(EngineError);
    expect(explained).toMatchObject({
      kind: 'conflict',
      message: expect.stringMatching(text),
    });
  });

  it('leaves every other failure as it is', () => {
    for (const statusCode of [404, 403, 500])
      expect(failure(statusCode, 'internal detail')).toMatchObject({
        statusCode,
      });
  });
});
