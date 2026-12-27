import pLimit from 'p-limit';
import { adapterLogger } from '../log';
import type { HostCalls } from '../connection/host-call';
import { hostDevice } from '../xml/host-device';
import {
  DomainXMLFlags,
  ConnectListAllNodeDeviceFlags,
  DomainDefineFlags,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';

import { libvirtErrorKind } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import type {
  DiscardDifferences,
  LibvirtMachineDefinitionPort,
  MachineDefinition,
  MachineDefinitionChange,
  MachineDefinitionOutcome,
} from '../contracts/libvirt-machine-definition';
import { domainXml, readDomainXml } from '../inventory/domain-xml';
import {
  READ_CONCURRENCY,
  findMachine,
  xmlReader,
} from '../inventory/read-calls';
import { subjectOf, uuidBytes } from '../inventory/uuid';
import { assertImageStaysInPools } from '../storage/disk-image';
import {
  definitionRevision,
  editDefinitionXml,
  readDefinitionXml,
} from '../xml/machine-definition-xml';
import { restoreDomainSecrets } from '../xml/full-domain-xml';
import { XmlParseError } from '../xml/xml-document';
import { runningDifferences } from './definition-differences';

const logger = adapterLogger('LibvirtMachineDefinition');

const parsed = xmlReader(logger, "A machine's XML could not be read.");

/** The stored definition including the secrets a redefinition must keep. */
const STORED_WITH_SECRETS = DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE;

/** The running configuration without its runtime-only parts, with the secrets a definition must keep. */
const RUNNING_WITH_SECRETS = DomainXMLFlags.MIGRATABLE | DomainXMLFlags.SECURE;

/** What libvirt says when it refuses the definition itself rather than failing to work. */
const rejectionCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_XML_ERROR,
  ErrorNumber.ERR_XML_DETAIL,
  ErrorNumber.ERR_XML_INVALID_SCHEMA,
  ErrorNumber.ERR_INVALID_ARG,
  ErrorNumber.ERR_CONFIG_UNSUPPORTED,
]);

const isRejection = (error: unknown): boolean =>
  error instanceof LibvirtError && rejectionCodes.has(error.code);

const definitionOf = (
  xml: string,
  persistent: boolean,
  running: boolean,
): MachineDefinition => {
  try {
    return {
      revision: definitionRevision(xml),
      ...readDefinitionXml(xml),
      persistent,
      running,
    };
  } catch (error) {
    if (!(error instanceof XmlParseError)) throw error;
    // The XML may hold a console password: the parser's text is not logged.
    logger.warn("A machine's XML could not be read.");
    throw new LibvirtAdapterError('Failed');
  }
};

/** A disk that uses a volume of a pool. Without a format libvirt reads it as raw. */
interface VolumeDisk {
  pool: string;
  volume: string;
  format: string;
}

const volumeDisks = (xml: string): VolumeDisk[] =>
  readDefinitionXml(xml).devices.flatMap(({ kind, fields }) =>
    kind === 'disk' && fields.sourceType === 'volume'
      ? [
          {
            pool: String(fields.pool),
            volume: String(fields.volume),
            format: String(fields.format ?? 'raw'),
          },
        ]
      : [],
  );

const volumeDiskKey = ({ pool, volume, format }: VolumeDisk) =>
  JSON.stringify([pool, volume, format]);

/**
 * `LibvirtMachineDefinitionPort` on the host's lanes. A read is one call on
 * `read`; an edit is one on `change` that reads the stored definition (with its
 * secrets, so a redefinition keeps them), checks the revision, edits and
 * defines once.
 */
export class LibvirtMachineDefinitionService implements LibvirtMachineDefinitionPort {
  constructor(private readonly host: HostCalls) {}

  async hostDevices(ref: MachineRef, signal?: AbortSignal) {
    return this.host.call(
      { procedure: 'connectListAllNodeDevices', lane: 'read', signal },
      async (client, callSignal) => {
        const flags = ConnectListAllNodeDeviceFlags;
        const { devices } = await client.connectListAllNodeDevices(
          {
            needResults: 1,
            flags: flags.CAP_PCI_DEV | flags.CAP_USB_DEV | flags.CAP_MDEV,
          },
          { signal: callSignal },
        );
        const items = await pLimit(READ_CONCURRENCY).map(
          devices,
          async ({ name }) => {
            try {
              const { xml } = await client.nodeDeviceGetXmlDesc(
                { name, flags: 0 },
                { signal: callSignal },
              );
              return hostDevice(name, xml);
            } catch (error) {
              if (
                error instanceof LibvirtError &&
                error.code === ErrorNumber.ERR_NO_NODE_DEVICE
              )
                return null;
              throw error;
            }
          },
        );
        return items.filter((item) => item !== null);
      },
    );
  }

