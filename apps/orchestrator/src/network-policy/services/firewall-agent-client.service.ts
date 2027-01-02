import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  askFirewall,
  type FirewallAgentResponse,
  type FirewallRequest,
  firewallRequests,
} from '@rebroid/core/firewall/agent-client';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  FIREWALL_SERVICE_SETTINGS,
  type FirewallServiceSettingsReader,
} from '../../settings/contracts/settings-ports';

const FIREWALL_AGENT_TIMEOUT_MS = 5_000;

@Injectable()
export class FirewallAgentClientService {
  constructor(
    private readonly config: ConfigService,
    @Inject(FIREWALL_SERVICE_SETTINGS)
    private readonly settings: FirewallServiceSettingsReader,
    private readonly features: FeatureFlagsService,
  ) {}

  health() {
    return this.send(firewallRequests.health());
  }

  apply(...of: Parameters<typeof firewallRequests.apply>) {
    return this.send(firewallRequests.apply(...of));
  }

  refresh(...of: Parameters<typeof firewallRequests.refresh>) {
    return this.send(firewallRequests.refresh(...of));
  }

  remove(...of: Parameters<typeof firewallRequests.remove>) {
    return this.send(firewallRequests.remove(...of));
  }

  reconcile(...of: Parameters<typeof firewallRequests.reconcile>) {
    return this.send(firewallRequests.reconcile(...of));
  }

  private async send(request: FirewallRequest): Promise<FirewallAgentResponse> {
    if (!this.features.isEnabled('feature.firewall')) {
      if (request.authenticated === false) {
        return {
          ok: true,
          status: 'disabled',
          message: this.features.isInstalled('feature.firewall')
            ? 'Firewall agent integration is disabled.'
            : 'Firewall agent is not installed.',
        };
      }
      this.features.assertEnabled('feature.firewall');
    }
    const service = await this.settings.readFirewallServiceSettings();
    const endpoint = service.endpoint?.trim();
    if (!endpoint) {
      throw new Error('Firewall agent endpoint is not configured.');
    }
    return askFirewall(
      {
        endpoint,
        timeoutMs: service.timeoutMs || FIREWALL_AGENT_TIMEOUT_MS,
        sharedSecret: this.config.getOrThrow<string>(
          'app.firewallAgent.sharedSecret',
        ),
      },
      request,
    );
  }
}
