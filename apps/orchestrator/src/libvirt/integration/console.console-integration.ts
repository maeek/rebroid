// The console contract and the generated VNC socket against libvirtd with the
// QEMU driver (TCG) in a container. Run with `pnpm test:console-integration`;
// it is not part of `pnpm test`.
import { Logger } from '@nestjs/common';
import { upstreamHandshake } from '@rebroid/rfb';
import { stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { describeConsoleContract } from '../testing/console-contract';
import {
  startConsoleHarness,
  type ConsoleHarness,
} from '../testing/console-harness';

describe('the console on libvirtd with the QEMU driver', () => {
  let harness: ConsoleHarness;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    harness = await startConsoleHarness();
  }, 180_000);

  afterAll(async () => {
    await harness?.dispose();
  }, 120_000);

  describeConsoleContract('the adapter on libvirtd (QEMU, TCG)', () =>
    Promise.resolve(harness.world()),
  );

  describe('the socket libvirt generates', () => {
    it('is read from the live XML, exists in the shared directory and speaks RFB', async () => {
      const uuid = await harness.define('console-socket', { vnc: 'socket' });
      const ref = { hostId: harness.hostId, uuid };
      await harness.lifecycle.start(ref);
      const info = await harness.console.getConsoleInfo(ref);
      if (info.vnc.state !== 'ready' || info.domainId === null) {
        throw new Error(`Not ready: ${JSON.stringify(info)}`);
      }
      const path = info.vnc.socket.path;
      expect(path).toMatch(
        new RegExp(
          `^${harness.qemuDir}/domain-\\d+-console-socket/vnc\\.sock$`,
        ),
      );
      expect(dirname(path as string).startsWith(harness.qemuDir)).toBe(true);
      expect((await stat(path as string)).isSocket()).toBe(true);

      const { stream } = await harness.console.openVnc(ref, info.domainId);
      const handshake = await upstreamHandshake(stream, { shared: true });
      expect(handshake.security).toBe('none');
      expect(handshake.serverInit.width).toBeGreaterThan(0);
      expect(handshake.serverInit.height).toBeGreaterThan(0);
      stream.destroy();
    });
  });
});