  async read(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineDefinition> {
    const uuid = uuidBytes(ref.uuid);
    return this.host.call(
      { procedure: 'domainGetXmlDesc', lane: 'read', signal },
      async (client, callSignal) => {
        const { dom, persistent, xml } = await this.load(
          client,
          uuid,
          callSignal,
          readDomainXml,
        );
        return definitionOf(xml, persistent, dom.id >= 0);
      },
    );
  }

  async preview(
    ref: MachineRef,
    change: MachineDefinitionChange,
    signal?: AbortSignal,
  ): ReturnType<LibvirtMachineDefinitionPort['preview']> {
    return this.host.call(
      { procedure: 'domainGetXmlDesc', lane: 'read', signal },
      async (client, callSignal) => {
        const { dom, persistent, xml } = await this.load(
          client,
          uuidBytes(ref.uuid),
          callSignal,
          readDomainXml,
        );
        if (!persistent) throw new LibvirtAdapterError('Unsupported');
        if (definitionRevision(xml) !== change.expectedRevision)
          return { status: 'stale' };
        const publicXml = await readDomainXml(
          client,
          { dom, flags: DomainXMLFlags.INACTIVE },
          callSignal,
        );
        try {
          if (change.domainXml !== undefined)
            restoreDomainSecrets(xml, publicXml, change.domainXml);
          const base = change.domainXml ?? publicXml;
          const edit = editDefinitionXml(base, change);
          if (edit.errors.length)
            return { status: 'invalid', errors: edit.errors };
          const output = edit.xml ?? base;
          return {
            xml: output,
            definition: {
              ...definitionOf(output, persistent, dom.id >= 0),
              revision: change.expectedRevision,
            },
          };
        } catch (error) {
          if (!(error instanceof XmlParseError)) throw error;
          return {
            status: 'invalid',
            errors: [
              { deviceId: null, field: 'domainXml', code: 'xml_invalid' },
            ],
          };
        }
      },
    );
  }

  async apply(
    ref: MachineRef,
    change: MachineDefinitionChange,
    signal?: AbortSignal,
  ): Promise<MachineDefinitionOutcome> {
    const uuid = uuidBytes(ref.uuid);
    return this.host.call(
      {
        procedure: 'domainDefineXmlFlags',
        lane: 'change',
        subject: subjectOf(ref.uuid),
        signal,
      },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const { dom, persistent, xml } = await this.load(
          client,
          uuid,
          callSignal,
          domainXml,
        );
        // A transient machine has no stored definition to edit.
        if (!persistent) throw new LibvirtAdapterError('Unsupported');
        if (definitionRevision(xml) !== change.expectedRevision) {
          return { status: 'stale' };
        }
        const running = dom.id >= 0;
        let edit;
        try {
          const base =
            change.domainXml === undefined
              ? xml
              : restoreDomainSecrets(
                  xml,
                  await domainXml(
                    client,
                    { dom, flags: DomainXMLFlags.INACTIVE },
                    callSignal,
                  ),
                  change.domainXml,
                );
          edit = editDefinitionXml(base, change);
          if (
            change.domainXml !== undefined &&
            edit.xml === null &&
            !edit.errors.length
          )
            edit.xml = base;
        } catch (error) {
          if (!(error instanceof XmlParseError)) throw error;
          if (change.domainXml !== undefined)
            return {
              status: 'invalid',
              errors: [
                { deviceId: null, field: 'domainXml', code: 'xml_invalid' },
              ],
            };
          logger.warn("A machine's XML could not be edited.");
          throw new LibvirtAdapterError('Failed');
        }
        if (edit.errors.length > 0) {
          return { status: 'invalid', errors: edit.errors };
        }
        // The XML that an administrator writes names its images and their formats itself.
        if (edit.xml !== null && change.domainXml === undefined) {
          await this.assertNewDisksStayInPools(
            client,
            { before: xml, after: edit.xml },
            callSignal,
          );
        }
        if (edit.xml === null) {
          return {
            status: 'applied',
            definition: definitionOf(xml, true, running),
            appliesAt: 'already',
          };
        }
        try {
          await client.domainDefineXmlFlags(
            { xml: edit.xml, flags: DomainDefineFlags.VALIDATE },
            options,
          );
        } catch (error) {
          if (!isRejection(error)) throw error;
          logger.warn(
            `Host ${ref.hostId} refused a definition: ${error instanceof LibvirtError ? error.code : 'invalid'}`,
          );
          return {
            status: 'invalid',
            errors: [{ deviceId: null, field: null, code: 'rejected' }],
          };
        }
        const after = await domainXml(
          client,
          { dom, flags: STORED_WITH_SECRETS },
          callSignal,
        );
        return {
          status: 'applied',
          definition: definitionOf(after, true, running),
          appliesAt: running ? 'next-start' : 'already',
        };
      },
    );
  }

