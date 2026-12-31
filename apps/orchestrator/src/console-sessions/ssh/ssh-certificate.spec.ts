import { describe, it, expect } from 'vitest';
import { Client, type ParsedKey, type PublicKeyAuthContext, utils } from 'ssh2';
import {
  readSshCertificate,
  setCertificate,
  useCertificates,
} from './ssh-certificate';
import { certificateOf } from './testing/certificate-of';
import { FakeSshServer, testHostKey } from './testing/fake-ssh-server';
import { generatePrivateKey } from './testing/generate-private-key';

const privateKey = generatePrivateKey();
const keyOf = (text: string) => {
  const key = utils.parseKey(text);
  if (key instanceof Error) throw key;
  return key;
};

describe('readSshCertificate', () => {
  it('reads which key it is for and until when', () => {
    const validUntil = new Date('2030-01-01T00:00:00.000Z');
    expect(
      readSshCertificate(certificateOf(privateKey, { validUntil })),
    ).toMatchObject({
      publicKey: keyOf(privateKey).getPublicSSH(),
      validUntil,
    });
    expect(
      readSshCertificate(certificateOf(privateKey))?.validUntil,
    ).toBeNull();
  });

  it('takes nothing but a whole user certificate', () => {
    const [name, encoded] = certificateOf(privateKey).split(' ');
    for (const text of [
      '',
      name,
      `${name} ${encoded.slice(0, 80)}`,
      `ssh-ed25519 ${encoded}`,
      `ssh-rsa-cert-v01@openssh.com ${encoded}`,
      certificateOf(privateKey, { type: 2 }),
    ])
      expect(readSshCertificate(text)).toBeNull();
  });
});

describe('useCertificates', () => {
  const certified = () => {
    const key = keyOf(privateKey);
    const certificate = readSshCertificate(certificateOf(privateKey));
    if (!certificate) throw new Error('It must read.');
    setCertificate(key, certificate);
    return { key, certificate };
  };
  /** Signs in to ssh2's own server, which takes what `asked` gets to see. */
  const signIn = async (
    key: ParsedKey,
    {
      prepare = useCertificates,
      onReady = () => undefined,
    }: Partial<Record<'prepare' | 'onReady', (client: Client) => void>> = {},
  ) => {
    const asked: PublicKeyAuthContext[] = [];
    const server = new FakeSshServer([testHostKey()], (context) => {
      if (context.method === 'publickey') asked.push(context);
      context.accept();
    });
    const client = new Client();
    try {
      await new Promise<void>((resolve, reject) => {
        client.on('ready', resolve).on('error', reject);
        client.connect({
          sock: server.connect(),
          username: 'ada',
          authHandler: (_left, _partial, next) =>
            next({ type: 'publickey', username: 'ada', key }),
        });
        prepare(client);
      });
      onReady(client);
    } finally {
      client.destroy();
    }
    return asked;
  };

  it('finds every part of ssh2 that it uses', async () => {
    let used: unknown;
    await signIn(keyOf(privateKey), {
      // The parts can be gone, so nothing uses them here.
      prepare: () => undefined,
      onReady: (client) => {
        used = (client as unknown as { _protocol?: unknown })._protocol;
      },
    });
    expect(
      used,
      'This version of ssh2 changed the internals that ssh-certificate.ts signs in with. Adapt `AuthProtocol` and `send` there, then sign in to a real OpenSSH server with a certificate.',
    ).toMatchObject({
      authPK: expect.any(Function),
      _authsQueue: expect.any(Array),
      _kex: { sessionID: expect.any(Buffer) },
      _packetRW: {
        write: {
          allocStart: expect.any(Number),
          alloc: expect.any(Function),
          finalize: expect.any(Function),
        },
      },
      _cipher: { encrypt: expect.any(Function) },
    });
  });

  it('sends the certificate and names the plain algorithm of the signature', async () => {
    const { key, certificate } = certified();
    const [offer, proof] = await signIn(key);
    const sent = {
      algo: 'ssh-ed25519-cert-v01@openssh.com',
      data: certificate.blob,
    };
    expect(offer.key).toEqual(sent);
    expect(proof.key).toEqual(sent);
    const { signature, blob } = proof;
    if (!signature || !blob) throw new Error('It must be signed.');
    const algorithm = Buffer.from('\0\0\0\x0bssh-ed25519\0\0\0\x40');
    expect(signature.subarray(0, algorithm.length)).toEqual(algorithm);
    expect(key.verify(blob, signature.subarray(algorithm.length))).toBe(true);
  });

  it('leaves a key without a certificate to ssh2', async () => {
    const key = keyOf(privateKey);
    const [offer] = await signIn(key);
    expect(offer.key).toEqual({
      algo: 'ssh-ed25519',
      data: key.getPublicSSH(),
    });
  });
});
