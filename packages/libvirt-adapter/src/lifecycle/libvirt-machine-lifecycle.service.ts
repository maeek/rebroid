import {
  LibvirtError,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { adapterLogger } from '../log';
import type { HostCalls } from '../connection/host-call';
import type { HostLane } from '../connection/host-lanes';
import { libvirtErrorKind, rawErrorDetail } from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { MachineRef } from '../contracts/libvirt-host';
import type { LibvirtMachineLifecyclePort } from '../contracts/libvirt-machine-lifecycle.port';
import type { MachineState } from '../contracts/libvirt-machine';
import { machineStateOf } from '../inventory/machine-state';
import { subjectOf, uuidBytes } from '../inventory/uuid';

/**
 * Flag 0 everywhere: libvirt picks the method. For shutdown that is the guest
 * agent when the machine has one that answers, ACPI otherwise (the hypervisor
 * falls back by itself unless a method is forced). Forcing a method would also
 * be refused by the test driver, which accepts no flags.
 */
const NO_FLAGS = 0;

const logger = adapterLogger('LibvirtLifecycle');

type StateSet = ReadonlySet<MachineState>;

const allStates: readonly MachineState[] = [
  'running',
  'blocked',
  'paused',
  'shutting-down',
  'shutoff',
  'crashed',
  'suspended',
  'unknown',
];

const except = (...excluded: MachineState[]): StateSet =>
  new Set(allStates.filter((state) => !excluded.includes(state)));

/** Where an action makes sense: libvirt's own refusal is the authority, this only classifies one that it words as an internal error. */
const ACTIVE = except('shutoff');
const ONLY_SHUT_OFF: StateSet = new Set<MachineState>(['shutoff']);
const RUNNING: StateSet = new Set<MachineState>(['running', 'blocked']);
const ONLY_PAUSED: StateSet = new Set<MachineState>(['paused']);

type DomainCall = (
  client: LibvirtClient,
  dom: NonnullDomain,
  signal: AbortSignal,
) => Promise<unknown>;

/**
 * `LibvirtMachineLifecyclePort` on the host's lanes. Each action is one call
 * on the `change` lane (30 s deadline), or `power` for force-off: look the
 * domain up by UUID, then make the one libvirt call.
 *
 * Some drivers (libvirt's test driver, older hypervisor drivers) report a
 * state that does not fit the action as a generic internal error. When a call
 * fails with an error that would otherwise map to `Failed`, the adapter reads
 * the state and reports `InvalidState` if the action cannot apply to it, so
 * callers see one error for one situation.
 */
export class LibvirtMachineLifecycleService implements LibvirtMachineLifecyclePort {
  constructor(private readonly host: HostCalls) {}

  start(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'domainCreateWithFlags',
      ONLY_SHUT_OFF,
      (client, dom, callSignal) =>
        client.domainCreateWithFlags(
          { dom, flags: NO_FLAGS },
          { signal: callSignal },
        ),
      signal,
    );
  }

  shutdown(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'domainShutdownFlags',
      ACTIVE,
      (client, dom, callSignal) =>
        client.domainShutdownFlags(
          { dom, flags: NO_FLAGS },
          { signal: callSignal },
        ),
      signal,
    );
  }

  forceOff(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'domainDestroyFlags',
      ACTIVE,
      (client, dom, callSignal) =>
        client.domainDestroyFlags(
          { dom, flags: NO_FLAGS },
          { signal: callSignal },
        ),
      signal,
      'power',
    );
  }

  reboot(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'domainReboot',
      ACTIVE,
      (client, dom, callSignal) =>
        client.domainReboot({ dom, flags: NO_FLAGS }, { signal: callSignal }),
      signal,
    );
  }

  reset(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'domainReset',
      ACTIVE,
      (client, dom, callSignal) =>
        client.domainReset({ dom, flags: NO_FLAGS }, { signal: callSignal }),
      signal,
    );
  }

  pause(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'domainSuspend',
      RUNNING,
      async (client, dom, callSignal) => {
        // QEMU accepts suspending a paused domain as a no-op; the test driver
        // refuses it. Refuse it here so both report InvalidState.
        const { state, reason } = await client.domainGetState(
          { dom, flags: 0 },
          { signal: callSignal },
        );
        if (machineStateOf(state, reason).state === 'paused') {
          throw new LibvirtAdapterError('InvalidState');
        }
        await client.domainSuspend({ dom }, { signal: callSignal });
      },
      signal,
    );
  }

  resume(ref: MachineRef, signal?: AbortSignal): Promise<void> {
    return this.act(
      ref,
      'domainResume',
      ONLY_PAUSED,
      (client, dom, callSignal) =>
        client.domainResume({ dom }, { signal: callSignal }),
      signal,
    );
  }

  setAutostart(
    ref: MachineRef,
    enabled: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.act(
      ref,
      'domainSetAutostart',
      null,
      (client, dom, callSignal) =>
        client.domainSetAutostart(
          { dom, autostart: enabled ? 1 : 0 },
          { signal: callSignal },
        ),
      signal,
    );
  }

  /**
   * One change. `fits` is the set of states the action applies to, for
   * classifying a generic failure; null when every state fits.
   */
  private async act(
    ref: MachineRef,
    procedure: string,
    fits: StateSet | null,
    call: DomainCall,
    signal: AbortSignal | undefined,
    lane: HostLane = 'change',
  ): Promise<void> {
    const uuid = uuidBytes(ref.uuid);
    await this.host.call(
      { procedure, lane, subject: subjectOf(ref.uuid), signal },
      async (client, callSignal) => {
        const { dom } = await client.domainLookupByUuid(
          { uuid },
          { signal: callSignal },
        );
        try {
          await call(client, dom, callSignal);
        } catch (error) {
          throw await this.classify(
            client,
            dom,
            callSignal,
            ref,
            procedure,
            fits,
            error,
          );
        }
      },
    );
  }

  private async classify(
    client: LibvirtClient,
    dom: NonnullDomain,
    signal: AbortSignal,
    ref: MachineRef,
    procedure: string,
    fits: StateSet | null,
    error: unknown,
  ): Promise<unknown> {
    if (
      !fits ||
      !(error instanceof LibvirtError) ||
      libvirtErrorKind(error) !== 'Failed'
    ) {
      return error;
    }
    try {
      const { state, reason } = await client.domainGetState(
        { dom, flags: 0 },
        { signal },
      );
      if (fits.has(machineStateOf(state, reason).state)) return error;
    } catch {
      return error;
    }
    logger.warn(
      `${procedure} on host ${ref.hostId} was refused for the machine's state: ${rawErrorDetail(error)}`,
    );
    return new LibvirtAdapterError('InvalidState');
  }
}
