import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { NetworkRef } from '../../libvirt/contracts/libvirt-network';
import type {
  LibvirtNetworkConfigPort,
  LibvirtNetworkConfigXml,
  NetworkSettings,
} from '../../libvirt/contracts/libvirt-network-config';

/** `a-nat` of `seedHosts(['a', 'b'])`, which hands out 192.168.151.10–200. */
export const natNetwork: NetworkRef = {
  hostId: 'a',
  uuid: 'a1000000-0000-4000-8000-000000000001',
};

const natSettings: NetworkSettings = {
  forward: { mode: 'nat', device: null, interfaces: [], natPorts: null },
  bridge: { name: 'virbr-a1', stp: true, delay: 0 },
  mtu: null,
  domain: { name: null, localOnly: false },
  ips: [
    {
      family: 'ipv4',
      address: '192.168.151.1',
      prefix: 24,
      dhcp: {
        ranges: [{ start: '192.168.151.10', end: '192.168.151.200' }],
        hosts: [],
      },
    },
  ],
  dns: { enabled: true, forwarders: [], hosts: [] },
  portGroups: [],
  bandwidth: { inbound: null, outbound: null },
};

const settingsOf = (document: string) =>
  JSON.parse(document) as NetworkSettings;

/** Stands in for the adapter's XML codec: a document is its settings as JSON. */
export const fakeNetworkConfigXml: LibvirtNetworkConfigXml = {
  readSettings: settingsOf,
  applySettings: (_document, settings) => JSON.stringify(settings),
  keepIdentity: (document) => document,
  liveUpdatesBetween: () => null,
};

/** The stored definition of `natNetwork`, which is not running, behind `LIBVIRT_NETWORK_CONFIG`. */
export class FakeNetworkConfig implements LibvirtNetworkConfigPort {
  document = JSON.stringify(natSettings);
  /** Runs before each definition is stored. */
  beforeDefine: () => Promise<void> = () => Promise.resolve();

  /** The MAC addresses that have a fixed address. */
  reserved(): (string | null)[] {
    return settingsOf(this.document).ips.flatMap(
      ({ dhcp }) => dhcp?.hosts.map(({ mac }) => mac) ?? [],
    );
  }

  read(ref: NetworkRef) {
    if (ref.uuid.toLowerCase() !== natNetwork.uuid) {
      return Promise.reject(new LibvirtAdapterError('NotFound'));
    }
    return Promise.resolve({
      name: 'a-nat',
      active: false,
      config: this.document,
      live: null,
    });
  }

  async define(_ref: NetworkRef, document: string) {
    await this.beforeDefine();
    this.document = document;
  }

  applyLive() {
    return Promise.resolve();
  }

  dhcpLeases() {
    return Promise.resolve([]);
  }
}
