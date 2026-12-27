import { Inject, Injectable } from '@nestjs/common';
import type {
  NetworkPolicyTarget,
  RestrictedRuntimePolicyTarget,
} from '../contracts/network-policy-targets.port';
import { getErrorMessage } from '../../common/error-message';
import {
  DEVICE_RUNTIME_OBSERVATION,
  type DeviceRuntimeObservation,
  type DeviceRuntimeObservationPort,
} from '../../device-runtime/contracts/device-runtime-observation.port';

type PolicyRuntimeObservation =
  | { state: 'inactive' }
  | { state: 'uncertain'; reason: string }
  | { state: 'live'; address: string | null };

const identityFailure = 'Managed container identity validation failed.';

@Injectable()
export class NetworkPolicyRuntimeService {
  constructor(
    @Inject(DEVICE_RUNTIME_OBSERVATION)
    private readonly runtimes: DeviceRuntimeObservationPort,
  ) {}

  async getContainerIp(app: NetworkPolicyTarget) {
    if (!app.containerId) return null;
    const observed = await this.observe(app, app.containerId);
    if (!observed.exists)
      throw new Error('The runtime container no longer exists.');
    if (!observed.identityVerified) throw new Error(identityFailure);
    return observed.address;
  }

  async observeStartupRuntime(
    app: RestrictedRuntimePolicyTarget,
  ): Promise<PolicyRuntimeObservation> {
    let observed: DeviceRuntimeObservation;
    try {
      observed = await this.observe(app, app.containerId);
    } catch (error) {
      return { state: 'uncertain', reason: getErrorMessage(error) };
    }

    if (!observed.exists) return { state: 'inactive' };
    if (!observed.identityVerified) {
      return { state: 'uncertain', reason: identityFailure };
    }
    if (observed.phase === 'running') {
      return { state: 'live', address: observed.address };
    }
    if (observed.phase === 'stopped') return { state: 'inactive' };
    return {
      state: 'uncertain',
      reason: 'Container state is not confirmed live or stopped.',
    };
  }

  private observe(app: NetworkPolicyTarget, runtimeId: string) {
    return this.runtimes.observe({
      applicationId: app.id,
      kind: app.machineKind,
      runtimeId,
      networkName: app.networkName,
    });
  }
}
