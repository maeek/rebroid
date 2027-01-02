import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../contracts/local-engine.port';
import { DockerInventoryService } from './docker-inventory.service';

/**
 * Watches the Docker events while this server has an engine. It does not ask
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
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    private readonly inventory: DockerInventoryService,
  ) {}

  onApplicationBootstrap() {
    this.unsubscribe = this.localEngine.subscribe(() => this.follow());
    this.follow();
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.inventory.unwatch();
  }

  private follow() {
    if (this.localEngine.isInstalled()) this.inventory.watch();
    else this.inventory.unwatch();
  }
}
