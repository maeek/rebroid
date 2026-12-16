import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LibvirtHost } from './libvirt-host.entity';
import { LibvirtHostsRepository } from './libvirt-hosts.repository';

@Module({
  imports: [TypeOrmModule.forFeature([LibvirtHost])],
  providers: [LibvirtHostsRepository],
  exports: [LibvirtHostsRepository],
})
export class LibvirtPersistenceModule {}
