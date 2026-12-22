import { Inject, Injectable } from '@nestjs/common';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import type { VirtualMachineSetupStatePort } from '../contracts/virtual-machine-setup-state.port';
import { MachineMetadataRepository } from '../persistence/machine-metadata.repository';
import { MachineTemplateRepository } from '../persistence/machine-template.repository';

@Injectable()
export class VirtualMachineSetupStateService implements VirtualMachineSetupStatePort {
  constructor(
    @Inject(LIBVIRT_HOSTS)
    private readonly hosts: Pick<LibvirtHostsPort, 'list'>,
    @Inject(MachineMetadataRepository)
    private readonly metadata: Pick<MachineMetadataRepository, 'count'>,
    @Inject(MachineTemplateRepository)
    private readonly templates: Pick<MachineTemplateRepository, 'count'>,
  ) {}

  async count() {
    const [machines, templates] = await Promise.all([
      this.metadata.count(),
      this.templates.count(),
    ]);
    return {
      hosts: this.hosts.list().filter(({ kind }) => kind !== 'local').length,
      machines,
      templates,
    };
  }
}
