import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NetworkPolicyTargetsPort } from '../../network-policy/contracts/network-policy-targets.port';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { workspacePolicyTarget } from './workspace-policy';

/** The workspaces in the firewall's complete snapshot. One left out would lose its rules. */
@Injectable()
export class WorkspacePolicyTargets implements NetworkPolicyTargetsPort {
  private readonly allowLan: boolean;

  constructor(
    config: ConfigService,
    private readonly workspaces: ContainerWorkspacesRepository,
  ) {
    this.allowLan = config.getOrThrow<boolean>(
      'app.containerWorkspaces.allowLan',
    );
  }

  async findRestrictedRuntimePolicyTargets(ids?: string[]) {
    const rows = await this.workspaces.listWithContainer(ids);
    return rows.flatMap((row) =>
      row.containerId === null
        ? []
        : {
            ...workspacePolicyTarget(row, this.allowLan),
            containerId: row.containerId,
          },
    );
  }
}
