import { Logger } from '@nestjs/common';
import { InMemoryLibvirt } from '../../libvirt/testing/in-memory-libvirt';
import { seedHosts } from '../../libvirt/testing/inventory-seed';
import {
  consoleCallers,
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../testing/console-world';
import type { ConsoleViewer, ViewerClose } from '../testing/console-viewer';

const [seedA, seedB] = seedHosts(['a', 'b']);

/** Consoles of machines on a remote (SSH) host, host `a`; host `b` is local. */
describe('consoles on SSH hosts (Seam 1)', () => {
  let w: ConsoleWorld;

  const advance = async (ms: number) => {
    for (let left = ms; left > 0; left -= 500) {
      await jest.advanceTimersByTimeAsync(Math.min(left, 500));
      await w.flush(2);
    }
  };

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

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'ssh', seed: seedA },
        { id: 'b', kind: 'local', seed: seedB },
      ]),
    );
  });

  afterEach(async () => {
    await w.close();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const consoleStatus = (hostId: string) =>
    w.fake.consolePort.hostConsoleStatus(hostId);

  it('opens a console over the host’s SSH channel and reports the session open while it lives', async () => {
    expect(consoleStatus('a')).toEqual({
      lastFailure: null,
      sshSession: 'idle',
    });

    const { viewer, serverInit } = await w.openConsole(
      machines.web,
      consoleCallers.admin,
    );

    expect(serverInit.length).toBeGreaterThan(0);
    expect(consoleStatus('a').sshSession).toBe('open');
    expect(consoleStatus('b')).toEqual({
      lastFailure: null,
      sshSession: 'n/a',
    });

    viewer.close();
    await closing(viewer);
    await advance(31_000);
    expect(consoleStatus('a').sshSession).toBe('idle');
  });

  describe('when the host refuses console forwarding', () => {
    it('closes the console upstream_failed, records the refusal and answers the next mints 502 console_forwarding_refused', async () => {
      w.fake.refuseConsoleForwarding('a');
      const session = await w.mintOk(machines.web, consoleCallers.admin);

      const refusedAt = new Date(Date.now());
      const viewer = await w.connect(session.sessionId);

      expect(await closing(viewer)).toEqual({
        code: 1011,
        reason: 'upstream_failed',
      });
      expect(consoleStatus('a').lastFailure).toEqual({
        reason: 'console_forwarding_refused',
        at: refusedAt,
      });

      const refused = await w.mint(machines.web, consoleCallers.admin);
      expect(refused.statusCode).toBe(502);
      expect(refused.json()).toMatchObject({
        code: 'console_forwarding_refused',
        statusCode: 502,
      });
      expect(
        await w.metric('rebroid_vm_console_mints_total', {
          outcome: 'forwarding_refused',
        }),
      ).toBe(1);
      // A local host is not affected.
      expect((await w.mint(machines.ci, consoleCallers.admin)).statusCode).toBe(
        201,
      );
    });

    it('lets a mint through again after a minute and forgets the refusal once a console opens', async () => {
      w.fake.refuseConsoleForwarding('a');
      const first = await w.mintOk(machines.web, consoleCallers.admin);
      await closing(await w.connect(first.sessionId));
      expect(
        (await w.mint(machines.web, consoleCallers.admin)).statusCode,
      ).toBe(502);

      // The operator fixes sshd.
      w.fake.refuseConsoleForwarding('a', false);
      await advance(60_000);
      const { viewer } = await w.openConsole(
        machines.web,
        consoleCallers.admin,
      );

      expect(consoleStatus('a').lastFailure).toBeNull();
      viewer.close();
      await closing(viewer);
    });
  });
});
