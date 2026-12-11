import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createExternalAdbTcpAllowlist,
  isExternalAdbTcpAllowlistEntry,
  type ExternalDeviceTrustPolicy,
} from '@rebroid/core/android/android-device';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  EXTERNAL_DEVICE_SETTINGS,
  type ExternalDeviceSettings,
} from '../../../settings/contracts/settings-ports';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { trustExpiry } from './external-device-trust';
import { ExternalDevicesRepository } from './external-devices.repository';

/** The external device feature gate, the approved TCP endpoints and the remembered-device policy. */
@Injectable()
export class ExternalDevicePolicyService {
  constructor(
    private readonly devices: ExternalDevicesRepository,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly config: ConfigService,
    private readonly features: FeatureFlagsService,
    @Inject(EXTERNAL_DEVICE_SETTINGS)
    private readonly settings: ExternalDeviceSettings,
  ) {}

  isEnabled() {
    return (
      this.broker.enabled && this.features.isEnabled('feature.external-devices')
    );
  }

  assertEnabled() {
    this.features.assertEnabled('feature.external-devices');
    if (!this.isEnabled())
      throw new ForbiddenException('External ADB is disabled.');
  }

  async readTcpPolicy() {
    const saved = await this.settings.readExternalAdbTcpPolicy();
    if (saved) return saved;
    const endpoints =
      this.config.get<string[]>('app.externalAdb.tcpEndpoints') ?? [];
    return {
      revision: 0,
      endpoints: [...new Set(endpoints.filter(isExternalAdbTcpAllowlistEntry))],
    };
  }

  async updateTcpPolicy(revision: number, endpoints: string[]) {
    const saved = await this.settings.updateExternalAdbTcpPolicy(
      revision,
      endpoints,
    );
    if (this.broker.enabled) {
      await this.broker
        .synchronizeViewerFeatures(AbortSignal.timeout(1500))
        .catch(() => undefined);
    }
    return saved;
  }

  async isApprovedTcpEndpoint(endpoint: string) {
    return createExternalAdbTcpAllowlist(
      (await this.readTcpPolicy()).endpoints,
    )(endpoint);
  }

  async readTrustPolicy(): Promise<ExternalDeviceTrustPolicy> {
    return (
      (await this.settings.readExternalDeviceTrustPolicy()) ?? {
        enabled: false,
        days: null,
      }
    );
  }

  /** Saves the policy, then forgets every remembered device or applies the new duration. */
  async updateTrustPolicy(policy: ExternalDeviceTrustPolicy) {
    const saved = await this.settings.updateExternalDeviceTrustPolicy(policy);
    if (!saved.enabled) {
      await this.devices.forgetAllTrust();
      return saved;
    }
    for (const device of await this.devices.findTrusted()) {
      if (!device.trustedAt) continue;
      await this.devices.updateTrustExpiry(
        device.id,
        device.trustDigest!,
        trustExpiry(device.trustedAt, saved.days),
      );
    }
    return saved;
  }
}
