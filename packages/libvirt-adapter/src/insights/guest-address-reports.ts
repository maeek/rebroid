import {
  DomainInterfaceAddressesSource,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import type {
  GuestAddressReport,
  GuestAddressSource,
} from '../contracts/libvirt-machine-insights';
import { guestInterfacesOf } from './guest-info';
import { optionalAnswer } from './optional-answer';

const sourceCodes: Readonly<Record<GuestAddressSource, number>> = {
  agent: DomainInterfaceAddressesSource.AGENT,
  lease: DomainInterfaceAddressesSource.LEASE,
  arp: DomainInterfaceAddressesSource.ARP,
};

/** The addresses one source knows of a running machine. `agent` waits for the guest: read it on `slow`. */
export const readGuestAddresses = async (
  client: LibvirtClient,
  dom: NonnullDomain,
  source: GuestAddressSource,
  signal: AbortSignal,
): Promise<GuestAddressReport> => {
  const read = await optionalAnswer(() =>
    client.domainInterfaceAddresses(
      { dom, source: sourceCodes[source], flags: 0 },
      { signal },
    ),
  );
  return {
    source,
    status: read ? 'ok' : 'unavailable',
    interfaces: read ? guestInterfacesOf(read.ifaces) : [],
  };
};
