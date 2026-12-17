import { ConfigService } from '@nestjs/config';
import {
  DomainXMLFlags,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mapLibvirtError } from '../connection/error-mapping';
import type { HostCallFunction } from '../connection/host-call';
import type { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { parseUuid } from '../inventory/uuid';
import { libvirtError } from '../testing/fake-libvirt';
import { readConsoleFixture } from '../testing/read-fixture';
import { LibvirtConsoleService } from './libvirt-console.service';

const UUID = '5d1c6f2a-7b3e-4c88-9a41-0e2f6b7d8c19';
const REF = { hostId: 'local', uuid: UUID };
const FIXTURE_SOCKET = '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock';

describe('LibvirtConsoleService', () => {
  const root = mkdtempSync(join(tmpdir(), 'rb-'));
  const qemuDir = join(root, 'qemu');
  const runDir = join(qemuDir, 'domain-3-console-test');
  const socketPath = join(runDir, 'vnc.sock');
  const server: Server = createServer((socket) => socket.end('RFB'));

  let domainId = 3;
  let liveFixture = 'vnc-socket-live.xml';
  let inactiveFixture: string | 'unsupported' = 'vnc-socket-inactive.xml';
  let socketInXml = socketPath;
  let hostKind: 'local' | 'ssh' = 'local';
  const xmlFlags: number[] = [];

  const dom = (): NonnullDomain => ({
    name: 'console-test',
    uuid: parseUuid(UUID) as Uint8Array,
    id: domainId,
  });

  const client = {
    domainLookupByUuid: jest.fn(async ({ uuid }: { uuid: Uint8Array }) => {
      if (Buffer.compare(uuid, parseUuid(UUID) as Uint8Array) !== 0) {
        throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
      }
      return { dom: dom() };
    }),
    domainGetXmlDesc: jest.fn(async ({ flags }: { flags: number }) => {
      xmlFlags.push(flags);
      if (flags === DomainXMLFlags.INACTIVE) {
        if (inactiveFixture === 'unsupported') {
          throw libvirtError(ErrorNumber.ERR_OPERATION_INVALID);
        }
        return { xml: readConsoleFixture(inactiveFixture) };
      }
      return {
        xml: readConsoleFixture(liveFixture).replaceAll(
          FIXTURE_SOCKET,
          socketInXml,
        ),
      };
    }),
  };

  const connected = {
    state: 'connected',
    info: { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' },
  };
  const registry = {
    connection: jest.fn((hostId: string) => {
      if (hostId !== 'local')
        throw mapLibvirtError(libvirtError(ErrorNumber.ERR_NO_DOMAIN));
      return { host: { kind: hostKind }, state: connected };
    }),
    call: jest.fn(
      async (
        _hostId: string,
        _options: unknown,
        fn: HostCallFunction<unknown>,
      ) => {
        try {
          return await fn(
            client as unknown as LibvirtClient,
            new AbortController().signal,
          );
        } catch (error) {
          throw mapLibvirtError(error);
        }
      },
    ),
  };
  const config = {
    getOrThrow: () => [qemuDir],
  } as unknown as ConfigService;
  const service = new LibvirtConsoleService(
    registry as unknown as LibvirtHostRegistry,
    config,
  );

  beforeAll(async () => {
    mkdirSync(runDir, { recursive: true });
    await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  });

  afterAll(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });

  beforeEach(() => {
    domainId = 3;
    liveFixture = 'vnc-socket-live.xml';
    inactiveFixture = 'vnc-socket-inactive.xml';
    socketInXml = socketPath;
    hostKind = 'local';
    xmlFlags.length = 0;
    jest.clearAllMocks();
  });

  describe('getConsoleInfo', () => {
    it('reads the run id and the live and inactive XML', async () => {
      const info = await service.getConsoleInfo(REF);
      expect(info).toEqual({
        ref: REF,
        domainId: 3,
        vnc: {
          state: 'ready',
          socket: { path: socketPath },
          passwordSet: false,
        },
        pointer: 'tablet',
        clipboard: { state: 'agent-connected' },
      });
      expect(xmlFlags).toEqual([
        DomainXMLFlags.SECURE,
        DomainXMLFlags.INACTIVE,
      ]);
    });

    it('reads only the live XML of a machine that is shut off', async () => {
      domainId = -1;
      liveFixture = 'vnc-socket-inactive.xml';
      const info = await service.getConsoleInfo(REF);
      expect(info).toMatchObject({
        domainId: null,
        vnc: { state: 'ready', socket: { path: null } },
      });
      expect(xmlFlags).toEqual([DomainXMLFlags.SECURE]);
    });

    it('asks for a restart when only the inactive definition is set up', async () => {
      liveFixture = 'vnc-tcp.xml';
      expect((await service.getConsoleInfo(REF)).vnc).toEqual({
        state: 'restart-required',
      });
    });

    it('treats a machine without a stored definition as having none', async () => {
      liveFixture = 'vnc-tcp.xml';
      inactiveFixture = 'unsupported';
      expect((await service.getConsoleInfo(REF)).vnc).toEqual({
        state: 'setup-required',
        reason: 'tcp-listen',
      });
    });

    it('is unreachable for a socket outside the mounts', async () => {
      socketInXml = '/run/elsewhere/vnc.sock';
      expect((await service.getConsoleInfo(REF)).vnc).toEqual({
        state: 'unreachable',
        reason: 'outside-mounts',
      });
    });

    it('is InvalidState when the run changes while it reads', async () => {
      client.domainGetXmlDesc.mockImplementationOnce(async () => {
        domainId = 4;
        return { xml: readConsoleFixture(liveFixture) };
      });
      await expect(service.getConsoleInfo(REF)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
    });

    it('is NotFound for an unknown machine, a malformed UUID or an unknown host', async () => {
      await expect(
        service.getConsoleInfo({
          ...REF,
          uuid: '00000000-0000-4000-8000-00000000dead',
        }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        service.getConsoleInfo({ ...REF, uuid: 'nope' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        service.getConsoleInfo({ ...REF, hostId: 'other' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
    });

    it('is Failed, with a safe message, for XML it cannot read', async () => {
      client.domainGetXmlDesc.mockResolvedValueOnce({ xml: '<domain>' });
      await expect(service.getConsoleInfo(REF)).rejects.toMatchObject({
        kind: 'Failed',
        message: 'The host could not complete the operation.',
      });
    });
  });

  describe('openVnc', () => {
    const read = (stream: NodeJS.ReadableStream) =>
      new Promise<string>((resolve) =>
        stream.once('data', (c) => resolve(String(c))),
      );

    it('returns a stream to the socket and no password', async () => {
      const { stream, password } = await service.openVnc(REF, 3);
      expect(password).toBeNull();
      expect(await read(stream)).toBe('RFB');
      stream.destroy();
      // The secure flag is how the password is read; the run is checked again after connecting.
      expect(xmlFlags).toEqual([DomainXMLFlags.SECURE]);
    });

    it('returns the password set on the machine', async () => {
      liveFixture = 'vnc-password.xml';
      const { stream, password } = await service.openVnc(REF, 3);
      expect(password).toBe('s3cret');
      stream.destroy();
    });

    it('is InvalidState for another run, a shut off machine or a run that ends meanwhile', async () => {
      await expect(service.openVnc(REF, 2)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
      domainId = -1;
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
      domainId = 3;
      client.domainLookupByUuid
        .mockImplementationOnce(async () => ({ dom: dom() }))
        .mockImplementationOnce(async () => ({ dom: dom() }))
        .mockImplementationOnce(async () => ({ dom: { ...dom(), id: 4 } }));
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
    });

    it('is InvalidState when the machine has no socket to open', async () => {
      liveFixture = 'vnc-tcp.xml';
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
    });

    it('is Unsupported for a socket outside the mounts, even through ..', async () => {
      socketInXml = '/run/elsewhere/vnc.sock';
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'Unsupported',
      });
      socketInXml = `${qemuDir}/../../etc/x.sock`;
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'Unsupported',
      });
    });

    it('is Unsupported for a symlink that leaves the mounts', async () => {
      const outside = mkdtempSync(join(tmpdir(), 'rb-'));
      const link = join(runDir, 'link.sock');
      symlinkSync(join(outside, 'x.sock'), link);
      socketInXml = link;
      try {
        // The target does not exist: a missing socket is a lost connection.
        await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
          kind: 'ConnectionLost',
        });
        const target = join(outside, 'x.sock');
        const other = createServer();
        await new Promise<void>((resolve) => other.listen(target, resolve));
        await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
          kind: 'Unsupported',
        });
        other.close();
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    });

    it('is ConnectionLost for a socket that is missing', async () => {
      socketInXml = join(runDir, 'gone.sock');
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'ConnectionLost',
      });
    });

    it('is Unsupported for an SSH host, before any call', async () => {
      hostKind = 'ssh';
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'Unsupported',
      });
      expect(registry.call).not.toHaveBeenCalled();
    });

    it('is NotFound for an unknown machine and rejects with the reason of an aborted signal', async () => {
      await expect(
        service.openVnc({ ...REF, uuid: 'nope' }, 3),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      const reason = new Error('stop');
      await expect(
        service.openVnc(REF, 3, AbortSignal.abort(reason)),
      ).rejects.toBe(reason);
    });
  });
});
