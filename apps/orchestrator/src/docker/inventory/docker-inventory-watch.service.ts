import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { DockerInventoryService } from './docker-inventory.service';

/**
 * Watches the Docker events while the deployment has an engine. It does not ask
 * whether the Docker feature is on: egress gateways use the engine without it.
 * It is not part of the inventory module, which the offline restore loads
 * without any settings.
 */
@Injectable()
export class DockerInventoryWatchService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private unsubscribe?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly inventory: DockerInventoryService,
  ) {}

  onApplicationBootstrap() {
    this.unsubscribe = this.features.subscribe(() => this.follow());
    this.follow();
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.inventory.unwatch();
  }

  private follow() {
    if (this.features.isInstalled('feature.docker')) this.inventory.watch();
    else this.inventory.unwatch();
  }
}
