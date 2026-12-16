import { Module } from '@nestjs/common';
import { LibvirtModule } from '../libvirt/libvirt.module';

/** Virtual machines on libvirt hosts, behind `feature.virtual-machines`. */
@Module({ imports: [LibvirtModule] })
export class VirtualMachinesModule {}
