import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { getErrorMessage } from '../../common/error-message';

export interface EgressGatewayContainerReplaced {
  gatewayId: string;
  gatewayName: string;
  previousContainerId: string;
  containerId: string;
  at: string;
}

const webEventTimeoutMs = 5_000;

/** Tells web about gateway events it audits. Best effort: routing never waits for it. */
@Injectable()
export class EgressGatewayEventsService {
  private readonly logger = new Logger(EgressGatewayEventsService.name);

  constructor(private readonly config: ConfigService) {}

  async containerReplaced(event: EgressGatewayContainerReplaced) {
    this.logger.log(
      `Egress gateway ${event.gatewayName} now uses container ${event.containerId.slice(0, 12)} (was ${event.previousContainerId.slice(0, 12)}).`,
    );
    const base = this.config.get<string>('app.webInternalUrl');
    const secret = this.config.get<string>('app.sharedSecret');
    if (!base || !secret) return;
    try {
      const response = await fetch(
        new URL('/api/internal/egress-gateways/events', base),
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [orchestratorSecretHeader]: secret,
          },
          body: JSON.stringify({ type: 'container-replaced', ...event }),
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(webEventTimeoutMs),
        },
      );
      await response.body?.cancel();
      if (!response.ok) {
        this.logger.warn(
          `Web did not record the container change of egress gateway ${event.gatewayName} (HTTP ${response.status}).`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Could not report the container change of egress gateway ${event.gatewayName} to web: ${getErrorMessage(error)}`,
      );
    }
  }
}
