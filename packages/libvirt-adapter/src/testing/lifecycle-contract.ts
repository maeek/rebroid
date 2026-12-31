import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { HostId, MachineRef } from '../contracts/libvirt-host';
import type { LibvirtInventoryPort } from '../contracts/libvirt-inventory.port';
import type { MachineDetail } from '../contracts/libvirt-machine';
import type { LibvirtMachineLifecyclePort } from '../contracts/libvirt-machine-lifecycle.port';

/** What a binding hands the lifecycle suite. */
export interface LifecycleContractWorld {
  lifecycle: LibvirtMachineLifecyclePort;
  inventory: LibvirtInventoryPort;
  hostId: HostId;
  /** An id that is no host's. */
  unknownHostId: HostId;
  /** Defines a persistent machine that is shut off (it never ran) and returns its UUID. Names are unique per call. */
  defineMachine(name: string): Promise<string>;
  /** Called after the suite's last test. */
  dispose?: () => Promise<void>;
}

const UNKNOWN_UUID = '00000000-0000-4000-8000-00000000dead';

type Action = (
  lifecycle: LibvirtMachineLifecyclePort,
  ref: MachineRef,
  signal?: AbortSignal,
) => Promise<void>;

const actions: readonly [string, Action][] = [
  ['start', (port, ref, signal) => port.start(ref, signal)],
  ['shutdown', (port, ref, signal) => port.shutdown(ref, signal)],
  ['forceOff', (port, ref, signal) => port.forceOff(ref, signal)],
  ['reboot', (port, ref, signal) => port.reboot(ref, signal)],
  ['reset', (port, ref, signal) => port.reset(ref, signal)],
  ['pause', (port, ref, signal) => port.pause(ref, signal)],
  ['resume', (port, ref, signal) => port.resume(ref, signal)],
  ['setAutostart', (port, ref, signal) => port.setAutostart(ref, true, signal)],
];

/**
 * The lifecycle contract of `LibvirtMachineLifecyclePort`: the state each
 * action leaves behind and the error kind for every state it does not fit,
 * checked by reading the machine back through the inventory port. It runs
 * against the real adapter (libvirt's test driver in a container) and the
 * in-memory fake, so the fake cannot drift from libvirt.
 *
 * It asserts only what holds on libvirt's test driver and on a real
 * hypervisor alike: it never forces a shutdown method, and a shutdown request
 * on the test driver stops the machine at once.
 */
