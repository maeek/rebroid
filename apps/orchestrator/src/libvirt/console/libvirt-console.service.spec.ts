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
import { PassThrough } from 'node:stream';
import { upstreamInitHandshake } from '@rebroid/rfb';
import {
  createFakeRfbServer,
  type FakeRfbServer,
  type FakeRfbServerOptions,
} from '@rebroid/rfb/testing';
import { mapLibvirtError } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostCallFunction } from '../connection/host-call';
import type { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { parseUuid } from '../inventory/uuid';
import { libvirtError } from '../testing/fake-libvirt';
import { readConsoleFixture } from '../testing/read-fixture';
import { readConsoleXml } from './console-xml';
import { LibvirtConsoleService } from './libvirt-console.service';
import type { SshConsoleSessions } from './ssh-console-sessions';

const UUID = '5d1c6f2a-7b3e-4c88-9a41-0e2f6b7d8c19';
const REF = { hostId: 'local', uuid: UUID };
const FIXTURE_SOCKET = '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock';

describe('LibvirtConsoleService', () => {
  // macOS caps Unix socket paths at 104 bytes and its tmpdir is long, so use /tmp there.
  const root = mkdtempSync(
    join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'rb-'),
  );
  const qemuDir = join(root, 'qemu');
  const runDir = join(qemuDir, 'domain-3-console-test');
  const socketPath = join(runDir, 'vnc.sock');
  // Each connection to the socket is a new fake RFB server with these options.
  let rfbOptions: FakeRfbServerOptions = {};
  const rfbServers: FakeRfbServer[] = [];
  const server: Server = createServer((socket) => {
    const fake = createFakeRfbServer(rfbOptions);
    rfbServers.push(fake);
    const end = fake.connect();
    socket.pipe(end);
    end.pipe(socket);
    socket.on('error', () => undefined);
    end.on('error', () => undefined);
    socket.on('close', () => end.destroy());
    end.on('close', () => socket.destroy());
  });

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
      if ((flags & DomainXMLFlags.INACTIVE) !== 0) {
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

  let domState = 1;
  Object.assign(client, {
    domainGetState: jest.fn(async () => ({ state: domState, reason: 1 })),
  });

  const connected = {
    state: 'connected',
    info: { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' },
  };
  const defined: { xml: string; flags: number }[] = [];
  let persistent = 1;
  Object.assign(client, {
    domainIsPersistent: jest.fn(async () => ({ persistent })),
    domainDefineXmlFlags: jest.fn(
      async (args: { xml: string; flags: number }) => {
        defined.push(args);
        return { dom: dom() };
      },
    ),
  });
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
  const ssh = {
    openChannel: jest.fn(async () => createFakeRfbServer().connect()),
    status: jest.fn(() => ({
      lastFailure: null,
      sshSession: 'idle' as const,
    })),
  };
  const service = new LibvirtConsoleService(
    registry as unknown as LibvirtHostRegistry,
    config,
    ssh as unknown as SshConsoleSessions,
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
    rfbOptions = {};
    rfbServers.length = 0;
    xmlFlags.length = 0;
    defined.length = 0;
    persistent = 1;
    connected.info = { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' };
    jest.clearAllMocks();
  });

  describe('setUpConsole', () => {
    it('reads the inactive XML with the secure flag and defines the edit with flags 0', async () => {
      domainId = -1;
      inactiveFixture = 'vnc-tcp.xml';
      expect(await service.setUpConsole(REF)).toEqual({
        appliesAt: 'next-start',
      });
      expect(xmlFlags).toEqual([
        DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE,
      ]);
      expect(defined).toHaveLength(1);
      expect(defined[0].flags).toBe(0);
      expect(readConsoleXml(defined[0].xml)).toMatchObject({
        vnc: { listen: 'socket', shared: true },
        tablet: true,
        vdagent: { connected: false },
      });
      expect(registry.call).toHaveBeenCalledWith(
        'local',
        expect.objectContaining({ kind: 'lifecycle' }),
        expect.any(Function),
      );
    });

    it('keeps the password of the definition it read', async () => {
      domainId = -1;
      inactiveFixture = 'vnc-tcp-password.xml';
      await service.setUpConsole(REF);
      expect(readConsoleXml(defined[0].xml).vnc).toMatchObject({
        listen: 'socket',
        password: 's3cret',
      });
    });

    it('defines nothing for a shut off machine that is set up', async () => {
      domainId = -1;
      inactiveFixture = 'vnc-socket-live.xml';
      expect(await service.setUpConsole(REF)).toEqual({
        appliesAt: 'already',
      });
      expect(defined).toHaveLength(0);
    });

    it('does not add the clipboard channel on libvirt older than 8.4', async () => {
      domainId = -1;
      inactiveFixture = 'vnc-tcp.xml';
      connected.info = { libvirtVersion: '8.0.0', qemuVersion: '9.2.0' };
      await service.setUpConsole(REF);
      expect(readConsoleXml(defined[0].xml).vdagent).toBeNull();
    });

    it('tells a running machine whose stored definition is set up that it still has to restart', async () => {
      inactiveFixture = 'vnc-socket-live.xml';
      liveFixture = 'vnc-tcp.xml';
      expect(await service.setUpConsole(REF)).toEqual({
        appliesAt: 'next-start',
      });
      expect(defined).toHaveLength(0);
      expect(xmlFlags).toEqual([
        DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE,
        DomainXMLFlags.SECURE,
      ]);
    });

    it('is already set up for a running machine whose live definition is', async () => {
      inactiveFixture = 'vnc-socket-live.xml';
      liveFixture = 'vnc-socket-live.xml';
      expect(await service.setUpConsole(REF)).toEqual({
        appliesAt: 'already',
      });
    });

    it('is Unsupported for a transient machine, before it reads or defines anything', async () => {
      persistent = 0;
      await expect(service.setUpConsole(REF)).rejects.toMatchObject({
        kind: 'Unsupported',
      });
      expect(xmlFlags).toEqual([]);
      expect(defined).toHaveLength(0);
    });

    it('is Failed for XML it cannot parse', async () => {
      domainId = -1;
      client.domainGetXmlDesc.mockResolvedValueOnce({ xml: '<domain>' });
      await expect(service.setUpConsole(REF)).rejects.toMatchObject({
        kind: 'Failed',
      });
      expect(defined).toHaveLength(0);
    });

    it('is NotFound for an unknown machine, a malformed UUID or an unknown host', async () => {
      await expect(
        service.setUpConsole({
          ...REF,
          uuid: '00000000-0000-4000-8000-00000000dead',
        }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        service.setUpConsole({ ...REF, uuid: 'nope' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        service.setUpConsole({ ...REF, hostId: 'other' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
    });
  });

  describe('getRun', () => {
    it('answers with a lookup and the state, and reads no XML', async () => {
      client.domainGetXmlDesc.mockClear();
      client.domainLookupByUuid.mockClear();
      expect(await service.getRun(REF)).toEqual({
        runId: 3,
        state: 'running',
      });
      expect(client.domainLookupByUuid).toHaveBeenCalledTimes(1);
      expect(client.domainGetXmlDesc).not.toHaveBeenCalled();
    });

    it('has no domain id for a shut off machine', async () => {
      domainId = -1;
      domState = 5;
      try {
        expect(await service.getRun(REF)).toEqual({
          runId: null,
          state: 'shutoff',
        });
      } finally {
        domState = 1;
      }
    });

    it('is null for an unknown or malformed machine and NotFound for an unknown host', async () => {
      expect(
        await service.getRun({
          ...REF,
          uuid: '00000000-0000-4000-8000-00000000dead',
        }),
      ).toBeNull();
      expect(await service.getRun({ ...REF, uuid: 'nope' })).toBeNull();
      await expect(
        service.getRun({ ...REF, hostId: 'other' }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
    });
  });

  describe('getConsoleInfo', () => {
    it('reads the run id and the live and inactive XML', async () => {
      const info = await service.getConsoleInfo(REF);
      expect(info).toEqual({
        ref: REF,
        runId: 3,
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
        runId: null,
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
    it('returns a stream past security and no password', async () => {
      const opened = await service.openVnc(REF, 3);
      expect(opened.transport).toBe('local');
      expect(opened).not.toHaveProperty('password');
      const init = await upstreamInitHandshake(opened.stream, { shared: true });
      expect(init.serverInit.width).toBeGreaterThan(0);
      opened.stream.destroy();
      // The secure flag is how the password is read; the run is checked again after connecting.
      expect(xmlFlags).toEqual([DomainXMLFlags.SECURE]);
    });

    it('authenticates with the password set on the machine and does not return it', async () => {
      liveFixture = 'vnc-password.xml';
      rfbOptions = { password: 's3cret' };
      const opened = await service.openVnc(REF, 3);
      expect(Object.keys(opened).sort()).toEqual(['stream', 'transport']);
      expect(rfbServers[0].authResults).toEqual(['ok']);
      await upstreamInitHandshake(opened.stream, { shared: true });
      opened.stream.destroy();
    });

    it('is Denied when the server rejects the machine password, or asks for one the machine has none of', async () => {
      liveFixture = 'vnc-password.xml';
      rfbOptions = { password: 'other' };
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'Denied',
      });
      liveFixture = 'vnc-socket-live.xml';
      await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
        kind: 'Denied',
      });
    });

    it('is Unsupported with console_auth_unsupported for a security type it cannot speak', async () => {
      rfbOptions = { securityTypes: [19] };
      const failure = await service.openVnc(REF, 3).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(LibvirtAdapterError);
      expect(failure).toMatchObject({
        kind: 'Unsupported',
        reason: 'console_auth_unsupported',
      });
    });

    it('is ConnectionLost when the server hangs up during the handshake', async () => {
      const hangup = createServer((socket) => socket.end('RFB'));
      const path = join(runDir, 'hangup.sock');
      await new Promise<void>((resolve) => hangup.listen(path, resolve));
      socketInXml = path;
      try {
        await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
          kind: 'ConnectionLost',
        });
      } finally {
        hangup.close();
      }
    });

    it('is Failed for a server that does not speak RFB', async () => {
      const babble = createServer((socket) => socket.write('HELLO WORLD!\n'));
      const path = join(runDir, 'babble.sock');
      await new Promise<void>((resolve) => babble.listen(path, resolve));
      socketInXml = path;
      try {
        await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
          kind: 'Failed',
        });
      } finally {
        babble.close();
      }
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

    describe('on an SSH host', () => {
      beforeEach(() => {
        hostKind = 'ssh';
        socketInXml = '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock';
      });

      it('opens a channel to the path in the live XML, as it is, outside the local mounts', async () => {
        const opened = await service.openVnc(REF, 3);
        expect(opened).not.toHaveProperty('password');
        expect(opened.transport).toBe('ssh');
        expect(ssh.openChannel).toHaveBeenCalledWith(
          'local',
          '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock',
          undefined,
        );
        opened.stream.destroy();
      });

      it('is InvalidState for another run, without opening a channel', async () => {
        await expect(service.openVnc(REF, 4)).rejects.toMatchObject({
          kind: 'InvalidState',
        });
        expect(ssh.openChannel).not.toHaveBeenCalled();
      });

      it('closes the channel when the run changed while it opened', async () => {
        const stream = new PassThrough();
        ssh.openChannel.mockImplementationOnce(async () => {
          domainId = 4;
          return stream;
        });
        await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
          kind: 'InvalidState',
        });
        expect(stream.destroyed).toBe(true);
      });

      it('lets the refusal of the host through', async () => {
        const refusal = new LibvirtAdapterError(
          'Denied',
          undefined,
          'console_forwarding_refused',
        );
        ssh.openChannel.mockRejectedValueOnce(refusal);
        await expect(service.openVnc(REF, 3)).rejects.toBe(refusal);
      });

      it('refuses a path that cannot be a socket path', async () => {
        socketInXml = 'relative/vnc.sock';
        await expect(service.openVnc(REF, 3)).rejects.toMatchObject({
          kind: 'Unsupported',
        });
        expect(ssh.openChannel).not.toHaveBeenCalled();
      });

      it('reports the console status of SSH hosts from the sessions and none for the local host', () => {
        expect(service.hostConsoleStatus('local')).toEqual({
          lastFailure: null,
          sshSession: 'idle',
        });
        hostKind = 'local';
        expect(service.hostConsoleStatus('local')).toEqual({
          lastFailure: null,
          sshSession: 'n/a',
        });
        expect(service.hostConsoleStatus('unknown')).toEqual({
          lastFailure: null,
          sshSession: 'n/a',
        });
      });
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
