import { Injectable } from '@nestjs/common';
import type { RemoteDesktopIdentity } from '@rebroid/core/contracts/remote-desktops';
import {
  OfferedIdentities,
  ServerIdentity,
} from '../../console-sessions/server-identity';
import type { RemoteDesktop } from '../persistence/remote-desktop.entity';
import { RemoteDesktopsRepository } from '../persistence/remote-desktops.repository';
import { remoteIdentityNotOffered } from './remote-desktop-errors';

/** Names the computer and not only the entry, so that a session which outlives a change of the address offers nothing for the new one. */
const keyOf = ({ id, hostId, protocol, host, port }: RemoteDesktop) =>
  JSON.stringify([id, hostId, protocol, host, port]);

/** Which certificate or host key each remote desktop is trusted with. */
@Injectable()
export class RemoteDesktopIdentities {
  private readonly offers = new OfferedIdentities();

  constructor(private readonly rows: RemoteDesktopsRepository) {}

  /** What a session checks the computer with that the row names. */
  of(row: RemoteDesktop): ServerIdentity {
    return new ServerIdentity(this.offers, keyOf(row), {
      read: () => this.rows.readIdentity(row),
      pinIfNone: (fingerprint) => this.rows.pinIdentityIfNone(row, fingerprint),
      trust: async (fingerprint) => {
        // Changed or deleted since the row was read.
        if (!(await this.rows.trustIdentity(row, fingerprint)))
          throw remoteIdentityNotOffered();
      },
    });
  }

  viewOf(row: RemoteDesktop): RemoteDesktopIdentity {
    return { pinned: row.identity, offered: this.offers.get(keyOf(row)) };
  }

  /** The row no longer names this computer. */
  forget(row: RemoteDesktop) {
    this.offers.forget(keyOf(row));
  }
}
