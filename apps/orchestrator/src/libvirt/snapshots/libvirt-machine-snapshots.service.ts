import { Injectable, Logger } from '@nestjs/common';
import { mapWithConcurrency } from '../../common/map-with-concurrency';
import {
  DomainSnapshotCreateFlags,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
  type NonnullDomainSnapshot,
} from '@rebroid/libvirt-rpc';
import type { MachineRef } from '../contracts/libvirt-host';
import type {
  LibvirtMachineSnapshotsPort,
  MachineSnapshot,
  SnapshotRequest,
} from '../contracts/libvirt-machine-snapshots';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { domainHandle } from '../inventory/handles';
import { READ_CONCURRENCY, together, xmlReader } from '../inventory/read-calls';
import { uuidBytes } from '../inventory/uuid';
import { bySnapshotAge, snapshotOf, snapshotRequestXml } from './snapshot-xml';

const logger = new Logger('LibvirtMachineSnapshots');

const parsed = xmlReader(logger, "A snapshot's XML could not be read.");

/** Writing or reverting a snapshot copies the guest's memory and can take minutes. */
const snapshotDeadlineMs = 10 * 60_000;

/** Snapshot XML is read without `SECURE`: the domain it embeds then carries no console passwords. */
const publicXml = 0;

/**
 * `LibvirtMachineSnapshotsPort` on the host registry's call pool. Creating,
 * reverting and deleting are lifecycle calls with a long deadline; listing is
 * one read call that asks for the list, then for every snapshot's XML at once.
 */
@Injectable()
export class LibvirtMachineSnapshotsService implements LibvirtMachineSnapshotsPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  list(ref: MachineRef, signal?: AbortSignal): Promise<MachineSnapshot[]> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainListAllSnapshots', kind: 'read', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const dom = domainHandle(uuidBytes(ref.uuid));
        const [{ snapshots }, { result: hasCurrent }] = await together([
          client.domainListAllSnapshots(
            { dom, needResults: 1, flags: 0 },
            options,
          ),
          client.domainHasCurrentSnapshot({ dom, flags: 0 }, options),
        ]);
        const [current, xmls] = await together([
          hasCurrent ? this.currentName(client, dom, callSignal) : null,
          mapWithConcurrency(snapshots, READ_CONCURRENCY, async (snap) => ({
            name: snap.name,
            xml: await this.xmlOf(client, snap, callSignal),
          })),
        ]);
        return xmls
          .map(({ name, xml }) =>
            parsed(() => snapshotOf(xml, name === current)),
          )
          .sort(bySnapshotAge);
      },
    );
  }

  create(
    ref: MachineRef,
    request: SnapshotRequest,
    signal?: AbortSignal,
  ): Promise<MachineSnapshot> {
    return this.registry.call(
      ref.hostId,
      {
        procedure: 'domainSnapshotCreateXml',
        kind: 'lifecycle',
        signal,
        deadlineMs: snapshotDeadlineMs,
      },
      async (client, callSignal) => {
        const dom = await this.domain(client, ref, callSignal);
        const { snap } = await client.domainSnapshotCreateXml(
          {
            dom,
            xmlDesc: snapshotRequestXml(request),
            flags: DomainSnapshotCreateFlags.ATOMIC,
          },
          { signal: callSignal },
        );
        const xml = await this.xmlOf(client, snap, callSignal);
        return parsed(() => snapshotOf(xml, true));
      },
    );
  }

  async revert(
    ref: MachineRef,
    name: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.registry.call(
      ref.hostId,
      {
        procedure: 'domainRevertToSnapshot',
        kind: 'lifecycle',
        signal,
        deadlineMs: snapshotDeadlineMs,
      },
      async (client, callSignal) => {
        const snap = await this.snapshot(client, ref, name, callSignal);
        await client.domainRevertToSnapshot(
          { snap, flags: 0 },
          { signal: callSignal },
        );
      },
    );
  }

  async delete(
    ref: MachineRef,
    name: string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.registry.call(
      ref.hostId,
      {
        procedure: 'domainSnapshotDelete',
        kind: 'lifecycle',
        signal,
        deadlineMs: snapshotDeadlineMs,
      },
      async (client, callSignal) => {
        const snap = await this.snapshot(client, ref, name, callSignal);
        await client.domainSnapshotDelete(
          { snap, flags: 0 },
          { signal: callSignal },
        );
      },
    );
  }

  private async domain(
    client: LibvirtClient,
    ref: MachineRef,
    signal: AbortSignal,
  ): Promise<NonnullDomain> {
    const { dom } = await client.domainLookupByUuid(
      { uuid: uuidBytes(ref.uuid) },
      { signal },
    );
    return dom;
  }

  private async snapshot(
    client: LibvirtClient,
    ref: MachineRef,
    name: string,
    signal: AbortSignal,
  ): Promise<NonnullDomainSnapshot> {
    const dom = await this.domain(client, ref, signal);
    const { snap } = await client.domainSnapshotLookupByName(
      { dom, name, flags: 0 },
      { signal },
    );
    return snap;
  }

  /** The current snapshot's name, or null when it is gone by now. */
  private async currentName(
    client: LibvirtClient,
    dom: NonnullDomain,
    signal: AbortSignal,
  ): Promise<string | null> {
    try {
      const { snap } = await client.domainSnapshotCurrent(
        { dom, flags: 0 },
        { signal },
      );
      return snap.name;
    } catch (error) {
      // The current snapshot can be deleted between the two round trips.
      if (
        error instanceof LibvirtError &&
        error.code === ErrorNumber.ERR_NO_DOMAIN_SNAPSHOT
      )
        return null;
      throw error;
    }
  }

  private async xmlOf(
    client: LibvirtClient,
    snap: NonnullDomainSnapshot,
    signal: AbortSignal,
  ): Promise<string> {
    const { xml } = await client.domainSnapshotGetXmlDesc(
      { snap, flags: publicXml },
      { signal },
    );
    return xml;
  }
}
