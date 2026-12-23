import type { ContainerInspectInfo } from 'dockerode';
import { isIPv4 } from 'node:net';
import type {
  DeviceRuntimeObservation,
  DeviceRuntimePhase,
  DeviceRuntimeRef,
} from '../../../device-runtime/contracts/device-runtime-observation.port';
import { androidKind, isRuntimeOf } from '../../contracts/resource-labels';

/** Interprets a runtime container's inspect result as a device observation. */
export function observeRuntimeContainer(
  inspect: ContainerInspectInfo,
  ref: DeviceRuntimeRef,
): DeviceRuntimeObservation {
  const state = inspect.State;
  const address =
    inspect.NetworkSettings?.Networks?.[ref.networkName]?.IPAddress;
  return {
    exists: true,
    identityVerified:
      inspect.Id === ref.runtimeId &&
      isRuntimeOf(inspect.Config?.Labels, {
        kind: ref.kind ?? androidKind,
        id: ref.applicationId,
      }),
    running: Boolean(state?.Running && !state.Restarting),
    phase: runtimePhase(state),
    paused: Boolean(state?.Paused),
    status: state?.Status ?? null,
    exitCode: typeof state?.ExitCode === 'number' ? state.ExitCode : null,
    oomKilled: Boolean(state?.OOMKilled),
    error: state?.Error || null,
    startedAt: state?.StartedAt || null,
    finishedAt: state?.FinishedAt || null,
    address: address && isIPv4(address) ? address : null,
  };
}

function runtimePhase(
  state: ContainerInspectInfo['State'] | undefined,
): DeviceRuntimePhase {
  if (
    state?.Running === true &&
    state.Status === 'running' &&
    !state.Paused &&
    !state.Restarting &&
    !state.Dead
  ) {
    return 'running';
  }
  if (
    state?.Running === false &&
    !state.Paused &&
    !state.Restarting &&
    (state.Status === 'created' || state.Status === 'exited')
  ) {
    return 'stopped';
  }
  return 'transitioning';
}
