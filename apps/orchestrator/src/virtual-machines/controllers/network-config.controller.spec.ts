import { updateNetworkConfigSchema } from '@rebroid/core/virtual-machines/networks';
import type { NetworkConfigService } from '../networks/network-config.service';
import type { Caller } from '../scope/caller';
import { natNetwork } from '../testing/fake-network-config';
import { requestValidation } from '../testing/request-validation';
import { NetworkConfigController } from './network-config.controller';

const caller: Caller = { userId: 'admin', scope: 'all' };
const settings = {
  forward: { mode: 'nat', device: ' ', interfaces: [], natPorts: null },
  bridge: { name: '', stp: true, delay: null },
  mtu: null,
  domain: { name: ' lab ', localOnly: false },
  ips: [
    {
      family: 'ipv4',
      address: ' 10.0.0.1',
      prefix: 24,
      dhcp: {
        ranges: [],
        hosts: [
          { mac: '52:54:00:AA:BB:CC ', name: '', ip: '10.0.0.3' },
          { mac: '', name: 'printer', ip: '10.0.0.4' },
        ],
      },
    },
    { family: 'ipv6', address: 'fd00::1', prefix: 64, dhcp: null },
  ],
  dns: { enabled: true, forwarders: [], hosts: [] },
  portGroups: [],
  bandwidth: { inbound: null, outbound: null },
};

const passedOn = async (body: unknown) => {
  const update = jest.fn();
  const controller = new NetworkConfigController({
    update,
  } as unknown as NetworkConfigService);
  await controller.update(
    caller,
    natNetwork,
    await requestValidation().transform(body, {
      type: 'body',
      schema: updateNetworkConfigSchema,
    }),
  );
  expect(update).toHaveBeenCalledWith(caller, natNetwork, expect.anything());
  return (update.mock.calls as unknown[][])[0][2];
};

describe('NetworkConfigController', () => {
  it('hands on emptied fields as null, trimmed text and lower case MAC addresses', async () => {
    const [ipv4, ipv6] = settings.ips;
    await expect(
      passedOn({ expectedRevision: 'r', settings }),
    ).resolves.toEqual({
      expectedRevision: 'r',
      settings: {
        ...settings,
        forward: { ...settings.forward, device: null },
        bridge: { ...settings.bridge, name: null },
        domain: { name: 'lab', localOnly: false },
        ips: [
          {
            ...ipv4,
            address: '10.0.0.1',
            dhcp: {
              ranges: [],
              hosts: [
                { mac: '52:54:00:aa:bb:cc', name: null, ip: '10.0.0.3' },
                { mac: null, name: 'printer', ip: '10.0.0.4' },
              ],
            },
          },
          ipv6,
        ],
      },
    });
  });

  it('hands on an emptied domain name as null', async () => {
    const domain = { name: ' ', localOnly: true };
    await expect(
      passedOn({ expectedRevision: 'r', settings: { ...settings, domain } }),
    ).resolves.toMatchObject({
      settings: { domain: { name: null, localOnly: true } },
    });
  });

  it('hands on XML as it is', async () => {
    const change = { expectedRevision: 'r', xml: ' <network/>\n' };
    await expect(passedOn(change)).resolves.toEqual(change);
  });
});
