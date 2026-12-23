import type { HostCalls } from '../connection/host-call';
import type { MachineRef } from '../contracts/libvirt-host';
import type { GuestAddressReport } from '../contracts/libvirt-machine-insights';
import { readGuestAddresses } from '../insights/guest-address-reports';
import { readDomainXml } from '../inventory/domain-xml';
import { domainHandle } from '../inventory/handles';
import { readMachineXml } from '../inventory/machine-xml';
import { together, xmlReader } from '../inventory/read-calls';
import { subjectOf, uuidBytes } from '../inventory/uuid';
import { adapterLogger } from '../log';
import { rdpAddressesOf } from './guest-address';

/** A guest agent that hangs must not hold up the addresses the host knows. */
const AGENT_DEADLINE_MS = 2_000;

const parsed = xmlReader(
  adapterLogger('LibvirtGuests'),
  "A machine's XML could not be read.",
);

/** What the guest agent says, or nothing when it does not answer. */
const agentAddresses = async (
  host: HostCalls,
  ref: MachineRef,
  signal?: AbortSignal,
): Promise<GuestAddressReport[]> => {
  try {
    return [
      await host.call(
        {
          procedure: 'domainInterfaceAddresses',
          lane: 'slow',
          subject: subjectOf(ref.uuid),
          deadlineMs: AGENT_DEADLINE_MS,
          signal,
        },
        (client, callSignal) =>
          readGuestAddresses(
            client,
            domainHandle(uuidBytes(ref.uuid)),
            'agent',
            callSignal,
          ),
      ),
    ];
  } catch {
    signal?.throwIfAborted();
    return [];
  }
};

/**
 * Where the guest of a running machine may answer RDP, best address first.
 * Only addresses on the machine's own network interfaces count: a guest agent
 * also reports what exists inside the guest alone, such as its bridges.
 */
export const findRdpAddresses = async (
  host: HostCalls,
  ref: MachineRef,
  signal?: AbortSignal,
): Promise<string[]> => {
  const [xml, lease, arp] = await host.call(
    { procedure: 'domainInterfaceAddresses', lane: 'read', signal },
    (client, callSignal) => {
      const dom = domainHandle(uuidBytes(ref.uuid));
      return together([
        readDomainXml(client, { dom, flags: 0 }, callSignal),
        readGuestAddresses(client, dom, 'lease', callSignal),
        readGuestAddresses(client, dom, 'arp', callSignal),
      ]);
    },
  );
  const macs = new Set(
    parsed(() => readMachineXml(xml)).interfaces.map(({ mac }) =>
      mac.toLowerCase(),
    ),
  );
  if (macs.size === 0) return [];
  const reports = [lease, arp, ...(await agentAddresses(host, ref, signal))];
  return rdpAddressesOf(
    reports.map((report) => ({
      ...report,
      interfaces: report.interfaces.filter(
        ({ mac }) => mac !== null && macs.has(mac),
      ),
    })),
  );
};
