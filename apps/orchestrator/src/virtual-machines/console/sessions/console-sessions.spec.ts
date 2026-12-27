import { Logger } from '@nestjs/common';
import {
  encodeClientCutText,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodePointerEvent,
  encodeQemuAudio,
  encodeQemuExtendedKeyEvent,
  encodeSetDesktopSize,
  encoding,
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
const refused = 'Unexpected server response: 403';

describe('console sessions (Seam 1)', () => {
  let w: ConsoleWorld;

  /** Moves the clock and lets what that triggers run, including the pongs. */
  const advance = async (ms: number) => {
    for (let left = ms; left > 0; left -= 500) {
      await jest.advanceTimersByTimeAsync(Math.min(left, 500));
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
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'local', seed: seedA },
        { id: 'b', kind: 'local', seed: seedB },
      ]),
    );
  });

  afterEach(async () => {
    await w.close();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('minting a session', () => {
    it('gives the owner of a running machine a single-use session that expires in a minute', async () => {
      const response = await w.mint(machines.web);

      expect(response.statusCode).toBe(201);
      const session = response.json();
      expect(session).toEqual({
        sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        protocol: 'vnc',
        path: `/console/vm/sessions/${session.sessionId}`,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        capabilities: { control: false, clipboard: false },
        clipboard: 'agent-connected',
        pointer: 'tablet',
        resizable: 'unknown',
        signIn: null,
      });
      expect(JSON.stringify(session)).not.toContain('sock');
    });

    it('lets an administrator open any machine, unowned and paused ones included', async () => {
      const unowned = await w.mint(machines.scratch, consoleCallers.admin);
      const bobs = await w.mint(machines.ci, consoleCallers.admin);

      expect(unowned.statusCode).toBe(201);
      expect(bobs.statusCode).toBe(201);
    });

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

    it('answers 503 while the machine’s host is not connected', async () => {
      w.fake.drop('a');

      const response = await w.mint(machines.web);

      expect(response.statusCode).toBe(503);
      expect(response.json().code).toBe('host_unavailable');
    });

    it('is refused while virtual machines are turned off', async () => {
      w.features.enabled = false;

      const response = await w.mint(machines.web);

      expect(response.statusCode).toBe(409);
      expect(response.json().code).toBe('feature_disabled');
    });

    it.each([
      [
        'the calling user',
        {},
        { capabilities: { control: false, clipboard: false } },
      ],
      ['the capabilities', consoleCallers.alice, {}],
      [
        'boolean capabilities',
        consoleCallers.alice,
        { capabilities: { control: 'yes', clipboard: false } },
      ],
    ])('answers 400 without %s', async (_name, headers, payload) => {
      const response = await w.app.inject({
        method: 'POST',
        url: `/virtual-machines/hosts/a/machines/${machines.web.uuid}/console/sessions`,
        headers,
        payload,
      });

      expect(response.statusCode).toBe(400);
    });

    it('answers 409 console_unavailable_state for a machine that is shut off', async () => {
      const response = await w.mint(machines.db);

      expect(response.statusCode).toBe(409);
      expect(response.json().code).toBe('console_unavailable_state');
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

      it('answers 409 console_restart_required when only the next start is set up', async () => {
        w.fake.changeLiveConsole(scratch.hostId, scratch.uuid, { vnc: 'none' });

        const response = await w.mint(scratch, consoleCallers.admin);

        expect(response.statusCode).toBe(409);
        expect(response.json().code).toBe('console_restart_required');
      });

      it('answers 409 console_unreachable when the socket is outside the mounted directories', async () => {
        w.fake.setConsoleSocketDirs(['/srv/elsewhere']);

        const response = await w.mint(scratch, consoleCallers.admin);

        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({
          code: 'console_unreachable',
          reason: 'outside-mounts',
        });
      });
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

      it('answers 429 past the per-user limit, across machines', async () => {
        w.settings.maxPerUser = 2;
        await w.mintOk(machines.web, consoleCallers.admin);
        await w.mintOk(machines.scratch, consoleCallers.admin);

        const over = await w.mint(machines.ci, consoleCallers.admin);
        expect(over.statusCode).toBe(429);
        // Another user is not affected.
        expect(
          (await w.mint(machines.web, consoleCallers.alice)).statusCode,
        ).toBe(201);
      });

      it('answers 429 past the limit for all consoles', async () => {
        w.settings.maxSessions = 2;
        await w.mintOk(machines.web, consoleCallers.alice);
        await w.mintOk(machines.ci, consoleCallers.bob);

        expect(
          (await w.mint(machines.scratch, consoleCallers.admin)).statusCode,
        ).toBe(429);
      });

      it('lets a session that was never opened go after its minute', async () => {
        w.settings.maxPerMachine = 1;
        await w.mintOk(machines.web);
        expect((await w.mint(machines.web)).statusCode).toBe(429);

        await advance(60_000);

        expect((await w.mint(machines.web)).statusCode).toBe(201);
      });

      it('closes with limit when the limit was passed between the mint and the connection', async () => {
        const first = await w.openConsole(machines.web, consoleCallers.admin);
        const second = await w.mintOk(machines.web, consoleCallers.admin);
        w.settings.maxPerMachine = 1;

        const viewer = await w.connect(second.sessionId);

        expect(await closing(viewer)).toEqual({ code: 1013, reason: 'limit' });
        // The console that was open stays.
        w.rfb
          .serverOf(machines.web)
          .sendFramebufferUpdate([
            { x: 0, y: 0, width: 1, height: 1, data: Buffer.alloc(4) },
          ]);
        expect(await first.viewer.read(20)).toHaveLength(20);
      });
    });
  });

  describe('admitting the browser', () => {
    it('opens a session once', async () => {
      const session = await w.mintOk();

      const viewer = await w.connect(session.sessionId);
      await viewer.handshake();

      await expectDenied(session.sessionId);
    });

    it('asks web with the browser’s cookie and host, the service secret and the session’s user and machine', async () => {
      const { sessionId } = await w.mintOk();

      await w.connect(sessionId);

      expect(w.web.calls[0]).toEqual({
        cookie: browserHeaders.cookie,
        secret: 'shared-secret',
        forwardedHost: browserHeaders.host,
        user: 'alice',
        host: 'a',
        machine: machines.web.uuid,
      });
    });

    it('refuses a session after its minute without asking web', async () => {
      const { sessionId } = await w.mintOk();

      await advance(60_000);

      await expectDenied(sessionId);
      expect(w.web.calls).toHaveLength(0);
    });

    it('refuses unknown and malformed ids the same way, without asking web', async () => {
      await w.mintOk();

      await expectDenied('4a1cb2d8-0000-4000-8000-000000000000');
      await expectDenied('not-a-session');
      expect(w.web.calls).toHaveLength(0);
    });

    it.each([
      [
        'no cookie',
        { host: browserHeaders.host, origin: browserHeaders.origin },
      ],
      ['another origin', { ...browserHeaders, origin: 'https://evil.example' }],
      [
        'a cookie that is not a session cookie',
        { ...browserHeaders, cookie: 'theme=dark' },
      ],
    ])(
      'refuses a browser with %s without asking web',
      async (_name, headers) => {
        const { sessionId } = await w.mintOk();

        await expect(w.connect(sessionId, headers)).rejects.toThrow(refused);
        expect(w.web.calls).toHaveLength(0);
      },
    );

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

    it('does not let two connections race for the same session', async () => {
      const { sessionId } = await w.mintOk();

      const viewers = await Promise.all([
        w.connect(sessionId),
        w.connect(sessionId),
      ]);
      await advance(100);

      expect(viewers.map((viewer) => viewer.socket.readyState).sort()).toEqual([
        1, 3,
      ]);
    });

    it('closes with unverified when web cannot be reached, and the session is used up', async () => {
      const { sessionId } = await w.mintOk();
      w.web.down = true;

      expect(await closing(await w.connect(sessionId))).toEqual({
        code: 1013,
        reason: 'unverified',
      });

      w.web.down = false;
      await expectDenied(sessionId);
      const admissions = (outcome: string) =>
        w.metric('rebroid_vm_console_admissions_total', { outcome });
      expect(await admissions('unverified')).toBe(1);
      expect(await admissions('refused')).toBe(1);
      expect(await admissions('admitted')).toBe(0);
    });
  });

  describe('the pipe', () => {
    it('does both handshakes, forces the shared flag and forwards the machine’s ServerInit', async () => {
      const server = w.rfb.serverOf(machines.web, {
        width: 1024,
        height: 600,
        name: 'a-web',
      });
      const session = await w.mintOk();
      const viewer = await w.connect(session.sessionId);

      const serverInit = await viewer.handshake(false);

      expect(serverInit.readUInt16BE(0)).toBe(1024);
      expect(serverInit.readUInt16BE(2)).toBe(600);
      expect(serverInit.subarray(24).toString()).toBe('a-web');
      await server.waitForClients();
      expect(server.clientInits).toEqual([true]);
    });

    it('authenticates to a machine that has a VNC password with it', async () => {
      const server = w.rfb.serverOf(machines.web, { password: 'vnc-secret' });
      const patch = { password: 'vnc-secret' };
      w.fake.configureConsole('a', machines.web.uuid, patch);
      w.fake.changeLiveConsole('a', machines.web.uuid, patch);

      const { serverInit } = await w.openConsole();

      expect(serverInit.length).toBeGreaterThan(24);
      expect(server.authResults).toEqual(['ok']);
    });

    it('closes without any browser handshake when the machine wants an authentication Rebroid lacks', async () => {
      w.rfb.serverOf(machines.web, { securityTypes: [19] });
      const session = await w.mintOk();
      const viewer = await w.connect(session.sessionId);

      expect(await closing(viewer)).toEqual({
        code: 1011,
        reason: 'console_auth_unsupported',
      });
      expect(viewer.pending).toBe(0);
    });

    it('closes upstream_failed when the console cannot be opened', async () => {
      const session = await w.mintOk();
      w.fake.failNext('openVnc', new LibvirtAdapterError('ConnectionLost'));

      const viewer = await w.connect(session.sessionId);

      expect(await closing(viewer)).toEqual({
        code: 1011,
        reason: 'upstream_failed',
      });
    });

    it('closes machine_stopped when the run it was minted for is gone', async () => {
      const session = await w.mintOk();
      w.fake.failNext('openVnc', new LibvirtAdapterError('InvalidState'));

      const viewer = await w.connect(session.sessionId);

      expect(await closing(viewer)).toEqual({
        code: 1000,
        reason: 'machine_stopped',
      });
    });

    it('closes when the machine’s VNC connection ends', async () => {
      const { viewer } = await w.openConsole();

      w.rfb.serverOf(machines.web).close();
      await advance(600);

      expect(await closing(viewer)).toEqual({
        code: 1011,
        reason: 'upstream_failed',
      });
    });

    it('shows the viewer the machine’s screen as the machine sends it', async () => {
      const { viewer } = await w.openConsole();
      const server = w.rfb.serverOf(machines.web);

      server.sendFramebufferUpdate([
        { x: 1, y: 2, width: 2, height: 1, data: Buffer.alloc(8, 9) },
      ]);
      const bytes = await viewer.read(4 + 12 + 8);

      expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0, 0, 0, 1]));
      expect(bytes.subarray(16)).toEqual(Buffer.alloc(8, 9));
    });

    describe.each([
      [{ control: false, clipboard: false }, [], false],
      [
        { control: true, clipboard: false },
        ['keys', 'pointer', 'resize'],
        false,
      ],
      [{ control: false, clipboard: true }, ['text'], true],
      [
        { control: true, clipboard: true },
        ['keys', 'pointer', 'resize', 'text'],
        true,
      ],
    ] as const)(
      'for a console with %j',
      (capabilities, passes, keepsClipboardEncoding) => {
        const types = {
          keys: ['keyEvent', 'qemuExtendedKeyEvent'],
          pointer: ['pointerEvent'],
          resize: ['setDesktopSize'],
          text: ['clientCutText', 'clientCutText'],
        };
        const expected = [
          ...passes.flatMap((kind) => types[kind]),
          'framebufferUpdateRequest',
        ];

        it('passes exactly the input it was granted to the machine', async () => {
          const { viewer, session } = await w.openConsole(
            machines.web,
            consoleCallers.alice,
            capabilities,
          );
          const server = w.rfb.serverOf(machines.web);
          expect(session.capabilities).toEqual(capabilities);

          viewer.send(encodeKeyEvent(true, 0x61));
          viewer.send(encodeQemuExtendedKeyEvent(true, 0x61, 30));
          viewer.send(encodePointerEvent(1, 5, 5));
          viewer.send(
            encodeSetDesktopSize(800, 600, [
              { id: 0, x: 0, y: 0, width: 800, height: 600, flags: 0 },
            ]),
          );
          viewer.send(encodeClientCutText(Buffer.from('secret')));
          viewer.send(encodeClientCutText(Buffer.alloc(8), true));
          viewer.send(encodeQemuAudio(1));
          viewer.send(updateRequest());
          await server.waitForMessage(
            (m) => m.type === 'framebufferUpdateRequest',
          );

          expect(server.messages.map((m) => m.type).sort()).toEqual(
            expected.sort(),
          );
        });

        it('rewrites SetEncodings, without the extended clipboard encoding unless the clipboard is granted', async () => {
          const { viewer } = await w.openConsole(
            machines.web,
            consoleCallers.alice,
            capabilities,
          );
          const server = w.rfb.serverOf(machines.web);

          viewer.sendEncodings([
            encoding.raw,
            encoding.extendedClipboard,
            encoding.qemuAudio,
            encoding.xvp,
            encoding.extendedDesktopSize,
          ]);
          await server.waitForMessage((m) => m.type === 'setEncodings');

          expect(server.encodings).toEqual(
            keepsClipboardEncoding
              ? [
                  encoding.raw,
                  encoding.extendedClipboard,
                  encoding.extendedDesktopSize,
                ]
              : [encoding.raw, encoding.extendedDesktopSize],
          );
        });
      },
    );

    it('reports the clipboard state of the machine to the browser, whatever the viewer holds', async () => {
      const response = await w.mint(machines.web, consoleCallers.alice, {
        control: true,
        clipboard: true,
      });

      expect(response.json()).toEqual(
        expect.objectContaining({
          capabilities: { control: true, clipboard: true },
          clipboard: 'agent-connected',
        }),
      );
    });

    it.each([
      ['an unknown message type', Buffer.from([99, 0, 0, 0])],
      [
        'an oversized clipboard message',
        encodeClientCutText(Buffer.alloc(300 * 1024)).subarray(0, 8),
      ],
    ])('closes with protocol_error for %s', async (_name, bytes) => {
      const { viewer } = await w.openConsole();

      viewer.send(bytes);

      expect(await closing(viewer)).toEqual({
        code: 1011,
        reason: 'protocol_error',
      });
    });

    it('closes with protocol_error for a text frame', async () => {
      const { viewer } = await w.openConsole();

      viewer.socket.send('hello');

      expect(await closing(viewer)).toEqual({
        code: 1011,
        reason: 'protocol_error',
      });
    });

    it('closes a frame over 512 KiB', async () => {
      const { viewer } = await w.openConsole();

      viewer.send(Buffer.alloc(512 * 1024 + 1));

      expect((await closing(viewer)).code).toBe(1009);
    });

    it('delivers everything, in order, to a viewer that stops reading for a while and catches up', async () => {
      const { viewer } = await w.openConsole();
      const server = w.rfb.serverOf(machines.web);
      const frame = 16 + 512 * 512 * 4;
      viewer.socket.pause();

      for (let count = 0; count < 12; count += 1) {
        server.sendFramebufferUpdate([
          {
            x: 0,
            y: 0,
            width: 512,
            height: 512,
            data: Buffer.alloc(512 * 512 * 4, count + 1),
          },
        ]);
        await w.flush(2);
      }
      viewer.socket.resume();

      for (let count = 0; count < 12; count += 1) {
        const bytes = await viewer.read(frame);
        expect(bytes[frame - 1]).toBe(count + 1);
      }
      expect(viewer.socket.readyState).toBe(1);
    }, 30_000);
  });

  describe('watching an open console', () => {
    it('keeps a console open while web keeps vouching for it, and pings the viewer', async () => {
      const { viewer } = await w.openConsole();
      const calls = w.web.calls.length;
      let pings = 0;
      viewer.socket.on('ping', () => {
        pings += 1;
      });

      await advance(35_000);

      expect(w.web.calls.length).toBeGreaterThanOrEqual(calls + 3);
      expect(pings).toBeGreaterThanOrEqual(3);
      expect(viewer.socket.readyState).toBe(1);
    });

    it('closes a console whose viewer stops answering pings', async () => {
      const { viewer } = await w.openConsole();
      viewer.answerPings = false;

      await advance(31_000);

      expect(await closing(viewer)).toEqual({ code: 1000, reason: 'closed' });
    });

    describe('revocation by recheck', () => {
      it.each([
        [
          'web refuses',
          () => {
            w.web.refuse = true;
          },
        ],
        [
          'the account changed',
          () => {
            w.web.overrides = { userId: 'mallory' };
          },
        ],
        [
          'the account session changed',
          () => {
            w.web.overrides = {
              accountSessionId: '11111111-1111-4111-8111-111111111111',
            };
          },
        ],
        [
          'a capability was lost',
          () => {
            w.web.overrides = {
              capabilities: { control: false, clipboard: true },
            };
          },
        ],
      ])('closes at the next check when %s', async (_name, change) => {
        const { viewer } = await w.openConsole(
          machines.web,
          consoleCallers.alice,
          { control: true, clipboard: false },
        );

        change();
        await advance(10_000);

        expect(await closing(viewer)).toEqual({
          code: 1008,
          reason: 'revoked',
        });
      });

      it('keeps a console open while web restarts, and closes it as unverified after a minute without web', async () => {
        const { viewer } = await w.openConsole();

        w.web.down = true;
        await advance(45_000);
        expect(viewer.socket.readyState).toBe(1);
        w.web.down = false;
        await advance(10_000);
        w.web.down = true;
        await advance(45_000);
        expect(viewer.socket.readyState).toBe(1);
        await advance(16_000);

        expect(await closing(viewer)).toEqual({
          code: 1013,
          reason: 'unverified',
        });
      });

      it('closes an owner’s console whose machine changed owner while web cannot be reached', async () => {
        const { viewer } = await w.openConsole();

        w.web.down = true;
        await w.world.own(machines.web, 'carol');
        await advance(10_000);

        expect(await closing(viewer)).toEqual({
          code: 1008,
          reason: 'revoked',
        });
      });

      it('closes within 10 seconds when the clipboard is lost', async () => {
        const { viewer } = await w.openConsole(
          machines.web,
          consoleCallers.alice,
          { control: true, clipboard: true },
        );

        w.web.overrides = { capabilities: { control: true, clipboard: false } };
        await advance(10_000);

        expect(await closing(viewer)).toEqual({
          code: 1008,
          reason: 'revoked',
        });
      });

      it('does not close when a capability the session never had is lost', async () => {
        const { viewer } = await w.openConsole(
          machines.web,
          consoleCallers.alice,
          { control: false, clipboard: false },
        );

        w.web.overrides = {
          capabilities: { control: false, clipboard: false },
        };
        await advance(20_000);

        expect(viewer.socket.readyState).toBe(1);
      });
    });

    describe('idle and lifetime', () => {
      it('closes as idle after the limit without keyboard, pointer or clipboard input', async () => {
        w.settings.idleMinutes = 1;
        const { viewer } = await w.openConsole();

        await advance(59_000);
        expect(viewer.socket.readyState).toBe(1);
        await advance(2_000);

        expect(await closing(viewer)).toEqual({ code: 1000, reason: 'idle' });
      });

      it('has no idle limit and no lifetime unless they are set', async () => {
        const timers = jest.spyOn(globalThis, 'setTimeout');
        const { viewer } = await w.openConsole();

        await advance(120_000);

        expect(viewer.socket.readyState).toBe(1);
        // Nothing waits longer than the grace for an unreachable web app.
        expect(Math.max(...timers.mock.calls.map(([, ms]) => ms ?? 0))).toBe(
          60_000,
        );
      });

      it('counts input, even dropped, as activity', async () => {
        w.settings.idleMinutes = 1;
        const { viewer } = await w.openConsole();

        await advance(40_000);
        viewer.send(encodeKeyEvent(true, 0x61));
        await w.flush();
        await advance(40_000);

        expect(viewer.socket.readyState).toBe(1);
        await advance(21_000);
        expect(await closing(viewer)).toEqual({ code: 1000, reason: 'idle' });
      });

      it('does not count framebuffer requests as activity', async () => {
        w.settings.idleMinutes = 1;
        const { viewer } = await w.openConsole();

        await advance(40_000);
        viewer.send(updateRequest());
        await w.flush();
        await advance(21_000);

        expect(await closing(viewer)).toEqual({ code: 1000, reason: 'idle' });
      });

      it('closes as expired at the end of its lifetime, active or not', async () => {
        w.settings.maxHours = 0.01;
        const { viewer } = await w.openConsole();

        for (let elapsed = 0; elapsed < 30_000; elapsed += 10_000) {
          viewer.send(encodeKeyEvent(true, 0x61));
          await w.flush();
          await advance(10_000);
        }
        expect(viewer.socket.readyState).toBe(1);
        await advance(7_000);

        expect(await closing(viewer)).toEqual({
          code: 1000,
          reason: 'expired',
        });
      });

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

      it('gives up on a machine that passes security but never sends ServerInit within 10 seconds', async () => {
        w.fake.useVncEndpoints(() => {
          let step = 0;
          const stream: Duplex = new Duplex({
            read() {
              // Pushes happen below.
            },
            write(_chunk: Buffer, _encoding, callback) {
              // Version, then the security choice; ClientInit and everything after get no answer.
              if (step === 0) stream.push(Buffer.from([1, 1]));
              if (step === 1) stream.push(Buffer.alloc(4));
              step += 1;
              callback();
            },
          });
          stream.push(Buffer.from('RFB 003.008\n'));
          return stream;
        });
        const session = await w.mintOk();
        const viewer = await w.connect(session.sessionId);

        await advance(9_000);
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

    it('closes when the machine stops', async () => {
      const { viewer } = await w.openConsole();

      w.fake.forceOffMachine(ref.hostId, ref.uuid);
      await w.flush();

      expect(await closing(viewer)).toEqual({
        code: 1000,
        reason: 'machine_stopped',
      });
    });

    it('closes when the machine is undefined', async () => {
      const { viewer } = await w.openConsole();

      w.fake.undefineMachine(ref.hostId, ref.uuid);
      await w.flush();

      expect(await closing(viewer)).toEqual({
        code: 1000,
        reason: 'machine_stopped',
      });
    });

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

    it('keeps a console open when the machine pauses, resumes or the host connection drops and returns', async () => {
      const { viewer } = await w.openConsole();
      const server = w.rfb.serverOf(ref);

      w.fake.pauseMachine(ref.hostId, ref.uuid);
      w.fake.resumeMachine(ref.hostId, ref.uuid);
      w.fake.drop('a');
      w.fake.restore('a');
      await w.flush();
      server.sendFramebufferUpdate([
        { x: 0, y: 0, width: 1, height: 1, data: Buffer.alloc(4) },
      ]);

      expect(await viewer.read(20)).toHaveLength(20);
      expect(viewer.socket.readyState).toBe(1);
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
      const ended = { stale: jest.fn(), current: jest.fn() };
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

    it('closes a console when its machine changes owner, but only for an owner scope', async () => {
      const owned = await w.openConsole(machines.web, consoleCallers.alice);
      const admin = await w.openConsole(machines.web, consoleCallers.admin);
      await w.world.own(ref, 'carol');
      w.world.model.refreshMachineView(ref);
      await w.flush();

      expect(await closing(owned.viewer)).toEqual({
        code: 1008,
        reason: 'revoked',
      });
      expect(admin.viewer.socket.readyState).toBe(1);
    });

    it('forgets an owner’s unopened session when its machine changes owner, and keeps an administrator’s', async () => {
      const owned = await w.mintOk(machines.web, consoleCallers.alice);
      const admin = await w.mintOk(machines.web, consoleCallers.admin);

      await w.world.own(ref, 'carol');
      w.world.model.refreshMachineView(ref);
      await w.flush();

      await expectDenied(owned.sessionId);
      const viewer = await w.connect(admin.sessionId);
      expect((await viewer.handshake()).length).toBeGreaterThan(0);
    });

    it('refuses an owner’s session at admission when the stored owner changed unnoticed', async () => {
      const { sessionId } = await w.mintOk(machines.web, consoleCallers.alice);

      // No change event: only the check at admission can notice.
      await w.world.own(ref, 'carol');

      await expectDenied(sessionId);
    });

    it('closes an owner’s console at the next recheck when the stored owner changed unnoticed', async () => {
      const owned = await w.openConsole(machines.web, consoleCallers.alice);
      const admin = await w.openConsole(machines.web, consoleCallers.admin);

      await w.world.own(ref, 'carol');
      await advance(10_000);

      expect(await closing(owned.viewer)).toEqual({
        code: 1008,
        reason: 'revoked',
      });
      expect(admin.viewer.socket.readyState).toBe(1);
    });

    it('forgets unopened sessions of a machine that is in another run after the host resynced', async () => {
      const { sessionId } = await w.mintOk();

      w.fake.drop('a');
      w.fake.loadSeed(seedA);
      makeConsoleReady(w.fake, ref);
      w.fake.restore('a');
      await w.flush();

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

    it('closes the consoles and forgets the sessions of the users web names', async () => {
      const alice = await w.openConsole(machines.web, consoleCallers.alice);
      const bob = await w.openConsole(machines.ci, consoleCallers.bob);
      const { sessionId } = await w.mintOk(machines.web, consoleCallers.alice);

      expect(w.service.revokeForUsers(['alice', 'nobody'])).toBe(2);
      await w.flush();

      expect(await closing(alice.viewer)).toEqual({
        code: 1008,
        reason: 'revoked',
      });
      await expectDenied(sessionId);
      expect(bob.viewer.socket.readyState).toBe(1);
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

      it('works while virtual machines are turned off', async () => {
        w.features.enabled = false;

        const response = await revoke({ ownerUserIds: ['alice'] });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ revoked: 0 });
      });

      it('refuses a mint that was in flight when the account was revoked', async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const getInfo = w.consolePort.getConsoleInfo.bind(w.consolePort);
        jest
          .spyOn(w.consolePort, 'getConsoleInfo')
          .mockImplementationOnce(async (...args) => {
            await gate;
            return getInfo(...args);
          });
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

      it.each([
        ['no accounts', { ownerUserIds: [] }],
        ['a blank account', { ownerUserIds: [' '] }],
        ['too many accounts', { ownerUserIds: Array(257).fill('alice') }],
        ['another field', { ownerUserIds: ['alice'], reason: 'x' }],
        ['no body', {}],
      ])('answers 400 for %s', async (_name, payload) => {
        expect((await revoke(payload)).statusCode).toBe(400);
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

      it.each([
        ['revoked', 1008, () => w.service.revokeForUsers(['alice'])],
        ['closed', 1000, () => w.service.closeAll('closed')],
        [
          'machine_stopped',
          1000,
          () => w.fake.forceOffMachine(ref.hostId, ref.uuid),
        ],
      ])('ends the session with %s (%i)', async (reason, code, end) => {
        const { sessionId } = await w.mintOk();
        const answer = holdWeb();
        const connecting = w.connect(sessionId);
        await w.flush();

        end();
        answer();

        expect(await closing(await connecting)).toEqual({ code, reason });
      });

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
        jest
          .spyOn(w.fastify.websocketServer, 'handleUpgrade')
          .mockImplementation(() => undefined);
        answer();
        await w.flush();

        expect(w.service.openMachines()).toEqual([]);
        expect((await w.mint(machines.web)).statusCode).toBe(201);
      });
    });

    it('lets go of a session whose browser leaves between the admission and the upgrade', async () => {
      const { sessionId } = await w.mintOk();
      const connection = new PassThrough();
      jest
        .spyOn(w.fastify.websocketServer, 'handleUpgrade')
        .mockImplementation(() => undefined);
      void w.connect(sessionId, browserHeaders, connection);
      await w.flush();
      expect(w.service.openMachines()).toHaveLength(1);

      connection.destroy();
      await w.flush();

      expect(w.service.openMachines()).toEqual([]);
    });

    it('answers 404 to a request that is not an upgrade, and leaves the session unused', async () => {
      const { sessionId } = await w.mintOk();

      const response = await w.app.inject({
        method: 'GET',
        url: `/console/vm/sessions/${sessionId}`,
        headers: browserHeaders,
      });

      expect(response.statusCode).toBe(404);
      expect(w.service.openMachines()).toEqual([]);
      const viewer = await w.connect(sessionId);
      expect((await viewer.handshake()).length).toBeGreaterThan(0);
    });

    it('closes with revoked when virtual machines were turned off before the console connected', async () => {
      const { sessionId } = await w.mintOk();
      // Admission asks twice; the connection is the third time.
      let asked = 0;
      jest.spyOn(w.features, 'isEnabled').mockImplementation(() => {
        asked += 1;
        return asked <= 2;
      });

      const viewer = await w.connect(sessionId);

      expect(await closing(viewer)).toEqual({ code: 1008, reason: 'revoked' });
    });

    it('destroys the machine’s stream when the console ends right after it was opened', async () => {
      const original = w.consolePort.openVnc.bind(w.consolePort);
      let stream: Duplex | undefined;
      jest
        .spyOn(w.consolePort, 'openVnc')
        .mockImplementation(async (...args) => {
          const vnc = await original(...args);
          stream = vnc.stream;
          w.service.closeForMachine(machines.web, 'closed');
          return vnc;
        });
      const { sessionId } = await w.mintOk();

      const viewer = await w.connect(sessionId);

      expect(await closing(viewer)).toEqual({ code: 1000, reason: 'closed' });
      expect(stream?.destroyed).toBe(true);
    });

    it('lets go of a session whose browser socket was closed before it connected', async () => {
      w.settings.maxPerMachine = 1;
      const openVnc = jest.spyOn(w.consolePort, 'openVnc');
      const { sessionId } = await w.mintOk();
      const admitted = await w.service.admit(sessionId, {
        host: 'rebroid.test',
        cookie: 'next-auth.session-token=abc',
      });
      if ('refused' in admitted)
        throw new Error('The session was not admitted.');
      const socket = Object.assign(new EventEmitter(), {
        readyState: 3,
        close: jest.fn(),
        ping: jest.fn(),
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

    it('closes every console when Rebroid shuts down', async () => {
      const first = await w.openConsole(machines.web);
      const second = await w.openConsole(machines.ci, consoleCallers.bob);

      await w.service.beforeApplicationShutdown();

      expect(await closing(first.viewer)).toEqual({
        code: 1000,
        reason: 'closed',
      });
      expect(await closing(second.viewer)).toEqual({
        code: 1000,
        reason: 'closed',
      });
    });
  });

  describe('reporting', () => {
    it('reports an opened console once, for the user, with what it allows', async () => {
      const { viewer } = await w.openConsole(
        machines.web,
        consoleCallers.alice,
        {
          control: true,
          clipboard: true,
        },
      );
      await w.flush();
      viewer.close();
      await closing(viewer);
      await w.flush();

      expect(await w.activity()).toEqual([
        expect.objectContaining({
          action: 'console-opened',
          actor: { kind: 'user', userId: 'alice' },
          outcome: 'success',
          machine: expect.objectContaining({
            hostId: 'a',
            uuid: machines.web.uuid,
            name: 'a-web',
          }),
          console: { control: true, clipboard: true },
        }),
      ]);
    });

    it('reports nothing for a mint, a refusal or a console that never opened', async () => {
      const unopened = await w.mintOk();
      w.web.refuse = true;
      await expectDenied(unopened.sessionId);
      w.web.refuse = false;
      const failed = await w.mintOk();
      w.fake.failNext('openVnc', new LibvirtAdapterError('ConnectionLost'));
      const viewer = await w.connect(failed.sessionId);
      await closing(viewer);
      await w.flush();

      expect(await w.activity()).toEqual([]);
    });

    it('logs the opening and closing of a console without credentials', async () => {
      const lines: Record<string, unknown>[] = [];
      jest
        .spyOn(Logger.prototype, 'log')
        .mockImplementation((line: unknown) => {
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

    it('counts mints, admissions, open consoles, closes and bytes', async () => {
      const { viewer } = await w.openConsole();
      w.rfb
        .serverOf(machines.web)
        .sendFramebufferUpdate([
          { x: 0, y: 0, width: 1, height: 1, data: Buffer.alloc(4) },
        ]);
      await viewer.read(20);
      await w.mint(machines.db);
      await expectDenied('4a1cb2d8-0000-4000-8000-000000000000');

      expect(
        await w.metric('rebroid_vm_console_mints_total', { outcome: 'minted' }),
      ).toBe(1);
      expect(
        await w.metric('rebroid_vm_console_mints_total', {
          outcome: 'unavailable_state',
        }),
      ).toBe(1);
      expect(
        await w.metric('rebroid_vm_console_admissions_total', {
          outcome: 'admitted',
        }),
      ).toBe(1);
      expect(
        await w.metric('rebroid_vm_console_admissions_total', {
          outcome: 'refused',
        }),
      ).toBe(1);
      expect(
        await w.metric('rebroid_vm_console_sessions_open', { host: 'a' }),
      ).toBe(1);
      expect(
        await w.metric('rebroid_vm_console_bytes_total', {
          direction: 'to_browser',
        }),
      ).toBeGreaterThan(0);

      w.fake.forceOffMachine('a', machines.web.uuid);
      await closing(viewer);
      await w.flush();

      expect(
        await w.metric('rebroid_vm_console_sessions_open', { host: 'a' }),
      ).toBe(0);
      expect(
        await w.metric('rebroid_vm_console_closes_total', {
          reason: 'machine_stopped',
        }),
      ).toBe(1);
    });
  });
});
