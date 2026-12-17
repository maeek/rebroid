import type { LibvirtConsolePort } from '../contracts/libvirt-console.port';
import type { HostId, MachineRef } from '../contracts/libvirt-host';
import type { LibvirtMachineLifecyclePort } from '../contracts/libvirt-machine-lifecycle.port';

/** How a console test machine is defined. */
export interface ConsoleContractSpec {
  /** `socket-not-shared` is a socket listen without `force-shared`. */
  vnc: 'none' | 'tcp' | 'socket' | 'socket-not-shared';
  /** A `passwd` on the VNC graphics. */
  password?: string;
  /** A USB tablet input. */
  tablet?: boolean;
  /** `none`, a `qemu-vdagent` channel no guest has opened, or a `spicevmc` channel. */
  clipboard?: 'none' | 'agent-disconnected' | 'spicevmc';
}

/** What a binding hands the console suite. */
export interface ConsoleContractWorld {
  console: LibvirtConsolePort;
  lifecycle: LibvirtMachineLifecyclePort;
  hostId: HostId;
  /** An id that is no host's. */
  unknownHostId: HostId;
  /** Defines a persistent machine that is shut off and returns its UUID. Names are unique per call. */
  defineMachine(name: string, spec: ConsoleContractSpec): Promise<string>;
  /** Replaces the stored definition of a machine. A running machine keeps its live definition. */
  redefineMachine(uuid: string, spec: ConsoleContractSpec): Promise<void>;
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
      const { domainId } = await info(ref);
      if (domainId === null) throw new Error('The machine is not running.');
      return domainId;
    };

    const refusedAs = async (action: Promise<unknown>, kind: string) => {
      await expect(action).rejects.toMatchObject({
        name: 'LibvirtAdapterError',
        kind,
      });
    };

    describe('getConsoleInfo', () => {
      it('echoes the machine and has no domain id while it is shut off', async () => {
        const ref = await stopped(SOCKET);
        expect(await info(ref)).toMatchObject({ ref, domainId: null });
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
        expect(read.domainId).toEqual(expect.any(Number));
        expect(read.vnc).toMatchObject({
          state: 'ready',
          socket: { path: expect.stringMatching(/^\/.+vnc\.sock$/) },
        });
      });

      it('reports a password without returning it', async () => {
        const ref = await stopped({
          vnc: 'socket',
          password: 'hunter2-secret',
        });
        const read = await info(ref);
        expect(read.vnc).toMatchObject({ state: 'ready', passwordSet: true });
        expect(JSON.stringify(read)).not.toContain('hunter2-secret');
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
        expect(read.domainId).not.toBe(firstRun);
      });

      it('gives every run a domain id of its own', async () => {
        const ref = await running(SOCKET);
        const firstRun = await runOf(ref);
        await world.lifecycle.forceOff(ref);
        expect((await info(ref)).domainId).toBeNull();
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

    describe('openVnc', () => {
      it('opens a stream to the run it is asked for, without a password', async () => {
        const ref = await running(SOCKET);
        const { stream, password } = await world.console.openVnc(
          ref,
          await runOf(ref),
        );
        expect(password).toBeNull();
        expect(typeof stream.write).toBe('function');
        stream.destroy();
      });

      it('returns the password set on the machine', async () => {
        const ref = await running({
          vnc: 'socket',
          password: 'hunter2-secret',
        });
        const { stream, password } = await world.console.openVnc(
          ref,
          await runOf(ref),
        );
        expect(password).toBe('hunter2-secret');
        stream.destroy();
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
