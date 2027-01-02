import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type {
  FeatureShutdownHandler,
  FeatureShutdownImpactItem,
} from '../../feature-flags/contracts/feature-shutdown-handler';
import { AGENTS_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { LibvirtHostsService } from './libvirt-hosts.service';

/** Leaves the other servers when agents are turned off. What runs on them goes on. */
@Injectable()
export class AgentsFeatureShutdownService
  implements FeatureShutdownHandler, OnModuleInit, OnModuleDestroy
{
  readonly feature = AGENTS_FEATURE;
  private unregister: (() => void) | undefined;

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(LibvirtHostsService)
    private readonly hosts: Pick<LibvirtHostsService, 'list' | 'refresh'>,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerShutdownHandler(this);
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  async impact(): Promise<FeatureShutdownImpactItem[]> {
    const used = this.hosts
      .list()
      .filter(({ kind, enabled }) => kind !== 'local' && enabled);
    return [{ kind: 'agent', count: used.length }];
  }

  /** Done once every connection is closed. */
  teardown(): Promise<void> {
    return this.hosts.refresh();
  }
}
