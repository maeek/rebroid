import { Injectable } from '@nestjs/common';
import type { ContainerWorkspaceSetupStatePort } from '../contracts/container-workspace-setup-state.port';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';

@Injectable()
export class ContainerWorkspaceSetupStateService implements ContainerWorkspaceSetupStatePort {
  constructor(
    private readonly rows: ContainerWorkspacesRepository,
    private readonly templates: WorkspaceTemplatesRepository,
  ) {}

  async count() {
    const [workspaces, templates] = await Promise.all([
      this.rows.count(),
      this.templates.count(),
    ]);
    return { workspaces, templates };
  }
}
