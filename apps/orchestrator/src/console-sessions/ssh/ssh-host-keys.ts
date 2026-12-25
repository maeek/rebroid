import { createHash } from 'node:crypto';
import type { ServerHostKeyAlgorithm } from 'ssh2';

/** The types of host key, the preferred one first. The order must stay: which key a server shows first depends on it, and that one is pinned. */
export const hostKeyFamilies = [
  'ssh-ed25519',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'rsa',
] as const;
export type HostKeyFamily = (typeof hostKeyFamilies)[number];

/** OpenSSH's `SHA256:` fingerprint of a public key. */
export const hostKeyFingerprint = (key: Buffer): string =>
  `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;

/** The type of a public key, null for one that was not asked for. */
export const familyOfKey = (key: Buffer): HostKeyFamily | null => {
  const type = key.subarray(4, 4 + key.readUInt32BE(0)).toString('latin1');
  const family = type === 'ssh-rsa' ? 'rsa' : type;
  return hostKeyFamilies.find((known) => known === family) ?? null;
};

export const algorithmsOf = (
  family: HostKeyFamily,
): ServerHostKeyAlgorithm[] =>
  family === 'rsa' ? ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'] : [family];
