import {
  SshAuthenticationError,
  SshHostKeyMismatchError,
} from '@rebroid/libvirt-rpc';
import type { SshTarget } from '@rebroid/libvirt-rpc/ssh';
import { FakeEventClient } from './fake-event-client';
import { asClient } from './fake-libvirt';

/** The public key line inside an unencrypted OpenSSH private key. */
const publicKeyOf = (pem: string): string => {
  const bytes = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  let offset = 'openssh-key-v1\0'.length;
  const readString = () => {
    const length = bytes.readUInt32BE(offset);
    const value = bytes.subarray(offset + 4, offset + 4 + length);
    offset += 4 + length;
    return value;
  };
  readString();
  readString();
  readString();
  offset += 4;
  return `ssh-ed25519 ${readString().toString('base64')}`;
};

/** A scripted SSH server: its host key, and the public keys it accepts. */
export class FakeSshd {
  authorized = new Set<string>();
  failure: unknown = null;
  readonly attempts: Array<{ hostKey: string; publicKey: string }> = [];
  readonly clients: FakeEventClient[] = [];

  constructor(public hostKey: string) {}

  /** What `createSshLibvirt` opens its connections with. No console session opens. */
  readonly openers = {
    connect: (target: SshTarget) => this.#connect(target),
    session: () => Promise.reject(new Error('no console session')),
  };

  async #connect(target: SshTarget) {
    const publicKey = publicKeyOf(target.privateKey.toString());
    this.attempts.push({ hostKey: target.hostKey, publicKey });
    if (target.hostKey !== this.hostKey) {
      throw new SshHostKeyMismatchError(this.hostKey);
    }
    if (this.failure) throw this.failure;
    if (!this.authorized.has(publicKey)) {
      throw new SshAuthenticationError('root');
    }
    const client = new FakeEventClient();
    this.clients.push(client);
    return asClient(client);
  }

  /** Ends every connection, as when the host restarts. */
  drop() {
    for (const client of this.clients) client.drop();
  }
}
