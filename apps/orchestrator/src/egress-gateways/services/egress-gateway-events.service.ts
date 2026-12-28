import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getErrorMessage } from '../../common/error-message';
import { reportToWeb } from '../../common/report-to-web';

export interface EgressGatewayContainerReplaced {
  gatewayId: string;
  gatewayName: string;
  previousContainerId: string;
  containerId: string;
  at: string;
}

/** Tells web about gateway events it audits. Best effort: routing never waits for it. */
@Injectable()
export class EgressGatewayEventsService {
  private readonly logger = new Logger(EgressGatewayEventsService.name);

  constructor(private readonly config: ConfigService) {}

  async containerReplaced(event: EgressGatewayContainerReplaced) {
    this.logger.log(
      `Egress gateway ${event.gatewayName} now uses container ${event.containerId.slice(0, 12)} (was ${event.previousContainerId.slice(0, 12)}).`,
    );
    try {
      await reportToWeb(this.config, '/api/internal/egress-gateways/events', {
        type: 'container-replaced',
        ...event,
      });
    } catch (error) {
      this.logger.warn(
        `Could not report the container change of egress gateway ${event.gatewayName} to web: ${getErrorMessage(error)}`,
      );
    }
  }
}
