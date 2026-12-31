import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from 'vitest';
import {
  DomainInterfaceAddressesSource,
  DomainXMLFlags,
  ErrorNumber,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { once } from 'node:events';
import { PassThrough, Readable, type Duplex } from 'node:stream';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { upstreamInitHandshake } from '@rebroid/rfb';
import {
  createFakeRfbServer,
  type FakeRfbServer,
  type FakeRfbServerOptions,
} from '@rebroid/rfb/testing';
import { mapLibvirtError } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostState } from '../contracts/libvirt-host';
import type { HostCallFunction, HostCalls } from '../connection/host-call';
import { parseUuid } from '../inventory/uuid';
import { guestUnreachable } from '../guest/guest-sockets';
import { FakeGuests } from '../testing/fake-guest';
import { callOn, libvirtError } from '../testing/fake-libvirt';
import { readConsoleFixture } from '../testing/read-fixture';
import { readConsoleXml } from './console-xml';
import { LocalConsoleSockets } from './console-sockets';
import { LibvirtConsoleService } from './libvirt-console.service';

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
  const xmlFlags: number[] = [];

  const dom = (): NonnullDomain => ({
    name: 'console-test',
    uuid: parseUuid(UUID) as Uint8Array,
    id: domainId,
  });

  const client = {
    domainLookupByUuid: vi.fn(async ({ uuid }: { uuid: Uint8Array }) => {
      if (Buffer.compare(uuid, parseUuid(UUID) as Uint8Array) !== 0) {
        throw libvirtError(ErrorNumber.ERR_NO_DOMAIN);
      }
      return { dom: dom() };
    }),
    domainGetXmlDesc: vi.fn(async ({ flags }: { flags: number }) => {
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
    domainGetState: vi.fn(async () => ({ state: domState, reason: 1 })),
  });

  const connected = {
    state: 'connected' as const,
    since: new Date(0),
    info: { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' },
  };
  const defined: { xml: string; flags: number }[] = [];
  let persistent = 1;
  Object.assign(client, {
    domainIsPersistent: vi.fn(async () => ({ persistent })),
    domainDefineXmlFlags: vi.fn(
      async (args: { xml: string; flags: number }) => {
        defined.push(args);
        return { dom: dom() };
      },
    ),
  });
  let picture = [
    Buffer.from('P6\n2 1\n255\n'),
    Buffer.from([1, 2, 3, 4, 5, 6]),
  ];
  const domainScreenshot = vi.fn(async (_args: object, _options: object) => ({
    ret: { mime: 'image/x-portable-pixmap' },
    stream: Readable.from(picture),
  }));
  Object.assign(client, { domainScreenshot });
  const calls = {
    call: vi.fn(async (_options: unknown, fn: HostCallFunction<unknown>) => {
      try {
        return await callOn(client, fn);
      } catch (error) {
        throw mapLibvirtError(error);
      }
    }),
  };
  const service = new LibvirtConsoleService(
    calls as unknown as HostCalls,
    () => connected as HostState,
    new LocalConsoleSockets([qemuDir]),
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
    rfbOptions = {};
    rfbServers.length = 0;
    xmlFlags.length = 0;
    defined.length = 0;
    persistent = 1;
    connected.info = { libvirtVersion: '12.10.0', qemuVersion: '9.2.0' };
    vi.clearAllMocks();
  });

  describe('screenshot', () => {
    it('reads the first screen on the slow lane', async () => {
      expect(await service.screenshot(REF)).toEqual({
        pngBase64: expect.stringMatching(/^iVBORw0KGgo/),
        width: 2,
        height: 1,
      });
      expect(calls.call).toHaveBeenCalledWith(
        expect.objectContaining({ lane: 'slow', subject: expect.any(String) }),
        expect.any(Function),
      );
      expect(domainScreenshot.mock.calls[0][0]).toMatchObject({ screen: 0 });
    });

    it('does not ask for the screen of a machine that is shut off', async () => {
      domainId = -1;
      await expect(service.screenshot(REF)).rejects.toMatchObject({
        kind: 'InvalidState',
      });
      expect(domainScreenshot).not.toHaveBeenCalled();
    });

    it('stops reading a picture that never ends', async () => {
      const before = picture;
      // One buffer over and over, so the test itself needs no memory.
      picture = Array(110).fill(Buffer.alloc(1024 * 1024));
      try {
        await expect(service.screenshot(REF)).rejects.toMatchObject({
          kind: 'Unsupported',
        });
      } finally {
        picture = before;
      }
    });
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
      expect(calls.call).toHaveBeenCalledWith(
        expect.objectContaining({ lane: 'change' }),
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

    it('is NotFound for an unknown machine or a malformed UUID', async () => {
      await expect(
        service.setUpConsole({
          ...REF,
          uuid: '00000000-0000-4000-8000-00000000dead',
        }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        service.setUpConsole({ ...REF, uuid: 'nope' }),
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

    it('is null for an unknown or malformed machine', async () => {
      expect(
        await service.getRun({
          ...REF,
          uuid: '00000000-0000-4000-8000-00000000dead',
        }),
      ).toBeNull();
      expect(await service.getRun({ ...REF, uuid: 'nope' })).toBeNull();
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

    it('is NotFound for an unknown machine or a malformed UUID', async () => {
      await expect(
        service.getConsoleInfo({
          ...REF,
          uuid: '00000000-0000-4000-8000-00000000dead',
        }),
      ).rejects.toMatchObject({ kind: 'NotFound' });
      await expect(
        service.getConsoleInfo({ ...REF, uuid: 'nope' }),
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
      socketInXml = 'relative/vnc.sock';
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

  describe('openRdp', () => {
    const MAC = '52:54:00:00:00:01';
    const LEASE = '192.168.122.17';
    const ARP = '192.168.122.18';
    const AGENT = '10.0.0.9';
    const {
      LEASE: leases,
      ARP: arp,
      AGENT: agent,
    } = DomainInterfaceAddressesSource;

    const guests = new FakeGuests();
    const rdp = new LibvirtConsoleService(
      calls as unknown as HostCalls,
      () => connected as HostState,
      new LocalConsoleSockets([qemuDir]),
      guests,
    );
    let known: Partial<Record<number, { mac: string; address: string }[]>>;
    const domainInterfaceAddresses = vi.fn(
      async ({ source }: { source: number }) => {
        const found = known[source];
        if (!found) throw libvirtError(ErrorNumber.ERR_AGENT_UNRESPONSIVE);
        return {
          ifaces: found.map(({ mac, address }) => ({
            name: 'vnet0',
            hwaddr: mac.toUpperCase(),
            addrs: [
              {
                type: address.includes(':') ? 1 : 0,
                addr: address,
                prefix: 24,
              },
            ],
          })),
        };
      },
    );
    Object.assign(client, { domainInterfaceAddresses });
    const at = (address: string, mac = MAC) => ({ mac, address });

    beforeEach(() => {
      known = {
        [leases]: [at(LEASE)],
        [arp]: [at(ARP)],
        [agent]: [at(AGENT)],
      };
      client.domainGetXmlDesc.mockImplementation(async () => ({
        xml: `<domain type='kvm' id='3'><name>vm</name><uuid>${UUID}</uuid><memory unit='KiB'>1024</memory><vcpu>1</vcpu><os><type>hvm</type></os><devices><interface type='network'><mac address='${MAC}'/><source network='default'/></interface></devices></domain>`,
      }));
    });
    afterEach(() => guests.close());

    const failureOf = (attempt: Promise<unknown>) =>
      attempt.then(
        () => 'opened',
        (error: LibvirtAdapterError) => [error.kind, error.reason],
      );

    it('connects to the leased address on the RDP port and carries bytes', async () => {
      for (const address of [LEASE, ARP, AGENT]) await guests.listen(address);
      const { stream, transport } = await rdp.openRdp(REF, 3, null);
      expect(transport).toBe('local');
      expect(guests.tried).toEqual([`${LEASE}:3389`]);
      stream.write('ping');
      const [chunk] = (await once(stream, 'data')) as [Buffer];
      expect(chunk.toString()).toBe('ping');
      stream.destroy();
    });

    it('tries the next address when one does not answer, and three at most', async () => {
      await guests.listen(AGENT);
      (await rdp.openRdp(REF, 3, null)).stream.destroy();
      expect(guests.tried).toEqual([
        `${LEASE}:3389`,
        `${ARP}:3389`,
        `${AGENT}:3389`,
      ]);

      known[leases] = [at(LEASE), at('192.168.122.19')];
      expect(await failureOf(rdp.openRdp(REF, 3, null))).toEqual([
        'ConnectionLost',
        'guest_rdp_unreachable',
      ]);
      expect(guests.tried).toHaveLength(6);
    });

    it('uses only a stored address when there is one', async () => {
      await guests.listen(LEASE);
      expect(await failureOf(rdp.openRdp(REF, 3, '10.9.9.9'))).toEqual([
        'ConnectionLost',
        'guest_rdp_unreachable',
      ]);
      expect(guests.tried).toEqual(['10.9.9.9:3389']);
      expect(domainInterfaceAddresses).not.toHaveBeenCalled();
    });

    it.each(['127.0.0.1', '169.254.1.1', '::ffff:10.0.0.9', 'localhost'])(
      'does not connect to %s, stored or reported',
      async (address) => {
        known = { [leases]: [at(address)] };
        for (const stored of [address, null]) {
          expect(await failureOf(rdp.openRdp(REF, 3, stored))).toEqual([
            'NotFound',
            'guest_address_unknown',
          ]);
        }
        expect(guests.tried).toEqual([]);
      },
    );

    it('ignores addresses that are not on the machine’s own interfaces', async () => {
      known = { [agent]: [at('172.17.0.1', '02:42:00:00:00:01')] };
      expect(await failureOf(rdp.openRdp(REF, 3, null))).toEqual([
        'NotFound',
        'guest_address_unknown',
      ]);
    });

    it('waits for the guest agent on the slow lane, for a short time', async () => {
      known = {};
      await failureOf(rdp.openRdp(REF, 3, null));
      expect(calls.call).toHaveBeenCalledWith(
        expect.objectContaining({
          lane: 'slow',
          subject: UUID,
          deadlineMs: 2_000,
        }),
        expect.any(Function),
      );
    });

    it('is InvalidState for another run or a machine that is off, before it connects', async () => {
      await guests.listen(LEASE);
      expect(await failureOf(rdp.openRdp(REF, 2, null))).toEqual([
        'InvalidState',
        undefined,
      ]);
      domainId = -1;
      expect(await failureOf(rdp.openRdp(REF, 3, LEASE))).toEqual([
        'InvalidState',
        undefined,
      ]);
      expect(guests.tried).toEqual([]);
    });

    it('closes the stream when the run changed while it connected', async () => {
      let stream: Duplex | undefined;
      const changing = new LibvirtConsoleService(
        calls as unknown as HostCalls,
        () => connected as HostState,
        new LocalConsoleSockets([qemuDir]),
        {
          transport: 'local',
          open: async () => {
            domainId = 4;
            return (stream = new PassThrough());
          },
        },
      );
      expect(await failureOf(changing.openRdp(REF, 3, null))).toEqual([
        'InvalidState',
        undefined,
      ]);
      expect(stream?.destroyed).toBe(true);
    });

    it('ends the search with an error that is not about the guest', async () => {
      const open = vi.fn(() =>
        Promise.reject(
          new LibvirtAdapterError(
            'Denied',
            undefined,
            'console_forwarding_refused',
          ),
        ),
      );
      const refusing = new LibvirtConsoleService(
        calls as unknown as HostCalls,
        () => connected as HostState,
        new LocalConsoleSockets([qemuDir]),
        { transport: 'ssh', open },
      );
      expect(await failureOf(refusing.openRdp(REF, 3, null))).toEqual([
        'Denied',
        'console_forwarding_refused',
      ]);
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('gives up after twelve seconds in all', async () => {
      vi.useFakeTimers();
      try {
        const slow = new LibvirtConsoleService(
          calls as unknown as HostCalls,
          () => connected as HostState,
          new LocalConsoleSockets([qemuDir]),
          {
            transport: 'ssh',
            open: (_address, _port, signal) =>
              new Promise<Duplex>((_resolve, reject) => {
                const timer = setTimeout(
                  () => reject(guestUnreachable()),
                  5_000,
                );
                signal?.addEventListener('abort', () => {
                  clearTimeout(timer);
                  reject(signal.reason);
                });
              }),
          },
        );
        const outcome = failureOf(slow.openRdp(REF, 3, null));
        const settled = vi.fn();
        void outcome.then(settled);
        await vi.advanceTimersByTimeAsync(11_999);
        expect(settled).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(await outcome).toEqual([
          'ConnectionLost',
          'guest_rdp_unreachable',
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('opens another port at the addresses the host finds', async () => {
      known[leases] = [at('100.100.100.200'), at(LEASE)];
      await guests.listen(ARP);
      const { stream, transport } = await rdp.openGuest(REF, 3, 5900);
      stream.destroy();
      expect(transport).toBe('local');
      expect(guests.tried).toEqual([`${LEASE}:5900`, `${ARP}:5900`]);

      guests.close();
      expect(await failureOf(rdp.openGuest(REF, 3, 22))).toEqual([
        'ConnectionLost',
        'guest_unreachable',
      ]);
      expect(await failureOf(rdp.openGuest(REF, 2, 22))).toEqual([
        'InvalidState',
        undefined,
      ]);
    });

    it('believes an address that only the guest names once the host sees the guest there', async () => {
      known = { [agent]: [at(AGENT)] };
      await guests.listen(AGENT);
      for (const neighbours of [
        [],
        [at('192.168.122.77')],
        [at(AGENT, '52:54:00:00:00:99')],
      ]) {
        known[arp] = [];
        const opening = failureOf(
          new LibvirtConsoleService(
            calls as unknown as HostCalls,
            () => connected as HostState,
            new LocalConsoleSockets([qemuDir]),
            {
              transport: 'local',
              open: async (...target) => {
                known[arp] = neighbours;
                return guests.open(...target);
              },
            },
          ).openGuest(REF, 3, 22),
        );
        expect(await opening).toEqual(['ConnectionLost', 'guest_unreachable']);
      }

      known[arp] = [at(AGENT)];
      (await rdp.openGuest(REF, 3, 22)).stream.destroy();
      expect(guests.tried).toHaveLength(4);
    });

    it('is Unsupported without a way to the guests', async () => {
      expect(await failureOf(service.openRdp(REF, 3, LEASE))).toEqual([
        'Unsupported',
        undefined,
      ]);
    });

    it('is NotFound for an unknown machine and rejects with the reason of an aborted signal', async () => {
      expect(
        await failureOf(rdp.openRdp({ ...REF, uuid: 'nope' }, 3, null)),
      ).toEqual(['NotFound', undefined]);
      const reason = new Error('stop');
      await expect(
        rdp.openRdp(REF, 3, null, AbortSignal.abort(reason)),
      ).rejects.toBe(reason);
    });
  });
});
