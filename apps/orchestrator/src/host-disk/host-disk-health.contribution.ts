import type { ServiceHealth } from '@rebroid/core/contracts/diagnostics';
import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  HEALTH_CONTRIBUTIONS,
  type HealthContributionRegistryPort,
} from '../health/contracts/health-contribution-registry.port';
import type { HealthContributionEntries } from '../health/contracts/health-contribution';
import { diskLevel, diskSpaceInGb, type DiskSpace } from './host-disk-space';
import { HostDiskService } from './host-disk.service';

const HEALTH_KEY = 'host-disk';
const UNREADABLE = 'The free disk space of the server could not be read.';

const diskHealth = (disk: DiskSpace | null): ServiceHealth => {
  if (!disk) return { ok: false, status: 'disabled', message: UNREADABLE };
  const level = diskLevel(disk);
  const { freeGb, minimumGb } = diskSpaceInGb(disk);
  const refused =
    level === 'short' ? ' New work that fills the disk is refused.' : '';
  return {
    ok: level === 'ok',
    status: level === 'ok' ? 'healthy' : 'unhealthy',
    message: `The server has ${freeGb} GB of free disk space. The minimum is ${minimumGb} GB.${refused}`,
    details: {
      name: 'Server disk',
      level,
      freeBytes: disk.freeBytes,
      minimumBytes: disk.minimumBytes,
    },
  };
};

/** Reports the server's disk under `services['host-disk']`, whichever features are on. */
@Injectable()
export class HostDiskHealthContribution
  implements OnModuleInit, OnModuleDestroy
{
  private unregister: (() => void) | undefined;

  constructor(
    @Inject(HEALTH_CONTRIBUTIONS)
    private readonly registry: HealthContributionRegistryPort,
    private readonly disk: HostDiskService,
  ) {}

  onModuleInit() {
    this.unregister = this.registry.register({
      key: HEALTH_KEY,
      unavailableMessage: UNREADABLE,
      // An administrator can turn the minimum on and off while Rebroid runs.
      probe: async (): Promise<HealthContributionEntries> =>
        this.disk.enabled
          ? { [HEALTH_KEY]: diskHealth(await this.disk.read()) }
          : {},
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }
}
