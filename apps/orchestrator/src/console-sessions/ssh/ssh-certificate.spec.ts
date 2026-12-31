import { describe, it, expect, vi } from 'vitest';
import { type Client, utils } from 'ssh2';
import {
  readSshCertificate,
  setCertificate,
  useCertificates,
} from './ssh-certificate';
import { certificateOf } from './testing/certificate-of';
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

// Against a real server only the shape of the message counts, which OpenSSH does not describe in its answer.
it('signs in with the certificate and names the plain algorithm of the signature', () => {
  const sent: Buffer[] = [];
  const plain = vi.fn();
  const protocol = {
    authPK: plain,
    _authsQueue: [] as string[],
    _kex: { sessionID: Buffer.from('session') },
    _packetRW: {
      write: {
        allocStart: 0,
        alloc: (bytes: number) => Buffer.alloc(bytes),
        finalize: (packet: Buffer) => packet,
      },
    },
    _cipher: { encrypt: (packet: Buffer) => void sent.push(packet) },
  };
  useCertificates({ _protocol: protocol } as unknown as Client);
  const certified = keyOf(privateKey);
  const certificate = readSshCertificate(certificateOf(privateKey));
  if (!certificate) throw new Error('It must read.');
  setCertificate(certified, certificate);

  protocol.authPK(
    'ada',
    certified,
    undefined,
    (data: Buffer, done: (signature: Buffer) => void) => {
      expect(data.includes(certificate.blob)).toBe(true);
      done(Buffer.from('signature'));
    },
  );

  const [request] = sent;
  expect(request.includes(certificate.blob)).toBe(true);
  // The type is in the message for the algorithm, and in the certificate itself.
  const names = request.toString('latin1').split('ssh-ed25519-cert-v01');
  expect(names).toHaveLength(3);
  expect(names[2]).toMatch(/ssh-ed25519\0\0\0\x09signature$/);
  expect(protocol._authsQueue).toEqual(['publickey']);

  protocol.authPK('ada', keyOf(privateKey), undefined);
  expect(plain).toHaveBeenCalledOnce();
  expect(sent).toHaveLength(1);
});
