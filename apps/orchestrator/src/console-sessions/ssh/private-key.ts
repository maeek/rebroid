import { createPrivateKey } from 'node:crypto';
import { utils, type ParsedKey } from 'ssh2';
import {
  remoteDesktopLimits,
  type RemoteDesktopKeyProblem,
} from '@rebroid/core/contracts/remote-desktop-values';
import {
  decryptionLimits,
  decryptKey,
  type DecryptionOptions,
} from './key-decryption';
import {
  isExpired,
  readSshCertificate,
  setCertificate,
} from './ssh-certificate';

/** The longest numbers of an RSA key, in bytes: a modulus of 16384 bits, and the exponent that OpenSSL takes for one. Signing with longer ones holds up this thread. */
const rsaBytes = { n: 2_048, e: 8, d: 2_048, p: 1_024, q: 1_024 };
const rsaNumbers: Readonly<Record<string, number>> = {
  ...rsaBytes,
  dp: rsaBytes.p,
  dq: rsaBytes.q,
  qi: rsaBytes.p,
};

/** As ssh2 matches it, so that both read the same bytes. */
const openSshKey =
  /^-----BEGIN OPENSSH PRIVATE KEY-----(?:\r\n|\n)([\s\S]+)(?:\r\n|\n)-----END OPENSSH PRIVATE KEY-----$/;
const magicBytes = 'openssh-key-v1\0'.length;

/** The next length-prefixed field and where the one after it starts. */
const fieldAt = (bytes: Buffer, at: number) => {
  const start = at + 4;
  const end = start + bytes.readUInt32BE(at);
  if (end > bytes.length) throw new RangeError('A field is cut short.');
  return { value: bytes.subarray(start, end), end };
};

/** The bcrypt rounds that an OpenSSH key asks for, 0 when it is not encrypted. Throws for one that is cut short. */
const bcryptRoundsOf = (file: Buffer): number => {
  const cipher = fieldAt(file, magicBytes);
  const kdf = fieldAt(file, cipher.end);
  const options = fieldAt(file, kdf.end).value;
  if (options.length === 0) return 0;
  return options.readUInt32BE(fieldAt(options, 0).end);
};

const isCheapRsa = (pem: string): boolean => {
  const numbers: Readonly<Record<string, unknown>> = {
    ...createPrivateKey(pem).export({ format: 'jwk' }),
  };
  return Object.entries(rsaNumbers).every(([name, limit]) => {
    const value = numbers[name];
    return (
      typeof value === 'string' &&
      Buffer.from(value, 'base64url').length <= limit
    );
  });
};

/** The older PEM files and those of PuTTY say it in a header. ssh2 opens them at once. */
const encryptedHeader =
  /^(?:Proc-Type: 4,ENCRYPTED|Encryption: (?!none\b).+)\r?$/m;

/** The bcrypt rounds of an OpenSSH key, 0 for any other. Throws for one that is cut short. */
const roundsOf = (key: string): number => {
  const container = openSshKey.exec(key);
  return container ? bcryptRoundsOf(Buffer.from(container[1], 'base64')) : 0;
};

/** Whether a private key opens only with a passphrase. */
export const isEncryptedKey = (text: string): boolean => {
  const key = text.trim();
  try {
    return roundsOf(key) > 0 || encryptedHeader.test(key);
  } catch {
    return false;
  }
};

/**
 * Reads the private key a person chose, or says what is wrong with it. A key
 * that is made to take long is refused: using it happens on the one thread
 * that serves everybody. Rejects only with the reason of the signal.
 */
export const readPrivateKey = async (
  text: string,
  passphrase: string | undefined,
  options: DecryptionOptions,
): Promise<ParsedKey | RemoteDesktopKeyProblem> => {
  let key = text.trim();
  if (key.length > remoteDesktopLimits.privateKey) return 'key';
  try {
    const rounds = roundsOf(key);
    if (rounds > decryptionLimits.bcryptRounds) return 'key';
    const isEncrypted = rounds > 0 || encryptedHeader.test(key);
    if (isEncrypted && !passphrase) return 'passphrase';
    if (rounds > 0 && passphrase) {
      const decrypted = await decryptKey(key, passphrase, options);
      if (decrypted === null) return 'passphrase';
      key = decrypted;
    }
    const parsed = utils.parseKey(key, passphrase);
    if (parsed instanceof Error) return isEncrypted ? 'passphrase' : 'key';
    // No server takes DSA any more.
    if (!parsed.isPrivateKey() || parsed.type === 'ssh-dss') return 'key';
    if (parsed.type === 'ssh-rsa' && !isCheapRsa(parsed.getPrivatePEM())) {
      return 'key';
    }
    return parsed;
  } catch {
    options.signal.throwIfAborted();
    return 'key';
  }
};

/** What signs in to an SSH server: a private key, and what a certificate authority signed for it. */
export interface KeyMaterial {
  privateKey: string;
  certificate?: string;
  passphrase?: string;
}

/** As `readPrivateKey`, with the certificate that the key signs in with from now on. */
export const readSigningKey = async (
  { privateKey, certificate, passphrase }: KeyMaterial,
  options: DecryptionOptions,
): Promise<ParsedKey | RemoteDesktopKeyProblem> => {
  const read = certificate ? readSshCertificate(certificate) : null;
  if (certificate && !read) return 'certificate';
  if (read && isExpired(read)) return 'certificate-expired';
  const key = await readPrivateKey(privateKey, passphrase, options);
  if (typeof key === 'string' || !read) return key;
  if (!read.publicKey.equals(key.getPublicSSH())) return 'certificate';
  setCertificate(key, read);
  return key;
};
