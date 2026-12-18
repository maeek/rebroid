import { Injectable, Logger } from '@nestjs/common';
import {
  DomainXMLFlags,
  ErrorNumber,
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { rawErrorDetail } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import type {
  LibvirtMachineDefinitionPort,
  MachineDefinition,
  MachineDefinitionChange,
  MachineDefinitionOutcome,
} from '../contracts/libvirt-machine-definition';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { uuidBytes } from '../inventory/uuid';
import {
  definitionRevision,
  editDefinitionXml,
  readDefinitionXml,
} from '../xml/machine-definition-xml';
import { XmlParseError } from '../xml/xml-document';

const logger = new Logger('LibvirtMachineDefinition');

/** The stored definition including the secrets a redefinition must keep. */
const STORED_WITH_SECRETS = DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE;

/** What libvirt says when it refuses the definition itself rather than failing to work. */
const rejectionCodes: ReadonlySet<number> = new Set([
  ErrorNumber.ERR_XML_ERROR,
  ErrorNumber.ERR_XML_DETAIL,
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
          edit = editDefinitionXml(xml, change);
        } catch (error) {
          if (!(error instanceof XmlParseError)) throw error;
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
            { xml: edit.xml, flags: 0 },
            options,
          );
        } catch (error) {
          if (!isRejection(error)) throw error;
          logger.warn(
            `Host ${ref.hostId} refused a definition: ${rawErrorDetail(error)}`,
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

  /** The domain and the XML the editor works on: the stored definition, or the live one of a transient machine. */
  private async load(
    client: LibvirtClient,
    uuid: Uint8Array,
    signal: AbortSignal,
  ): Promise<{ dom: NonnullDomain; persistent: boolean; xml: string }> {
    const options = { signal };
    const { dom } = await client.domainLookupByUuid({ uuid }, options);
    const { persistent } = await client.domainIsPersistent({ dom }, options);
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
