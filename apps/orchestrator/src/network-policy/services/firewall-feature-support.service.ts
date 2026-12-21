import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { stat } from 'node:fs/promises';
import { isMissingFileError } from '../../common/errno';
import type { FeatureSupport } from '../../feature-flags/contracts/feature-support-probe';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  FIREWALL_SERVICE_SETTINGS,
  type FirewallServiceSettingsReader,
} from '../../settings/contracts/settings-ports';

/** Reports whether the deployment provides the firewall agent, which the firewall and egress gateways need. */
@Injectable()
export class FirewallFeatureSupportService
  implements OnModuleInit, OnModuleDestroy
{
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(FIREWALL_SERVICE_SETTINGS)
    private readonly settings: FirewallServiceSettingsReader,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerSupportProbe({
      features: ['feature.firewall', 'feature.egress-gateways'],
      probe: () => this.support(),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  async support(): Promise<FeatureSupport> {
    const endpoint = (
      await this.settings.readFirewallServiceSettings()
    ).endpoint?.trim();
    if (!endpoint)
      return {
        status: 'not_configured',
        message:
          'Firewall agent socket not configured. Set FIREWALL_AGENT_SOCKET.',
      };
    // An HTTP endpoint is checked by the agent's health, not here.
    if (!endpoint.startsWith('/'))
      return { status: 'available', message: 'Firewall agent configured.' };
    try {
      if ((await stat(endpoint)).isSocket())
        return { status: 'available', message: 'Firewall agent socket found.' };
      return {
        status: 'missing',
        message: `Firewall agent socket not found: ${endpoint} is not a socket.`,
      };
    } catch (error) {
      return {
        status: 'missing',
        message: isMissingFileError(error)
          ? `Firewall agent socket not found at ${endpoint}.`
          : `Firewall agent socket at ${endpoint} cannot be read.`,
      };
    }
  }
}
