import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { localHostId } from '@rebroid/core/contracts/host-values';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  check,
  type SecurityAuditCheck,
} from '../../security-audit/contracts/security-audit-check';
import {
  SECURITY_AUDIT_CONTRIBUTIONS,
  type SecurityAuditContribution,
} from '../../security-audit/contracts/security-audit-contribution.port';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import { storedNetworkOf } from '../templates/template-settings';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** Whether something keeps workspaces from the local network. */
@Injectable()
export class ContainerWorkspacesSecurityAuditContribution implements SecurityAuditContribution {
  readonly feature = CONTAINER_WORKSPACES_FEATURE;
  private readonly allowLan: boolean;

  constructor(
    config: ConfigService,
    private readonly features: FeatureFlagsService,
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly templates: WorkspaceTemplatesRepository,
    @Inject(SECURITY_AUDIT_CONTRIBUTIONS)
    contributions: SecurityAuditContribution[],
  ) {
    this.allowLan = config.getOrThrow<boolean>(
      'app.containerWorkspaces.allowLan',
    );
    contributions.push(this);
  }

  async checks(): Promise<SecurityAuditCheck[]> {
    const firewall = this.features.isEnabled('feature.firewall');
    if (this.allowLan)
      return [
        check(
          'workspace_lan_access',
          'attention',
          firewall ? 'allowed' : 'allowed, no firewall',
        ),
      ];
    if (firewall) {
      const open = await this.countOpened();
      return [
        open > 0
          ? check(
              'workspace_lan_access',
              'attention',
              `allowed for ${open} ${open === 1 ? 'template' : 'templates'}`,
            )
          : check('workspace_lan_access', 'in_place', 'blocked'),
      ];
    }
    // None can start now. Those that already run keep the rules the host still has. Agents have a firewall of their own.
    const running = await this.workspaces.countRunning(localHostId);
    return [
      running > 0
        ? check(
            'workspace_lan_access',
            'attention',
            `${running} running, no firewall`,
          )
        : check('workspace_lan_access', 'in_place', 'blocked'),
    ];
  }

  /** The templates whose containers reach a part of the local network, also the ones only administrators can use. */
  private async countOpened() {
    const templates = await this.templates.list();
    return templates.filter((template) => {
      const network = storedNetworkOf(template);
      return network?.allLocalNetworks || network?.localNetworks.length;
    }).length;
  }
}
