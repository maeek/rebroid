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
import { clipboardFlag, qemuKeycode } from '@rebroid/rfb';
import type { FakeRfbServer, FakeRfbServerOptions } from '@rebroid/rfb/testing';
import { inflateSync } from 'node:zlib';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import {
  VmConsoleAutomationError,
  type VmConsoleAcquireOptions,
} from '../../contracts/vm-console-automation.port';
import {
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../../testing/console-world';

const [seedA, seedB] = seedHosts(['a', 'b']);
const ref: MachineRef = machines.web;
const logical = { width: 320, height: 200 };

const keyTimeline = (server: FakeRfbServer) =>
  server.messages.flatMap((message) =>
    message.type === 'qemuExtendedKeyEvent'
      ? [`${message.down ? '+' : '-'}${message.keycode}`]
      : [],
  );

const pointerTimeline = (server: FakeRfbServer) =>
  server.messages.flatMap((message) =>
    message.type === 'pointerEvent'
      ? [`${message.x},${message.y},${message.buttons}`]
      : [],
  );

/** The timeline a sequence of `+Code` and `-Code` words makes. */
const keys = (words: string) =>
  words.split(' ').map((word) => {
    const keycode = qemuKeycode(word.slice(1));
    if (keycode === undefined) throw new Error(`Unknown key ${word}`);
    return `${word[0]}${keycode}`;
  });

/**
 * Plays the guest's side of the extended clipboard for a spec: answers a
 * notify with a request, answers a request with `current` (or not at all when
 * it is null, as QEMU does for an empty clipboard), and records what the
 * automation provided.
 */
const answerClipboard = (server: FakeRfbServer, current: string | null) => {
  const handled = new Set<unknown>();
  const provided: string[] = [];
  const timer = setInterval(() => {
    for (const message of server.messages) {
      if (message.type !== 'clientCutText' || !message.extended) continue;
      if (handled.has(message)) continue;
      handled.add(message);
      const flags = message.raw.readUInt32BE(8);
      if (flags & clipboardFlag.caps) continue;
      if (flags & clipboardFlag.notify) server.sendClipboardRequest();
      else if (flags & clipboardFlag.request) {
        if (current !== null) server.sendClipboardProvide(current);
      } else if (flags & clipboardFlag.provide) {
        const body = inflateSync(message.raw.subarray(12)).subarray(4);
        provided.push(
          body.toString('utf8').replace(/\0.*$/s, '').replace(/\r\n/g, '\n'),
        );
      }
    }
  }, 2);
  return { provided, stop: () => clearInterval(timer) };
};

describe('automation console (Seam 1)', () => {
  let w: ConsoleWorld;
  let stops: (() => void)[];

  /** The machine's fake RFB server, QEMU-like, made before the first connection. */
  const server = (options: FakeRfbServerOptions = {}, target = ref) =>
    w.rfb.serverOf(target, {
      qemuLike: true,
      width: 640,
      height: 480,
      ...options,
    });

  const acquire = (
    options: Partial<VmConsoleAcquireOptions> = {},
    target = ref,
  ) =>
    w.automation.acquire(target, {
      resolution: logical,
      viewerInput: 'allow',
      ...options,
    });

  const rejection = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error('Expected a rejection.');
  };

  const codeOf = async (promise: Promise<unknown>) => {
    const error = await rejection(promise);
    expect(error).toBeInstanceOf(VmConsoleAutomationError);
    return (error as VmConsoleAutomationError).code;
  };

  const pump = (current: string | null) => {
    const answering = answerClipboard(server(), current);
    stops.push(answering.stop);
    return answering;
  };

  const waitFor = async (check: () => boolean, turns = 200) => {
    for (let turn = 0; turn < turns && !check(); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(check()).toBe(true);
  };

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    stops = [];
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'local', seed: seedA },
        { id: 'b', kind: 'local', seed: seedB },
      ]),
    );
  });

  afterEach(async () => {
    for (const stop of stops) stop();
    await w.close();
  });

  describe('one connection per machine', () => {
    it('refuses a bad resolution and a lease while virtual machines are off', async () => {
      server();
      expect(
        await codeOf(acquire({ resolution: { width: 0, height: 200 } })),
      ).toBe('invalid_argument');
      expect(
        await codeOf(acquire({ resolution: { width: 10.5, height: 200 } })),
      ).toBe('invalid_argument');

      w.features.turnOff();
      expect(await codeOf(acquire())).toBe('feature_disabled');
    });

    it('stops at the most automation connections, counting machines and not leases', async () => {
      w.settings.maxAutomation = 1;
      server();
      server({}, machines.ci);
      const first = await acquire();
      const second = await acquire();

      expect(await codeOf(acquire({}, machines.ci))).toBe('automation_limit');

      await first.release();
      await second.release();
      const lease = await acquire({}, machines.ci);
      expect(lease.resolution).toEqual(logical);
    });
  });

  describe('resolution', () => {
    it('rejects a sequence with a pointer event outside the logical screen before sending any of it', async () => {
      const fake = server();
      const lease = await acquire();
      const start = { x: 1, y: 1, buttons: 0 };

      expect(
        await codeOf(lease.pointer([start, { x: 320, y: 0, buttons: 0 }])),
      ).toBe('invalid_argument');
      expect(
        await codeOf(lease.pointer([start, { x: 1, y: -1, buttons: 0 }])),
      ).toBe('invalid_argument');
      expect(pointerTimeline(fake)).toEqual([]);
    });

    it('refuses a different resolution while a lease holds one', async () => {
      server();
      const lease = await acquire();

      expect(
        await codeOf(acquire({ resolution: { width: 640, height: 480 } })),
      ).toBe('console_resolution_conflict');
      await expect(acquire()).resolves.toBeDefined();
      await lease.release();
    });
  });

  describe('viewers', () => {
    it('announce the state on the domain', async () => {
      server();
      const seen: string[] = [];
      const stop = w.automationState.subscribe((_, view) =>
        seen.push(`${view.automation}/${view.viewerInput}`),
      );
      stops.push(stop);

      const first = await acquire({ viewerInput: 'allow' });
      const second = await acquire({ viewerInput: 'block' });
      await second.release();
      await first.release();

      expect(seen).toEqual([
        'active/allow',
        'active/block',
        'active/allow',
        'idle/allow',
      ]);
    });
  });

  describe('keys', () => {
    it('refuses an unknown key before sending anything', async () => {
      const fake = server();
      const lease = await acquire();

      expect(
        await codeOf(
          lease.keys([
            { code: 'KeyA', down: true },
            { code: 'NoSuchKey', down: true },
          ]),
        ),
      ).toBe('unknown_key');
      expect(keyTimeline(fake)).toEqual([]);
    });

    it('releases the keys it holds when it is aborted halfway', async () => {
      const fake = server();
      const lease = await acquire({ keyPacingMs: 40 });
      const controller = new AbortController();

      const outcome = lease.keys(
        [
          { code: 'ShiftLeft', down: true },
          { code: 'KeyA', down: true },
          { code: 'KeyA', down: false },
          { code: 'ShiftLeft', down: false },
        ],
        controller.signal,
      );
      setTimeout(() => controller.abort(new Error('stop')), 55);

      await expect(outcome).rejects.toThrow('stop');
      expect(keyTimeline(fake).slice(-2)).toEqual(keys('-KeyA -ShiftLeft'));
    });
  });

  describe('clipboard', () => {
    it('reads back what it wrote until the guest copies something', async () => {
      const fake = server();
      pump('from the guest');
      const lease = await acquire();
      const board = await lease.clipboard();
      await board?.write('own text');
      expect(await board?.read()).toBe('own text');

      fake.sendClipboardNotify();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await board?.read()).toBe('from the guest');
    });
  });

  describe('ending', () => {
    it('settles when the machine is undefined', async () => {
      server();
      const lease = await acquire();

      w.fake.undefineMachine(ref.hostId, ref.uuid);
      await w.flush();

      await expect(lease.ended).resolves.toBe('machine_stopped');
    });

    it.each([
      ['its owner loses access', () => w.service.revokeForUsers(['alice'])],
      [
        'the machine gets another owner',
        async () => {
          await w.world.own(ref, 'carol');
          w.world.model.refreshMachineView(ref);
        },
      ],
    ])('settles with revoked when %s, and types no further', async (_, end) => {
      const fake = server();
      const lease = await acquire({ keyPacingMs: 10 });
      const typing = codeOf(lease.typeText('a'.repeat(1_000)));
      await waitFor(() => keyTimeline(fake).length > 0);

      await end();

      await expect(lease.ended).resolves.toBe('revoked');
      await expect(typing).resolves.toBe('lease_ended');
      const sent = keyTimeline(fake).length;
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(keyTimeline(fake)).toHaveLength(sent);
    });

    it('goes on when only the owner of another machine loses access', async () => {
      server();
      const lease = await acquire();
      w.service.revokeForUsers(['nobody']);
      await w.flush();
      await expect(lease.screenshot()).resolves.toBeDefined();
    });
  });

  describe('the review fixes', () => {
    it('refuses a reference that is not a machine', async () => {
      expect(await codeOf(acquire({}, { ...ref, uuid: 'not-a-uuid' }))).toBe(
        'invalid_argument',
      );
      expect(await codeOf(acquire({}, { hostId: 'a/b', uuid: ref.uuid }))).toBe(
        'invalid_argument',
      );
    });

    it('refuses bad options before it opens the console', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      server();

      for (const keyPacingMs of [-1, 1_001, Number.NaN]) {
        expect(await codeOf(acquire({ keyPacingMs }))).toBe('invalid_argument');
      }
      expect(
        await codeOf(acquire({ viewerInput: 'maybe' as unknown as 'allow' })),
      ).toBe('invalid_argument');

      expect(opens).not.toHaveBeenCalled();
      expect(w.automationState.viewOf(ref).automation).toBe('idle');
    });

    it('ends an open that a stop event interrupts before the run is known', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      server();
      const read = w.consolePort.getConsoleInfo.bind(w.consolePort);
      vi.spyOn(w.consolePort, 'getConsoleInfo').mockImplementationOnce(
        async (target, signal) => {
          const info = await read(target, signal);
          w.service.closeForMachine(ref, 'machine_stopped');
          return info;
        },
      );

      expect(await codeOf(acquire())).toBe('console_unavailable');

      expect(opens).not.toHaveBeenCalled();
    });
  });
});
