import { Worker } from 'node:worker_threads';
import pLimit from 'p-limit';
import { abortable } from '../../common/abortable';

export const decryptionLimits = {
  /** `ssh-keygen` uses 16 or 24, and 100 is common advice, which takes about a second. */
  bcryptRounds: 1_000,
  /** Below what a sign-in has for the server's part. */
  ms: 10_000,
  /** At the same time, for everybody. */
  workers: 2,
  memoryMb: 64,
} as const;

export interface DecryptionOptions {
  signal: AbortSignal;
  /** The longest it may take once it started. */
  ms?: number;
}

interface WorkerInput {
  /** Where ssh2 is: code without a file looks for modules in the working directory. */
  ssh2: string;
  key: string;
  passphrase: string;
}

// Plain JavaScript in a string, so that it needs no file of its own in the
// build and under jest. It answers with the key in a form that ssh2 reads
// without a passphrase, or with null. ssh2 writes Ed25519 keys as PKCS #8,
// which it does not read, so they go into an OpenSSH file without encryption.
const workerSource = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { utils } = require(workerData.ssh2);

const field = (value) => {
  const bytes = Buffer.from(value);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
};

const openSshFileOf = (key) => {
  const publicKey = key.getPublicSSH();
  const pkcs8 = key.getPrivatePEM().replace(/-----[^-]+-----/g, '');
  const seed = Buffer.from(pkcs8, 'base64').subarray(-32);
  const secret = Buffer.concat([
    // Two equal numbers, by which a reader knows that the passphrase was right.
    Buffer.alloc(8),
    publicKey,
    field(Buffer.concat([seed, publicKey.subarray(-32)])),
    field(''),
  ]);
  const padding = Buffer.from([1, 2, 3, 4, 5, 6, 7]);
  const file = Buffer.concat([
    Buffer.from('openssh-key-v1\0'),
    field('none'),
    field('none'),
    field(''),
    Buffer.from([0, 0, 0, 1]),
    field(publicKey),
    field(Buffer.concat([secret, padding.subarray(0, -secret.length & 7)])),
  ]);
  return [
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    file.toString('base64'),
    '-----END OPENSSH PRIVATE KEY-----',
  ].join('\n');
};

const decrypt = () => {
  const key = utils.parseKey(workerData.key, workerData.passphrase);
  if (key instanceof Error || !key.isPrivateKey()) return null;
  return key.type === 'ssh-ed25519' ? openSshFileOf(key) : key.getPrivatePEM();
};

parentPort.postMessage(decrypt());
`;

const slots = pLimit(decryptionLimits.workers);

const runWorker = async (
  workerData: WorkerInput,
  signal: AbortSignal,
): Promise<string | null> => {
  const worker = new Worker(workerSource, {
    eval: true,
    workerData,
    // The loaders and the environment of this process are not its business.
    execArgv: [],
    env: {},
    resourceLimits: { maxOldGenerationSizeMb: decryptionLimits.memoryMb },
  });
  try {
    const answer = new Promise<string | null>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('The worker ended.')));
    });
    return await abortable(answer, signal);
  } finally {
    // The slot is free only once the thread is gone, and the key with it.
    await worker.terminate();
  }
};

/**
 * Decrypts an OpenSSH private key in a thread of its own: bcrypt is slow on
 * purpose, ssh2 runs it without a pause, and the file says how often. Null when
 * the passphrase does not open it. Rejects when it takes too long or too much
 * memory, and with the reason of the signal.
 */
export const decryptKey = (
  key: string,
  passphrase: string,
  { signal, ms = decryptionLimits.ms }: DecryptionOptions,
): Promise<string | null> =>
  // Whoever waits for a slot gives up with the session.
  abortable(
    slots(() => {
      signal.throwIfAborted();
      return runWorker(
        { ssh2: require.resolve('ssh2'), key, passphrase },
        AbortSignal.any([signal, AbortSignal.timeout(ms)]),
      );
    }),
    signal,
  );
