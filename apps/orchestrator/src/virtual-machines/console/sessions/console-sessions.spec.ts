import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { encodeFramebufferUpdateRequest } from '@rebroid/rfb';
import { Duplex, PassThrough } from 'node:stream';
import {
  LibvirtAdapterError,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import {
  browserHeaders,
  consoleCallers,
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../../testing/console-world';
import type { ConsoleViewer, ViewerClose } from '../../testing/console-viewer';
import { makeConsoleReady } from '../../testing/fake-rfb-consoles';

const [seedA, seedB] = seedHosts(['a', 'b']);

describe('console sessions (Seam 1)', () => {
  let w: ConsoleWorld;

  /** Moves the clock and lets what that triggers run, including the pongs. */
  const advance = async (ms: number) => {
    for (let left = ms; left > 0; left -= 500) {
      await vi.advanceTimersByTimeAsync(Math.min(left, 500));
      await w.flush(2);
    }
  };

  /** What a viewer saw when its connection closed; the WebSocket close handshake needs the (faked) clock to move. */
  const closing = async (viewer: ConsoleViewer) => {
    let result: ViewerClose | undefined;
    void viewer.closed.then((value) => {
      result = value;
    });
    for (let step = 0; step < 50 && !result; step += 1) {
      await advance(100);
    }
    if (!result) throw new Error('The viewer did not close.');
    return result;
  };

  const denied = { code: 1008, reason: 'denied' };
  /** The browser gets a WebSocket that closes at once, and no reason why. */
  const expectDenied = async (sessionId: string) =>
    expect(await closing(await w.connect(sessionId))).toEqual(denied);

  const updateRequest = () =>
    encodeFramebufferUpdateRequest(false, { x: 0, y: 0, width: 4, height: 4 });

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    vi.useFakeTimers();
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'local', seed: seedA },
        { id: 'b', kind: 'local', seed: seedB },
      ]),
    );
  });

  afterEach(async () => {
    await w.close();
  });

  describe('the pipe', () => {
    it('closes machine_stopped when the run it was minted for is gone', async () => {
      const session = await w.mintOk();
      w.fake.failNext('openVnc', new LibvirtAdapterError('InvalidState'));

      const viewer = await w.connect(session.sessionId);

      expect(await closing(viewer)).toEqual({
        code: 1000,
        reason: 'machine_stopped',
      });
    });
  });

  describe('watching an open console', () => {
    describe('idle and lifetime', () => {
      it('gives up on a machine that does not answer the security handshake within the adapter’s 5 seconds', async () => {
        w.fake.useVncEndpoints(
          () =>
            new Duplex({
              read() {
                // Never sends anything.
              },
              write(_chunk, _encoding, callback) {
                callback();
              },
            }),
        );
        const session = await w.mintOk();
        const viewer = await w.connect(session.sessionId);

        await advance(4_000);
        expect(viewer.socket.readyState).toBe(1);
        await advance(2_000);

        expect(await closing(viewer)).toEqual({
          code: 1011,
          reason: 'upstream_failed',
        });
      });
    });
  });

  describe('what ends a console at once', () => {
    const ref: MachineRef = machines.web;

    it('closes when the machine turns out to be in another run after the host resynced', async () => {
      const { viewer } = await w.openConsole();

      w.fake.drop('a');
      w.fake.loadSeed(seedA);
      makeConsoleReady(w.fake, ref);
      w.fake.restore('a');
      await w.flush();

      expect(await closing(viewer)).toEqual({
        code: 1000,
        reason: 'machine_stopped',
      });
    });

    it('closes the consoles of a host that is disabled or removed, and only of that host', async () => {
      const web = await w.openConsole(machines.web);
      const ci = await w.openConsole(machines.ci, consoleCallers.bob);

      w.fake.disable('a');
      await w.flush();

      expect(await closing(web.viewer)).toEqual({
        code: 1011,
        reason: 'upstream_failed',
      });
      expect(ci.viewer.socket.readyState).toBe(1);

      w.fake.deleteHost('b');
      await w.flush();

      expect(await closing(ci.viewer)).toEqual({
        code: 1011,
        reason: 'upstream_failed',
      });
    });

    describe('POST /virtual-machines/console/sessions/revoke', () => {
      const revoke = (payload: unknown) =>
        w.app.inject({
          method: 'POST',
          url: '/virtual-machines/console/sessions/revoke',
          payload: payload as object,
        });

      it('closes the consoles and forgets the sessions of the accounts, without caller headers', async () => {
        const alice = await w.openConsole(machines.web, consoleCallers.alice);
        const bob = await w.openConsole(machines.ci, consoleCallers.bob);
        const { sessionId } = await w.mintOk(
          machines.web,
          consoleCallers.alice,
        );

        const response = await revoke({ ownerUserIds: ['alice'] });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ revoked: 2 });
        expect(await closing(alice.viewer)).toEqual({
          code: 1008,
          reason: 'revoked',
        });
        await expectDenied(sessionId);
        expect(bob.viewer.socket.readyState).toBe(1);
      });

      it('refuses a mint that was in flight when the account was revoked', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const getInfo = w.consolePort.getConsoleInfo.bind(w.consolePort);
        vi.spyOn(w.consolePort, 'getConsoleInfo').mockImplementationOnce(
          async (...args) => {
            await gate;
            return getInfo(...args);
          },
        );
        const minting = w.mint(machines.web, consoleCallers.alice);
        await w.flush();

        await revoke({ ownerUserIds: ['alice'] });
        release();

        expect((await minting).statusCode).toBe(403);
        expect(
          await w.metric('rebroid_vm_console_mints_total', {
            outcome: 'revoked',
          }),
        ).toBe(1);
        expect(
          await w.metric('rebroid_vm_console_mints_total', {
            outcome: 'unavailable_state',
          }),
        ).toBe(0);
        const next = await w.mint(machines.web, consoleCallers.alice);
        expect(next.statusCode).toBe(201);
      });
    });

    describe('while web is asked about the browser', () => {
      /** Holds web's answer; calling the result lets it answer. */
      const holdWeb = () => {
        let release: () => void = () => undefined;
        w.web.hold = new Promise<void>((resolve) => {
          release = resolve;
        });
        return () => {
          w.web.hold = null;
          release();
        };
      };

      it('lets go of the session of a browser that left', async () => {
        w.settings.maxPerMachine = 1;
        const { sessionId } = await w.mintOk();
        const answer = holdWeb();
        const connection = new PassThrough();
        void w.connect(sessionId, browserHeaders, connection);
        await w.flush();
        expect(w.service.openMachines()).toHaveLength(1);

        connection.destroy();
        // As ws does for a connection that is gone: the upgrade never calls back.
        vi.spyOn(w.fastify.websocketServer, 'handleUpgrade').mockImplementation(
          () => undefined,
        );
        answer();
        await w.flush();

        expect(w.service.openMachines()).toEqual([]);
        expect((await w.mint(machines.web)).statusCode).toBe(201);
      });
    });
  });

  describe('reporting', () => {
    it('logs the opening and closing of a console without credentials', async () => {
      const lines: Record<string, unknown>[] = [];
      vi.spyOn(Logger.prototype, 'log').mockImplementation((line: unknown) => {
        if (typeof line === 'object' && line) {
          lines.push(line as Record<string, unknown>);
        }
      });
      const { viewer } = await w.openConsole();
      await w.rfb.serverOf(machines.web).waitForClients();
      w.rfb
        .serverOf(machines.web)
        .sendFramebufferUpdate([
          { x: 0, y: 0, width: 1, height: 1, data: Buffer.alloc(4) },
        ]);
      await viewer.read(20);
      viewer.send(updateRequest());
      await w.rfb
        .serverOf(machines.web)
        .waitForMessage((m) => m.type === 'framebufferUpdateRequest');
      w.fake.forceOffMachine('a', machines.web.uuid);
      await closing(viewer);
      await w.flush();

      const open = lines.find((line) => line.event === 'vm.console.open');
      const close = lines.find((line) => line.event === 'vm.console.close');
      expect(open).toMatchObject({
        userId: 'alice',
        hostId: 'a',
        uuid: machines.web.uuid,
        control: false,
        clipboard: false,
      });
      expect(open?.consoleId).toEqual(expect.any(String));
      expect(close).toMatchObject({
        consoleId: open?.consoleId,
        outcome: 'machine_stopped',
        established: true,
        bytesToBrowser: expect.any(Number),
        bytesToGuest: 10,
      });
      expect(close?.bytesToBrowser).toBeGreaterThanOrEqual(20);
      expect(close?.durationMs).toEqual(expect.any(Number));
      const text = JSON.stringify(lines);
      expect(text).not.toContain('next-auth');
      expect(text).not.toContain('shared-secret');
    });
  });
});
