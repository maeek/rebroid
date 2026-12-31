import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { upstreamInitHandshake } from '@rebroid/rfb';
import type {
  LibvirtConsolePort,
  OpenedVnc,
} from '../contracts/libvirt-console.port';
import type { HostId, MachineRef } from '../contracts/libvirt-host';
import type { LibvirtMachineLifecyclePort } from '../contracts/libvirt-machine-lifecycle.port';

/** How a console test machine is defined. */
export interface ConsoleContractSpec {
  /** `socket-not-shared` is a socket listen without `force-shared`. */
  vnc: 'none' | 'tcp' | 'socket' | 'socket-not-shared';
  /** A `passwd` on the VNC graphics. libvirt refuses more than 8 characters. */
  password?: string;
  /** A USB tablet input. */
  tablet?: boolean;
  /** A PC speaker that sounds in QEMU, for the console harness. */
  speaker?: boolean;
  /** `none`, a `qemu-vdagent` channel no guest has opened, or a `spicevmc` channel. */
  clipboard?: 'none' | 'agent-disconnected' | 'spicevmc';
}

/** What a binding hands the console suite. */
export interface ConsoleContractWorld {
  console: LibvirtConsolePort;
  lifecycle: LibvirtMachineLifecyclePort;
  hostId: HostId;
  /** How `openVnc` reaches this host's machines. Default `local`. */
  transport?: OpenedVnc['transport'];
  /** An id that is no host's. */
  unknownHostId: HostId;
  /** Defines a persistent machine that is shut off and returns its UUID. Names are unique per call. */
  defineMachine(name: string, spec: ConsoleContractSpec): Promise<string>;
  /** Replaces the stored definition of a machine. A running machine keeps its live definition. */
  redefineMachine(uuid: string, spec: ConsoleContractSpec): Promise<void>;
  /**
   * Undefines a running machine, which keeps running as a transient one
   * (`virsh undefine` on a running domain). Optional: the transient case
   * passes without checking anything when a binding has no way to do it.
   */
  undefineWhileRunning?(uuid: string): Promise<void>;
  /** Called after the suite's last test. */
  dispose?: () => Promise<void>;
}

const UNKNOWN_UUID = '00000000-0000-4000-8000-00000000dead';

const SOCKET: ConsoleContractSpec = { vnc: 'socket' };

/**
 * The contract of `LibvirtConsolePort`: the console info of every state a
 * definition can be in, the run's domain id, and what `openVnc` does for the
 * right run, another run and a console that is not ready. It runs against the
 * in-memory fake and, through the console harness, against a real daemon, so
 * the fake cannot drift from libvirt.
 *
 * What a binding cannot script is left out: a guest that has the agent
 * channel open, a host that is too old and a socket outside the mounts are
 * covered by the adapter's own specs and the fake's specs.
 */
