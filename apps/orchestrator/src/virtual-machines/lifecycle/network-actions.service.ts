import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { HostId } from '../../libvirt/contracts/libvirt-host';
import type { NetworkRef } from '../../libvirt/contracts/libvirt-network';
import {
  LIBVIRT_NETWORK_LIFECYCLE,
  type LibvirtNetworkLifecyclePort,
} from '../../libvirt/contracts/libvirt-network-lifecycle.port';
import type { NetworkSummary } from '../../libvirt/contracts/libvirt-network';
import type { HostReadStatus } from '../inventory/inventory-read-types';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { errorBody } from '../../common/errors/error-body';
import type { Caller } from '../scope/caller';
import { HostChangeRunner } from './host-change-runner';
import {
  checkNetworkDefinition,
  type NetworkDefinitionInput,
  type NetworkDefinitionProblem,
} from './network-definition.rules';

export const networkPowerActions = ['start', 'stop', 'restart'] as const;
export type NetworkPowerAction = (typeof networkPowerActions)[number];

export interface NetworkActionResult {
  host: HostReadStatus;
  network: NetworkSummary;
}

const problemFields: Record<NetworkDefinitionProblem, string> = {
  name: 'name',
  bridge: 'bridge',
  address: 'ipv4.address',
  prefix: 'ipv4.prefix',
  dhcp: 'ipv4.dhcp',
};

export interface NetworkCreateResult extends NetworkActionResult {
  /** Steps after defining that failed; the network exists either way. */
  incomplete: ('start' | 'autostart')[];
}

/**
 * Starts and stops networks and sets their autostart. Networks are host-level
 * objects, so every call is for the `all` scope only (the read model refuses
 * other callers before anything reaches libvirt). Every change goes through
 * the `HostChangeRunner`, so a restore refuses it. After the libvirt call the
 * host's networks are read again and the result is the fresh network.
 */
@Injectable()
export class NetworkActionsService {
  constructor(
    @Inject(LIBVIRT_NETWORK_LIFECYCLE)
    private readonly lifecycle: LibvirtNetworkLifecyclePort,
    private readonly model: InventoryReadModel,
    private readonly changes: HostChangeRunner,
  ) {}

  async perform(
    caller: Caller,
    ref: NetworkRef,
    action: NetworkPowerAction,
  ): Promise<NetworkActionResult> {
    return this.run(caller, ref, async () => {
      if (action === 'start') return this.lifecycle.start(ref);
      await this.lifecycle.stop(ref);
      // A restart starts the stored definition, so pending changes take effect.
      if (action === 'restart') await this.lifecycle.start(ref);
    });
  }

  setAutostart(
    caller: Caller,
    ref: NetworkRef,
    enabled: boolean,
  ): Promise<NetworkActionResult> {
    return this.run(caller, ref, () =>
      this.lifecycle.setAutostart(ref, enabled),
    );
  }

  /**
   * Defines a network, then sets its autostart and starts it as asked. The
   * network exists once it is defined, so a failure of a later step is
   * reported in `incomplete` instead of failing the request.
   */
  async create(
    caller: Caller,
    hostId: HostId,
    input: NetworkDefinitionInput & { autostart: boolean; start: boolean },
  ): Promise<NetworkCreateResult> {
    this.model.assertAll(caller);
    const checked = checkNetworkDefinition(input);
    if (!checked.ok) {
      throw new BadRequestException(
        errorBody('validation', 'The network settings are not valid.', {
          fields: [problemFields[checked.problem]],
        }),
      );
    }
    const { definition } = checked;
    const incomplete: NetworkCreateResult['incomplete'] = [];
    const ref = await this.changes.run(
      { kind: 'network-create', hostId },
      async () => {
        const existing = await this.model.readNetworksFresh(caller, hostId);
        if (existing.networks.some(({ name }) => name === definition.name)) {
          throw new ConflictException(
            errorBody(
              'conflict',
              'A network with this name already exists on the host.',
              { fields: ['name'] },
            ),
          );
        }
        const uuid = await this.lifecycle.define(hostId, definition);
        const defined = { hostId, uuid };
        if (input.autostart) {
          await this.lifecycle
            .setAutostart(defined, true)
            .catch(() => incomplete.push('autostart'));
        }
        if (input.start) {
          await this.lifecycle
            .start(defined)
            .catch(() => incomplete.push('start'));
        }
        return defined;
      },
    );
    const { host, network } = await this.model.readNetworkFresh(caller, ref);
    return { host, network, incomplete };
  }

  /** Undefines a stopped network; `InvalidState` (409) while it is active. */
  async remove(caller: Caller, ref: NetworkRef): Promise<void> {
    this.model.assertAll(caller);
    await this.changes.run({ kind: 'network', ...ref }, () =>
      this.lifecycle.remove(ref),
    );
    await this.model.readNetworksFresh(caller, ref.hostId);
  }

  private async run(
    caller: Caller,
    ref: NetworkRef,
    work: () => Promise<void>,
  ): Promise<NetworkActionResult> {
    this.model.assertAll(caller);
    await this.changes.run({ kind: 'network', ...ref }, work);
    return this.model.readNetworkFresh(caller, ref);
  }
}
