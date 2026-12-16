import { Module } from '@nestjs/common';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { LibvirtModule } from '../libvirt/libvirt.module';
import { HostsController } from './controllers/hosts.controller';
import { VirtualMachinesHealthContribution } from './hosts/virtual-machines-health.contribution';

/** Virtual machines on libvirt hosts, behind `feature.virtual-machines`. */
@Module({
  imports: [LibvirtModule, HealthContributionsModule],
  controllers: [HostsController],
  providers: [VirtualMachinesHealthContribution],
})
export class VirtualMachinesModule {}
