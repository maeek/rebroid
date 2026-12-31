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
import {
  encodeFramebufferUpdateRequest,
  encodeQemuExtendedKeyEvent,
} from '@rebroid/rfb';
import { EventEmitter } from 'node:events';
import { Duplex, PassThrough } from 'node:stream';
import type { WebSocket } from '@fastify/websocket';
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

  describe('minting a session', () => {
    it('answers 404 for a machine outside the caller’s scope, like one that does not exist', async () => {
      const others = await w.mint(machines.ci, consoleCallers.alice);
      const unowned = await w.mint(machines.scratch, consoleCallers.alice);
      const unknown = await w.mint(
        { hostId: 'a', uuid: 'a0000000-0000-4000-8000-0000000000ff' },
        consoleCallers.admin,
      );

      expect([others, unowned, unknown].map((r) => r.statusCode)).toEqual([
        404, 404, 404,
      ]);
    });

    describe('when the console is not ready', () => {
      const scratch = machines.scratch;

      it.each([
        ['no-vnc', { vnc: 'none' }],
        ['tcp-listen', { vnc: 'tcp' }],
        ['not-shared', { vnc: 'socket-not-shared' }],
      ] as const)(
        'answers 409 console_setup_required for %s',
        async (reason, patch) => {
          w.fake.configureConsole(scratch.hostId, scratch.uuid, patch);
          w.fake.changeLiveConsole(scratch.hostId, scratch.uuid, patch);

          const response = await w.mint(scratch, consoleCallers.admin);

          expect(response.statusCode).toBe(409);
          expect(response.json()).toMatchObject({
            code: 'console_setup_required',
            reason,
          });
        },
      );
    });

    describe('limits', () => {
      it('answers 429 console_session_limit past the per-machine limit and takes sessions again once one closes', async () => {
        w.settings.maxPerMachine = 1;
        const { viewer } = await w.openConsole(
          machines.web,
          consoleCallers.admin,
        );

        const over = await w.mint(machines.web, consoleCallers.admin);
        expect(over.statusCode).toBe(429);
        expect(over.json().code).toBe('console_session_limit');
        // Another machine is not affected.
        expect(
          (await w.mint(machines.scratch, consoleCallers.admin)).statusCode,
        ).toBe(201);

        viewer.close();
        await closing(viewer);
        // The in-memory WebSocket pair has no TCP end: the server gives up waiting for it after 30 seconds.
        await advance(31_000);
        expect(
          (await w.mint(machines.web, consoleCallers.admin)).statusCode,
        ).toBe(201);
      });
    });
  });

  describe('admitting the browser', () => {
    describe('refusals look the same', () => {
      const cases: [string, (sessionId: string) => Promise<void> | void][] = [];
      cases.push(
        [
          'web refuses',
          () => {
            w.web.refuse = true;
          },
        ],
        [
          'another account',
          () => {
            w.web.overrides = { userId: 'mallory' };
          },
        ],
        [
          'the account lost the capability',
          () => {
            w.web.overrides = {
              capabilities: { control: false, clipboard: true },
            };
          },
        ],
        [
          'virtual machines are off',
          () => {
            w.features.enabled = false;
          },
        ],
        [
          'the machine left the owner’s scope',
          async () => {
            await w.world.own(machines.web, 'carol');
          },
        ],
      );

      it.each(cases)('when %s', async (_name, change) => {
        const { sessionId } = await w.mintOk(
          machines.web,
          consoleCallers.alice,
          { control: true, clipboard: false },
        );
        await change(sessionId);

        await expectDenied(sessionId);
        // The session is gone for good, even once what was wrong is fixed.
        w.web.refuse = false;
        await expectDenied(sessionId);
      });
    });

    it.each([
      [
        'machine_stopped',
        1000,
        'the machine stopped without an event',
        () =>
          w.fake.changeMachineQuietly('a', machines.web.uuid, (detail) => {
            detail.state = 'shutoff';
          }),
      ],
      [
        'machine_stopped',
        1000,
        'the machine is in another run',
        () => w.fake.loadSeed(seedA),
      ],
      [
        'upstream_failed',
        1011,
        'the host does not answer',
        () =>
          w.fake.failNext('getRun', new LibvirtAdapterError('ConnectionLost')),
      ],
    ])(
      'closes a browser web vouches for with %s (%i) when %s',
      async (reason, code, _name, change) => {
        const { sessionId } = await w.mintOk();
        change();

        expect(await closing(await w.connect(sessionId))).toEqual({
          code,
          reason,
        });
      },
    );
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

    it('forgets sessions nobody opened yet when the machine stops', async () => {
      const { sessionId } = await w.mintOk();

      w.fake.forceOffMachine(ref.hostId, ref.uuid);
      await w.flush();
      w.fake.startMachine(ref.hostId, ref.uuid);
      await w.flush();

      await expectDenied(sessionId);
    });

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

    it('ends what is bound to an earlier run after a resync, whatever else the machine has bound', async () => {
      const live = (await w.consolePort.getConsoleInfo(ref)).runId as number;
      const ended = { stale: vi.fn(), current: vi.fn() };
      const watch = (runId: number, end: (reason: string) => void) => {
        const letGo = w.service.watchRun({
          hostId: ref.hostId,
          uuid: ref.uuid,
          runId,
          end: (reason) => {
            letGo();
            end(reason);
          },
        });
      };
      // The current run is registered last: a check keyed by machine would keep only its id.
      watch(live + 1000, ended.stale);
      watch(live, ended.current);

      w.fake.drop('a');
      w.fake.restore('a');
      await w.flush();

      expect(ended.stale).toHaveBeenCalledWith('machine_stopped');
      expect(ended.current).not.toHaveBeenCalled();
    });

    it('forgets sessions nobody opened yet when the host connection drops, and keeps open consoles', async () => {
      const { viewer } = await w.openConsole();
      const { sessionId } = await w.mintOk(
        machines.scratch,
        consoleCallers.admin,
      );

      w.fake.drop('a');
      w.fake.restore('a');
      await w.flush();

      await expectDenied(sessionId);
      expect(viewer.socket.readyState).toBe(1);
    });

    it('refuses an owner’s session at admission when the stored owner changed unnoticed', async () => {
      const { sessionId } = await w.mintOk(machines.web, consoleCallers.alice);

      // No change event: only the check at admission can notice.
      await w.world.own(ref, 'carol');

      await expectDenied(sessionId);
    });

    it('closes every console and refuses new ones when virtual machines are turned off', async () => {
      const first = await w.openConsole(machines.web);
      const pending = await w.mintOk(machines.web);

      w.features.turnOff();
      await w.flush();

      expect(await closing(first.viewer)).toEqual({
        code: 1008,
        reason: 'revoked',
      });
      await expectDenied(pending.sessionId);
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

    it('releases what the viewer holds pressed when an automation blocks its input', async () => {
      const { viewer } = await w.openConsole(
        machines.web,
        consoleCallers.alice,
        { control: true, clipboard: false },
      );
      const server = w.rfb.serverOf(machines.web);
      viewer.send(encodeQemuExtendedKeyEvent(true, 0xffe3, 29));
      await server.waitForMessage((m) => m.type === 'qemuExtendedKeyEvent');

      w.automationState.activate(machines.ci, 'block');
      w.automationState.activate(ref, 'allow');
      await w.flush();
      expect(server.messages).toHaveLength(1);
      w.automationState.activate(ref, 'block');
      await w.flush();

      expect(server.messages).toHaveLength(2);
      expect(server.messages[1]).toMatchObject({
        type: 'qemuExtendedKeyEvent',
        down: false,
        keycode: 29,
      });
    });

    it('closes the consoles of a machine or a host on request', async () => {
      const web = await w.openConsole(machines.web);
      const ci = await w.openConsole(machines.ci, consoleCallers.bob);

      w.service.closeForHost('a', 'upstream_failed');
      await w.flush();

      expect(await closing(web.viewer)).toEqual({
        code: 1011,
        reason: 'upstream_failed',
      });
      expect(ci.viewer.socket.readyState).toBe(1);
      w.service.closeForMachine(machines.ci, 'machine_stopped');
      expect(await closing(ci.viewer)).toEqual({
        code: 1000,
        reason: 'machine_stopped',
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

    it('lets go of a session whose browser socket was closed before it connected', async () => {
      w.settings.maxPerMachine = 1;
      const openVnc = vi.spyOn(w.consolePort, 'openVnc');
      const { sessionId } = await w.mintOk();
      const admitted = await w.service.admit(sessionId, {
        host: 'rebroid.test',
        cookie: '__Host-rebroid-session=abc',
      });
      if ('refused' in admitted)
        throw new Error('The session was not admitted.');
      const socket = Object.assign(new EventEmitter(), {
        readyState: 3,
        close: vi.fn(),
        ping: vi.fn(),
      });

      await w.service.connect(socket as unknown as WebSocket, admitted);

      expect(openVnc).not.toHaveBeenCalled();
      expect(socket.close).not.toHaveBeenCalled();
      // Its place in the limits is free again.
      expect((await w.mint(machines.web)).statusCode).toBe(201);
      expect(
        await w.metric('rebroid_vm_console_closes_total', { reason: 'closed' }),
      ).toBe(1);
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
      expect(text).not.toContain('rebroid-session');
      expect(text).not.toContain('shared-secret');
    });
  });
});
