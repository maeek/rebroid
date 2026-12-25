import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { VIRTUAL_MACHINES_FEATURE } from '../feature-flags/feature-flag.registry';
import {
  HEALTH_CONTRIBUTIONS,
  type HealthContributionRegistryPort,
} from '../health/contracts/health-contribution-registry.port';
import type { ServiceHealthDto } from '../health/dto/health-response.dto';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from './contracts/stream-relay.port';

const HEALTH_KEY = 'stream-relay';
const NOT_ANSWERING = 'The stream relay does not answer.';

/**
 * Reports the relay under `services['stream-relay']` where it is installed. A
 * silent relay is unhealthy, not offline: only streams through it stop.
 */
@Injectable()
export class StreamRelayHealthContribution
  implements OnModuleInit, OnModuleDestroy
{
  private unregister: (() => void) | undefined;

  constructor(
    @Inject(HEALTH_CONTRIBUTIONS)
    private readonly registry: HealthContributionRegistryPort,
    @Inject(STREAM_RELAY)
    private readonly relay: Pick<StreamRelayPort, 'installed' | 'health'>,
  ) {}

  onModuleInit() {
    if (!this.relay.installed) return;
    this.unregister = this.registry.register({
      key: HEALTH_KEY,
      features: [
        VIRTUAL_MACHINES_FEATURE,
        'feature.container-workspaces',
        'feature.remote-desktops',
      ],
      unavailableMessage: NOT_ANSWERING,
      probe: async () => ({ [HEALTH_KEY]: await this.read() }),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  private async read(): Promise<ServiceHealthDto> {
    const ok = (await this.relay.health()) === 'ok';
    return {
      ok,
      status: ok ? 'healthy' : 'unhealthy',
      message: ok ? 'The stream relay is responding.' : NOT_ANSWERING,
      details: { name: 'Stream relay' },
    };
  }
}
