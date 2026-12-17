// Consoles on an SSH host against the daemon container's own sshd: the
// suggested authorized_keys line and sshd_config block, each variant the spec
// discusses, and a console end to end over a Unix-socket channel. Run with
// `pnpm test:console-integration`; it is not part of `pnpm test`.
import { Logger } from '@nestjs/common';
import { RfbClient, upstreamHandshake } from '@rebroid/rfb';
import { Client, utils } from 'ssh2';
import type { LibvirtErrorReason } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import {
  authorizedKeyLine,
  suggestedSshdConfig,
} from '../hosts/authorized-key';
import {
  startConsoleHarness,
  type ConsoleHarness,
  type SshConsoleHost,
} from '../testing/console-harness';

const COMMAND = 'command="virt-ssh-helper qemu:///system"';
const GLOBAL_FORWARDING =
  'AllowTcpForwarding yes\nAllowStreamLocalForwarding yes\n';

describe('consoles on an SSH host (the daemon’s sshd)', () => {
  let harness: ConsoleHarness;
  /** A running machine with a console socket, started once. */
  let uuid: string;
  const variantKey = utils.generateKeyPairSync('ed25519');

  beforeAll(async () => {
    Logger.overrideLogger(false);
    harness = await startConsoleHarness();
    uuid = await harness.define('console-ssh', { vnc: 'socket' });
    await harness.lifecycle.start({ hostId: harness.hostId, uuid });
  }, 240_000);

  afterAll(async () => {
    await harness?.dispose();
  }, 120_000);

  afterEach(async () => {
    await harness.setAuthorizedKeys([]);
    await harness.setSshdConfig(null);
  });

  const refOn = (hostId: string): MachineRef => ({ hostId, uuid });

  const runOf = async (
    host: { console: ConsoleHarness['console'] },
    ref: MachineRef,
  ) => {
    const { domainId } = await host.console.getConsoleInfo(ref);
    if (domainId === null) throw new Error('The machine is not running.');
    return domainId;
  };

  /** The suggested line (or any `restrict` variant) installed for `variantKey`, and a host that logs in with it. */
  const variantHost = async (
    options: string,
    config: string | null = null,
  ): Promise<SshConsoleHost> => {
    await harness.setAuthorizedKeys([
      `${options} ${variantKey.public} variant`,
    ]);
    await harness.setSshdConfig(config);
    return harness.startSshHost(variantKey.private);
  };

  const refusal = async (host: SshConsoleHost) => {
    const failure = await host.console
      .openVnc(refOn(host.hostId), await runOf(host, refOn(host.hostId)))
      .catch((error: unknown) => error);
    return failure as { kind: string; reason?: LibvirtErrorReason };
  };

  it('opens a console over a Unix-socket channel: handshake, a screenshot and a clean close', async () => {
    const ref = refOn(harness.sshHostId);
    const info = await harness.console.getConsoleInfo(ref);
    expect(info.vnc.state).toBe('ready');
    expect(harness.console.hostConsoleStatus(harness.sshHostId)).toEqual({
      lastFailure: null,
      sshSession: 'idle',
    });

    const { stream, password } = await harness.console.openVnc(
      ref,
      await runOf(harness, ref),
    );
    expect(
      harness.console.hostConsoleStatus(harness.sshHostId).sshSession,
    ).toBe('open');
    const client = await RfbClient.connect(stream, {
      password: password ?? undefined,
    });
    expect(client.width).toBeGreaterThan(0);
    expect(await client.settled({ quietMs: 1_000, timeoutMs: 20_000 })).toBe(
      true,
    );
    expect(client.screenshot().subarray(1, 4).toString()).toBe('PNG');
    await client.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(
      harness.console.hostConsoleStatus(harness.sshHostId).sshSession,
    ).toBe('idle');
  }, 120_000);

  it('shares one SSH session between consoles and keeps both streams apart', async () => {
    const ref = refOn(harness.sshHostId);
    const domainId = await runOf(harness, ref);
    const [first, second] = await Promise.all([
      harness.console.openVnc(ref, domainId),
      harness.console.openVnc(ref, domainId),
    ]);
    const [one, two] = await Promise.all([
      upstreamHandshake(first.stream, { shared: true }),
      upstreamHandshake(second.stream, { shared: true }),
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
      expect(host.console.hostConsoleStatus(host.hostId).lastFailure).toEqual({
        reason: 'console_forwarding_refused',
        at: expect.any(Date),
      });
    }, 120_000);

    it('is allowed with restrict,port-forwarding', async () => {
      const host = await variantHost(`restrict,port-forwarding,${COMMAND}`);
      const ref = refOn(host.hostId);

      const { stream } = await host.console.openVnc(
        ref,
        await runOf(host, ref),
      );
      const handshake = await upstreamHandshake(stream, { shared: true });

      expect(handshake.serverInit.width).toBeGreaterThan(0);
      stream.destroy();
      expect(
        host.console.hostConsoleStatus(host.hostId).lastFailure,
      ).toBeNull();
    }, 120_000);

    it('is allowed with the line Rebroid suggests', async () => {
      const line = authorizedKeyLine(variantKey.public, 'harness');
      expect(line.startsWith('restrict,port-forwarding,command=')).toBe(true);
      const host = await variantHost(
        line.slice(0, line.indexOf(` ${variantKey.public}`)),
      );
      const ref = refOn(host.hostId);

      const { stream } = await host.console.openVnc(
        ref,
        await runOf(host, ref),
      );
      await upstreamHandshake(stream, { shared: true });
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
        client.connect({
          host: '127.0.0.1',
          port: 22,
          username: 'root',
          privateKey: variantKey.private,
          hostVerifier: () => true,
        });
      });

    const openConsole = async (host: SshConsoleHost) => {
      const ref = refOn(host.hostId);
      const { stream } = await host.console.openVnc(
        ref,
        await runOf(host, ref),
      );
      await upstreamHandshake(stream, { shared: true });
      stream.destroy();
      expect(
        host.console.hostConsoleStatus(host.hostId).lastFailure,
      ).toBeNull();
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

      await expect(
        host.sessions.openChannel(
          host.hostId,
          '/var/lib/libvirt/qemu/nothing.sock',
        ),
      ).rejects.toMatchObject({ kind: 'ConnectionLost' });
      expect(
        host.console.hostConsoleStatus(host.hostId).lastFailure,
      ).toBeNull();
    }, 120_000);
  });
});
