import { Injectable, Logger } from '@nestjs/common';
import {
  createAuthority,
  loadAuthority,
  type Authority,
} from '@rebroid/agent-protocol';
import { getErrorMessage } from '../common/error-message';
import {
  openSecret,
  sealedSecretSchema,
  sealSecret,
} from '../database/secret-envelope';
import { loadWorkflowKeyring } from '../database/workflow-keyring';
import {
  HostAgentsRepository,
  type SealedAuthority,
} from './persistence/host-agents.repository';

const sealContext = ['agent-authority', 'private-key'];

/** `unusable`: there is one, and its private key cannot be opened. */
export type StoredAuthority = Authority | 'none' | 'unusable';

/** The authority of the agents, whose private key is sealed with the workflow keyring. */
@Injectable()
export class AgentAuthorityService {
  private readonly logger = new Logger(AgentAuthorityService.name);

  constructor(private readonly repository: HostAgentsRepository) {}

  async load(): Promise<StoredAuthority> {
    const stored = await this.repository.authority();
    if (!stored) return 'none';
    try {
      await loadWorkflowKeyring(this.repository.manager);
      const sealed = sealedSecretSchema.parse(
        JSON.parse(stored.sealedPrivateKey),
      );
      return loadAuthority(stored.certificate, openSecret(sealContext, sealed));
    } catch (error) {
      this.logger.error(
        `The authority of the host agents could not be opened: ${getErrorMessage(error)}`,
      );
      return 'unusable';
    }
  }

  /** A new authority, sealed but not stored. A 503 without a keyring. */
  async make(): Promise<{ authority: Authority; sealed: SealedAuthority }> {
    // Without a keyring `sealSecret` says so.
    await loadWorkflowKeyring(this.repository.manager).catch(() => undefined);
    const { certificate, privateKeyPem } = createAuthority(new Date());
    return {
      authority: loadAuthority(certificate, privateKeyPem),
      sealed: {
        certificate,
        sealedPrivateKey: JSON.stringify(
          sealSecret(sealContext, privateKeyPem),
        ),
      },
    };
  }

  /** Drops the authority when no host needs it. Returns whether there is none now. */
  async dropUnused(): Promise<boolean> {
    await this.repository.dropUnusedAuthority();
    return (await this.repository.authority()) === null;
  }
}