export const describeLifecycleContract = (
  name: string,
  createWorld: () => Promise<LifecycleContractWorld>,
) => {
  describe(`lifecycle contract: ${name}`, () => {
    let world: LifecycleContractWorld;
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

    /** A machine that is shut off, never started. */
    const stopped = async (): Promise<MachineRef> => {
      counter += 1;
      return refOf(await world.defineMachine(`lifecycle-contract-${counter}`));
    };

    const running = async (): Promise<MachineRef> => {
      const ref = await stopped();
      await world.lifecycle.start(ref);
      return ref;
    };

    const paused = async (): Promise<MachineRef> => {
      const ref = await running();
      await world.lifecycle.pause(ref);
      return ref;
    };

    const read = (ref: MachineRef): Promise<MachineDetail> =>
      world.inventory.getMachine(ref);

    const expectState = async (
      ref: MachineRef,
      state: string,
      stateReason?: string,
    ) => {
      expect(await read(ref)).toMatchObject({
        state,
        ...(stateReason ? { stateReason } : {}),
      });
    };

    const refusedAs = async (
      action: Promise<void>,
      kind: string,
    ): Promise<void> => {
      await expect(action).rejects.toMatchObject({
        name: 'LibvirtAdapterError',
        kind,
      });
    };

    describe('start', () => {
      it('boots a machine that is shut off', async () => {
        const ref = await stopped();
        await world.lifecycle.start(ref);
        await expectState(ref, 'running', 'booted');
      });

      it('refuses a machine that is already running, and changes nothing', async () => {
        const ref = await running();
        await refusedAs(world.lifecycle.start(ref), 'InvalidState');
        await expectState(ref, 'running');
      });

      it('refuses a paused machine', async () => {
        const ref = await paused();
        await refusedAs(world.lifecycle.start(ref), 'InvalidState');
        await expectState(ref, 'paused');
      });
    });

    describe('shutdown', () => {
      it('is accepted for a running machine, which stops', async () => {
        const ref = await running();
        await world.lifecycle.shutdown(ref);
        await expectState(ref, 'shutoff', 'shutdown');
      });

      it('refuses a machine that is shut off', async () => {
        const ref = await stopped();
        await refusedAs(world.lifecycle.shutdown(ref), 'InvalidState');
        await expectState(ref, 'shutoff');
      });
    });

    describe('forceOff', () => {
      it('stops a running machine at once', async () => {
        const ref = await running();
        await world.lifecycle.forceOff(ref);
        await expectState(ref, 'shutoff', 'destroyed');
      });

      it('stops a paused machine', async () => {
        const ref = await paused();
        await world.lifecycle.forceOff(ref);
        await expectState(ref, 'shutoff', 'destroyed');
      });

      it('refuses a machine that is shut off', async () => {
        const ref = await stopped();
        await refusedAs(world.lifecycle.forceOff(ref), 'InvalidState');
        await expectState(ref, 'shutoff');
      });
    });

    describe('reboot and reset', () => {
      it('leave a running machine running', async () => {
        const ref = await running();
        await world.lifecycle.reboot(ref);
        await expectState(ref, 'running');
        await world.lifecycle.reset(ref);
        await expectState(ref, 'running');
      });

      it('refuse a machine that is shut off', async () => {
        const ref = await stopped();
        await refusedAs(world.lifecycle.reboot(ref), 'InvalidState');
        await refusedAs(world.lifecycle.reset(ref), 'InvalidState');
        await expectState(ref, 'shutoff');
      });
    });

    describe('pause and resume', () => {
      it('pauses a running machine and resumes it', async () => {
        const ref = await running();
        await world.lifecycle.pause(ref);
        await expectState(ref, 'paused', 'user');
        await world.lifecycle.resume(ref);
        await expectState(ref, 'running', 'unpaused');
      });

      it('refuses to pause a machine that is paused or shut off', async () => {
        const pausedRef = await paused();
        const stoppedRef = await stopped();
        await refusedAs(world.lifecycle.pause(pausedRef), 'InvalidState');
        await refusedAs(world.lifecycle.pause(stoppedRef), 'InvalidState');
        await expectState(pausedRef, 'paused');
        await expectState(stoppedRef, 'shutoff');
      });

      it('refuses to resume a machine that is running or shut off', async () => {
        const runningRef = await running();
        const stoppedRef = await stopped();
        await refusedAs(world.lifecycle.resume(runningRef), 'InvalidState');
        await refusedAs(world.lifecycle.resume(stoppedRef), 'InvalidState');
        await expectState(runningRef, 'running');
        await expectState(stoppedRef, 'shutoff');
      });
    });

    describe('setAutostart', () => {
      it('turns autostart on and off, also for a machine that is shut off, and repeating is not an error', async () => {
        const ref = await stopped();
        expect((await read(ref)).autostart).toBe(false);
        await world.lifecycle.setAutostart(ref, true);
        expect((await read(ref)).autostart).toBe(true);
        await world.lifecycle.setAutostart(ref, true);
        expect((await read(ref)).autostart).toBe(true);
        await world.lifecycle.setAutostart(ref, false);
        expect((await read(ref)).autostart).toBe(false);
      });

      it('works on a running machine without changing its state', async () => {
        const ref = await running();
        await world.lifecycle.setAutostart(ref, true);
        expect(await read(ref)).toMatchObject({
          autostart: true,
          state: 'running',
        });
      });
    });

    describe.each(actions)('%s on something that does not exist', (_, act) => {
      it('is NotFound for an unknown machine', async () => {
        await refusedAs(act(world.lifecycle, refOf(UNKNOWN_UUID)), 'NotFound');
      });

      it('is NotFound for a malformed UUID', async () => {
        await refusedAs(act(world.lifecycle, refOf('not-a-uuid')), 'NotFound');
      });

      it('is NotFound for an unknown host', async () => {
        await refusedAs(
          act(world.lifecycle, {
            hostId: world.unknownHostId,
            uuid: UNKNOWN_UUID,
          }),
          'NotFound',
        );
      });
    });

    describe('abort', () => {
      it('does nothing for a signal that is already aborted', async () => {
        const ref = await stopped();
        const reason = new Error('stop');
        await expect(
          world.lifecycle.start(ref, AbortSignal.abort(reason)),
        ).rejects.toBe(reason);
        await expectState(ref, 'shutoff');
      });
    });
  });
};