export const describeConsoleContract = (
  name: string,
  createWorld: () => Promise<ConsoleContractWorld>,
) => {
  describe(`console contract: ${name}`, () => {
    let world: ConsoleContractWorld;
    let counter = 0;

    beforeAll(async () => {
      world = await createWorld();
    });

    afterAll(async () => {
      await world?.dispose?.();
    });

    const refOf = (uuid: string): MachineRef => ({
      hostId: world.hostId,
      uuid,
    });

    const stopped = async (spec: ConsoleContractSpec): Promise<MachineRef> => {
      counter += 1;
      return refOf(
        await world.defineMachine(`console-contract-${counter}`, spec),
      );
    };

    const running = async (spec: ConsoleContractSpec): Promise<MachineRef> => {
      const ref = await stopped(spec);
      await world.lifecycle.start(ref);
      return ref;
    };

    const info = (ref: MachineRef) => world.console.getConsoleInfo(ref);

    const runOf = async (ref: MachineRef): Promise<number> => {
      const { runId } = await info(ref);
      if (runId === null) throw new Error('The machine is not running.');
      return runId;
    };

    const refusedAs = async (action: Promise<unknown>, kind: string) => {
      await expect(action).rejects.toMatchObject({
        name: 'LibvirtAdapterError',
        kind,
      });
    };

    describe('getRun', () => {
      it('has no domain id while the machine is shut off', async () => {
        const ref = await stopped(SOCKET);
        expect(await world.console.getRun(ref)).toEqual({
          runId: null,
          state: 'shutoff',
        });
      });

      it('names the same run as getConsoleInfo while it runs, and a new run after a restart', async () => {
        const ref = await running(SOCKET);
        const run = await world.console.getRun(ref);
        expect(run).toEqual({
          runId: await runOf(ref),
          state: 'running',
        });
        await world.lifecycle.forceOff(ref);
        expect(await world.console.getRun(ref)).toEqual({
          runId: null,
          state: 'shutoff',
        });
        await world.lifecycle.start(ref);
        const next = await world.console.getRun(ref);
        expect(next?.runId).toEqual(expect.any(Number));
        expect(next?.runId).not.toBe(run?.runId);
      });

      it('is null for an unknown machine and NotFound for an unknown host', async () => {
        expect(await world.console.getRun(refOf(UNKNOWN_UUID))).toBeNull();
        await refusedAs(
          world.console.getRun({
            hostId: world.unknownHostId,
            uuid: UNKNOWN_UUID,
          }),
          'NotFound',
        );
      });
    });

    describe('screenshot', () => {
      it('is a PNG of the screen of a running machine', async () => {
        const ref = await running(SOCKET);
        const { pngBase64, width, height } =
          await world.console.screenshot(ref);
        const png = Buffer.from(pngBase64, 'base64');
        expect(png.toString('latin1', 1, 4)).toBe('PNG');
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([
          width,
          height,
        ]);
        expect(Math.max(width, height)).toBeLessThanOrEqual(640);
      });

      it('is refused for a machine that is shut off or unknown', async () => {
        const ref = await stopped(SOCKET);
        await refusedAs(world.console.screenshot(ref), 'InvalidState');
        await refusedAs(
          world.console.screenshot(refOf(UNKNOWN_UUID)),
          'NotFound',
        );
      });
    });

    describe('getConsoleInfo', () => {
      it('echoes the machine and has no domain id while it is shut off', async () => {
        const ref = await stopped(SOCKET);
        expect(await info(ref)).toMatchObject({ ref, runId: null });
      });

      it('asks for setup when there is no VNC graphics', async () => {
        const ref = await stopped({ vnc: 'none' });
        expect((await info(ref)).vnc).toEqual({
          state: 'setup-required',
          reason: 'no-vnc',
        });
      });

      it('asks for setup when VNC listens on TCP', async () => {
        const ref = await stopped({ vnc: 'tcp' });
        expect((await info(ref)).vnc).toEqual({
          state: 'setup-required',
          reason: 'tcp-listen',
        });
      });

      it('asks for setup when the VNC socket is not force-shared', async () => {
        const ref = await stopped({ vnc: 'socket-not-shared' });
        expect((await info(ref)).vnc).toEqual({
          state: 'setup-required',
          reason: 'not-shared',
        });
      });

      it('is ready for a shut off machine set up for the console, without a path yet', async () => {
        const ref = await stopped(SOCKET);
        expect((await info(ref)).vnc).toEqual({
          state: 'ready',
          socket: { path: null },
          passwordSet: false,
        });
      });

      it("is ready with libvirt's socket path once it runs, and has a domain id", async () => {
        const ref = await running(SOCKET);
        const read = await info(ref);
        expect(read.runId).toEqual(expect.any(Number));
        expect(read.vnc).toMatchObject({
          state: 'ready',
          socket: { path: expect.stringMatching(/^\/.+vnc\.sock$/) },
        });
      });

      it('reports a password without returning it', async () => {
        const ref = await stopped({
          vnc: 'socket',
          password: 'hunter2',
        });
        const read = await info(ref);
        expect(read.vnc).toMatchObject({ state: 'ready', passwordSet: true });
        expect(JSON.stringify(read)).not.toContain('hunter2');
      });

      it('reports the pointer', async () => {
        const withTablet = await stopped({ vnc: 'socket', tablet: true });
        const without = await stopped({ vnc: 'socket' });
        expect((await info(withTablet)).pointer).toBe('tablet');
        expect((await info(without)).pointer).toBe('relative-only');
      });

      it('reports the clipboard channel', async () => {
        const none = await stopped({ vnc: 'socket' });
        const agent = await stopped({
          vnc: 'socket',
          clipboard: 'agent-disconnected',
        });
        const spice = await stopped({ vnc: 'socket', clipboard: 'spicevmc' });
        // A host below libvirt 8.4 or QEMU 6.1 reports it as too old.
        expect((await info(none)).clipboard).toMatchObject({
          state: 'unavailable',
          reason: expect.stringMatching(/^(no-channel|host-too-old)$/),
        });
        expect((await info(agent)).clipboard).toEqual({
          state: 'agent-disconnected',
        });
        expect((await info(spice)).clipboard).toEqual({
          state: 'unavailable',
          reason: 'spice-agent-channel',
        });
      });

      it('asks for a restart when only the stored definition is set up, and is ready after one', async () => {
        const ref = await running({ vnc: 'tcp' });
        const firstRun = await runOf(ref);
        expect((await info(ref)).vnc).toMatchObject({
          state: 'setup-required',
          reason: 'tcp-listen',
        });
        await world.redefineMachine(ref.uuid, SOCKET);
        expect((await info(ref)).vnc).toEqual({ state: 'restart-required' });
        await world.lifecycle.forceOff(ref);
        await world.lifecycle.start(ref);
        const read = await info(ref);
        expect(read.vnc.state).toBe('ready');
        expect(read.runId).not.toBe(firstRun);
      });

      it('gives every run a domain id of its own', async () => {
        const ref = await running(SOCKET);
        const firstRun = await runOf(ref);
        await world.lifecycle.forceOff(ref);
        expect((await info(ref)).runId).toBeNull();
        await world.lifecycle.start(ref);
        expect(await runOf(ref)).not.toBe(firstRun);
      });

      it('is NotFound for an unknown machine, a malformed UUID and an unknown host', async () => {
        await refusedAs(info(refOf(UNKNOWN_UUID)), 'NotFound');
        await refusedAs(info(refOf('not-a-uuid')), 'NotFound');
        await refusedAs(
          info({ hostId: world.unknownHostId, uuid: UNKNOWN_UUID }),
          'NotFound',
        );
      });

      it('rejects with the reason of an aborted signal', async () => {
        const ref = await stopped(SOCKET);
        const reason = new Error('stop');
        await expect(
          world.console.getConsoleInfo(ref, AbortSignal.abort(reason)),
        ).rejects.toBe(reason);
      });
    });

    describe('setUpConsole', () => {
      const setUp = (ref: MachineRef) => world.console.setUpConsole(ref);

      it.each<[string, ConsoleContractSpec, string]>([
        ['has no VNC', { vnc: 'none' }, 'no-vnc'],
        ['listens on TCP', { vnc: 'tcp' }, 'tcp-listen'],
        ['is not force-shared', { vnc: 'socket-not-shared' }, 'not-shared'],
      ])(
        'sets up a shut off machine whose VNC %s for its next start, and only once',
        async (_label, spec, reason) => {
          const ref = await stopped(spec);
          expect((await info(ref)).vnc).toEqual({
            state: 'setup-required',
            reason,
          });
          expect(await setUp(ref)).toEqual({ appliesAt: 'next-start' });
          expect((await info(ref)).vnc).toEqual({
            state: 'ready',
            socket: { path: null },
            passwordSet: false,
          });
          expect(await setUp(ref)).toEqual({ appliesAt: 'already' });
        },
      );

      it('adds the tablet and the clipboard channel the host supports', async () => {
        const ref = await stopped({ vnc: 'socket' });
        expect((await info(ref)).pointer).toBe('relative-only');
        await setUp(ref);
        const read = await info(ref);
        expect(read.pointer).toBe('tablet');
        // A host below libvirt 8.4 or QEMU 6.1 cannot have the channel.
        expect(read.clipboard).toEqual(
          expect.objectContaining({
            state: expect.stringMatching(/^(agent-disconnected|unavailable)$/),
          }),
        );
        if (read.clipboard.state === 'unavailable') {
          expect(read.clipboard.reason).toBe('host-too-old');
        }
      });

      it('leaves a machine that is set up alone', async () => {
        const ref = await stopped({
          vnc: 'socket',
          tablet: true,
          clipboard: 'spicevmc',
        });
        expect(await setUp(ref)).toEqual({ appliesAt: 'already' });
      });

      it('gives the clipboard of a SPICE machine to the console when asked', async () => {
        const ref = await stopped({
          vnc: 'socket',
          tablet: true,
          clipboard: 'spicevmc',
        });
        const { clipboard } = await info(ref);
        const take = () => world.console.takeClipboard(ref);
        if (clipboard.state === 'unavailable')
          expect(clipboard.reason).toBe('spice-agent-channel');
        expect(await take()).toEqual({ appliesAt: 'next-start' });
        expect((await info(ref)).clipboard).toEqual({
          state: 'agent-disconnected',
        });
        expect(await take()).toEqual({ appliesAt: 'already' });
      });

      it('keeps a password set outside Rebroid', async () => {
        const ref = await stopped({ vnc: 'tcp', password: 'hunter2' });
        await setUp(ref);
        expect((await info(ref)).vnc).toMatchObject({
          state: 'ready',
          passwordSet: true,
        });
        await world.lifecycle.start(ref);
        const { stream } = await world.console.openVnc(ref, await runOf(ref));
        // Past security already: the next step is ClientInit and ServerInit.
        const init = await upstreamInitHandshake(stream, { shared: true });
        expect(init.serverInit.width).toBeGreaterThan(0);
        stream.destroy();
      });

      it('leaves a running machine to restart: restart-required, then ready after a restart', async () => {
        const ref = await running({ vnc: 'tcp' });
        const firstRun = await runOf(ref);
        expect(await setUp(ref)).toEqual({ appliesAt: 'next-start' });
        const afterSetup = await info(ref);
        expect(afterSetup.vnc).toEqual({ state: 'restart-required' });
        expect(afterSetup.runId).toBe(firstRun);
        // Nothing to define again, and the running machine still has to restart.
        expect(await setUp(ref)).toEqual({ appliesAt: 'next-start' });
        await world.lifecycle.forceOff(ref);
        await world.lifecycle.start(ref);
        const afterRestart = await info(ref);
        expect(afterRestart.vnc.state).toBe('ready');
        expect(afterRestart.runId).not.toBe(firstRun);
        expect(await setUp(ref)).toEqual({ appliesAt: 'already' });
      });

      it('is already set up for a running machine that is', async () => {
        const ref = await running({ vnc: 'tcp' });
        await setUp(ref);
        await world.lifecycle.forceOff(ref);
        await world.lifecycle.start(ref);
        expect(await setUp(ref)).toEqual({ appliesAt: 'already' });
      });

      it('sets up a paused machine without changing its run', async () => {
        const ref = await running({ vnc: 'none' });
        const run = await runOf(ref);
        await world.lifecycle.pause(ref);
        expect(await setUp(ref)).toEqual({ appliesAt: 'next-start' });
        expect(await runOf(ref)).toBe(run);
        expect((await info(ref)).vnc).toEqual({ state: 'restart-required' });
      });

      it('is Unsupported for a transient machine, and leaves it as it is', async () => {
        // A binding without a way to make one skips this case.
        if (!world.undefineWhileRunning) return;
        const ref = await running({ vnc: 'tcp' });
        await world.undefineWhileRunning(ref.uuid);
        await refusedAs(setUp(ref), 'Unsupported');
        expect((await info(ref)).vnc).toEqual({
          state: 'setup-required',
          reason: 'tcp-listen',
        });
      });

      it('is NotFound for an unknown machine, a malformed UUID and an unknown host', async () => {
        await refusedAs(setUp(refOf(UNKNOWN_UUID)), 'NotFound');
        await refusedAs(setUp(refOf('not-a-uuid')), 'NotFound');
        await refusedAs(
          setUp({ hostId: world.unknownHostId, uuid: UNKNOWN_UUID }),
          'NotFound',
        );
      });

      it('rejects with the reason of an aborted signal', async () => {
        const ref = await stopped({ vnc: 'tcp' });
        const reason = new Error('stop');
        await expect(
          world.console.setUpConsole(ref, AbortSignal.abort(reason)),
        ).rejects.toBe(reason);
        expect((await info(ref)).vnc.state).toBe('setup-required');
      });
    });

    describe('openVnc', () => {
      it('opens a stream to the run it is asked for, past security with no password', async () => {
        const ref = await running(SOCKET);
        const opened = await world.console.openVnc(ref, await runOf(ref));
        expect(opened.transport).toBe(world.transport ?? 'local');
        expect(opened).not.toHaveProperty('password');
        const init = await upstreamInitHandshake(opened.stream, {
          shared: true,
        });
        expect(init.serverInit.width).toBeGreaterThan(0);
        opened.stream.destroy();
      });

      it('authenticates with the password set on the machine and does not return it', async () => {
        const ref = await running({
          vnc: 'socket',
          password: 'hunter2',
        });
        const opened = await world.console.openVnc(ref, await runOf(ref));
        expect(Object.keys(opened).sort()).toEqual(['stream', 'transport']);
        const init = await upstreamInitHandshake(opened.stream, {
          shared: true,
        });
        expect(init.serverInit.height).toBeGreaterThan(0);
        opened.stream.destroy();
      });

      it('is InvalidState for another run than the machine is in', async () => {
        const ref = await running(SOCKET);
        const firstRun = await runOf(ref);
        await refusedAs(
          world.console.openVnc(ref, firstRun + 1000),
          'InvalidState',
        );
        await world.lifecycle.forceOff(ref);
        await world.lifecycle.start(ref);
        await refusedAs(world.console.openVnc(ref, firstRun), 'InvalidState');
      });

      it('is InvalidState for a machine that is shut off', async () => {
        const ref = await stopped(SOCKET);
        await refusedAs(world.console.openVnc(ref, 1), 'InvalidState');
      });

      it.each<[string, ConsoleContractSpec]>([
        ['has no VNC', { vnc: 'none' }],
        ['listens on TCP', { vnc: 'tcp' }],
      ])('is InvalidState for a machine whose VNC %s', async (_, spec) => {
        const ref = await running(spec);
        await refusedAs(
          world.console.openVnc(ref, await runOf(ref)),
          'InvalidState',
        );
      });

      it('is NotFound for an unknown machine, a malformed UUID and an unknown host', async () => {
        await refusedAs(
          world.console.openVnc(refOf(UNKNOWN_UUID), 1),
          'NotFound',
        );
        await refusedAs(
          world.console.openVnc(refOf('not-a-uuid'), 1),
          'NotFound',
        );
        await refusedAs(
          world.console.openVnc(
            { hostId: world.unknownHostId, uuid: UNKNOWN_UUID },
            1,
          ),
          'NotFound',
        );
      });

      it('rejects with the reason of an aborted signal', async () => {
        const ref = await running(SOCKET);
        const reason = new Error('stop');
        await expect(
          world.console.openVnc(
            ref,
            await runOf(ref),
            AbortSignal.abort(reason),
          ),
        ).rejects.toBe(reason);
      });
    });
  });
};
