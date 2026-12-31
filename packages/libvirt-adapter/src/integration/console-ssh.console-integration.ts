// Consoles on an SSH host against the daemon container's own sshd: the
// suggested authorized_keys line and sshd_config block, each variant the spec
// discusses, and a console end to end over a Unix-socket channel. Run with
// `pnpm test:console-integration`; it is not part of `pnpm test`.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import { RfbClient, upstreamInitHandshake } from '@rebroid/rfb';
import { Client, utils } from 'ssh2';
import type { LibvirtErrorReason } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import { authorizedKeyLine, suggestedSshdConfig } from '../ssh/authorized-key';
import type { SshLibvirtHost } from '../ssh/create-ssh-libvirt';
import { SshConsoleSockets } from '../ssh/ssh-console-sockets';
import {
  sshLogin,
  startSshConsoleHarness,
  type SshConsoleHarness,
} from '../testing/ssh-console-harness';

const COMMAND = 'command="virt-ssh-helper qemu:///system"';
const GLOBAL_FORWARDING =
  'AllowTcpForwarding yes\nAllowStreamLocalForwarding yes\n';

describe('consoles on an SSH host (the daemon’s sshd)', () => {
  let harness: SshConsoleHarness;
  /** The daemon over SSH with the harness' own key, without restrictions. */
  let sshHost: SshLibvirtHost;
  /** A running machine with a console socket, started once. */
  let uuid: string;
  const variantKey = utils.generateKeyPairSync('ed25519');
  let variant: SshLibvirtHost | null = null;

  beforeAll(async () => {
    harness = await startSshConsoleHarness();
    sshHost = await harness.startSshHost('console-ssh');
    uuid = await harness.define('console-ssh', { vnc: 'socket' });
    await harness.lifecycle.start({ hostId: harness.hostId, uuid });
  }, 240_000);

  afterAll(async () => {
    await harness?.dispose();
  }, 120_000);

  afterEach(async () => {
    await variant?.stop();
    variant = null;
    await harness.setAuthorizedKeys([]);
    await harness.setSshdConfig(null);
  });

  const refOn = (hostId: string): MachineRef => ({ hostId, uuid });

  const openVnc = async (host: SshLibvirtHost) => {
    const ref = refOn(host.hostId);
    const { runId } = await host.ports.console.getConsoleInfo(ref);
    if (runId === null) throw new Error('The machine is not running.');
    return host.ports.console.openVnc(ref, runId);
  };

  /** The suggested line (or any `restrict` variant) installed for `variantKey`, and a host that logs in with it. */
  const variantHost = async (
    options: string,
    config: string | null = null,
  ): Promise<SshLibvirtHost> => {
    await harness.setAuthorizedKeys([
      `${options} ${variantKey.public} variant`,
    ]);
    await harness.setSshdConfig(config);
    variant = await harness.startSshHost('console-variant', variantKey.private);
    return variant;
  };

  const refusal = async (host: SshLibvirtHost) => {
    const failure = await openVnc(host).catch((error: unknown) => error);
    return failure as { kind: string; reason?: LibvirtErrorReason };
  };

  it('opens a console over a Unix-socket channel: handshake, a screenshot and a clean close', async () => {
    const info = await sshHost.ports.console.getConsoleInfo(
      refOn(sshHost.hostId),
    );
    expect(info.vnc.state).toBe('ready');
    expect(sshHost.consoleStatus()).toEqual({
      lastFailure: null,
      sshSession: 'idle',
    });

    const { stream, transport } = await openVnc(sshHost);
    expect(transport).toBe('ssh');
    expect(sshHost.consoleStatus().sshSession).toBe('open');
    const client = await RfbClient.connect(stream, { securityDone: true });
    expect(client.width).toBeGreaterThan(0);
    expect(await client.settled({ quietMs: 1_000, timeoutMs: 20_000 })).toBe(
      true,
    );
    expect((await client.screenshot()).subarray(1, 4).toString()).toBe('PNG');
    await client.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sshHost.consoleStatus().sshSession).toBe('idle');
  }, 120_000);

  it('shares one SSH session between consoles and keeps both streams apart', async () => {
    const [first, second] = await Promise.all([
      openVnc(sshHost),
      openVnc(sshHost),
    ]);
    const [one, two] = await Promise.all([
      upstreamInitHandshake(first.stream, { shared: true }),
      upstreamInitHandshake(second.stream, { shared: true }),
    ]);
    expect(one.serverInit.width).toBe(two.serverInit.width);
    first.stream.destroy();
    // The other console is not disturbed by the first one closing.
    expect(second.stream.destroyed).toBe(false);
    second.stream.destroy();
  }, 60_000);

  describe('the authorized_keys line', () => {
    it('is refused with restrict alone (the old suggestion), recorded for health', async () => {
      const host = await variantHost(`restrict,${COMMAND}`);

      const failure = await refusal(host);

      expect(failure).toMatchObject({
        kind: 'Denied',
        reason: 'console_forwarding_refused',
      });
      expect(host.consoleStatus().lastFailure).toEqual({
        reason: 'console_forwarding_refused',
        at: expect.any(Date),
      });
    }, 120_000);

    it('is allowed with restrict,port-forwarding', async () => {
      const host = await variantHost(`restrict,port-forwarding,${COMMAND}`);

      const { stream } = await openVnc(host);
      const handshake = await upstreamInitHandshake(stream, { shared: true });

      expect(handshake.serverInit.width).toBeGreaterThan(0);
      stream.destroy();
      expect(host.consoleStatus().lastFailure).toBeNull();
    }, 120_000);

    it('is allowed with the line Rebroid suggests', async () => {
      const line = authorizedKeyLine(variantKey.public, 'harness');
      expect(line.startsWith('restrict,port-forwarding,command=')).toBe(true);
      const host = await variantHost(
        line.slice(0, line.indexOf(` ${variantKey.public}`)),
      );

      const { stream } = await openVnc(host);
      await upstreamInitHandshake(stream, { shared: true });
      stream.destroy();
    }, 120_000);
  });

  describe('the sshd_config block', () => {
    /** Opens a channel of another kind as the variant key: a local TCP forward, or a reverse one. */
    const tryForward = (
      kind: 'local' | 'reverse',
    ): Promise<'opened' | 'refused'> =>
      new Promise((resolve, reject) => {
        const client = new Client();
        client.once('error', reject);
        client.once('ready', () => {
          if (kind === 'reverse') {
            client.forwardIn('127.0.0.1', 0, (error) => {
              client.end();
              resolve(error ? 'refused' : 'opened');
            });
            return;
          }
          client.forwardOut(
            '127.0.0.1',
            0,
            '127.0.0.1',
            22,
            (error, channel) => {
              client.end();
              if (error) resolve('refused');
              else {
                channel.destroy();
                resolve('opened');
              }
            },
          );
        });
        client.connect(sshLogin(variantKey.private));
      });

    const openConsole = async (host: SshLibvirtHost) => {
      const { stream } = await openVnc(host);
      await upstreamInitHandshake(stream, { shared: true });
      stream.destroy();
      expect(host.consoleStatus().lastFailure).toBeNull();
    };

    it('without it the line alone lets the key open local and reverse TCP forwards', async () => {
      await variantHost(
        `restrict,port-forwarding,${COMMAND}`,
        GLOBAL_FORWARDING,
      );
      expect(await tryForward('local')).toBe('opened');
      expect(await tryForward('reverse')).toBe('opened');
    }, 60_000);

    it('allows the console channel and refuses reverse forwards; local TCP stays open because OpenSSH cannot separate it', async () => {
      const host = await variantHost(
        `restrict,port-forwarding,${COMMAND}`,
        suggestedSshdConfig('root'),
      );

      expect(await tryForward('reverse')).toBe('refused');
      expect(await tryForward('local')).toBe('opened');
      await openConsole(host);
    }, 120_000);

    it.each([
      ['AllowStreamLocalForwarding no', '  AllowStreamLocalForwarding no\n'],
      [
        'AllowStreamLocalForwarding remote',
        '  AllowStreamLocalForwarding remote\n',
      ],
      ['DisableForwarding yes', '  DisableForwarding yes\n'],
      // The spec's draft: OpenSSH 10.0 refuses Unix-socket channels with these too.
      [
        'AllowTcpForwarding no',
        '  AllowTcpForwarding no\n  AllowStreamLocalForwarding local\n',
      ],
      ['AllowTcpForwarding remote', '  AllowTcpForwarding remote\n'],
      ['PermitOpen none', '  PermitOpen none\n'],
      ['PermitOpen 127.0.0.1:9', '  PermitOpen 127.0.0.1:9\n'],
    ])(
      'refuses the console channel with %s',
      async (_name, body) => {
        const host = await variantHost(
          `restrict,port-forwarding,${COMMAND}`,
          `Match User root\n${body}`,
        );
        expect(await refusal(host)).toMatchObject({
          kind: 'Denied',
          reason: 'console_forwarding_refused',
        });
      },
      120_000,
    );

    it('reports a socket that is missing as a lost connection, not as a forwarding refusal', async () => {
      const host = await variantHost(
        `restrict,port-forwarding,${COMMAND}`,
        suggestedSshdConfig('root'),
      );
      const sockets = new SshConsoleSockets(
        host.hostId,
        () => harness.openSession(variantKey.private),
        { consoleSshSession: () => {}, consoleSshChannel: () => {} },
      );
      await expect(
        sockets.open('/var/lib/libvirt/qemu/nothing.sock'),
      ).rejects.toMatchObject({ kind: 'ConnectionLost' });
      expect(sockets.status().lastFailure).toBeNull();
      await sockets.close();
    }, 120_000);
  });
});
