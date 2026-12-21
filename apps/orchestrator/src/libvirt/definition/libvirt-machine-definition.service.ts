import { mapWithConcurrency } from '../../common/map-with-concurrency';
import { hostDevice } from '../xml/host-device';
import { Injectable, Logger } from '@nestjs/common';
import {
  DomainXMLFlags,
  ConnectListAllNodeDeviceFlags,
  DomainDefineFlags,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';

import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import type {
  LibvirtMachineDefinitionPort,
  MachineDefinition,
  MachineDefinitionChange,
  MachineDefinitionOutcome,
} from '../contracts/libvirt-machine-definition';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { domainHandle } from '../inventory/handles';
import { uuidBytes } from '../inventory/uuid';
import {
  definitionRevision,
  editDefinitionXml,
  readDefinitionXml,
} from '../xml/machine-definition-xml';
import { restoreDomainSecrets } from '../xml/full-domain-xml';
import { XmlParseError } from '../xml/xml-document';

const logger = new Logger('LibvirtMachineDefinition');

/** The stored definition including the secrets a redefinition must keep. */
const STORED_WITH_SECRETS = DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE;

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

/**
 * `LibvirtMachineDefinitionPort` on the host registry's call pool. A read is
 * one pooled read; an edit is one pooled lifecycle call that reads the stored
 * definition (with its secrets, so a redefinition keeps them), checks the
 * revision, edits and defines once.
 */
@Injectable()
export class LibvirtMachineDefinitionService implements LibvirtMachineDefinitionPort {
  constructor(private readonly registry: LibvirtHostRegistry) {}

  async hostDevices(ref: MachineRef, signal?: AbortSignal) {
    return this.registry.call(
      ref.hostId,
      { procedure: 'connectListAllNodeDevices', kind: 'read', signal },
      async (client, callSignal) => {
        const flags = ConnectListAllNodeDeviceFlags;
        const { devices } = await client.connectListAllNodeDevices(
          {
            needResults: 1,
            flags: flags.CAP_PCI_DEV | flags.CAP_USB_DEV | flags.CAP_MDEV,
          },
          { signal: callSignal },
        );
        const items = await mapWithConcurrency(devices, 8, async ({ name }) => {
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
        });
        return items.filter((item) => item !== null);
      },
    );
  }

  async read(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineDefinition> {
    const uuid = uuidBytes(ref.uuid);
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', kind: 'read', signal },
      async (client, callSignal) => {
        const { dom, persistent, xml } = await this.load(
          client,
          uuid,
          callSignal,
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
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', kind: 'read', signal },
      async (client, callSignal) => {
        const { dom, persistent, xml } = await this.load(
          client,
          uuidBytes(ref.uuid),
          callSignal,
        );
        if (!persistent) throw new LibvirtAdapterError('Unsupported');
        if (definitionRevision(xml) !== change.expectedRevision)
          return { status: 'stale' };
        const { xml: publicXml } = await client.domainGetXmlDesc(
          { dom, flags: DomainXMLFlags.INACTIVE },
          { signal: callSignal },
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
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainDefineXmlFlags', kind: 'lifecycle', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const { dom, persistent, xml } = await this.load(
          client,
          uuid,
          callSignal,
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
                  (
                    await client.domainGetXmlDesc(
                      { dom, flags: DomainXMLFlags.INACTIVE },
                      options,
                    )
                  ).xml,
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
        const after = await client.domainGetXmlDesc(
          { dom, flags: STORED_WITH_SECRETS },
          options,
        );
        return {
          status: 'applied',
          definition: definitionOf(after.xml, true, running),
          appliesAt: running ? 'next-start' : 'already',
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
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainDefineXmlFlags', kind: 'lifecycle', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const { dom, persistent, xml } = await this.load(
          client,
          uuid,
          callSignal,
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
        // The running configuration without its runtime-only parts, with the secrets a definition must keep.
        const { xml: runningXml } = await client.domainGetXmlDesc(
          {
            dom,
            flags: DomainXMLFlags.MIGRATABLE | DomainXMLFlags.SECURE,
          },
          options,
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
        const after = await client.domainGetXmlDesc(
          { dom, flags: STORED_WITH_SECRETS },
          options,
        );
        return {
          status: 'applied',
          definition: definitionOf(after.xml, true, running),
          appliesAt: 'already',
        };
      },
    );
  }

  /** The domain and the XML the editor works on: the stored definition, or the live one of a transient machine. */
  private async load(
    client: LibvirtClient,
    uuid: Uint8Array,
    signal: AbortSignal,
  ): Promise<{ dom: NonnullDomain; persistent: boolean; xml: string }> {
    const options = { signal };
    // libvirt finds a domain by its UUID alone, so this read does not wait
    // for the lookup: both are one round trip to the host. For a machine
    // that is gone both fail, and the lookup's error is the one reported.
    const persistence = client.domainIsPersistent(
      { dom: domainHandle(uuid) },
      options,
    );
    persistence.catch(() => undefined);
    const { dom } = await client.domainLookupByUuid({ uuid }, options);
    const { persistent } = await persistence;
    const { xml } = await client.domainGetXmlDesc(
      {
        dom,
        flags: persistent === 0 ? DomainXMLFlags.SECURE : STORED_WITH_SECRETS,
      },
      options,
    );
    return { dom, persistent: persistent !== 0, xml };
  }
}