  /** Both sides are read with their secrets, so that a replaced console password counts. Only names leave this. */
  discardDifferences(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<DiscardDifferences> {
    return this.host.call(
      { procedure: 'domainGetXmlDesc', lane: 'read', signal },
      async (client, callSignal) => {
        const { dom, persistent, xml } = await this.load(
          client,
          uuidBytes(ref.uuid),
          callSignal,
          readDomainXml,
        );
        if (!persistent) throw new LibvirtAdapterError('Unsupported');
        const revision = definitionRevision(xml);
        if (dom.id < 0) return { revision, differences: [] };
        const runningXml = await readDomainXml(
          client,
          { dom, flags: RUNNING_WITH_SECRETS },
          callSignal,
        );
        return {
          revision,
          differences: parsed(() => runningDifferences(runningXml, xml)),
        };
      },
    );
  }

  async discardPending(
    ref: MachineRef,
    expectedRevision: string,
    signal?: AbortSignal,
  ): Promise<MachineDefinitionOutcome> {
    const uuid = uuidBytes(ref.uuid);
    return this.host.call(
      {
        procedure: 'domainDefineXmlFlags',
        lane: 'change',
        subject: subjectOf(ref.uuid),
        signal,
      },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const { dom, persistent, xml } = await this.load(
          client,
          uuid,
          callSignal,
          domainXml,
        );
        if (!persistent) throw new LibvirtAdapterError('Unsupported');
        if (definitionRevision(xml) !== expectedRevision)
          return { status: 'stale' };
        const running = dom.id >= 0;
        if (!running)
          return {
            status: 'applied',
            definition: definitionOf(xml, true, false),
            appliesAt: 'already',
          };
        const runningXml = await domainXml(
          client,
          { dom, flags: RUNNING_WITH_SECRETS },
          callSignal,
        );
        try {
          await client.domainDefineXmlFlags(
            { xml: runningXml, flags: DomainDefineFlags.VALIDATE },
            options,
          );
        } catch (error) {
          if (!isRejection(error)) throw error;
          logger.warn(
            `Host ${ref.hostId} refused the running definition: ${error instanceof LibvirtError ? error.code : 'invalid'}`,
          );
          return {
            status: 'invalid',
            errors: [{ deviceId: null, field: null, code: 'rejected' }],
          };
        }
        const after = await domainXml(
          client,
          { dom, flags: STORED_WITH_SECRETS },
          callSignal,
        );
        return {
          status: 'applied',
          definition: definitionOf(after, true, running),
          appliesAt: 'already',
        };
      },
    );
  }

  /** Checks the image of every pool volume that a disk did not have before, in the format chosen for it. */
  private async assertNewDisksStayInPools(
    client: LibvirtClient,
    { before, after }: { before: string; after: string },
    signal: AbortSignal,
  ) {
    const known = new Set(volumeDisks(before).map(volumeDiskKey));
    for (const disk of volumeDisks(after)) {
      if (known.has(volumeDiskKey(disk))) continue;
      try {
        const { pool } = await client.storagePoolLookupByName(
          { name: disk.pool },
          { signal },
        );
        const { vol } = await client.storageVolLookupByName(
          { pool, name: disk.volume },
          { signal },
        );
        await assertImageStaysInPools(client, vol, disk.format, signal);
      } catch (error) {
        // libvirt keeps a disk whose volume is missing and refuses to start the machine.
        if (libvirtErrorKind(error) !== 'NotFound') throw error;
      }
    }
  }

  /** The domain and the XML the editor works on: the stored definition, or the live one of a transient machine. */
  private async load(
    client: LibvirtClient,
    uuid: Uint8Array,
    signal: AbortSignal,
    xmlOf: typeof domainXml,
  ): Promise<{ dom: NonnullDomain; persistent: boolean; xml: string }> {
    const { dom, persistent } = await findMachine(client, uuid, signal);
    const xml = await xmlOf(
      client,
      {
        dom,
        flags: persistent ? STORED_WITH_SECRETS : DomainXMLFlags.SECURE,
      },
      signal,
    );
    return { dom, persistent, xml };
  }
}
