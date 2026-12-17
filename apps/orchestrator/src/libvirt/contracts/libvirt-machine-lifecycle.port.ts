import type { MachineRef } from './libvirt-host';

/** Injection token for the lifecycle port. The adapter binds it with `useExisting`. */
export const LIBVIRT_MACHINE_LIFECYCLE = Symbol('LIBVIRT_MACHINE_LIFECYCLE');

/**
 * Changes a machine's power state. Every method fails with a
 * `LibvirtAdapterError`: `NotFound` for an unknown host or machine,
 * `InvalidState` when the machine's state does not allow the action,
 * `Unsupported` when the hypervisor cannot do it, and `HostUnavailable`,
 * `ConnectionLost` or `Timeout` when the host cannot be reached. After a
 * `Timeout` or `ConnectionLost` the action may still have happened: read the
 * machine again.
 *
 * Each call has the lifecycle deadline (30 s, queue time included). Aborting
 * the signal only stops the wait; libvirt still finishes the call.
 */
export interface LibvirtMachineLifecyclePort {
  /** Starts a machine that is shut off. */
  start(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /**
   * Asks the guest to shut down and returns once libvirt accepts the request;
   * the machine stops later (or never, if the guest ignores it). Uses the guest
   * agent when it is configured and answers, ACPI otherwise: libvirt chooses.
   */
  shutdown(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /** Stops the machine at once, without the guest's help. */
  forceOff(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /** Asks the guest to reboot. */
  reboot(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /** Resets the machine like a reset button: no guest cooperation. */
  reset(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /** Freezes the machine's CPUs; its memory stays allocated. */
  pause(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /** Continues a paused machine. */
  resume(ref: MachineRef, signal?: AbortSignal): Promise<void>;
  /** Sets whether libvirt starts the machine with its host. Does not need the machine to run. */
  setAutostart(
    ref: MachineRef,
    enabled: boolean,
    signal?: AbortSignal,
  ): Promise<void>;
}
