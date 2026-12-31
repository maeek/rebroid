import { Injectable, Logger } from '@nestjs/common';
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values';
import type {
  SavedSignIn as SavedSignInView,
  SavedSignIns,
  SaveSignIn,
  SignInSecret,
} from '@rebroid/core/contracts/saved-sign-ins';
import { randomUUID } from 'node:crypto';
import {
  isEncryptedKey,
  readSigningKey,
} from '../console-sessions/ssh/private-key';
import { readSshCertificate } from '../console-sessions/ssh/ssh-certificate';
import {
  type OpenedSignIn,
  type SavedSignInsPort,
  type SignInConnection,
  signInEndpointOf,
} from './contracts/saved-sign-ins.port';
import type { SavedSignIn } from './persistence/saved-sign-in.entity';
import { SavedSignInsRepository } from './persistence/saved-sign-ins.repository';
import {
  signInKeyRefused,
  signInLimitReached,
  signInMissing,
  signInNotFound,
} from './saved-sign-in-errors';
import { openSignInSecret, sealSignInSecret } from './sign-in-secret';

/** Longer than a key that is made to take long is given. */
const readKeyMs = 30_000;

/** What the account is told about a saved key, which it cannot see again. */
const keyViewOf = ({
  id,
  secretType,
  sealedSecret,
}: SavedSignIn): Pick<SavedSignInView, 'asksPassphrase' | 'certificate'> => {
  const secret =
    secretType === 'key' ? openSignInSecret(id, sealedSecret) : null;
  const certificate =
    secret?.certificate && readSshCertificate(secret.certificate);
  return {
    asksPassphrase:
      !secret?.passphrase && isEncryptedKey(secret?.privateKey ?? ''),
    certificate: certificate
      ? { validUntil: certificate.validUntil?.toISOString() ?? null }
      : null,
  };
};

const viewOf = (row: SavedSignIn): SavedSignInView => ({
  id: row.id,
  name: row.name,
  username: row.username,
  domain: row.domain,
  secret: row.secretType,
  ...keyViewOf(row),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** The sign-ins that accounts save for their remote connections. Secrets come in and are never answered. */
@Injectable()
export class SavedSignInsService implements SavedSignInsPort {
  private readonly logger = new Logger(SavedSignInsService.name);

  constructor(private readonly rows: SavedSignInsRepository) {}

  // ---- the account's own list ----

  async list(userId: string): Promise<SavedSignIns> {
    return { signIns: (await this.rows.list(userId)).map(viewOf) };
  }

  async create(
    userId: string,
    { secret = { type: 'none' }, ...request }: SaveSignIn,
  ): Promise<SavedSignInView> {
    const id = randomUUID();
    const now = new Date();
    const row: SavedSignIn = {
      ...request,
      ...(await this.stored(id, secret)),
      id,
      ownerUserId: userId,
      createdAt: now,
      updatedAt: now,
    };
    if (!(await this.rows.insertWithin(remoteDesktopLimits.signIns, row)))
      throw signInLimitReached();
    return viewOf(row);
  }

  /** Keeps the secret when the request has none. */
  async update(
    userId: string,
    id: string,
    { secret, ...request }: SaveSignIn,
  ): Promise<SavedSignInView> {
    const row = await this.rows.update(userId, id, {
      ...request,
      ...(secret && (await this.stored(id, secret))),
      updatedAt: new Date(),
    });
    if (!row) throw signInNotFound();
    return viewOf(row);
  }

  async remove(userId: string, id: string): Promise<void> {
    if (!(await this.rows.delete(userId, id))) throw signInNotFound();
  }

  /** Checks a private key, so that one which cannot be used is refused now and not at the next connection. */
  private async stored(
    id: string,
    secret: SignInSecret,
  ): Promise<Pick<SavedSignIn, 'sealedSecret' | 'secretType'>> {
    if (secret.type === 'key') {
      const { passphrase } = secret;
      const key = await readSigningKey(
        { ...secret, passphrase: passphrase || undefined },
        { signal: AbortSignal.timeout(readKeyMs) },
      );
      // Without one it is asked for at every connection.
      const isAskedLater = key === 'passphrase' && !passphrase;
      if (typeof key === 'string' && !isAskedLater) throw signInKeyRefused(key);
    }
    return {
      secretType: secret.type,
      sealedSecret: sealSignInSecret(id, secret),
    };
  }

  // ---- for the modules that connect ----

  async usedAt(
    userId: string,
    connections: readonly SignInConnection[],
  ): Promise<ReadonlyMap<string, string>> {
    if (connections.length === 0) return new Map();
    const endpoints = new Map(
      connections.map((each) => [each.id, signInEndpointOf(each)]),
    );
    const uses = await this.rows.usesOf(userId, [...endpoints.keys()]);
    return new Map(
      uses
        .filter(
          ({ connectionId, endpoint }) =>
            endpoints.get(connectionId) === endpoint,
        )
        .map(({ connectionId, signInId }) => [connectionId, signInId]),
    );
  }

  async assertOwned(userId: string, signInId: string | null): Promise<void> {
    if (signInId !== null && !(await this.rows.find(userId, signInId)))
      throw signInMissing();
  }

  async use(
    userId: string,
    connection: SignInConnection,
    signInId: string | null,
  ): Promise<void> {
    await this.assertOwned(userId, signInId);
    await this.rows.setUse(
      {
        userId,
        connectionId: connection.id,
        endpoint: signInEndpointOf(connection),
      },
      signInId,
    );
  }

  async open(
    userId: string,
    connection: SignInConnection,
  ): Promise<OpenedSignIn | null> {
    const row = await this.rows.findUsed({
      userId,
      connectionId: connection.id,
      endpoint: signInEndpointOf(connection),
    });
    if (!row) return null;
    const secret = openSignInSecret(row.id, row.sealedSecret);
    if (!secret) {
      this.logger.warn(
        `Could not open saved sign-in ${row.id}. The person is asked instead.`,
      );
      return null;
    }
    return { username: row.username, domain: row.domain, ...secret };
  }

  forget(connectionIds: readonly string[]): Promise<void> {
    return this.rows.deleteUses(connectionIds);
  }

  removeOwners(ownerUserIds: readonly string[]): Promise<void> {
    return this.rows.deleteOwned(ownerUserIds);
  }
}
