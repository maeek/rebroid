import { Injectable } from '@nestjs/common';
import {
  NetworkUpdateCommand,
  NetworkUpdateFlags,
  NetworkUpdateSection,
  NetworkXMLFlags,
  type LibvirtClient,
  type NonnullNetwork,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { NetworkRef } from '../contracts/libvirt-network';
import type {
  LibvirtNetworkConfigPort,
  NetworkDhcpLease,
  NetworkDocuments,
  NetworkLiveUpdate,
} from '../contracts/libvirt-network-config';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { networkHandle } from '../inventory/handles';
import { speculative, together } from '../inventory/read-calls';
import { formatUuid, uuidBytes } from '../inventory/uuid';

/** libvirt's internal feature number: the daemon reads `command` and `section` in API order. */
const FEATURE_NETWORK_UPDATE_HAS_CORRECT_ORDER = 16;

const commands: Record<NetworkLiveUpdate['command'], number> = {
  add: NetworkUpdateCommand.ADD_LAST,
  delete: NetworkUpdateCommand.DELETE,
  modify: NetworkUpdateCommand.MODIFY,
};

const sections: Record<NetworkLiveUpdate['section'], number> = {
  'dhcp-host': NetworkUpdateSection.IP_DHCP_HOST,
  'dhcp-range': NetworkUpdateSection.IP_DHCP_RANGE,
  'dns-host': NetworkUpdateSection.DNS_HOST,
  portgroup: NetworkUpdateSection.PORTGROUP,
};

/** libvirt's lease address types. */
const LEASE_IPV6 = 1;

const isoOf = (seconds: bigint): string | null =>
  seconds > 0n ? new Date(Number(seconds) * 1000).toISOString() : null;

/**
 * `LibvirtNetworkConfigPort` on the host registry's call pool. Reads are one
 * read call and one round trip each; defining and live updates are lifecycle
 * calls.
 */
@Injectable()
export class LibvirtNetworkConfigService implements LibvirtNetworkConfigPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  read(ref: NetworkRef, signal?: AbortSignal): Promise<NetworkDocuments> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'networkGetXmlDesc', kind: 'read', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const net = networkHandle(uuidBytes(ref.uuid));
        // Only an active network has a live side; one that is off ignores this read.
        const running = speculative(
          client.networkGetXmlDesc({ net, flags: 0 }, options),
        );
        const [{ name }, { active }, { xml: config }] = await together([
          this.lookup(client, ref, callSignal),
          client.networkIsActive({ net }, options),
          client.networkGetXmlDesc(
            { net, flags: NetworkXMLFlags.INACTIVE },
            options,
          ),
        ]);
        const live = active !== 0 ? (await running).xml : null;
        return { name, active: active !== 0, config, live };
      },
    );
  }

  define(ref: NetworkRef, xml: string, signal?: AbortSignal): Promise<void> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'networkDefineXml', kind: 'lifecycle', signal },
      async (client, callSignal) => {
        await this.lookup(client, ref, callSignal);
        const { net } = await client.networkDefineXml(
          { xml },
          { signal: callSignal },
        );
        if (formatUuid(net.uuid) !== ref.uuid.toLowerCase()) {
          // The XML named another network: libvirt defined that one instead.
          throw new LibvirtAdapterError('Failed');
        }
      },
    );
  }

  applyLive(
    ref: NetworkRef,
    updates: readonly NetworkLiveUpdate[],
    signal?: AbortSignal,
  ): Promise<void> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'networkUpdate', kind: 'lifecycle', signal },
      async (client, callSignal) => {
        const net = await this.lookup(client, ref, callSignal);
        const { supported } = await client.connectSupportsFeature(
          { feature: FEATURE_NETWORK_UPDATE_HAS_CORRECT_ORDER },
          { signal: callSignal },
        );
        for (const update of updates) {
          const command = commands[update.command];
          const section = sections[update.section];
          // Daemons before libvirt 1.2.6 read the two arguments the other way round.
          await client.networkUpdate(
            {
              net,
              command: supported ? command : section,
              section: supported ? section : command,
              parentIndex: update.parentIndex,
              xml: update.xml,
              flags: NetworkUpdateFlags.LIVE,
            },
            { signal: callSignal },
          );
        }
      },
    );
  }

  dhcpLeases(
    ref: NetworkRef,
    signal?: AbortSignal,
  ): Promise<NetworkDhcpLease[]> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'networkGetDhcpLeases', kind: 'read', signal },
      async (client, callSignal) => {
        const net = networkHandle(uuidBytes(ref.uuid));
        const { leases } = await client.networkGetDhcpLeases(
          { net, mac: null, needResults: 1, flags: 0 },
          { signal: callSignal },
        );
        return leases.map((lease) => ({
          interfaceName: lease.iface,
          family: lease.type === LEASE_IPV6 ? 'ipv6' : 'ipv4',
          ip: lease.ipaddr,
          prefix: lease.prefix,
          mac: lease.mac?.toLowerCase() ?? null,
          hostname: lease.hostname || null,
          clientId: lease.clientid || null,
          expiresAt: isoOf(lease.expirytime),
        }));
      },
    );
  }

  private async lookup(
    client: LibvirtClient,
    ref: NetworkRef,
    signal: AbortSignal,
  ): Promise<NonnullNetwork> {
    const uuid = uuidBytes(ref.uuid);
    const { net } = await client.networkLookupByUuid({ uuid }, { signal });
    return net;
  }
}
