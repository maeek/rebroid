import { readConsoleFixture } from '../testing/read-fixture';
import { deriveConsoleInfo, type ConsoleHostFacts } from './console-info';
import { readConsoleXml } from './console-xml';

const ref = { hostId: 'local', uuid: '5d1c6f2a-7b3e-4c88-9a41-0e2f6b7d8c19' };
const mounts = ['/var/lib/libvirt/qemu'];
const SOCKET = '/var/lib/libvirt/qemu/domain-3-console-test/vnc.sock';

const local: ConsoleHostFacts = {
  kind: 'local',
  libvirtVersion: '12.10.0',
  qemuVersion: '9.2.0',
};

const infoOf = (
  live: string,
  options: {
    inactive?: string;
    domainId?: number | null;
    host?: Partial<ConsoleHostFacts>;
  } = {},
) =>
  deriveConsoleInfo({
    ref,
    domainId: options.domainId === undefined ? 3 : options.domainId,
    live: readConsoleXml(readConsoleFixture(live)),
    inactive: options.inactive
      ? readConsoleXml(readConsoleFixture(options.inactive))
      : null,
    host: { ...local, ...options.host },
    mounts,
  });

describe('deriveConsoleInfo', () => {
  it('is ready with the socket, the tablet and a connected agent', () => {
    expect(infoOf('vnc-socket-live.xml')).toEqual({
      ref,
      runId: 3,
      vnc: { state: 'ready', socket: { path: SOCKET }, passwordSet: false },
      pointer: 'tablet',
      clipboard: { state: 'agent-connected' },
    });
  });

  it('reports a password without revealing it', () => {
    const info = infoOf('vnc-password.xml');
    expect(info.vnc).toEqual({
      state: 'ready',
      socket: { path: SOCKET },
      passwordSet: true,
    });
    expect(JSON.stringify(info)).not.toContain('s3cret');
  });

  it('is ready without a path for a shut off machine that is set up', () => {
    expect(infoOf('vnc-socket-inactive.xml', { domainId: null })).toMatchObject(
      {
        runId: null,
        vnc: { state: 'ready', socket: { path: null } },
      },
    );
  });

  it.each([
    ['no-vnc.xml', 'no-vnc'],
    ['vnc-tcp.xml', 'tcp-listen'],
    ['vnc-not-shared.xml', 'not-shared'],
  ])('needs setup for %s: %s', (fixture, reason) => {
    expect(infoOf(fixture).vnc).toEqual({ state: 'setup-required', reason });
  });

  it('is unreachable for a local socket outside the mounts', () => {
    expect(infoOf('vnc-outside-mounts.xml').vnc).toEqual({
      state: 'unreachable',
      reason: 'outside-mounts',
    });
  });

  it('does not check the mounts for an SSH host', () => {
    expect(
      infoOf('vnc-outside-mounts.xml', { host: { kind: 'ssh' } }).vnc.state,
    ).toBe('ready');
  });

  it('requires a restart when only the inactive definition is set up', () => {
    expect(
      infoOf('vnc-tcp.xml', { inactive: 'vnc-socket-inactive.xml' }).vnc,
    ).toEqual({ state: 'restart-required' });
    expect(
      infoOf('vnc-not-shared.xml', { inactive: 'vnc-socket-inactive.xml' }).vnc,
    ).toEqual({ state: 'restart-required' });
  });

  it('still needs setup when the inactive definition is not set up either', () => {
    expect(infoOf('vnc-tcp.xml', { inactive: 'vnc-tcp.xml' }).vnc).toEqual({
      state: 'setup-required',
      reason: 'tcp-listen',
    });
  });

  it('is ready when the running machine is set up whatever the inactive definition says', () => {
    expect(
      infoOf('vnc-socket-live.xml', { inactive: 'vnc-tcp.xml' }).vnc.state,
    ).toBe('ready');
  });

  describe('pointer', () => {
    it('is relative-only without a tablet', () => {
      expect(infoOf('vnc-password.xml').pointer).toBe('relative-only');
    });
  });

  describe('clipboard', () => {
    it('is an agent that no guest process has open', () => {
      expect(infoOf('vdagent-disconnected.xml').clipboard).toEqual({
        state: 'agent-disconnected',
      });
    });

    it('is unavailable while the agent channel does not share the clipboard', () => {
      const live = readConsoleXml(
        readConsoleFixture('vnc-socket-live.xml').replace(
          "<clipboard copypaste='yes'/>",
          "<clipboard copypaste='no'/>",
        ),
      );
      expect(
        deriveConsoleInfo({
          ref,
          domainId: 3,
          live,
          inactive: null,
          host: local,
          mounts,
        }).clipboard,
      ).toEqual({ state: 'unavailable', reason: 'copypaste-off' });
    });

    it('is taken by a spicevmc channel', () => {
      expect(infoOf('spicevmc.xml').clipboard).toEqual({
        state: 'unavailable',
        reason: 'spice-agent-channel',
      });
    });

    it('has no channel on a host that could add one', () => {
      expect(infoOf('vnc-password.xml').clipboard).toEqual({
        state: 'unavailable',
        reason: 'no-channel',
      });
    });

    it.each([
      [{ libvirtVersion: '8.3.0' }],
      [{ libvirtVersion: '8.0.0' }],
      [{ qemuVersion: '6.0.2' }],
      [{ qemuVersion: '5.2.0' }],
    ])('is host-too-old for %j', (host) => {
      expect(infoOf('vnc-password.xml', { host }).clipboard).toEqual({
        state: 'unavailable',
        reason: 'host-too-old',
      });
    });

    it.each([
      [{ libvirtVersion: '8.4.0', qemuVersion: '6.1.0' }],
      [{ libvirtVersion: '10.0.0', qemuVersion: '6.2.0' }],
    ])('is not too old for %j', (host) => {
      expect(infoOf('vnc-password.xml', { host }).clipboard).toMatchObject({
        reason: 'no-channel',
      });
    });

    it('keeps an existing agent even when the versions look old', () => {
      expect(
        infoOf('vnc-socket-live.xml', { host: { libvirtVersion: '8.0.0' } })
          .clipboard.state,
      ).toBe('agent-connected');
    });
  });
});
