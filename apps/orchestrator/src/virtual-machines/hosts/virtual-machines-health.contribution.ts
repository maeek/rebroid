import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  HEALTH_CONTRIBUTIONS,
  type HealthContributionRegistryPort,
} from '../../health/contracts/health-contribution-registry.port';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import { hostHealthEntries } from './host-health';

/**
 * Reports every libvirt host under `services.libvirt` while
 * `feature.virtual-machines` is on. It reads the hosts port, so it needs no
 * libvirt internals and works the same against a fake.
 */
@Injectable()
export class VirtualMachinesHealthContribution
  implements OnModuleInit, OnModuleDestroy
{
  private unregister: (() => void) | undefined;

  constructor(
    @Inject(HEALTH_CONTRIBUTIONS)
    private readonly registry: HealthContributionRegistryPort,
    @Inject(LIBVIRT_HOSTS)
    private readonly hosts: Pick<LibvirtHostsPort, 'list' | 'subscribe'>,
  ) {}

  onModuleInit() {
    this.unregister = this.registry.register({
      key: 'libvirt',
      feature: 'feature.virtual-machines',
      unavailableMessage: 'Virtual machine hosts are unavailable.',
      probe: async () => hostHealthEntries(this.hosts.list()),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }
}
