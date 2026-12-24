import { Duplex } from 'node:stream';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { rdCleanPathErrors } from './rdcleanpath';
import {
  performRdpHandshake,
  type RdpHandshake,
  RdpHandshakeError,
  rdpHandshakeMs,
  type RdpHandshakeOptions,
} from './rdp-handshake';
import {
  connectionConfirm,
  connectionRequest,
  FakeRdpGuest,
  type FakeRdpGuestOptions,
  negotiationFailure,
  oldConfirm,
} from './testing/fake-rdp-guest';
import {
  clientRequest,
  readAnswer,
  request,
} from './testing/rdcleanpath-client';
import { testCertificate } from './testing/test-certificate';

const settle = async (turns = 20) => {
  for (let turn = 0; turn < turns; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

describe('performRdpHandshake', () => {
  const open: RdpHandshake[] = [];

  const handshake = async (
    guest: FakeRdpGuest,
    changes: Partial<RdpHandshakeOptions> = {},
  ) => {
    const opened = await performRdpHandshake({
      request: Promise.resolve(clientRequest(connectionRequest)),
      openGuest: () => Promise.resolve(guest.connect()),
      checkCertificate: () => undefined,
      signal: new AbortController().signal,
      ...changes,
    });
    open.push(opened);
    return opened;
  };

  /** How a handshake that must fail did, and that it left no connection open. */
  const failure = async (
    options: FakeRdpGuestOptions = {},
    changes: Partial<RdpHandshakeOptions> = {},
  ) => {
    const guest = new FakeRdpGuest(options);
    const error: unknown = await handshake(guest, changes).catch(
      (reason: unknown) => reason,
    );
    if (!(error instanceof RdpHandshakeError)) throw error;
    expect(guest.connections.every(({ destroyed }) => destroyed)).toBe(true);
    return { code: error.code, reason: error.closeReason, x224: error.x224 };
  };

  afterEach(() => {
    for (const { guest } of open.splice(0)) guest.destroy();
    jest.useRealTimers();
  });

  it('hands the browser’s first message to the guest and answers with its certificate', async () => {
    const guest = new FakeRdpGuest();

    const { answer, fingerprint } = await handshake(guest);

    expect(guest.requests).toEqual([connectionRequest]);
    expect(fingerprint).toBe(guest.certificate.fingerprint);
    expect(readAnswer(answer)).toEqual({
      version: 3390,
      error: null,
      x224: connectionConfirm(),
      chain: [guest.certificate.raw],
      serverAddress: 'guest:3389',
    });
  });

  it('carries bytes both ways after it', async () => {
    const fake = new FakeRdpGuest();
    const { guest } = await handshake(fake);

    const answered = new Promise<Buffer>((resolve) =>
      guest.once('data', resolve),
    );
    fake.tls?.write('from the guest');

    await expect(answered).resolves.toEqual(Buffer.from('from the guest'));
  });

  it.each([1, 2, 8])('accepts security protocol %d', async (protocol) => {
    const answer = connectionConfirm(protocol);

    const opened = await handshake(new FakeRdpGuest({ answer }));

    expect(readAnswer(opened.answer).x224).toEqual(answer);
  });

  it('reads an answer that arrives byte by byte', async () => {
    const opened = await handshake(new FakeRdpGuest({ splitsAnswer: true }));

    expect(readAnswer(opened.answer).x224).toEqual(connectionConfirm());
  });

  /** A guest whose answer stops after these bytes. */
  const stalling = (bytes: Buffer) => {
    const stream = new Duplex({
      read: () => undefined,
      write: (_chunk, _encoding, done) => done(),
    });
    stream.push(bytes);
    return stream;
  };
  const confirm = connectionConfirm(0);
  it.each([2, 4, 10])(
    'lets everything else run while the guest stops after %d bytes of its answer',
    async (length) => {
      const stream = stalling(confirm.subarray(0, length));
      setTimeout(() => stream.push(confirm.subarray(length)), 5);

      // The answer was read to its end: it chooses RDP’s own encryption.
      expect(
        await failure({}, { openGuest: () => Promise.resolve(stream) }),
      ).toMatchObject({ code: rdCleanPathErrors.general });
      expect(stream.destroyed).toBe(true);
    },
  );

  it('hands on the whole chain, the guest’s own certificate first', async () => {
    const issuer = testCertificate('company');
    const certificate = testCertificate('guest', issuer);

    const opened = await handshake(
      new FakeRdpGuest({ certificate, issuers: [issuer] }),
    );

    expect(opened.fingerprint).toBe(certificate.fingerprint);
    expect(readAnswer(opened.answer).chain).toEqual([
      certificate.raw,
      issuer.raw,
    ]);
  });

  it('gives a refused negotiation back with the guest’s answer', async () => {
    const answer = negotiationFailure();

    expect(await failure({ answer })).toEqual({
      code: rdCleanPathErrors.negotiation,
      reason: 'upstream_failed',
      x224: answer,
    });
  });

  const invalidTpkt = (...header: number[]) =>
    Buffer.concat([Buffer.from(header), connectionConfirm().subarray(4)]);
  it.each([
    ['chooses RDP’s own encryption', connectionConfirm(0)],
    ['chooses an unknown protocol', connectionConfirm(4)],
    ['chooses two protocols at once', connectionConfirm(3)],
    ['does not negotiate', oldConfirm],
    ['answers with another version', invalidTpkt(2, 0, 0, 19)],
    ['answers with too short a message', invalidTpkt(3, 0, 0, 6)],
    ['answers with too long a message', invalidTpkt(3, 0, 4, 1)],
    ['answers with something else', Buffer.from('SSH-2.0-OpenSSH_9.9\r\n')],
    ['asks instead of answering', connectionRequest],
  ])('fails when the guest %s', async (_label, answer) => {
    expect(await failure({ answer })).toEqual({
      code: rdCleanPathErrors.general,
      reason: 'upstream_failed',
      x224: undefined,
    });
  });

  it.each([
    ['ends where TLS starts', { refusesTls: true }],
    ['only speaks an old TLS', { maxTlsVersion: 'TLSv1.1' as const }],
  ])('says that TLS failed when the guest %s', async (_label, options) => {
    expect(await failure(options)).toMatchObject({
      code: rdCleanPathErrors.tls,
      reason: 'upstream_failed',
    });
  });

  it('says that the guest is unreachable when it ends before its answer', async () => {
    const failed = await failure(
      {},
      {
        openGuest: () => {
          const ending = new Duplex({
            read: () => undefined,
            write: (_chunk, _encoding, done) => done(),
          });
          setImmediate(() => ending.push(null));
          return Promise.resolve(ending);
        },
      },
    );

    expect(failed).toMatchObject({ code: rdCleanPathErrors.unreachable });
  });

  it('asks about the certificate before anything reaches the browser', async () => {
    const guest = new FakeRdpGuest();
    const checkCertificate = jest.fn(() => {
      throw new RdpHandshakeError(rdCleanPathErrors.certificateChanged);
    });

    await expect(handshake(guest, { checkCertificate })).rejects.toMatchObject({
      code: 0x4001,
    });

    expect(checkCertificate).toHaveBeenCalledWith(
      guest.certificate.fingerprint,
    );
    expect(guest.connections[0].destroyed).toBe(true);
  });

  describe('what the browser sent', () => {
    it.each([
      ['is not a request', Buffer.from('GET /')],
      ['has no connection request', request()],
      [
        'has a connection request cut short',
        clientRequest(connectionRequest.subarray(0, -1)),
      ],
      [
        'has more than a connection request',
        clientRequest(Buffer.concat([connectionRequest, Buffer.from([0])])),
      ],
      ['has an empty connection request', clientRequest(Buffer.alloc(0))],
    ])('never reaches the guest when it %s', async (_label, bytes) => {
      const openGuest = jest.fn();

      expect(
        await failure({}, { request: Promise.resolve(bytes), openGuest }),
      ).toMatchObject({
        code: rdCleanPathErrors.general,
        reason: 'protocol_error',
      });
      expect(openGuest).not.toHaveBeenCalled();
    });
  });

  it.each<[LibvirtAdapterError, number, string]>([
    [
      new LibvirtAdapterError(
        'ConnectionLost',
        undefined,
        'guest_rdp_unreachable',
      ),
      103,
      'upstream_failed',
    ],
    [
      new LibvirtAdapterError('NotFound', undefined, 'guest_address_unknown'),
      103,
      'upstream_failed',
    ],
    [
      new LibvirtAdapterError(
        'Denied',
        undefined,
        'console_forwarding_refused',
      ),
      103,
      'upstream_failed',
    ],
    [new LibvirtAdapterError('Timeout'), 103, 'upstream_failed'],
    [new LibvirtAdapterError('Unsupported'), 1, 'upstream_failed'],
    [new LibvirtAdapterError('Failed'), 1, 'upstream_failed'],
    [new LibvirtAdapterError('InvalidState'), 1, 'machine_stopped'],
    [new LibvirtAdapterError('NotFound'), 1, 'machine_stopped'],
  ])('reports %s as %d and closes with %s', async (error, code, reason) => {
    expect(
      await failure({}, { openGuest: () => Promise.reject(error) }),
    ).toMatchObject({ code, reason });
  });

  describe('in time', () => {
    const never = new Promise<never>(() => undefined);
    const untilAborted = (signal: AbortSignal) =>
      new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });

    beforeEach(() => {
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
      });
    });

    it.each<
      [string, number, FakeRdpGuestOptions, Partial<RdpHandshakeOptions>]
    >([
      ['the browser', 1, {}, { request: never }],
      ['the host', 103, {}, { openGuest: untilAborted }],
      ['the guest', 103, { answer: null }, {}],
    ])('stops waiting for %s', async (_label, code, options, changes) => {
      const failed = failure(options, changes);
      await settle();

      await jest.advanceTimersByTimeAsync(rdpHandshakeMs);

      expect(await failed).toMatchObject({ code, reason: 'upstream_failed' });
    });

    it('leaves no timer behind', async () => {
      await handshake(new FakeRdpGuest());

      expect(jest.getTimerCount()).toBe(0);
    });
  });

  it('ends with the reason of its signal and lets go of the guest', async () => {
    const guest = new FakeRdpGuest({ answer: null });
    const controller = new AbortController();
    const handshaking = handshake(guest, { signal: controller.signal });
    await settle();

    controller.abort('revoked');

    await expect(handshaking).rejects.toBe('revoked');
    expect(guest.connections[0].destroyed).toBe(true);
  });
});
