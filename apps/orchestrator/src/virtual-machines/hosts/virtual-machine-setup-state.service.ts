import { Inject, Injectable } from '@nestjs/common';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import { MachineMetadataRepository } from '../persistence/machine-metadata.repository';
import { MachineTemplateRepository } from '../persistence/machine-template.repository';

@Injectable()
export class VirtualMachineSetupStateService {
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
      // The local host comes from the deployment.
      'remote virtual machine host': this.hosts
        .list()
        .filter(({ kind }) => kind !== 'local').length,
      'virtual machine record': machines,
      'virtual machine template': templates,
    };
  }
}
