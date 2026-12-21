import { Injectable, Logger } from '@nestjs/common';
import {
  DomainSnapshotCreateFlags,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
  type NonnullDomainSnapshot,
} from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import type {
  LibvirtMachineSnapshotsPort,
  MachineSnapshot,
  SnapshotRequest,
} from '../contracts/libvirt-machine-snapshots';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { uuidBytes } from '../inventory/uuid';
import { XmlParseError } from '../xml/xml-document';
import { bySnapshotAge, snapshotOf, snapshotRequestXml } from './snapshot-xml';

const logger = new Logger('LibvirtMachineSnapshots');

/** Writing or reverting a snapshot copies the guest's memory and can take minutes. */
const snapshotDeadlineMs = 10 * 60_000;

/** Snapshot XML is read without `SECURE`: the domain it embeds then carries no console passwords. */
const publicXml = 0;

/**
 * `LibvirtMachineSnapshotsPort` on the host registry's call pool. Creating,
 * reverting and deleting are lifecycle calls with a long deadline; listing is
 * one read call that reads each snapshot's XML.
 */
@Injectable()
export class LibvirtMachineSnapshotsService implements LibvirtMachineSnapshotsPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  list(ref: MachineRef, signal?: AbortSignal): Promise<MachineSnapshot[]> {
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainListAllSnapshots', kind: 'read', signal },
      async (client, callSignal) => {
        const dom = await this.domain(client, ref, callSignal);
        const { snapshots } = await client.domainListAllSnapshots(
          { dom, needResults: 1, flags: 0 },
          { signal: callSignal },
        );
        const current = await this.currentName(client, dom, callSignal);
        const read: MachineSnapshot[] = [];
        for (const snap of snapshots) {
          read.push(
            await this.describe(
              client,
              snap,
              snap.name === current,
              callSignal,
            ),
          );
        }
        return read.sort(bySnapshotAge);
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
        return this.describe(client, snap, true, callSignal);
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

  /** The current snapshot's name, or null when the machine has none. */
  private async currentName(
    client: LibvirtClient,
    dom: NonnullDomain,
    signal: AbortSignal,
  ): Promise<string | null> {
    const { result } = await client.domainHasCurrentSnapshot(
      { dom, flags: 0 },
      { signal },
    );
    if (!result) return null;
    try {
      const { snap } = await client.domainSnapshotCurrent(
        { dom, flags: 0 },
        { signal },
      );
      return snap.name;
    } catch (error) {
      // The current snapshot can be deleted between the two calls.
      if (
        error instanceof LibvirtError &&
        error.code === ErrorNumber.ERR_NO_DOMAIN_SNAPSHOT
      )
        return null;
      throw error;
    }
  }

  private async describe(
    client: LibvirtClient,
    snap: NonnullDomainSnapshot,
    current: boolean,
    signal: AbortSignal,
  ): Promise<MachineSnapshot> {
    const { xml } = await client.domainSnapshotGetXmlDesc(
      { snap, flags: publicXml },
      { signal },
    );
    try {
      return snapshotOf(xml, current);
    } catch (error) {
      if (!(error instanceof XmlParseError)) throw error;
      logger.warn("A snapshot's XML could not be read.");
      throw new LibvirtAdapterError('Failed');
    }
  }
}
