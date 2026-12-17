import type { MachineAnnotation } from '../metadata/machine-metadata.rules';
import type { Caller } from '../scope/caller';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import type { VirtualMachineStreamEventDto } from '../dto/inventory-stream.dto';
import { machineSummaryDto } from '../dto/machine.dto';
import type {
  HostReadStatus,
  InventoryReadEvent,
} from '../inventory/inventory-read-types';
import type { MachineSummary } from '../../libvirt/contracts/libvirt-machine';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import type { ConsoleAutomationView } from '../console/automation/console-automation-state';

/** What a scoped feed needs to know about the world. */
export interface FeedSource {
  isVisible(caller: Caller, ref: MachineRef): boolean;
  annotationOf(ref: MachineRef): MachineAnnotation;
}

const keyOf = (hostId: string, uuid: string) => `${hostId}/${uuid}`;

/**
 * Turns the read model's unscoped events into what one caller may see. It
 * remembers which machines it has shown, so a machine that leaves the
 * caller's scope (or disappears) is announced as removed exactly once, and a
 * machine the caller never saw is never mentioned.
 */
export class ScopedFeed {
  private readonly shown = new Set<string>();

  constructor(
    private readonly caller: Caller,
    private readonly source: FeedSource,
  ) {}

  /** Everything the caller sees now. Call it first, then `translate` each event. */
  snapshot(
    hosts: HostReadStatus[],
    machines: MachineSummary[],
    consoles: readonly { ref: MachineRef; view: ConsoleAutomationView }[] = [],
  ): VirtualMachineStreamEventDto {
    this.shown.clear();
    const visible = machines.filter((machine) => this.visible(machine));
    for (const machine of visible) {
      this.shown.add(keyOf(machine.hostId, machine.uuid));
    }
    const held = consoles.filter(({ ref }) =>
      this.shown.has(keyOf(ref.hostId, ref.uuid)),
    );
    return {
      kind: 'snapshot',
      hosts: hosts.map(hostReadStatusDto),
      machines: visible.map((machine) => this.dto(machine)),
      ...(held.length === 0
        ? {}
        : {
            consoles: held.map(({ ref, view }) => ({
              hostId: ref.hostId,
              uuid: ref.uuid,
              console: { ...view },
            })),
          }),
    };
  }

  /** An automation took or left a machine's console: announced only for a machine this feed has shown. */
  console(
    ref: MachineRef,
    view: ConsoleAutomationView,
  ): VirtualMachineStreamEventDto[] {
    if (!this.shown.has(keyOf(ref.hostId, ref.uuid))) return [];
    return [
      {
        kind: 'console',
        hostId: ref.hostId,
        uuid: ref.uuid,
        console: { ...view },
      },
    ];
  }

  translate(event: InventoryReadEvent): VirtualMachineStreamEventDto[] {
    switch (event.kind) {
      case 'host':
        return [{ kind: 'host', host: hostReadStatusDto(event.host) }];
      case 'host-machines': {
        const hostId = event.host.hostId;
        for (const key of [...this.shown]) {
          if (key.startsWith(`${hostId}/`)) this.shown.delete(key);
        }
        const visible = event.machines.filter((machine) =>
          this.visible(machine),
        );
        for (const machine of visible) {
          this.shown.add(keyOf(machine.hostId, machine.uuid));
        }
        return [
          {
            kind: 'host-machines',
            host: hostReadStatusDto(event.host),
            machines: visible.map((machine) => this.dto(machine)),
          },
        ];
      }
      case 'machine': {
        const key = keyOf(event.machine.hostId, event.machine.uuid);
        if (this.visible(event.machine)) {
          this.shown.add(key);
          return [{ kind: 'machine', machine: this.dto(event.machine) }];
        }
        return this.removal(event.machine.hostId, event.machine.uuid);
      }
      case 'machine-removed':
        return this.removal(event.hostId, event.uuid);
    }
  }

  private removal(
    hostId: string,
    uuid: string,
  ): VirtualMachineStreamEventDto[] {
    if (!this.shown.delete(keyOf(hostId, uuid))) return [];
    return [{ kind: 'machine-removed', hostId, uuid }];
  }

  private visible(machine: MachineSummary) {
    return this.source.isVisible(this.caller, {
      hostId: machine.hostId,
      uuid: machine.uuid,
    });
  }

  private dto(machine: MachineSummary) {
    return machineSummaryDto(
      machine,
      this.source.annotationOf({ hostId: machine.hostId, uuid: machine.uuid }),
    );
  }
}
