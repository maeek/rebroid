import { utils } from 'ssh2';

/** A new private key, encrypted when it has a passphrase. */
export const generatePrivateKey = (passphrase?: string): string =>
  passphrase === undefined
    ? utils.generateKeyPairSync('ed25519').private
    : utils.generateKeyPairSync('ed25519', {
        cipher: 'aes256-ctr',
        passphrase,
        rounds: 4,
      }).private;
