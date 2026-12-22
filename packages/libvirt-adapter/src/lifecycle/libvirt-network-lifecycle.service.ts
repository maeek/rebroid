import type { LibvirtClient, NonnullNetwork } from '@rebroid/libvirt-rpc';
import type { HostCalls } from '../connection/host-call';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostId } from '../contracts/libvirt-host';
import type {
  NetworkDefinition,
  NetworkRef,
} from '../contracts/libvirt-network';
import type { LibvirtNetworkLifecyclePort } from '../contracts/libvirt-network-lifecycle.port';
import { formatUuid, subjectOf, uuidBytes } from '../inventory/uuid';
import { networkDefinitionXml } from './network-definition-xml';

type NetworkCall = (
  client: LibvirtClient,
  net: NonnullNetwork,
  signal: AbortSignal,
) => Promise<unknown>;

/**
 * `LibvirtNetworkLifecyclePort` on the host's lanes. Each action is one call
 * on the `change` lane (30 s deadline): look the network up by UUID,
 * check that the action applies to its state, then make the one libvirt call.
 * Starting an active network and stopping an inactive one are `InvalidState`,
 * decided here so every hypervisor driver reports them the same way.
 */
export class LibvirtNetworkLifecycleService implements LibvirtNetworkLifecyclePort {
  constructor(private readonly host: HostCalls) {}

  start(ref: NetworkRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'networkCreate',
      false,
      (client, net, callSignal) =>
        client.networkCreate({ net }, { signal: callSignal }),
      signal,
    );
  }

  stop(ref: NetworkRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'networkDestroy',
      true,
      (client, net, callSignal) =>
        client.networkDestroy({ net }, { signal: callSignal }),
      signal,
    );
  }

  setAutostart(
    ref: NetworkRef,
    enabled: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.act(
      ref,
      'networkSetAutostart',
      null,
      (client, net, callSignal) =>
        client.networkSetAutostart(
          { net, autostart: enabled ? 1 : 0 },
          { signal: callSignal },
        ),
      signal,
    );
  }

  async define(
    hostId: HostId,
    definition: NetworkDefinition,
    signal?: AbortSignal,
  ): Promise<string> {
    const xml = networkDefinitionXml(definition);
    return this.host.call(
      {
        procedure: 'networkDefineXml',
        lane: 'change',
        subject: 'network-create',
        signal,
      },
      async (client, callSignal) => {
        const { net } = await client.networkDefineXml(
          { xml },
          { signal: callSignal },
        );
        return formatUuid(net.uuid);
      },
    );
  }

  remove(ref: NetworkRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'networkUndefine',
      false,
      (client, net, callSignal) =>
        client.networkUndefine({ net }, { signal: callSignal }),
      signal,
    );
  }

  /** `requiredActive` is the state the action needs; null when any state fits. */
  private async act(
    ref: NetworkRef,
    procedure: string,
    requiredActive: boolean | null,
    call: NetworkCall,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const uuid = uuidBytes(ref.uuid);
    await this.host.call(
      { procedure, lane: 'change', subject: subjectOf(ref.uuid), signal },
      async (client, callSignal) => {
        const { net } = await client.networkLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
        if (requiredActive !== null) {
          const { active } = await client.networkIsActive(
            { net },
            { signal: callSignal },
          );
          if ((active !== 0) !== requiredActive) {
            throw new LibvirtAdapterError('InvalidState');
          }
        }
        await call(client, net, callSignal);
      },
    );
  }
}
